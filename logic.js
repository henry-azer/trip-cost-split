// Pure logic: money, splits, balances, settlement, share message, file format.
// No DOM access here so it can be unit-tested with `node --test`.

export const VERSION = 1;
export const MODES = ['equal', 'amounts', 'shares'];

export function uid() {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function emptyTrip() {
  return { trip: { name: '', currency: 'EGP' }, people: [], expenses: [] };
}

/* ---------- money (integer cents everywhere) ---------- */

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';

/** "1,250.5" / "1250,50" / "١٢٥٠٫٥" -> 125050. Returns null when not a number. */
export function parseMoney(input) {
  let s = String(input ?? '').trim();
  if (!s) return null;
  s = s
    .replace(/[٠-٩]/g, (d) => ARABIC_INDIC.indexOf(d))
    .replace(/[۰-۹]/g, (d) => PERSIAN.indexOf(d))
    .replace(/٫/g, '.')
    .replace(/[٬\s]/g, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (s.includes(',')) s = /,\d{1,2}$/.test(s) ? s.replace(',', '.').replace(/,/g, '') : s.replace(/,/g, '');
  if (!/^\d*\.?\d*$/.test(s) || s === '.') return null;
  const [i, f = ''] = s.split('.');
  let cents = Number(i || 0) * 100 + Number((f + '00').slice(0, 2));
  if (f.length > 2 && f[2] >= '5') cents += 1;
  return cents;
}

export function centsToInput(c) {
  if (c % 100 === 0) return String(c / 100);
  return (c / 100).toFixed(2).replace(/0$/, '');
}

/** Split `total` cents by weights; the leftover cents go to the largest fractions. */
export function distribute(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length || sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k].i] += 1;
  return out;
}

/* ---------- one payment -> who owes what ---------- */
// expense.split = { mode, parts: [{ id, value }] }
//   equal   value ignored
//   shares  value = weight (number > 0)
//   amounts value = fixed cents, or null = "share what is left equally"

/** Returns { shares: {personId: cents}, error?: {type, cents?} } */
export function expenseShares(e) {
  const { mode, parts } = e.split;
  const total = e.amount;
  const shares = {};
  if (!parts.length) return { shares, error: { type: 'nobody' } };

  if (mode === 'equal') {
    const d = distribute(total, parts.map(() => 1));
    parts.forEach((p, i) => (shares[p.id] = d[i]));
    return { shares };
  }

  if (mode === 'shares') {
    const w = parts.map((p) => (Number(p.value) > 0 ? Number(p.value) : 0));
    if (w.every((x) => x === 0)) return { shares, error: { type: 'noshares' } };
    const d = distribute(total, w);
    parts.forEach((p, i) => (shares[p.id] = d[i]));
    return { shares };
  }

  // amounts: fixed values first, the rest split what is left equally
  const fixed = parts.filter((p) => p.value != null);
  const blanks = parts.filter((p) => p.value == null);
  const fixedSum = fixed.reduce((a, p) => a + p.value, 0);
  const rest = total - fixedSum;
  fixed.forEach((p) => (shares[p.id] = p.value));
  if (rest < 0) {
    blanks.forEach((p) => (shares[p.id] = 0));
    return { shares, error: { type: 'over', cents: -rest }, fixedSum, rest, blanks: blanks.length };
  }
  if (!blanks.length) {
    return rest === 0
      ? { shares, fixedSum, rest, blanks: 0 }
      : { shares, error: { type: 'under', cents: rest }, fixedSum, rest, blanks: 0 };
  }
  const d = distribute(rest, blanks.map(() => 1));
  blanks.forEach((p, i) => (shares[p.id] = d[i]));
  return { shares, fixedSum, rest, blanks: blanks.length };
}

/* ---------- who paid ---------- */
// expense.payers = [{ id, value }]  value = cents that person paid, or null = share what is left equally.
// Old files had a single payerId; payersOf() reads both.
export function payersOf(e) {
  return Array.isArray(e.payers) && e.payers.length ? e.payers : [{ id: e.payerId, value: null }];
}

/** Returns { amounts: {personId: cents}, error? } using the same rules as custom amounts. */
export function payerAmounts(e) {
  const r = expenseShares({ amount: e.amount, split: { mode: 'amounts', parts: payersOf(e) } });
  return { amounts: r.shares, error: r.error, fixedSum: r.fixedSum, rest: r.rest, blanks: r.blanks };
}

/* ---------- whole trip ---------- */

/** net > 0: the group owes this person. net < 0: this person owes the group. */
export function balances(state) {
  const rows = new Map(state.people.map((p) => [p.id, { id: p.id, paid: 0, owed: 0, net: 0 }]));
  for (const e of state.expenses) {
    const { shares, error } = expenseShares(e);
    if (error) continue;
    const pa = payerAmounts(e);
    if (!pa.error) for (const [id, c] of Object.entries(pa.amounts)) if (rows.has(id)) rows.get(id).paid += c;
    for (const [id, c] of Object.entries(shares)) if (rows.has(id)) rows.get(id).owed += c;
  }
  for (const r of rows.values()) r.net = r.paid - r.owed;
  return [...rows.values()];
}

/** Greedy: largest debtor pays largest creditor. At most n-1 transfers. */
export function settle(rows) {
  const cred = rows.filter((r) => r.net > 0).map((r) => ({ id: r.id, c: r.net })).sort((a, b) => b.c - a.c);
  const debt = rows.filter((r) => r.net < 0).map((r) => ({ id: r.id, c: -r.net })).sort((a, b) => b.c - a.c);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < debt.length && j < cred.length) {
    const amount = Math.min(debt[i].c, cred[j].c);
    if (amount > 0) out.push({ from: debt[i].id, to: cred[j].id, amount });
    debt[i].c -= amount;
    cred[j].c -= amount;
    if (debt[i].c === 0) i++;
    if (cred[j].c === 0) j++;
  }
  return out;
}

