/**
 * Returns Desk: Forge function entry points.
 *
 * - `handler` serves the UI Kit issue panel, project page and admin page.
 * - The remaining exports are Rovo actions. The same actions are exposed as
 *   MCP tools by the rovo:mcp module, so any MCP-compatible AI client can use them.
 */
import Resolver from '@forge/resolver';
import { getPolicy, savePolicy, loadCase, updateCase, recordDecision, listCases } from './service.js';
import { resolveIssueKey } from './jira.js';
import { REASONS, CONDITIONS, clauses } from './policy.js';
import { LANGUAGES, draftReply } from './templates.js';

// ---------------------------------------------------------------------------
// UI resolvers
// ---------------------------------------------------------------------------
const resolver = new Resolver();

const issueKeyOf = (req) => req.context?.extension?.issue?.key;
const actorOf = (req) => req.context?.accountId || 'unknown';

resolver.define('getMeta', async () => ({ reasons: REASONS, conditions: CONDITIONS, languages: LANGUAGES }));

resolver.define('getCase', async (req) => loadCase(issueKeyOf(req)));

resolver.define('saveCase', async (req) => updateCase(issueKeyOf(req), req.payload.fields, actorOf(req)));

resolver.define('draft', async (req) => {
  // Re-render the reply draft in another language without saving anything.
  const view = await loadCase(issueKeyOf(req));
  return { language: req.payload.language, text: draftReply(view.evaluation, view.case, view.policy, req.payload.language) };
});

resolver.define('decide', async (req) => {
  const key = issueKeyOf(req);
  await recordDecision(key, req.payload, actorOf(req));
  return loadCase(key);
});

resolver.define('listCases', async (req) => listCases({ projectKey: req.context?.extension?.project?.key, onlyUndecided: req.payload?.onlyUndecided !== false }));

resolver.define('getPolicy', async () => getPolicy());

resolver.define('savePolicy', async (req) => savePolicy(req.payload.policy));

export const handler = resolver.getDefinitions();

// ---------------------------------------------------------------------------
// Rovo actions / MCP tools
// Each returns plain JSON; errors are returned as { error } so the agent can explain them.
// ---------------------------------------------------------------------------
const actor = (context) => `rovo:${context?.principal?.accountId || 'agent'}`; // marks changes made through Rovo / MCP

async function safely(fn) {
  try {
    return await fn();
  } catch (e) {
    return { error: e.message || String(e) };
  }
}

function needKey(payload) {
  const key = resolveIssueKey(payload?.issueKey, payload?.context);
  if (!key) throw new Error('Please give the ticket key, for example SUP-12, or open the ticket and ask again.');
  return key;
}

/** Compact view for the language model: facts, verdict, checks with clauses, and the template reply. */
function forAgent(view) {
  return {
    ticket: view.issue,
    returnCase: view.case,
    policyVerdict: view.evaluation.verdict,
    headline: view.evaluation.headline,
    checks: view.evaluation.checks.map(({ label, status, detail, clause }) => ({ label, status, detail, policyClause: clause })),
    missingFacts: view.evaluation.missing,
    refund: view.evaluation.refund,
    returnWindowEndsOn: view.evaluation.windowEndsOn,
    daysLeftInWindow: view.evaluation.daysLeft,
    existingDecision: view.decision,
    templateReply: view.reply,
  };
}

export async function getReturnPolicy() {
  return safely(async () => {
    const p = await getPolicy();
    return { policy: p, clauses: clauses(p), reasons: REASONS.map(({ id, label, sellerFault }) => ({ id, label, sellerFault })) };
  });
}

export async function getReturnCase(payload) {
  return safely(async () => forAgent(await loadCase(needKey(payload))));
}

export async function saveReturnFacts(payload, context) {
  return safely(async () => {
    const key = needKey(payload);
    const { orderRef, deliveredOn, category, reason, condition, itemPrice, quantity, customerName, customerLanguage } = payload;
    const fields = Object.fromEntries(
      Object.entries({ orderRef, deliveredOn, category, reason, condition, itemPrice, quantity, customerName, customerLanguage }).filter(([, v]) => v !== undefined && v !== null && v !== ''),
    );
    return forAgent(await updateCase(key, fields, actor(context)));
  });
}

export async function recordReturnDecision(payload, context) {
  return safely(async () => recordDecision(needKey(payload), { decision: payload.decision, replyText: payload.replyText, note: payload.note }, actor(context)));
}

export async function listReturnCases(payload) {
  return safely(async () => {
    const rows = await listCases({ verdict: payload?.verdict, projectKey: payload?.projectKey, onlyUndecided: payload?.includeDecided !== true });
    return { count: rows.length, cases: rows };
  });
}
