/**
 * Returns Desk: shared business logic.
 *
 * The issue panel (via the resolver), the Rovo agent actions and the MCP tools all
 * call these functions, so every surface gives the same answer for the same ticket.
 */
import { kvs } from '@forge/kvs';
import api, { route } from '@forge/api';
import { evaluateReturn, normalizePolicy, findCategory, REASONS, CONDITIONS, DEFAULT_POLICY } from './policy.js';
import { draftReply, LANGUAGES } from './templates.js';
import { getIssue, saveCase, addInternalComment, setDecisionLabel, searchCases, PROPERTY_KEY } from './jira.js';

const POLICY_KEY = 'policy';

export const today = () => new Date().toISOString().slice(0, 10);

export async function getPolicy() {
  return normalizePolicy(await kvs.get(POLICY_KEY));
}

/** Only Jira administrators may change the policy (checked again on the backend). */
export async function savePolicy(input) {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, { headers: { Accept: 'application/json' } });
  const perms = await res.json();
  if (!perms?.permissions?.ADMINISTER?.havePermission) throw new Error('Only Jira administrators can change the return policy.');
  const policy = normalizePolicy({ ...input, version: DEFAULT_POLICY.version });
  policy.categories = policy.categories
    .filter((c) => c && String(c.name || '').trim())
    .map((c) => ({ name: String(c.name).trim().slice(0, 60), returnableIfOpened: Boolean(c.returnableIfOpened) }));
  await kvs.set(POLICY_KEY, policy);
  return policy;
}

/** Clean up case fields coming from the panel form or from the language model. */
export function sanitizeCase(input, policy) {
  const out = {};
  const str = (v, n = 80) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, n));
  if (input.orderRef !== undefined) out.orderRef = str(input.orderRef, 40);
  if (input.customerName !== undefined) out.customerName = str(input.customerName, 60);
  if (input.deliveredOn !== undefined) {
    const m = String(input.deliveredOn).match(/^\d{4}-\d{2}-\d{2}/);
    out.deliveredOn = m ? m[0] : '';
  }
  if (input.category !== undefined) {
    const c = findCategory(policy, input.category);
    out.category = c ? c.name : str(input.category, 60);
  }
  if (input.reason !== undefined) {
    const id = String(input.reason).toLowerCase().trim().replace(/[\s-]+/g, '_');
    out.reason = REASONS.some((r) => r.id === id) ? id : '';
  }
  if (input.condition !== undefined) {
    const id = String(input.condition).toLowerCase().trim();
    out.condition = CONDITIONS.some((c) => c.id === id) ? id : 'unknown';
  }
  if (input.itemPrice !== undefined && input.itemPrice !== '') {
    const n = Number(String(input.itemPrice).replace(',', '.').replace(/[^\d.]/g, ''));
    out.itemPrice = Number.isFinite(n) ? n : '';
  }
  if (input.quantity !== undefined && input.quantity !== '') {
    const q = parseInt(input.quantity, 10);
    out.quantity = q > 0 && q < 1000 ? q : 1;
  }
  if (input.customerLanguage !== undefined) {
    const l = String(input.customerLanguage).toLowerCase().slice(0, 2);
    out.customerLanguage = LANGUAGES.some((x) => x.id === l) ? l : 'en';
  }
  return out;
}

/** Build the full view of a ticket: facts, evaluation and reply drafts. */
export async function loadCase(issueKey) {
  const [issue, policy] = await Promise.all([getIssue(issueKey), getPolicy()]);
  return buildView(issue, policy, issue.stored);
}

function buildView(issue, policy, stored) {
  const rc = {
    requestedOn: issue.created,
    ...(stored?.case || {}),
    hasPhoto: issue.hasPhoto,
  };
  const evaluation = evaluateReturn(rc, policy, today());
  const lang = rc.customerLanguage || 'en';
  return {
    issue: { key: issue.key, summary: issue.summary, description: issue.description, reporter: issue.reporter, created: issue.created, status: issue.status, attachments: issue.attachments },
    case: rc,
    evaluation,
    decision: stored?.decision || null,
    history: stored?.history || [],
    reply: { language: lang, text: draftReply(evaluation, rc, policy, lang) },
    policy,
  };
}

