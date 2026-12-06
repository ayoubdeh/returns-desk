/**
 * Returns Desk: the return-policy engine.
 *
 * This module is pure JavaScript with no Forge imports, so the same rules run in
 * the issue panel resolver, the Rovo agent actions and the MCP tools, and can be
 * unit-tested with `node --test`.
 *
 * Every decision is explained: each rule produces a "check" with a status and
 * the policy clause it comes from. The language model never decides whether a
 * return is eligible. It only extracts facts and writes the customer reply.
 */

/** Reasons where the problem is the seller's fault (damaged, wrong, defective...). */
export const REASONS = [
  { id: 'changed_mind', label: 'Changed mind / no longer needed', sellerFault: false },
  { id: 'wrong_size', label: 'Wrong size or shade ordered', sellerFault: false },
  { id: 'damaged', label: 'Arrived damaged', sellerFault: true },
  { id: 'defective', label: 'Defective / not working', sellerFault: true },
  { id: 'wrong_item', label: 'Wrong item received', sellerFault: true },
  { id: 'not_as_described', label: 'Not as described', sellerFault: true },
  { id: 'expired', label: 'Expired or near expiry date', sellerFault: true },
];

/** Condition of the item as reported by the customer. */
export const CONDITIONS = [
  { id: 'sealed', label: 'Unopened, seal intact' },
  { id: 'opened', label: 'Opened or used' },
  { id: 'unknown', label: 'Not stated yet' },
];

/**
 * The default policy shipped with the app. Admins edit it on the
 * "Returns Desk policy" admin page; it is stored in Forge storage.
 * Values are deliberately typical of a beauty & health marketplace,
 * where hygiene rules matter (opened cosmetics cannot be resold).
 */
export const DEFAULT_POLICY = {
  version: 1,
  storeName: '',
  currency: 'MAD',
  windowDays: 7, // days after delivery for change-of-mind returns
  sellerFaultWindowDays: 14, // longer window when the seller is at fault
  deliveryFee: 35, // refunded only when the seller is at fault
  returnShippingFee: 35, // deducted from change-of-mind refunds
  escalateAbove: 1500, // refunds above this amount need a manager
  requirePhotoFor: ['damaged', 'defective', 'wrong_item', 'not_as_described', 'expired'],
  categories: [
    { name: 'Skincare', returnableIfOpened: false },
    { name: 'Makeup', returnableIfOpened: false },
    { name: 'Fragrance', returnableIfOpened: false },
    { name: 'Hair care', returnableIfOpened: false },
    { name: 'Health & supplements', returnableIfOpened: false },
    { name: 'Beauty devices', returnableIfOpened: true },
    { name: 'Accessories', returnableIfOpened: true },
  ],
};

/** Clause texts, so every check can quote the policy it is based on. */
export function clauses(policy) {
  const p = policy;
  return {
    window: `Change-of-mind returns are accepted within ${p.windowDays} days of delivery.`,
    sellerWindow: `Damaged, defective, wrong or expired items can be reported within ${p.sellerFaultWindowDays} days of delivery.`,
    hygiene: 'For hygiene reasons, opened items in sealed-only categories cannot be returned unless they are faulty.',
    evidence: 'Damage, defect, wrong-item and expiry claims need at least one photo.',
    refund: `Change-of-mind refunds exclude the ${p.deliveryFee} ${p.currency} delivery fee and a ${p.returnShippingFee} ${p.currency} return shipping fee is deducted. Seller-fault refunds include the delivery fee.`,
    escalation: `Refunds above ${p.escalateAbove} ${p.currency} need a manager's approval.`,
  };
}

