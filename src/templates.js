/**
 * Returns Desk: customer reply templates in English, French and Arabic.
 *
 * These are deterministic drafts filled from the policy evaluation, so an agent
 * always has a correct, policy-consistent starting point even without Rovo.
 * The Rovo agent can personalise them further. Nothing is ever sent to the
 * customer automatically: drafts are saved as internal notes for a human.
 */

export const LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
  { id: 'ar', label: 'العربية' },
];

/**
 * Build a reply draft.
 * @param {object} evaluation result of evaluateReturn()
 * @param {object} rc         the return case
 * @param {object} policy     the policy
 * @param {string} lang       'en' | 'fr' | 'ar'
 */
export function draftReply(evaluation, rc, policy, lang = 'en') {
  const t = TEXT[lang] || TEXT.en;
  const name = (rc.customerName || '').trim();
  const order = rc.orderRef || '';
  const amount = evaluation.refund ? `${evaluation.refund.total} ${policy.currency}` : '';
  const store = policy.storeName || '';
  const body = t[evaluation.verdict]({ order, amount, evaluation, policy, rc });
  return [t.greet(name), '', body, '', t.sign(store)].join('\n');
}

/** Arabic counted noun: 1 يوم, 2 يومان, 3-10 أيام, 11+ يومًا. */
const arDays = (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يومًا`);

const asks = (evaluation, map) => {
  const items = evaluation.missing.map((m) => map[m] || m);
  if (evaluation.checks.some((c) => c.id === 'evidence' && c.status === 'missing')) items.push(map.photo);
  return items;
};

const TEXT = {
  en: {
    greet: (n) => (n ? `Hello ${n},` : 'Hello,'),
    sign: (s) => `Best regards,\n${s ? `${s} customer care` : 'Customer care'}`,
    APPROVE: ({ order, amount, evaluation }) =>
      `Thank you for contacting us about order ${order}. Your return has been approved.` +
      `\nWe will refund ${amount} once we receive the item.` +
      (evaluation.sellerFault ? ' We are sorry for the trouble; the delivery fee is included in your refund.' : '') +
      '\nWe will send you the return instructions in a separate message.',
    ESCALATE: ({ order }) =>
      `Thank you for contacting us about order ${order}. Your request is eligible and is now with our team lead for final approval.` +
      '\nWe will get back to you within 24 hours.',
    REJECT: ({ order, evaluation, policy }) => {
      const failed = evaluation.checks.find((c) => c.status === 'fail');
      const why = failed && failed.id === 'window'
        ? `our return window is ${evaluation.sellerFault ? policy.sellerFaultWindowDays : policy.windowDays} days after delivery, and it ended on ${evaluation.windowEndsOn}`
        : 'for hygiene reasons we cannot accept opened beauty or health products unless they are faulty';
      return `Thank you for contacting us about order ${order}. Unfortunately we cannot accept this return because ${why}.` +
        '\nIf the item is damaged or not working, reply with a photo and we will look at it again.';
    },
    NEED_INFO: ({ order, evaluation }) => {
      const list = asks(evaluation, {
        'order reference': 'your order number',
        'delivery date': 'the date you received the order',
        'product category': 'the product name',
        'return reason': 'the reason for the return',
        'item condition': 'whether the product has been opened',
        'item price': 'the price you paid',
        photo: 'a photo of the product and its packaging',
      });
      return `Thank you for contacting us${order ? ` about order ${order}` : ''}. To process your return, please send us:\n` +
        list.map((x) => `- ${x}`).join('\n');
    },
  },
  fr: {
    greet: (n) => (n ? `Bonjour ${n},` : 'Bonjour,'),
    sign: (s) => `Cordialement,\nLe service client${s ? ` ${s}` : ''}`,
    APPROVE: ({ order, amount, evaluation }) =>
      `Merci de nous avoir contactés au sujet de la commande ${order}. Votre retour est accepté.` +
      `\nNous vous rembourserons ${amount} dès réception de l'article.` +
      (evaluation.sellerFault ? ' Toutes nos excuses pour ce désagrément ; les frais de livraison sont inclus dans le remboursement.' : '') +
      '\nVous recevrez les instructions de retour dans un message séparé.',
    ESCALATE: ({ order }) =>
      `Merci de nous avoir contactés au sujet de la commande ${order}. Votre demande est recevable et elle est en cours de validation par notre responsable.` +
      '\nNous reviendrons vers vous sous 24 heures.',
    REJECT: ({ order, evaluation, policy }) => {
      const failed = evaluation.checks.find((c) => c.status === 'fail');
      const why = failed && failed.id === 'window'
        ? `le délai de retour est de ${evaluation.sellerFault ? policy.sellerFaultWindowDays : policy.windowDays} jours après la livraison et il a expiré le ${evaluation.windowEndsOn}`
        : "pour des raisons d'hygiène, nous ne pouvons pas reprendre les produits de beauté ou de santé ouverts, sauf s'ils sont défectueux";
      return `Merci de nous avoir contactés au sujet de la commande ${order}. Malheureusement, nous ne pouvons pas accepter ce retour car ${why}.` +
        "\nSi l'article est abîmé ou ne fonctionne pas, répondez avec une photo et nous réexaminerons votre demande.";
    },
    NEED_INFO: ({ order, evaluation }) => {
      const list = asks(evaluation, {
        'order reference': 'votre numéro de commande',
        'delivery date': 'la date de réception de la commande',
        'product category': 'le nom du produit',
        'return reason': 'le motif du retour',
        'item condition': 'si le produit a été ouvert',
        'item price': 'le prix payé',
        photo: 'une photo du produit et de son emballage',
      });
      return `Merci de nous avoir contactés${order ? ` au sujet de la commande ${order}` : ''}. Pour traiter votre retour, merci de nous envoyer :\n` +
        list.map((x) => `- ${x}`).join('\n');
    },
  },
  ar: {
    greet: (n) => (n ? `مرحبًا ${n}،` : 'مرحبًا،'),
    sign: (s) => `مع أطيب التحيات،\nخدمة العملاء${s ? ` - ${s}` : ''}`,
    APPROVE: ({ order, amount, evaluation }) =>
      `شكرًا لتواصلك معنا بخصوص الطلب ${order}. تمت الموافقة على طلب الإرجاع.` +
      `\nسنرد لك مبلغ ${amount} فور استلامنا للمنتج.` +
      (evaluation.sellerFault ? ' نعتذر عن هذا الإزعاج، ورسوم التوصيل مشمولة في المبلغ المسترد.' : '') +
      '\nسنرسل لك تعليمات الإرجاع في رسالة منفصلة.',
    ESCALATE: ({ order }) =>
      `شكرًا لتواصلك معنا بخصوص الطلب ${order}. طلبك مقبول مبدئيًا وهو الآن لدى مسؤول الفريق للموافقة النهائية.` +
      '\nسنعود إليك خلال 24 ساعة.',
    REJECT: ({ order, evaluation, policy }) => {
      const failed = evaluation.checks.find((c) => c.status === 'fail');
      const why = failed && failed.id === 'window'
        ? `فمدة الإرجاع هي ${arDays(evaluation.sellerFault ? policy.sellerFaultWindowDays : policy.windowDays)} بعد التوصيل، وقد انتهت بتاريخ ${evaluation.windowEndsOn}`
        : 'فلأسباب صحية لا نقبل إرجاع منتجات التجميل أو الصحة بعد فتحها، إلا إذا كانت معيبة';
      return `شكرًا لتواصلك معنا بخصوص الطلب ${order}. للأسف لا يمكننا قبول هذا الإرجاع، ${why}.` +
        '\nإذا كان المنتج تالفًا أو لا يعمل، أرسل لنا صورة وسنعيد دراسة طلبك.';
    },
    NEED_INFO: ({ order, evaluation }) => {
      const list = asks(evaluation, {
        'order reference': 'رقم الطلب',
        'delivery date': 'تاريخ استلام الطلب',
        'product category': 'اسم المنتج',
        'return reason': 'سبب الإرجاع',
        'item condition': 'هل تم فتح المنتج',
        'item price': 'السعر المدفوع',
        photo: 'صورة للمنتج وتغليفه',
      });
      return `شكرًا لتواصلك معنا${order ? ` بخصوص الطلب ${order}` : ''}. لمعالجة طلب الإرجاع، يرجى إرسال:\n` +
        list.map((x) => `- ${x}`).join('\n');
    },
  },
};