/** Merge new facts into the stored case, re-evaluate and save (with indexed fields). */
export async function updateCase(issueKey, patch, actor) {
  const [issue, policy] = await Promise.all([getIssue(issueKey), getPolicy()]);
  const prev = issue.stored || {};
  const clean = sanitizeCase(patch || {}, policy);
  const merged = { requestedOn: issue.created, ...(prev.case || {}), ...clean };
  const view = buildView(issue, policy, { ...prev, case: merged });
  const record = toRecord(merged, view.evaluation, prev.decision || null, appendHistory(prev.history, { at: new Date().toISOString(), by: actor, event: 'facts updated', fields: Object.keys(clean) }));
  await saveCase(issueKey, record);
  return { ...view, history: record.history };
}

/**
 * Record a decision: label the ticket, save an internal note with the policy
 * reasoning and the reply draft for a human to send. Decisions that contradict
 * the policy engine are allowed (people stay in charge) but are flagged as overrides.
 */
export async function recordDecision(issueKey, { decision, replyText, note }, actor) {
  const map = {
    approve: ['APPROVE', 'returns-approved', 'Approved'],
    reject: ['REJECT', 'returns-rejected', 'Rejected'],
    request_info: ['NEED_INFO', 'returns-need-info', 'Information requested'],
    escalate: ['ESCALATE', 'returns-escalated', 'Escalated to a manager'],
  };
  const key = String(decision || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (!map[key]) throw new Error('decision must be one of: approve, reject, request_info, escalate');
  const [verdict, label, title] = map[key];

  const view = await loadCase(issueKey);
  const ev = view.evaluation;
  const override = verdict !== ev.verdict;
  const reply = (replyText && String(replyText).trim()) || view.reply.text;

  const lines = [
    `Returns Desk decision: ${title}${override ? ` (override: the policy check said ${ev.verdict})` : ''}`,
    `Policy check: ${ev.headline}`,
    ...ev.checks.map((c) => `- ${c.label}: ${c.status.toUpperCase()}. ${c.detail}`),
  ];
  if (note) lines.push('', `Agent note: ${String(note).slice(0, 1000)}`);
  lines.push('', 'Reply draft for the customer (review before sending):', '', String(reply).slice(0, 4000));

  await setDecisionLabel(issueKey, label);
  await addInternalComment(issueKey, lines.join('\n'));

  const issue = await getIssue(issueKey);
  const prev = issue.stored || {};
  const dec = { status: verdict, title, override, at: new Date().toISOString(), by: actor };
  const record = toRecord(view.case, ev, dec, appendHistory(prev.history, { at: dec.at, by: actor, event: `decision: ${title}${override ? ' (override)' : ''}` }));
  await saveCase(issueKey, record);
  return { ok: true, decision: dec, label, policyVerdict: ev.verdict, override, replySavedAsInternalNote: true };
}

/** List open return cases, soonest window end first. */
export async function listCases({ verdict, projectKey, onlyUndecided = true } = {}) {
  const clauses = [`issue.property[${PROPERTY_KEY}].verdict IS NOT EMPTY`];
  if (verdict) clauses.push(`issue.property[${PROPERTY_KEY}].verdict = "${String(verdict).toUpperCase().replace(/[^A-Z_]/g, '')}"`);
  if (projectKey) clauses.push(`project = "${String(projectKey).toUpperCase().replace(/[^A-Z0-9_]/g, '')}"`);
  if (onlyUndecided) clauses.push(`issue.property[${PROPERTY_KEY}].decisionStatus = "NONE"`);
  const rows = await searchCases(`${clauses.join(' AND ')} ORDER BY created DESC`);
  const t = Date.parse(today());
  return rows
    .map((r) => {
      const s = r.stored || {};
      const ends = s.windowEndsOn || null;
      return {
        key: r.key,
        summary: r.summary,
        status: r.status,
        verdict: s.verdict,
        headline: s.evaluation?.headline,
        refund: s.refundTotal ?? null,
        windowEndsOn: ends,
        daysLeft: ends ? Math.round((Date.parse(ends) - t) / 86400000) : null,
        decision: s.decisionStatus,
      };
    })
    .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999));
}

function toRecord(rc, ev, decision, history) {
  return {
    case: rc,
    evaluation: { verdict: ev.verdict, headline: ev.headline, checks: ev.checks, refund: ev.refund, evaluatedOn: ev.evaluatedOn },
    decision,
    history,
    // Flat copies of key values, indexed for JQL by the jira:entityProperty module.
    verdict: ev.verdict,
    windowEndsOn: ev.windowEndsOn || undefined,
    refundTotal: ev.refund ? ev.refund.total : undefined,
    decisionStatus: decision ? decision.status : 'NONE',
    updatedAt: new Date().toISOString(),
  };
}

function appendHistory(history, entry) {
  return [...(history || []), entry].slice(-20);
}
