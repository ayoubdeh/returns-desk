/**
 * Returns Desk issue panel (UI Kit).
 *
 * Shows the policy verdict for the ticket, lets the agent fill in or correct the
 * return facts, previews the customer reply in EN/FR/AR, and records a decision.
 * A "Triage with Rovo" button opens the Returns Desk agent in Rovo chat to
 * extract the facts from the customer's message automatically.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, ButtonGroup, DatePicker, Heading, Inline, Label, Lozenge, SectionMessage, Select, Spinner, Stack,
  Strong, Tab, TabList, TabPanel, Tabs, Text, TextArea, Textfield, Em, Badge, xcss, useProductContext,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';

const VERDICT = {
  APPROVE: { appearance: 'success', label: 'Eligible' },
  ESCALATE: { appearance: 'new', label: 'Needs manager' },
  NEED_INFO: { appearance: 'moved', label: 'Needs info' },
  REJECT: { appearance: 'removed', label: 'Not eligible' },
};
const CHECK = {
  pass: { appearance: 'success', label: 'OK' },
  fail: { appearance: 'removed', label: 'Fails' },
  missing: { appearance: 'moved', label: 'Missing' },
  warn: { appearance: 'new', label: 'Check' },
};
const DECISIONS = [
  { id: 'approve', label: 'Approve', verdict: 'APPROVE' },
  { id: 'request_info', label: 'Request info', verdict: 'NEED_INFO' },
  { id: 'escalate', label: 'Escalate', verdict: 'ESCALATE' },
  { id: 'reject', label: 'Reject', verdict: 'REJECT' },
];

const card = xcss({ padding: 'space.150', borderRadius: 'border.radius', borderWidth: 'border.width', borderStyle: 'solid', borderColor: 'color.border' });

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const [view, setView] = useState(null);
  const [meta, setMeta] = useState(null);
  const [form, setForm] = useState({});
  const [reply, setReply] = useState({ language: 'en', text: '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const apply = (v) => {
    setView(v);
    setForm({ ...v.case });
    setReply({ language: v.reply.language, text: v.reply.text });
  };

  const run = async (label, fn) => {
    setBusy(label); setError(''); setNotice('');
    try { await fn(); } catch (e) { setError(e.message || String(e)); } finally { setBusy(''); }
  };

  useEffect(() => {
    if (!issueKey) return;
    run('load', async () => {
      const [m, v] = await Promise.all([invoke('getMeta'), invoke('getCase')]);
      setMeta(m); apply(v);
    });
  }, [issueKey]);

  if (!view || !meta) return error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : <Spinner label="Loading return case" />;

  const ev = view.evaluation;
  const v = VERDICT[ev.verdict];
  const set = (k) => (val) => setForm((f) => ({ ...f, [k]: val }));
  const opt = (list, id) => list.find((o) => o.value === id) || null;
  const categoryOptions = view.policy.categories.map((c) => ({ label: c.name, value: c.name }));
  const reasonOptions = meta.reasons.map((r) => ({ label: r.label, value: r.id }));
  const conditionOptions = meta.conditions.map((c) => ({ label: c.label, value: c.id }));
  const languageOptions = meta.languages.map((l) => ({ label: l.label, value: l.id }));

  const save = () => run('save', async () => {
    const fields = {
      orderRef: form.orderRef || '', deliveredOn: form.deliveredOn || '', category: form.category || '', reason: form.reason || '',
      condition: form.condition || 'unknown', itemPrice: form.itemPrice ?? '', quantity: form.quantity || 1,
      customerName: form.customerName || '', customerLanguage: form.customerLanguage || 'en',
    };
    apply(await invoke('saveCase', { fields }));
    setNotice('Facts saved and policy re-checked.');
  });

  const switchLanguage = (language) => run('lang', async () => setReply(await invoke('draft', { language })));

  const decide = (d) => run(d.id, async () => {
    apply(await invoke('decide', { decision: d.id, replyText: reply.text }));
    setNotice(`Decision recorded: ${d.label}. An internal note with the reasoning and reply draft was added to the ticket.`);
  });

  const triageWithRovo = () => run('rovo', async () => {
    await rovo.open({ type: 'forge', agentKey: 'returns-desk-agent', agentName: 'Returns Desk', prompt: `Triage the return request in ${issueKey}` });
  });

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={v.appearance} isBold>{v.label}</Lozenge>
        <Strong>{ev.headline}</Strong>
      </Inline>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {ev.windowEndsOn && <Text>Return window ends {ev.windowEndsOn}</Text>}
        {ev.daysLeft !== null && <Badge appearance={ev.daysLeft < 0 ? 'removed' : ev.daysLeft <= 2 ? 'important' : 'default'}>{ev.daysLeft < 0 ? `${-ev.daysLeft} days ago` : `${ev.daysLeft} days left`}</Badge>}
        {ev.refund && <Text>Refund: <Strong>{ev.refund.total} {ev.refund.currency}</Strong></Text>}
        <Button appearance="discovery" onClick={triageWithRovo} isDisabled={!!busy}>Triage with Rovo</Button>
      </Inline>

      {view.decision && (
        <SectionMessage appearance={view.decision.override ? 'warning' : 'success'} title={`Decision: ${view.decision.title}`}>
          <Text>Recorded {view.decision.at.slice(0, 16).replace('T', ' ')} UTC{view.decision.override ? ', overriding the policy check' : ''}.</Text>
        </SectionMessage>
      )}
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="information"><Text>{notice}</Text></SectionMessage>}

      <Tabs id="returns-desk-tabs">
        <TabList>
          <Tab>Policy check</Tab>
          <Tab>Return facts</Tab>
          <Tab>Reply & decision</Tab>
          <Tab>Activity</Tab>
        </TabList>

        <TabPanel>
          <Box paddingBlock="space.150">
            <Stack space="space.100">
              {ev.checks.length === 0 && <Text>No facts yet. Fill in the return facts or use Triage with Rovo.</Text>}
              {ev.checks.map((c) => (
                <Box key={c.id} xcss={card}>
                  <Stack space="space.050">
                    <Inline space="space.100" alignBlock="center">
                      <Lozenge appearance={CHECK[c.status].appearance}>{CHECK[c.status].label}</Lozenge>
                      <Strong>{c.label}</Strong>
                    </Inline>
                    <Text>{c.detail}</Text>
                    {c.clause && <Text><Em>Policy: {c.clause}</Em></Text>}
                  </Stack>
                </Box>
              ))}
              {ev.missing.length > 0 && <Text>Missing facts: {ev.missing.join(', ')}.</Text>}
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlock="space.150">
            <Stack space="space.150">
              <Inline space="space.200" shouldWrap>
                <Stack space="space.050"><Label labelFor="orderRef">Order reference</Label><Textfield id="orderRef" value={form.orderRef || ''} onChange={(e) => set('orderRef')(e.target.value)} /></Stack>
                <Stack space="space.050"><Label labelFor="deliveredOn">Delivered on</Label><DatePicker id="deliveredOn" value={form.deliveredOn || ''} onChange={set('deliveredOn')} /></Stack>
                <Stack space="space.050"><Label labelFor="customerName">Customer first name</Label><Textfield id="customerName" value={form.customerName || ''} onChange={(e) => set('customerName')(e.target.value)} /></Stack>
              </Inline>
              <Inline space="space.200" shouldWrap>
                <Stack space="space.050"><Label labelFor="category">Category</Label><Select inputId="category" options={categoryOptions} value={opt(categoryOptions, form.category)} onChange={(o) => set('category')(o?.value)} /></Stack>
                <Stack space="space.050"><Label labelFor="reason">Reason</Label><Select inputId="reason" options={reasonOptions} value={opt(reasonOptions, form.reason)} onChange={(o) => set('reason')(o?.value)} /></Stack>
                <Stack space="space.050"><Label labelFor="condition">Condition</Label><Select inputId="condition" options={conditionOptions} value={opt(conditionOptions, form.condition)} onChange={(o) => set('condition')(o?.value)} /></Stack>
              </Inline>
              <Inline space="space.200" shouldWrap>
                <Stack space="space.050"><Label labelFor="itemPrice">Item price ({view.policy.currency})</Label><Textfield id="itemPrice" type="number" value={form.itemPrice ?? ''} onChange={(e) => set('itemPrice')(e.target.value)} /></Stack>
                <Stack space="space.050"><Label labelFor="quantity">Quantity</Label><Textfield id="quantity" type="number" value={form.quantity ?? 1} onChange={(e) => set('quantity')(e.target.value)} /></Stack>
                <Stack space="space.050"><Label labelFor="lang">Reply language</Label><Select inputId="lang" options={languageOptions} value={opt(languageOptions, form.customerLanguage || 'en')} onChange={(o) => set('customerLanguage')(o?.value)} /></Stack>
              </Inline>
              <Text>Photo attached: {view.case.hasPhoto ? 'yes' : 'no'} (read from the ticket's attachments)</Text>
              <Inline><Button appearance="primary" onClick={save} isDisabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save and re-check'}</Button></Inline>
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlock="space.150">
            <Stack space="space.150">
              <ButtonGroup label="Reply language">
                {meta.languages.map((l) => (
                  <Button key={l.id} appearance={reply.language === l.id ? 'primary' : 'default'} onClick={() => switchLanguage(l.id)} isDisabled={!!busy}>{l.label}</Button>
                ))}
              </ButtonGroup>
              <TextArea value={reply.text} onChange={(e) => setReply({ ...reply, text: e.target.value })} minimumRows={8} resize="smart" />
              <Text>Nothing is sent to the customer. Recording a decision labels the ticket and saves this reply as an internal note for review.</Text>
              <Inline space="space.100" shouldWrap>
                {DECISIONS.map((d) => (
                  <Button key={d.id} appearance={d.verdict === ev.verdict ? 'primary' : 'default'} onClick={() => decide(d)} isDisabled={!!busy}>
                    {busy === d.id ? 'Saving…' : d.label}
                  </Button>
                ))}
              </Inline>
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlock="space.150">
            <Stack space="space.075">
              {view.history.length === 0 && <Text>No activity yet.</Text>}
              {[...view.history].reverse().map((h, i) => (
                <Text key={i}>{h.at.slice(0, 16).replace('T', ' ')} UTC: {h.event}{h.fields?.length ? ` (${h.fields.join(', ')})` : ''}{String(h.by).startsWith('rovo:') ? ' via Rovo agent' : ''}</Text>
              ))}
            </Stack>
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