/** Merge a stored (possibly older or partial) policy with the defaults. */
export function normalizePolicy(stored) {
  const p = { ...DEFAULT_POLICY, ...(stored || {}) };
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  p.windowDays = num(p.windowDays, DEFAULT_POLICY.windowDays);
  p.sellerFaultWindowDays = num(p.sellerFaultWindowDays, DEFAULT_POLICY.sellerFaultWindowDays);
  p.deliveryFee = num(p.deliveryFee, DEFAULT_POLICY.deliveryFee);
  p.returnShippingFee = num(p.returnShippingFee, DEFAULT_POLICY.returnShippingFee);
  p.escalateAbove = num(p.escalateAbove, DEFAULT_POLICY.escalateAbove);
  if (!Array.isArray(p.categories) || p.categories.length === 0) p.categories = DEFAULT_POLICY.categories;
  if (!Array.isArray(p.requirePhotoFor)) p.requirePhotoFor = DEFAULT_POLICY.requirePhotoFor;
  return p;
}

const DAY = 24 * 60 * 60 * 1000;

/** Parse 'YYYY-MM-DD' (or any ISO date) to a UTC midnight timestamp, or null. */
export function parseDay(value) {
  if (!value) return null;
  const m = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(t) ? null : t;
}

export function formatDay(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}

/** Find a category by name, case-insensitively and tolerant of '&'/'and'. */
export function findCategory(policy, name) {
  if (!name) return null;
  const key = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
  const k = key(name);
  return policy.categories.find((c) => key(c.name) === k) || null;
}

/** The fields a case needs before a decision can be made. */
export const REQUIRED_FIELDS = [
  ['orderRef', 'order reference'],
  ['deliveredOn', 'delivery date'],
  ['category', 'product category'],
  ['reason', 'return reason'],
  ['condition', 'item condition'],
  ['itemPrice', 'item price'],
];

/**
 * Evaluate a return case against the policy.
 *
 * @param {object} rc        the return case (orderRef, deliveredOn, category, reason,
 *                           condition, itemPrice, quantity, hasPhoto, requestedOn)
 * @param {object} policy    normalized policy
 * @param {string} todayIso  today's date (YYYY-MM-DD), injected for testability
 * @returns {{verdict:string, headline:string, checks:object[], missing:string[],
 *            refund:object|null, windowEndsOn:string|null, daysLeft:number|null}}
 */
