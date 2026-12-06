/**
 * Returns Desk: Jira data access.
 *
 * The return case is stored as an issue entity property ("returnsDeskCase"), so it
 * travels with the issue, needs no external database, and is indexed for JQL by
 * the jira:entityProperty module in the manifest (e.g. issue.property[returnsDeskCase].verdict = "APPROVE").
 *
 * All calls use asUser(), so Jira's own permission checks apply: a user (or an agent
 * acting for a user) can only read or change issues they already have access to.
 */
import api, { route } from '@forge/api';

export const PROPERTY_KEY = 'returnsDeskCase';

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Pick a valid issue key from the action input, falling back to the Jira context. */
export function resolveIssueKey(input, context) {
  const fromInput = typeof input === 'string' ? input.trim().toUpperCase() : '';
  if (ISSUE_KEY_RE.test(fromInput)) return fromInput;
  const fromContext = context?.jira?.issueKey || context?.extension?.issue?.key;
  if (fromContext && ISSUE_KEY_RE.test(String(fromContext))) return String(fromContext);
  return null;
}

async function jira(method, path, body) {
  const res = await api.asUser().requestJira(path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`Jira ${method} failed (${res.status}): ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

/** Convert Atlassian Document Format to plain text (good enough for ticket bodies). */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text || '';
  const inner = (node.content || []).map(adfToText).join('');
  const block = ['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock'].includes(node.type);
  return block ? `${inner}\n` : inner;
}

/** Plain-text ADF document for comments. Each line becomes a paragraph. */
export function textToAdf(text) {
  const lines = String(text).split('\n');
  return {
    type: 'doc',
    version: 1,
    content: lines.map((line) => (line.trim() ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' })),
  };
}

/** Load the ticket plus any stored return case. */
export async function getIssue(issueKey) {
  const fields = 'summary,description,attachment,created,reporter,labels,status,issuetype,project';
  const issue = await jira('GET', route`/rest/api/3/issue/${issueKey}?fields=${fields}&properties=${PROPERTY_KEY}`);
  const f = issue.fields || {};
  return {
    key: issue.key,
    id: issue.id,
    summary: f.summary || '',
    description: adfToText(f.description).trim(),
    created: f.created ? String(f.created).slice(0, 10) : null,
    reporter: f.reporter ? f.reporter.displayName : null,
    status: f.status ? f.status.name : null,
    labels: f.labels || [],
    attachments: (f.attachment || []).map((a) => ({ filename: a.filename, mimeType: a.mimeType })),
    hasPhoto: (f.attachment || []).some((a) => String(a.mimeType || '').startsWith('image/')),
    stored: issue.properties?.[PROPERTY_KEY] || null,
  };
}

/** Save the case record on the issue (entity property). */
export async function saveCase(issueKey, record) {
  await jira('PUT', route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`, record);
  return record;
}

/**
 * Add a comment. In Jira Service Management projects the comment is marked
 * internal, so customers never see drafts or decisions before a human sends them.
 */
export async function addInternalComment(issueKey, text) {
  return jira('POST', route`/rest/api/3/issue/${issueKey}/comment`, {
    body: textToAdf(text),
    properties: [{ key: 'sd.public.comment', value: { internal: true } }],
  });
}

const DECISION_LABELS = ['returns-approved', 'returns-rejected', 'returns-need-info', 'returns-escalated'];

/** Replace any previous Returns Desk label with the new one. */
export async function setDecisionLabel(issueKey, label) {
  const update = DECISION_LABELS.filter((l) => l !== label).map((l) => ({ remove: l }));
  if (label) update.push({ add: label });
  return jira('PUT', route`/rest/api/3/issue/${issueKey}`, { update: { labels: update } });
}

/** Search issues that have a Returns Desk case, using the indexed entity property. */
export async function searchCases(jql, maxResults = 50) {
  const res = await jira('POST', route`/rest/api/3/search/jql`, {
    jql,
    maxResults,
    fields: ['summary', 'status', 'created', 'project'],
    properties: [PROPERTY_KEY],
  });
  return (res.issues || []).map((i) => ({
    key: i.key,
    summary: i.fields?.summary || '',
    status: i.fields?.status?.name || '',
    project: i.fields?.project?.key || '',
    stored: i.properties?.[PROPERTY_KEY] || null,
  }));
}