export function totalSpent(state) {
  return state.expenses.reduce((a, e) => a + e.amount, 0);
}

/* ---------- WhatsApp text ---------- */

export function buildMessage(state, fmt, opts = {}) {
  const { payments = true, fmtDay = (d) => d } = opts;
  const name = (id) => state.people.find((p) => p.id === id)?.name ?? '?';
  const rows = balances(state);
  const transfers = settle(rows);
  const n = state.expenses.length;
  const bar = '━━━━━━━━━━━━━━';
  const out = [];

  out.push(`🧳 *${state.trip.name || 'Our trip'}*`);
  out.push(`_${n} payment${n === 1 ? '' : 's'} · ${state.people.length} people_`);
  out.push('');
  out.push(`💰 *Total spent:* ${fmt(totalSpent(state))}`);

  out.push('');
  out.push(bar);
  out.push('✅ *SETTLE UP*');
  out.push('');
  if (!transfers.length) out.push('All square, nobody owes anything 🎉');
  transfers.forEach((t, k) => {
    out.push(`${k + 1}. *${name(t.from)}* ➜ *${name(t.to)}*`);
    out.push(`    ${fmt(t.amount)}`);
  });

  out.push('');
  out.push(bar);
  out.push('⚖️ *BALANCES*');
  out.push('');
  for (const r of [...rows].sort((a, b) => b.net - a.net)) {
    const line = r.net > 0 ? `🟢 *${name(r.id)}* gets back ${fmt(r.net)}` : r.net < 0 ? `🔴 *${name(r.id)}* owes ${fmt(-r.net)}` : `⚪ *${name(r.id)}* is settled`;
    out.push(line);
    out.push(`    _Paid ${fmt(r.paid)} · share ${fmt(r.owed)}_`);
  }

  if (payments && n) {
    out.push('');
    out.push(bar);
    out.push('🧾 *PAYMENTS*');
    const dated = [...state.expenses].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    let last;
    for (const e of dated) {
      if (e.date !== last) {
        out.push('');
        out.push(`📅 *${e.date ? fmtDay(e.date) : 'No date'}*`);
        last = e.date;
      }
      out.push(...paymentLines(e, name, fmt));
    }
  }

  out.push('');
  out.push('_Made with Trip Split_');
  return out.join('\n');
}

/** Lines for one payment (date is shown by the group header). */
export function paymentLines(e, name, fmt) {
  const paid = payerAmounts(e);
  const payers = payersOf(e);
  const paidBy = payers.length === 1 ? name(payers[0].id) : payers.map((p) => `${name(p.id)} ${fmt(paid.amounts[p.id] ?? 0)}`).join(' + ');
  const { shares } = expenseShares(e);
  const parts = e.split.parts;
  const forWho = e.split.mode === 'equal'
    ? `Equally: ${parts.map((p) => name(p.id)).join(', ')}`
    : `${e.split.mode === 'shares' ? 'By shares' : 'Custom'}: ${parts.map((p) => `${name(p.id)} ${fmt(shares[p.id] ?? 0)}`).join(', ')}`;
  return [`▫️ *${e.title}* · ${fmt(e.amount)}`, `    💳 ${paidBy}`, `    👥 ${forWho}`];
}

/* ---------- file format ---------- */

export function serialize(state) {
  return JSON.stringify({ app: 'trip-split', version: VERSION, ...state }, null, 2);
}

/** Parses + validates; throws Error with a human message. */
export function parseFile(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.people) || !Array.isArray(raw.expenses))
    throw new Error('This does not look like a Trip Split file.');
  if (typeof raw.version === 'number' && raw.version > VERSION)
    throw new Error('This file was made by a newer version of Trip Split.');

  const str = (v, d = '') => (typeof v === 'string' ? v : d);
  const people = raw.people.map((p, i) => ({ id: str(p?.id) || uid(), name: str(p?.name).trim() || `Person ${i + 1}`, c: Number.isInteger(p?.c) ? p.c : i }));
  const ids = new Set(people.map((p) => p.id));
  const expenses = raw.expenses.map((e, i) => {
    const amount = Number.isInteger(e?.amount) && e.amount >= 0 ? e.amount : null;
    const mode = MODES.includes(e?.split?.mode) ? e.split.mode : null;
    const parts = Array.isArray(e?.split?.parts) ? e.split.parts.filter((p) => ids.has(p?.id)) : [];
    const rawPayers = Array.isArray(e?.payers) ? e.payers : e?.payerId ? [{ id: e.payerId, value: null }] : [];
    const payers = rawPayers.filter((p) => ids.has(p?.id)).map((p) => ({ id: p.id, value: p.value == null ? null : Number(p.value) }));
    if (amount === null || !mode || !payers.length) throw new Error(`Payment ${i + 1} is damaged.`);
    return {
      id: str(e.id) || uid(),
      title: str(e.title).trim() || 'Payment',
      amount,
      payers,
      date: /^\d{4}-\d{2}-\d{2}$/.test(str(e.date)) ? e.date : '',
      split: { mode, parts: parts.map((p) => ({ id: p.id, value: p.value == null ? null : Number(p.value) })) },
    };
  });
  return {
    trip: { name: str(raw.trip?.name), currency: /^[A-Z]{3}$/.test(str(raw.trip?.currency)) ? raw.trip.currency : 'EGP' },
    people,
    expenses,
  };
}