export function evaluateReturn(rc, policy, todayIso) {
  const c = clauses(policy);
  let checks = [];
  const missing = [];
  const caseData = rc || {};

  const reason = REASONS.find((r) => r.id === caseData.reason) || null;
  const sellerFault = reason ? reason.sellerFault : false;

  for (const [field, label] of REQUIRED_FIELDS) {
    // Faulty items are accepted opened or not, so their condition is not needed.
    if (field === 'condition' && sellerFault) continue;
    const v = caseData[field];
    if (v === undefined || v === null || v === '' || (field === 'condition' && v === 'unknown')) missing.push(label);
  }
  const category = findCategory(policy, caseData.category);
  const delivered = parseDay(caseData.deliveredOn);
  // The request date is when the customer asked (ticket creation); fall back to today.
  const requested = parseDay(caseData.requestedOn) ?? parseDay(todayIso);
  const today = parseDay(todayIso);

  if (caseData.reason && !reason) missing.push('a known return reason');
  if (caseData.category && !category) {
    checks.push({ id: 'category', label: 'Category', status: 'warn', detail: `"${caseData.category}" is not in the policy's category list.`, clause: null });
  }

  // 1. Return window.
  let windowEndsOn = null;
  let daysLeft = null;
  let windowOk = null;
  if (delivered !== null) {
    const days = sellerFault ? policy.sellerFaultWindowDays : policy.windowDays;
    const end = delivered + days * DAY;
    windowEndsOn = formatDay(end);
    daysLeft = Math.round((end - today) / DAY);
    windowOk = requested <= end;
    if (requested < delivered) {
      checks.push({ id: 'window', label: 'Return window', status: 'warn', detail: `Request date is before the delivery date (${formatDay(delivered)}). Check the dates.`, clause: null });
    } else {
      const age = Math.round((requested - delivered) / DAY);
      checks.push({
        id: 'window',
        label: 'Return window',
        status: windowOk ? 'pass' : 'fail',
        detail: windowOk
          ? `Requested ${age} day(s) after delivery, within the ${days}-day window (ends ${windowEndsOn}).`
          : `Requested ${age} day(s) after delivery; the ${days}-day window ended on ${windowEndsOn}.`,
        clause: sellerFault ? c.sellerWindow : c.window,
      });
    }
  }

  // 2. Hygiene rule for opened items.
  let hygieneOk = null;
  if (category && caseData.condition && caseData.condition !== 'unknown') {
    const opened = caseData.condition === 'opened';
    hygieneOk = !opened || category.returnableIfOpened || sellerFault;
    checks.push({
      id: 'hygiene',
      label: 'Item condition',
      status: hygieneOk ? 'pass' : 'fail',
      detail: !opened
        ? 'Item is unopened.'
        : category.returnableIfOpened
          ? `Opened, but ${category.name} can be returned opened.`
          : sellerFault
            ? `Opened ${category.name} item, accepted because the item is reported as faulty.`
            : `Opened ${category.name} items cannot be returned for change of mind.`,
      clause: c.hygiene,
    });
  }

  // 3. Evidence for seller-fault claims.
  let evidenceOk = null;
  if (reason && policy.requirePhotoFor.includes(reason.id)) {
    evidenceOk = Boolean(caseData.hasPhoto);
    checks.push({
      id: 'evidence',
      label: 'Photo evidence',
      status: evidenceOk ? 'pass' : 'missing',
      detail: evidenceOk ? 'A photo is attached to the ticket.' : 'No photo attached yet: ask the customer for one.',
      clause: c.evidence,
    });
  }

  // 4. Refund calculation.
  let refund = null;
  const price = Number(caseData.itemPrice);
  const qty = Number(caseData.quantity) > 0 ? Number(caseData.quantity) : 1;
  if (Number.isFinite(price) && price >= 0) {
    const items = round2(price * qty);
    const delivery = sellerFault ? policy.deliveryFee : 0;
    const deduction = sellerFault ? 0 : policy.returnShippingFee;
    const total = Math.max(0, round2(items + delivery - deduction));
    refund = { items, delivery, deduction, total, currency: policy.currency };
    checks.push({
      id: 'refund',
      label: 'Refund amount',
      status: 'pass',
      detail: `${items} (items)${delivery ? ` + ${delivery} (delivery fee)` : ''}${deduction ? ` - ${deduction} (return shipping)` : ''} = ${total} ${policy.currency}`,
      clause: c.refund,
    });
  }

  // 5. Escalation for high-value refunds.
  const needsManager = refund ? refund.total > policy.escalateAbove : false;
  if (refund) {
    checks.push({
      id: 'escalation',
      label: 'Approval level',
      status: needsManager ? 'warn' : 'pass',
      detail: needsManager ? `Refund of ${refund.total} ${policy.currency} needs a manager's approval.` : 'Agent can approve.',
      clause: c.escalation,
    });
  }

  // Verdict: a hard rule failure rejects; missing facts ask for info; then escalation.
  let verdict;
  let headline;
  if (windowOk === false || hygieneOk === false) {
    verdict = 'REJECT';
    headline = windowOk === false ? 'Not eligible: outside the return window' : 'Not eligible: opened hygiene item';
  } else if (missing.length > 0 || evidenceOk === false) {
    verdict = 'NEED_INFO';
    const asks = [...missing];
    if (evidenceOk === false) asks.push('a photo of the item');
    headline = `Need more information: ${asks.join(', ')}`;
  } else if (needsManager) {
    verdict = 'ESCALATE';
    headline = 'Eligible, but needs a manager to approve the refund';
  } else {
    verdict = 'APPROVE';
    headline = `Eligible for a refund of ${refund.total} ${policy.currency}`;
  }

  // A rejected return has no refund: drop the refund and approval checks so nobody quotes an amount.
  if (verdict === 'REJECT') {
    refund = null;
    checks = checks.filter((ch) => ch.id !== 'refund' && ch.id !== 'escalation');
  }

  return { verdict, headline, checks, missing, refund, windowEndsOn, daysLeft, sellerFault, evaluatedOn: todayIso };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}
