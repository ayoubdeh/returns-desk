// Unit tests for the policy engine and reply templates. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReturn, normalizePolicy, DEFAULT_POLICY, findCategory } from '../src/policy.js';
import { draftReply } from '../src/templates.js';

const policy = normalizePolicy(DEFAULT_POLICY);
const base = {
  orderRef: 'WK-1042', deliveredOn: '2026-12-01', requestedOn: '2026-12-04', category: 'Skincare',
  reason: 'changed_mind', condition: 'sealed', itemPrice: 240, quantity: 1, hasPhoto: false,
};

test('sealed change-of-mind return inside the window is approved, minus return shipping', () => {
  const r = evaluateReturn(base, policy, '2026-12-04');
  assert.equal(r.verdict, 'APPROVE');
  assert.equal(r.refund.total, 240 - 35);
  assert.equal(r.windowEndsOn, '2026-12-08');
  assert.equal(r.daysLeft, 4);
});

test('change-of-mind after the window is rejected', () => {
  const r = evaluateReturn({ ...base, requestedOn: '2026-12-10' }, policy, '2026-12-10');
  assert.equal(r.verdict, 'REJECT');
  assert.match(r.headline, /window/);
});

test('opened skincare for change of mind is rejected on hygiene grounds', () => {
  const r = evaluateReturn({ ...base, condition: 'opened' }, policy, '2026-12-04');
  assert.equal(r.verdict, 'REJECT');
  assert.equal(r.checks.find((c) => c.id === 'hygiene').status, 'fail');
});

test('opened but damaged item is accepted, needs a photo first, then refunds delivery fee', () => {
  const noPhoto = evaluateReturn({ ...base, condition: 'opened', reason: 'damaged' }, policy, '2026-12-04');
  assert.equal(noPhoto.verdict, 'NEED_INFO');
  const withPhoto = evaluateReturn({ ...base, condition: 'opened', reason: 'damaged', hasPhoto: true }, policy, '2026-12-04');
  assert.equal(withPhoto.verdict, 'APPROVE');
  assert.equal(withPhoto.refund.total, 240 + 35);
});

test('seller-fault claims get the longer window', () => {
  const r = evaluateReturn({ ...base, reason: 'wrong_item', hasPhoto: true, requestedOn: '2026-12-12' }, policy, '2026-12-12');
  assert.equal(r.verdict, 'APPROVE');
  assert.equal(r.windowEndsOn, '2026-12-15');
});

test('missing facts produce NEED_INFO with the list of what to ask', () => {
  const r = evaluateReturn({ orderRef: 'WK-1', reason: 'changed_mind' }, policy, '2026-12-04');
  assert.equal(r.verdict, 'NEED_INFO');
  assert.deepEqual(r.missing, ['delivery date', 'product category', 'item condition', 'item price']);
});

test('high-value refunds are escalated', () => {
  const r = evaluateReturn({ ...base, itemPrice: 900, quantity: 2 }, policy, '2026-12-04');
  assert.equal(r.verdict, 'ESCALATE');
});

test('categories match loosely', () => {
  assert.equal(findCategory(policy, 'health and supplements').name, 'Health & supplements');
  assert.equal(findCategory(policy, 'unknown'), null);
});

test('reply drafts exist in all three languages for every verdict', () => {
  const cases = [base, { ...base, condition: 'opened' }, { orderRef: 'WK-1' }, { ...base, itemPrice: 2000 }];
  for (const rc of cases) {
    const ev = evaluateReturn(rc, policy, '2026-12-04');
    for (const lang of ['en', 'fr', 'ar']) {
      const text = draftReply(ev, { ...rc, customerName: 'Salma' }, policy, lang);
      assert.ok(text.length > 40, `${ev.verdict}/${lang}`);
      assert.ok(!text.includes('undefined'), `${ev.verdict}/${lang}: ${text}`);
    }
  }
});

test('rejected returns carry no refund amount', () => {
  const r = evaluateReturn({ ...base, condition: 'opened' }, policy, '2026-12-04');
  assert.equal(r.refund, null);
  assert.ok(!r.checks.some((c) => c.id === 'refund'));
});

test('condition is not required for seller-fault claims', () => {
  const r = evaluateReturn({ ...base, condition: undefined, reason: 'wrong_item', hasPhoto: true }, policy, '2026-12-04');
  assert.equal(r.verdict, 'APPROVE');
});
