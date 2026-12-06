/**
 * Returns Desk policy editor (Jira admin page, UI Kit).
 *
 * Admins set the return windows, fees, escalation threshold and which product
 * categories can be returned once opened. The policy engine, the issue panel,
 * the Rovo agent and the MCP tools all read this single policy.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Checkbox, Heading, Inline, Label, SectionMessage, Spinner, Stack, Text, Textfield, Strong } from '@forge/react';
import { invoke } from '@forge/bridge';

const NUMBERS = [
  ['windowDays', 'Change-of-mind return window (days after delivery)'],
  ['sellerFaultWindowDays', 'Window for damaged / wrong / defective items (days)'],
  ['deliveryFee', 'Delivery fee (refunded only when the seller is at fault)'],
  ['returnShippingFee', 'Return shipping fee (deducted from change-of-mind refunds)'],
  ['escalateAbove', 'Refunds above this amount need a manager'],
];

const App = () => {
  const [policy, setPolicy] = useState(null);
  const [newCategory, setNewCategory] = useState('');
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { invoke('getPolicy').then(setPolicy); }, []);
  if (!policy) return <Spinner label="Loading policy" />;

  const set = (k, v) => setPolicy({ ...policy, [k]: v });
  const setCat = (i, patch) => set('categories', policy.categories.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const save = async () => {
    setSaving(true); setMsg(null);
    try {
      setPolicy(await invoke('savePolicy', { policy }));
      setMsg({ appearance: 'success', text: 'Policy saved. New checks use it immediately.' });
    } catch (e) {
      setMsg({ appearance: 'error', text: e.message || String(e) });
    } finally { setSaving(false); }
  };

  return (
    <Stack space="space.250">
      <Heading as="h2">Returns Desk policy</Heading>
      <Text>One policy for the issue panel, the Rovo agent and the MCP tools. Every decision quotes these rules.</Text>
      <Inline space="space.200" shouldWrap>
        <Stack space="space.050"><Label labelFor="store">Store name</Label><Textfield id="store" value={policy.storeName} onChange={(e) => set('storeName', e.target.value)} /></Stack>
        <Stack space="space.050"><Label labelFor="cur">Currency</Label><Textfield id="cur" value={policy.currency} onChange={(e) => set('currency', e.target.value.toUpperCase().slice(0, 3))} /></Stack>
      </Inline>
      <Stack space="space.100">
        {NUMBERS.map(([k, label]) => (
          <Stack key={k} space="space.050"><Label labelFor={k}>{label}</Label><Textfield id={k} type="number" value={policy[k]} onChange={(e) => set(k, e.target.value)} /></Stack>
        ))}
      </Stack>
      <Stack space="space.100">
        <Strong>Product categories</Strong>
        <Text>Untick "returnable once opened" for hygiene categories. Faulty items are always accepted.</Text>
        {policy.categories.map((c, i) => (
          <Inline key={i} space="space.150" alignBlock="center">
            <Textfield value={c.name} onChange={(e) => setCat(i, { name: e.target.value })} />
            <Checkbox label="Returnable once opened" isChecked={c.returnableIfOpened} onChange={() => setCat(i, { returnableIfOpened: !c.returnableIfOpened })} />
            <Button appearance="subtle" onClick={() => set('categories', policy.categories.filter((_, j) => j !== i))}>Remove</Button>
          </Inline>
        ))}
        <Inline space="space.100">
          <Textfield placeholder="New category" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} />
          <Button onClick={() => { if (newCategory.trim()) { set('categories', [...policy.categories, { name: newCategory.trim(), returnableIfOpened: false }]); setNewCategory(''); } }}>Add</Button>
        </Inline>
      </Stack>
      {msg && <SectionMessage appearance={msg.appearance}><Text>{msg.text}</Text></SectionMessage>}
      <Inline><Button appearance="primary" onClick={save} isDisabled={saving}>{saving ? 'Saving…' : 'Save policy'}</Button></Inline>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
