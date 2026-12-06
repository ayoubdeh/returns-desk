/**
 * Returns queue (project page, UI Kit).
 *
 * Lists the project's triaged return tickets, soonest return-window deadline
 * first, using the JQL-indexed "returnsDeskCase" issue property.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Badge, DynamicTable, Heading, Inline, Link, Lozenge, SectionMessage, Stack, Text, Toggle, Label, Strong } from '@forge/react';
import { invoke } from '@forge/bridge';

const VERDICT = {
  APPROVE: ['success', 'Eligible'],
  ESCALATE: ['new', 'Needs manager'],
  NEED_INFO: ['moved', 'Needs info'],
  REJECT: ['removed', 'Not eligible'],
};

const App = () => {
  const [rows, setRows] = useState(null);
  const [onlyUndecided, setOnlyUndecided] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setRows(null); setError('');
    invoke('listCases', { onlyUndecided }).then(setRows).catch((e) => { setError(e.message || String(e)); setRows([]); });
  }, [onlyUndecided]);

  const counts = (rows || []).reduce((acc, r) => ({ ...acc, [r.verdict]: (acc[r.verdict] || 0) + 1 }), {});
  const urgent = (rows || []).filter((r) => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= 2).length;

  const head = { cells: ['Ticket', 'Request', 'Verdict', 'Refund', 'Window', 'Decision'].map((c) => ({ key: c, content: c })) };
  const tableRows = (rows || []).map((r) => {
    const [appearance, label] = VERDICT[r.verdict] || ['default', r.verdict];
    return {
      key: r.key,
      cells: [
        { key: 'k', content: <Link href={`/browse/${r.key}`}>{r.key}</Link> },
        { key: 's', content: r.summary },
        { key: 'v', content: <Lozenge appearance={appearance}>{label}</Lozenge> },
        { key: 'r', content: r.refund !== null ? String(r.refund) : '-' },
        { key: 'w', content: r.daysLeft === null ? '-' : <Badge appearance={r.daysLeft < 0 ? 'removed' : r.daysLeft <= 2 ? 'important' : 'default'}>{r.daysLeft < 0 ? 'closed' : `${r.daysLeft} days left`}</Badge> },
        { key: 'd', content: r.decision && r.decision !== 'NONE' ? r.decision : 'Open' },
      ],
    };
  });

  return (
    <Stack space="space.200">
      <Heading as="h2">Returns queue</Heading>
      <Text>Return requests triaged by Returns Desk, soonest deadline first.</Text>
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Text><Strong>{(rows || []).length}</Strong> cases</Text>
        {Object.entries(VERDICT).map(([k, [appearance, label]]) => (
          <Lozenge key={k} appearance={appearance}>{`${label}: ${counts[k] || 0}`}</Lozenge>
        ))}
        {urgent > 0 && <Badge appearance="important">{`${urgent} closing within 2 days`}</Badge>}
      </Inline>
      <Inline space="space.100" alignBlock="center">
        <Toggle id="undecided" isChecked={onlyUndecided} onChange={() => setOnlyUndecided(!onlyUndecided)} />
        <Label labelFor="undecided">Only cases without a decision</Label>
      </Inline>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      <DynamicTable head={head} rows={tableRows} isLoading={rows === null} emptyView="No triaged return requests yet. Open a ticket and use the Returns Desk panel or the Rovo agent." />
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
