import * as L from './logic.js';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (id) => `<svg class="ico" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const KEY = 'trip-split:v1';
const HUES = [195, 35, 150, 330, 85, 265, 10, 235];
const CURRENCIES = ['EGP', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'KWD', 'QAR', 'TRY'];

/* ---------- state ---------- */
let S = load() ?? L.emptyTrip();
let fileDirty = false;
const ui = { tab: 'payments', draft: null, fresh: null, lastPayers: [] };

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? L.parseFile(raw) : null;
  } catch {
    return null;
  }
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* private mode: file save still works */ }
}
function commit() {
  fileDirty = true;
  persist();
  render();
}

const person = (id) => S.people.find((p) => p.id === id);
const fmt = (c) => {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: S.trip.currency }).format(c / 100); }
  catch { return `${(c / 100).toFixed(2)} ${S.trip.currency}`; }
};
const num = (c) => new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100);
const initial = (n) => Array.from(n.trim())[0]?.toUpperCase() ?? '?';
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="--h:${HUES[p.c % HUES.length]}" aria-hidden="true">${esc(initial(p.name))}</span>`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDay = (iso) => new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso + 'T12:00:00'));
const fmtDayShort = (iso) => new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso + 'T12:00:00'));
const fmtDate = (iso) => (iso ? new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' }).format(new Date(iso + 'T12:00:00')) : '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------- toast + confirm ---------- */
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.dataset.state = 'in';
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => { el.dataset.state = 'out'; setTimeout(() => el.remove(), 260); }, 3200);
}

function confirmDialog({ title, text, ok }) {
  const dlg = $('#confirm-dialog');
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-ok').textContent = ok;
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.returnValue = 'cancel';
    dlg.showModal();
  });
}

/* ---------- render ---------- */
function render() {
  document.title = `${S.trip.name || 'Trip Split'} · Trip Split`;
  document.body.dataset.tab = ui.tab;
  const nameEl = $('#trip-name');
  if (document.activeElement !== nameEl) nameEl.value = S.trip.name;

  const sel = $('#currency');
  const list = CURRENCIES.includes(S.trip.currency) ? CURRENCIES : [S.trip.currency, ...CURRENCIES];
  sel.innerHTML = list.map((c) => `<option ${c === S.trip.currency ? 'selected' : ''}>${c}</option>`).join('');

  const st = $('#save-state');
  st.className = `save-state ${fileDirty && S.expenses.length ? 'dirty' : ''}`;
  st.innerHTML = fileDirty && S.expenses.length
    ? '<i></i>Autosaved here · not saved to a file yet'
    : '<i></i>Autosaved in this browser';

  $('#people-list').innerHTML = S.people.map((p) => `
    <li class="chip" data-id="${p.id}">
      ${avatar(p)}
      <input class="chip-name" dir="auto" value="${esc(p.name)}" maxlength="30" data-act="rename" aria-label="Rename ${esc(p.name)}">
      <button class="icon-btn" data-act="remove-person" aria-label="Remove ${esc(p.name)}">${icon('x')}</button>
    </li>`).join('');

  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === ui.tab)));
  $('#main').dataset.tab = ui.tab;
  $('#count').textContent = S.expenses.length || '';

  renderPayments();
  renderSummary();
  $('.dock').hidden = ui.tab !== 'payments';
  document.documentElement.style.setProperty('--dock-h', ui.tab === 'payments' && matchMedia('(max-width: 899px)').matches ? '77px' : '0px');
  ui.fresh = null;
}


function payerText(e) {
  const p = L.payersOf(e).map((x) => person(x.id).name);
  return p.length === 1 ? p[0] : p.length === 2 ? `${p[0]} & ${p[1]}` : `${p.length} people`;
}
function forText(e) {
  const n = e.split.parts.length;
  if (n === S.people.length) return 'everyone';
  const names = e.split.parts.map((x) => person(x.id).name);
  return n <= 2 ? names.join(' & ') : plural(n, 'person').replace('persons', 'people');
}
function modeTag(e) { return e.split.mode === 'amounts' ? 'custom amounts' : e.split.mode === 'shares' ? 'by shares' : ''; }
function stack(ids, max = 4) {
  const ps = ids.map(person);
  return `<span class="stk">${ps.slice(0, max).map((p) => avatar(p)).join('')}${ps.length > max ? `<span class="avatar more">+${ps.length - max}</span>` : ''}</span>`;
}

function splitLabel(e) {
  const n = e.split.parts.length;
  if (e.split.mode === 'amounts') return `Custom amounts · ${plural(n, 'person').replace('persons', 'people')}`;
  if (e.split.mode === 'shares') return `By shares · ${plural(n, 'person').replace('persons', 'people')}`;
  return n === S.people.length ? 'Split equally · everyone' : `Split equally · ${plural(n, 'person').replace('persons', 'people')}`;
}

function renderPayments() {
  const canAdd = S.people.length >= 2;
  const head = `
    <div class="panel-head">
      <h2>Payments</h2>
      <button class="btn solid" data-act="add-payment" ${canAdd ? '' : 'disabled'}>${icon('plus')}<span>Add payment</span></button>
    </div>`;
  let body;
  if (S.people.length < 2) {
    body = `<div class="card empty">
      <span class="badge">${icon('users')}</span>
      <h3>Who’s on this trip?</h3>
      <p>Add everyone above (at least two people), then log each payment and who it was for.</p>
      <button class="btn tonal" data-act="sample">Try it with a sample trip</button>
    </div>`;
  } else if (!S.expenses.length) {
    body = `<div class="card empty">
      <span class="badge">${icon('receipt')}</span>
      <h3>No payments yet</h3>
      <p>Add the first one: what it was, how much, who paid and who it was for. You can also open a saved trip file.</p>
      <button class="btn solid" data-act="add-payment">${icon('plus')}<span>Add payment</span></button>
    </div>`;
  } else {
    const sorted = [...S.expenses].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const rowsHtml = sorted.map((e, i) => {
      const pys = L.payersOf(e).map((x) => person(x.id));
      const pids = L.payersOf(e).map((x) => x.id);
      return `<li data-id="${e.id}"><button class="pay vc ${e.id === ui.fresh ? 'fresh' : ''}" data-act="edit" data-id="${e.id}">
        <span class="vc-top"><span class="vc-t"><span class="pay-title" dir="auto">${esc(e.title)}</span>${modeTag(e) ? `<span class="vc-date">${modeTag(e)}</span>` : ''}</span><span class="pay-amount num">${fmt(e.amount)}</span></span>
        <span class="vc-foot">
          <span class="vc-col"><span class="vc-lab">Paid by</span><span class="vc-val">${stack(pids, 3)}<span class="who" dir="auto">${esc(payerText(e))}</span></span></span>
          <span class="vc-col"><span class="vc-lab">Split between</span><span class="vc-val">${stack(e.split.parts.map((x) => x.id), 2)}<span class="who" dir="auto">${esc(e.split.parts.length === S.people.length ? 'Everyone' : e.split.parts.length <= 2 ? forText(e) : plural(e.split.parts.length, 'person').replace('persons', 'people'))}</span></span></span>
        </span>
      </button></li>`;
    });
    const groups = [];
    sorted.forEach((e, i) => {
      if (!groups.length || groups[groups.length - 1].d !== e.date) groups.push({ d: e.date, rows: [] });
      groups[groups.length - 1].rows.push(rowsHtml[i]);
    });
    const canSort = groups.some((g) => g.rows.length > 1);
    body = (canSort ? '<p class="sort-hint">Press and hold a payment, then drag to reorder it within its day.</p>' : '') +
      groups.map((g) => `<h3 class="day">${g.d ? fmtDay(g.d) : 'No date'}</h3><ul class="pay-list" data-date="${g.d}">${g.rows.join('')}</ul>`).join('');
  }
  $('#payments').innerHTML = head + body;
}

function renderSummary() {
  if (S.people.length < 2) { $('#summary').innerHTML = `<div class="card empty"><span class="badge">${icon('users')}</span><h3>Nothing to settle yet</h3><p>Add people and payments to see who owes whom.</p></div>`; return; }
  const rows = L.balances(S);
  const transfers = L.settle(rows);
  const total = L.totalSpent(S);
  const nm = (id) => esc(person(id).name);
  const sorted = [...rows].sort((a, b) => b.net - a.net);
  $('#summary').innerHTML = `
    <div class="card">
      <div class="total-line"><span class="muted">Total spent</span><strong class="num">${fmt(total)}</strong></div>
      <div class="sec" style="border-block-start:1px solid var(--line)">
        <h3>Who pays whom <small>${transfers.length ? plural(transfers.length, 'transfer') : ''}</small></h3>
        ${transfers.length ? transfers.map((t) => `
          <div class="transfer">
            <span class="transfer-who">${avatar(person(t.from))}<span class="n" dir="auto">${nm(t.from)}</span>${icon('arrow')}${avatar(person(t.to))}<span class="n" dir="auto">${nm(t.to)}</span></span>
            <b class="num">${fmt(t.amount)}</b>
          </div>`).join('') : `<p class="allsquare">${icon('check')}${S.expenses.length ? 'All square. Nobody owes anything.' : 'Add a payment to see transfers.'}</p>`}
      </div>
      <div class="sec">
        <h3>Balances</h3>
        ${sorted.map((r) => {
          const p = person(r.id);
          const cls = r.net > 0 ? 'pos' : r.net < 0 ? 'neg' : 'zero';
          const label = r.net > 0 ? 'gets back' : r.net < 0 ? 'owes' : 'settled';
          return `<div class="bal ${cls}">
            ${avatar(p, 'lg')}
            <span class="bal-name" dir="auto">${esc(p.name)}<span class="bal-sub num">Paid ${num(r.paid)} · share ${num(r.owed)}</span></span>
            <span class="bal-net num">${r.net === 0 ? '0.00' : (r.net > 0 ? '+' : '−') + num(Math.abs(r.net))}<small>${label}</small></span>
          </div>`;
        }).join('')}
      </div>
      <div class="share-cta"><button class="btn solid wide" data-act="share">${icon('chat')}<span>Share on WhatsApp</span></button></div>
    </div>`;
}

/* ---------- people ---------- */
function addPerson(name) {
  name = name.trim().replace(/\s+/g, ' ');
  if (!name) return false;
  if (S.people.some((p) => p.name.toLowerCase() === name.toLowerCase())) { toast(`${name} is already on the trip`); return false; }
  const used = new Set(S.people.map((p) => p.c));
  let c = 0; while (used.has(c)) c++;
  S.people.push({ id: L.uid(), name, c });
  commit();
  return true;
}

function removePerson(id) {
  const p = person(id);
  const n = S.expenses.filter((e) => L.payersOf(e).some((x) => x.id === id) || e.split.parts.some((x) => x.id === id)).length;
  if (n) { toast(`${p.name} is part of ${plural(n, 'payment')}. Edit or delete those first.`); return; }
  S.people = S.people.filter((x) => x.id !== id);
  commit();
}

/* ---------- payment dialog ---------- */
const dlg = $('#expense-dialog');
const form = $('#expense-form');

function openExpense(id) {
  const e = id ? S.expenses.find((x) => x.id === id) : null;
  const mode = e?.split.mode ?? 'equal';
  ui.draft = {
    id: e?.id ?? null,
    title: e?.title ?? '',
    amount: e ? L.centsToInput(e.amount) : '',
    payers: S.people.map((p) => {
      const cur = e ? L.payersOf(e).find((x) => x.id === p.id) : null;
      const keep = ui.lastPayers.filter(person);
      return {
        id: p.id,
        on: e ? !!cur : keep.length ? keep.includes(p.id) : p.id === S.people[0].id,
        amt: cur && cur.value != null ? L.centsToInput(cur.value) : '',
      };
    }),
    date: e ? e.date : today(),
    mode,
    rows: S.people.map((p) => {
      const part = e?.split.parts.find((x) => x.id === p.id);
      return {
        id: p.id,
        on: e ? !!part : true,
        amt: part && mode === 'amounts' && part.value != null ? L.centsToInput(part.value) : '',
        sh: part && mode === 'shares' ? String(part.value) : '1',
      };
    }),
  };
  form.innerHTML = formHtml(ui.draft);
  refresh();
  dlg.showModal();
  const first = !e && $('[name=title]', form);
  if (first) first.focus({ preventScroll: true });
  else { const b = $('.sheet-body', form); b.tabIndex = -1; b.focus({ preventScroll: true }); }
}

function formHtml(d) {
  const editing = !!d.id;
  return `
    <div class="sheet-head">
      <h2 id="expense-title">${editing ? 'Edit payment' : 'New payment'}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button>
    </div>
    <div class="sheet-body">
      <div class="field">
        <label for="f-title">What was it for?</label>
        <input class="input" id="f-title" name="title" dir="auto" maxlength="80" placeholder="Dinner, taxi, hotel…" value="${esc(d.title)}">
      </div>
      <div class="two">
        <div class="field">
          <label for="f-amount">Amount</label>
          <div class="amount-wrap">
            <input class="input num" id="f-amount" name="amount" inputmode="decimal" placeholder="0.00" value="${esc(d.amount)}" aria-describedby="split-hint">
            <span>${esc(S.trip.currency)}</span>
          </div>
        </div>
        <div class="field">
          <label for="f-date">Date</label>
          <input class="input" id="f-date" name="date" type="date" value="${esc(d.date)}">
        </div>
      </div>
      <fieldset class="field" style="border:0;padding:0;margin:0;min-inline-size:0">
        <legend class="legend" style="padding:0;margin-block-end:6px">Who paid? <span class="muted" style="font-weight:400">Pick one or more</span></legend>
        <div class="pills">${S.people.map((p) => `
          <label class="pill"><input type="checkbox" name="payer" value="${p.id}" ${d.payers.find((x) => x.id === p.id).on ? 'checked' : ''}><span>${avatar(p)}<span dir="auto">${esc(p.name)}</span></span></label>`).join('')}
        </div>
        <ul class="rows" id="payer-rows" style="margin-block-start:var(--s3)" hidden></ul>
        <p class="hint" id="payer-hint" aria-live="polite" hidden></p>
      </fieldset>
      <fieldset class="field" style="border:0;padding:0;margin:0;min-inline-size:0">
        <div class="split-head">
          <legend class="legend" style="padding:0">Who was it for?</legend>
          <span><button type="button" class="mini-link" data-sel="all">Everyone</button><button type="button" class="mini-link" data-sel="none">None</button></span>
        </div>
        <div class="seg" role="radiogroup" aria-label="How to split">
          <label><input type="radio" name="mode" value="equal" ${d.mode === 'equal' ? 'checked' : ''}><span>Equally</span></label>
          <label><input type="radio" name="mode" value="amounts" ${d.mode === 'amounts' ? 'checked' : ''}><span>Custom amounts</span></label>
          <label><input type="radio" name="mode" value="shares" ${d.mode === 'shares' ? 'checked' : ''}><span>By shares</span></label>
        </div>
        <ul class="rows" id="rows" style="margin-block-start:var(--s3)"></ul>
        <p class="hint" id="split-hint" aria-live="polite"></p>
      </fieldset>
      <p class="form-error" id="form-error" role="alert" hidden></p>
    </div>
    <div class="sheet-foot">
      ${editing ? `<button type="button" class="btn link" data-delete>${icon('trash')}<span>Delete</span></button><span class="spacer"></span>` : ''}
      <button type="button" class="btn ghost" data-close>Cancel</button>
      <button type="submit" class="btn solid">${editing ? 'Save changes' : 'Add payment'}</button>
    </div>`;
}

function rowsHtml(d) {
  return d.rows.map((r) => {
    const p = person(r.id);
    const input = d.mode === 'amounts'
      ? `<input class="mini num" data-f="amt" inputmode="decimal" placeholder="auto" value="${esc(r.amt)}" aria-label="Amount for ${esc(p.name)}" ${r.on ? '' : 'disabled'}>`
      : d.mode === 'shares'
        ? `<input class="mini num" data-f="sh" inputmode="decimal" placeholder="1" value="${esc(r.sh)}" aria-label="Shares for ${esc(p.name)}" ${r.on ? '' : 'disabled'}>`
        : '<span></span>';
    return `<li class="row ${r.on ? '' : 'off'}" data-id="${r.id}">
      <label class="row-main"><input type="checkbox" data-f="on" ${r.on ? 'checked' : ''}>${avatar(p)}<span class="name" dir="auto">${esc(p.name)}</span></label>
      ${input}<span class="share num" data-share></span>
    </li>`;
  }).join('');
}

/** Build the expense-shaped object from the draft (null amount counts as 0). */
function draftToSplit(d) {
  const parts = d.rows.filter((r) => r.on).map((r) => ({
    id: r.id,
    value: d.mode === 'amounts' ? (r.amt.trim() === '' ? null : L.parseMoney(r.amt) ?? 0)
      : d.mode === 'shares' ? (parseFloat(r.sh.replace(',', '.')) || 0) : null,
  }));
  return { mode: d.mode, parts };
}

function refresh(rebuild = true) {
  const d = ui.draft;
  if (rebuild) $('#rows', form).innerHTML = rowsHtml(d);
  const total = L.parseMoney(d.amount);
  const split = draftToSplit(d);
  const res = L.expenseShares({ amount: total ?? 0, split });
  const hint = $('#split-hint', form);
  let msg = '';
  let isErr = false;

  $$('#rows .row', form).forEach((li) => {
    const r = d.rows.find((x) => x.id === li.dataset.id);
    const c = res.shares[r.id];
    $('[data-share]', li).textContent = r.on && total != null ? num(c ?? 0) : r.on ? '' : '—';
    const mini = $('.mini', li);
    if (mini && d.mode === 'amounts' && r.on) mini.placeholder = total != null && r.amt.trim() === '' ? num(c ?? 0) : 'auto';
  });

  const n = split.parts.length;
  if (!n) { msg = 'Pick at least one person.'; isErr = true; }
  else if (total == null) msg = 'Enter the amount to see each person’s share.';
  else if (res.error?.type === 'over') { msg = `Amounts add up to ${fmt(res.error.cents)} more than the total.`; isErr = true; }
  else if (res.error?.type === 'under') { msg = `${fmt(res.error.cents)} is still unassigned. Leave someone’s amount empty to split the rest.`; isErr = true; }
  else if (res.error?.type === 'noshares') { msg = 'Give at least one person a share above 0.'; isErr = true; }
  else if (d.mode === 'equal') msg = `${plural(n, 'person').replace('persons', 'people')}, ${fmt(Math.max(...Object.values(res.shares)))}${new Set(Object.values(res.shares)).size > 1 ? ' or less' : ''} each.`;
  else if (d.mode === 'amounts') msg = res.blanks ? `${fmt(res.fixedSum)} set · ${fmt(res.rest)} left, split equally between ${plural(res.blanks, 'other')}.` : `All ${fmt(total)} assigned.`;
  else msg = `${split.parts.reduce((a, p) => a + p.value, 0)} shares in total.`;
  hint.textContent = msg;
  hint.classList.toggle('error', isErr);
  refreshPayers(total, rebuild);
}

function payersToParts(d) {
  return d.payers.filter((r) => r.on).map((r) => ({ id: r.id, value: r.amt.trim() === '' ? null : L.parseMoney(r.amt) ?? 0 }));
}

/** Shows the amount rows only when 2+ people paid. */
function refreshPayers(total, rebuild) {
  const d = ui.draft;
  const parts = payersToParts(d);
  const multi = parts.length > 1;
  const ul = $('#payer-rows', form);
  const hint = $('#payer-hint', form);
  ul.hidden = hint.hidden = !multi;
  if (!multi) return;
  if (rebuild) {
    ul.innerHTML = d.payers.filter((r) => r.on).map((r) => {
      const p = person(r.id);
      return `<li class="row" data-id="${r.id}">
        <span class="row-main">${avatar(p)}<span class="name" dir="auto">${esc(p.name)}</span></span>
        <input class="mini num" data-pf="amt" inputmode="decimal" placeholder="auto" value="${esc(r.amt)}" aria-label="Amount paid by ${esc(p.name)}">
        <span class="share num" data-share></span></li>`;
    }).join('');
  }
  const res = L.expenseShares({ amount: total ?? 0, split: { mode: 'amounts', parts } });
  $$('.row', ul).forEach((li) => {
    const r = d.payers.find((x) => x.id === li.dataset.id);
    $('[data-share]', li).textContent = total != null ? num(res.shares[r.id] ?? 0) : '';
    $('.mini', li).placeholder = total != null && r.amt.trim() === '' ? num(res.shares[r.id] ?? 0) : 'auto';
  });
  let msg = '';
  let err = true;
  if (total == null) { msg = 'Enter the amount to see what each person paid.'; err = false; }
  else if (res.error?.type === 'over') msg = `Paid amounts add up to ${fmt(res.error.cents)} more than the total.`;
  else if (res.error?.type === 'under') msg = `${fmt(res.error.cents)} of the total isn’t covered. Leave someone’s amount empty to cover the rest.`;
  else { err = false; msg = res.blanks ? `${fmt(res.fixedSum)} set · ${fmt(res.rest)} left, paid equally by ${plural(res.blanks, 'other')}.` : `Together they paid ${fmt(total)}.`; }
  hint.textContent = msg;
  hint.classList.toggle('error', err);
}

form.addEventListener('input', (ev) => {
  const d = ui.draft;
  const t = ev.target;
  if (t.name === 'title') d.title = t.value;
  else if (t.name === 'amount') { d.amount = t.value; t.removeAttribute('aria-invalid'); }
  else if (t.name === 'date') d.date = t.value;
  else if (t.name === 'payer') {
    if (!t.checked && d.payers.filter((x) => x.on).length === 1) { t.checked = true; return; }
    d.payers.find((x) => x.id === t.value).on = t.checked;
    refresh();
    return;
  }
  else if (t.dataset.pf) d.payers.find((x) => x.id === t.closest('.row').dataset.id).amt = t.value;
  else if (t.name === 'mode') { d.mode = t.value; refresh(); return; }
  else if (t.dataset.f) {
    const r = d.rows.find((x) => x.id === t.closest('.row').dataset.id);
    if (t.dataset.f === 'on') {
      r.on = t.checked;
      refresh();
      if (r.on && d.mode !== 'equal') $(`.row[data-id="${r.id}"] .mini`, form)?.focus();
      return;
    }
    r[t.dataset.f] = t.value;
  } else return;
  refresh(false);
});

form.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if (t.hasAttribute('data-close')) dlg.close();
  else if (t.dataset.sel) { ui.draft.rows.forEach((r) => (r.on = t.dataset.sel === 'all')); refresh(); }
  else if (t.hasAttribute('data-delete')) {
    const e = S.expenses.find((x) => x.id === ui.draft.id);
    if (await confirmDialog({ title: 'Delete this payment?', text: `“${e.title}” (${fmt(e.amount)}) will be removed and balances recalculated.`, ok: 'Delete' })) {
      S.expenses = S.expenses.filter((x) => x.id !== e.id);
      dlg.close();
      commit();
      toast('Payment deleted');
    }
  }
});

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const d = ui.draft;
  const err = $('#form-error', form);
  const fail = (msg, field) => { err.textContent = msg; err.hidden = false; if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); } };
  err.hidden = true;
  $$('[aria-invalid]', form).forEach((x) => x.removeAttribute('aria-invalid'));

  const amount = L.parseMoney(d.amount);
  if (!amount) return fail('Enter an amount above zero.', $('[name=amount]', form));
  const split = draftToSplit(d);
  const res = L.expenseShares({ amount, split });
  if (res.error) return fail($('#split-hint', form).textContent, null);

  const payers = payersToParts(d);
  const pres = L.expenseShares({ amount, split: { mode: 'amounts', parts: payers } });
  if (pres.error) return fail($('#payer-hint', form).textContent || 'Check who paid.', null);
  const rec = { id: d.id ?? L.uid(), title: d.title.trim() || 'Payment', amount, payers, date: d.date || '', split };
  if (d.id) S.expenses = S.expenses.map((x) => (x.id === d.id ? rec : x));
  else S.expenses.unshift(rec);
  ui.lastPayers = payers.map((p) => p.id);
  ui.fresh = rec.id;
  dlg.close();
  commit();
  toast(d.id ? 'Payment updated' : 'Payment added');
});

/* ---------- share ---------- */
function openShare() {
  if (!S.expenses.length) { toast('Add a payment first'); return; }
  buildShare();
  $('#share-native').hidden = !navigator.share;
  $('#share-file').hidden = !canShareFile();
  $('#share-dialog').showModal();
}
function buildShare() {
  $('#share-text').value = L.buildMessage(S, fmt, { payments: $('#share-payments').checked, fmtDay: fmtDayShort });
  syncShare();
}
$('#share-payments').addEventListener('change', buildShare);
const tripFile = () => new File([L.serialize(S)], `${slug(S.trip.name)}.tripsplit.json`, { type: 'application/json' });
function canShareFile() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [tripFile()] })); } catch { return false; }
}
$('#share-file').addEventListener('click', async () => {
  try { await navigator.share({ files: [tripFile()], title: S.trip.name || 'Trip', text: 'Open this file in Trip Split to see and edit the trip.' }); fileDirty = false; render(); }
  catch (e) { if (e.name !== 'AbortError') toast('Could not share the file'); }
});
function syncShare() {
  $('#share-wa').href = `https://wa.me/?text=${encodeURIComponent($('#share-text').value)}`;
}
$('#share-text').addEventListener('input', syncShare);
$('#share-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#share-text').value); toast('Copied to clipboard'); }
  catch { $('#share-text').select(); toast('Press copy to finish'); }
});
$('#share-native').addEventListener('click', () => navigator.share({ text: $('#share-text').value }).catch(() => {}));

/* ---------- files ---------- */
const slug = (s) => (s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'trip');
async function saveFile() {
  const file = tripFile();
  const done = (msg) => { fileDirty = false; render(); toast(msg); };
  try {
    // Desktop Chrome / Edge: let the user pick the folder and name.
    if (window.showSaveFilePicker) {
      const h = await showSaveFilePicker({ suggestedName: file.name, types: [{ description: 'Trip Split file', accept: { 'application/json': ['.json'] } }] });
      const w = await h.createWritable(); await w.write(file); await w.close();
      return done('Trip saved');
    }
    // Phones: the share sheet offers "Save to Files", Drive, WhatsApp...
    if (matchMedia('(pointer: coarse)').matches && canShareFile()) {
      await navigator.share({ files: [file], title: S.trip.name || 'Trip' });
      return done('Trip file ready');
    }
  } catch (e) {
    if (e.name === 'AbortError') return; // user closed the picker
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  done('Trip saved to your Downloads');
}
async function openFile(file) {
  if (!file) return;
  try {
    const next = L.parseFile(await file.text());
    if ((S.expenses.length || S.people.length) && fileDirty &&
      !(await confirmDialog({ title: 'Replace the current trip?', text: 'You have changes that are not saved to a file. Opening another file replaces them.', ok: 'Replace' }))) return;
    S = next; fileDirty = false; persist(); ui.tab = 'payments'; render();
    toast(`Opened “${S.trip.name || 'trip'}”`);
  } catch (e) { toast(e.message); }
}
async function newTrip() {
  if (S.expenses.length || S.people.length) {
    if (!(await confirmDialog({ title: 'Start a new trip?', text: fileDirty ? 'Changes not saved to a file will be lost. Save the file first if you want to keep them.' : 'The current trip stays in its saved file.', ok: 'Start new' }))) return;
  }
  S = L.emptyTrip(); fileDirty = false; persist(); render();
}

function sampleTrip() {
  const ppl = ['Sara', 'Omar', 'Lina', 'Karim'].map((name, c) => ({ id: L.uid(), name, c }));
  const [s, o, l, k] = ppl.map((p) => p.id);
  const eq = (title, amount, payerId, ids, date) => ({ id: L.uid(), title, amount, payers: [].concat(payerId).map((id) => ({ id, value: null })), date, split: { mode: 'equal', parts: ids.map((id) => ({ id, value: null })) } });
  S = {
    trip: { name: S.trip.name || 'Dahab weekend', currency: S.trip.currency },
    people: ppl,
    expenses: [
      eq('Hotel, 2 nights', 640000, [s, o], [s, o, l, k], '2026-11-12'),
      eq('Beach dinner', 182000, o, [s, o, l, k], '2026-11-12'),
      { id: L.uid(), title: 'Snorkelling trip', amount: 200000, payers: [{ id: k, value: null }], date: '2026-11-13', split: { mode: 'amounts', parts: [{ id: s, value: null }, { id: o, value: null }, { id: l, value: 30000 }, { id: k, value: null }] } },
      eq('Taxi to the airport', 60000, l, [l, k, o], '2026-11-14'),
      { id: L.uid(), title: 'Groceries', amount: 90000, payers: [{ id: s, value: null }], date: '2026-11-13', split: { mode: 'shares', parts: [{ id: s, value: 2 }, { id: o, value: 1 }, { id: l, value: 1 }] } },
    ],
  };
  fileDirty = true; persist(); render();
}

/* ---------- global events ---------- */
document.addEventListener('click', (ev) => {
  const closer = ev.target.closest('[data-close]');
  if (closer && !form.contains(closer)) closer.closest('dialog').close();
  // click on backdrop closes
  if (ev.target instanceof HTMLDialogElement && ev.target.id !== 'confirm-dialog') ev.target.close();

  const t = ev.target.closest('[data-act]');
  if (!t || t.tagName === 'INPUT') return;
  const act = t.dataset.act;
  if (act === 'add-payment') { if (S.people.length < 2) toast('Add at least two people first'); else openExpense(); }
  else if (act === 'edit') openExpense(t.dataset.id);
  else if (act === 'share') openShare();
  else if (act === 'save') saveFile();
  else if (act === 'open') $('#file-input').click();
  else if (act === 'new') newTrip();
  else if (act === 'sample') sampleTrip();
  else if (act === 'remove-person') removePerson(t.closest('.chip').dataset.id);
});

$$('.tabs button').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); window.scrollTo({ top: 0 }); }));

$('#add-person').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const input = $('#person-input');
  if (addPerson(input.value)) { input.value = ''; }
  input.focus();
});

$('#people-list').addEventListener('change', (ev) => {
  const input = ev.target.closest('[data-act=rename]');
  if (!input) return;
  const p = person(input.closest('.chip').dataset.id);
  const name = input.value.trim().replace(/\s+/g, ' ');
  if (!name || S.people.some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) { input.value = p.name; if (name) toast(`${name} is already on the trip`); return; }
  p.name = name; commit();
});
$('#people-list').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('.chip-name')) ev.target.blur(); });

$('#trip-name').addEventListener('input', (ev) => { S.trip.name = ev.target.value; fileDirty = true; persist(); document.title = `${S.trip.name || 'Trip Split'} · Trip Split`; $('#save-state').className = 'save-state dirty'; });
$('#trip-name').addEventListener('change', render);
$('#currency').addEventListener('change', (ev) => { S.trip.currency = ev.target.value; commit(); });

$('#file-input').addEventListener('change', (ev) => { openFile(ev.target.files[0]); ev.target.value = ''; });

let dragDepth = 0;
addEventListener('dragenter', (ev) => { if (ev.dataTransfer?.types.includes('Files')) { dragDepth++; document.body.classList.add('dropping'); } });
addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dropping'); });
addEventListener('dragover', (ev) => ev.preventDefault());
addEventListener('drop', (ev) => { ev.preventDefault(); dragDepth = 0; document.body.classList.remove('dropping'); openFile(ev.dataTransfer?.files[0]); });

addEventListener('beforeunload', (ev) => { if (fileDirty && S.expenses.length) { ev.preventDefault(); ev.returnValue = ''; } });
matchMedia('(max-width: 899px)').addEventListener('change', render);

render();

// Demo link: ?sample loads a sample trip when the browser has no saved one.
if (new URLSearchParams(location.search).has('sample') && !S.people.length) sampleTrip();


/* ---------- reorder payments within a day: press and hold, then drag (Alt+Up/Down on keyboard) ---------- */
function moveInDay(id, toIndex) {
  const e = S.expenses.find((x) => x.id === id);
  const sameDay = S.expenses.filter((x) => x.date === e.date);
  const from = sameDay.indexOf(e);
  toIndex = Math.max(0, Math.min(sameDay.length - 1, toIndex));
  if (from === toIndex) return false;
  const slots = S.expenses.map((x, i) => (x.date === e.date ? i : -1)).filter((i) => i >= 0);
  sameDay.splice(from, 1);
  sameDay.splice(toIndex, 0, e);
  slots.forEach((slot, k) => (S.expenses[slot] = sameDay[k]));
  return true;
}

const HOLD_MS = 320;
let drag = null;
let suppressClick = false;

$('#payments').addEventListener('pointerdown', (ev) => {
  const li = ev.target.closest('.pay-list > li');
  if (!li || (ev.pointerType === 'mouse' && ev.button !== 0) || drag) return;
  const list = li.parentElement;
  if (list.children.length < 2) return;
  const st = { li, list, id: li.dataset.id, x: ev.clientX, y: ev.clientY, pid: ev.pointerId, active: false, timer: 0 };
  st.timer = setTimeout(() => startDrag(st), HOLD_MS);
  drag = st;
});

function startDrag(st) {
  st.active = true;
  const items = [...st.list.children];
  st.items = items;
  st.rects = items.map((el) => el.getBoundingClientRect());
  st.from = items.indexOf(st.li);
  st.to = st.from;
  st.step = st.rects[1].top - st.rects[0].top;
  st.startY = st.y;
  st.li.classList.add('lifting');
  st.list.classList.add('sorting');
  navigator.vibrate?.(12);
  getSelection()?.removeAllRanges();
  try { st.li.setPointerCapture(st.pid); } catch { /* touch capture is implicit */ }
}

function cancelHold() {
  if (!drag) return;
  clearTimeout(drag.timer);
  if (!drag.active) drag = null;
}

function moveDrag(y) {
  const st = drag;
  const lo = st.rects[0].top - st.rects[st.from].top;
  const hi = st.rects[st.items.length - 1].top - st.rects[st.from].top;
  const dy = Math.max(lo, Math.min(hi, y - st.startY));
  st.li.style.transform = `translateY(${dy}px) scale(1.02)`;
  const center = st.rects[st.from].top + st.rects[st.from].height / 2 + dy;
  const to = st.rects.filter((r, i) => i !== st.from && r.top + r.height / 2 <= center + 0.5).length;
  st.to = to;
  st.items.forEach((el, i) => {
    if (el === st.li) return;
    let shift = 0;
    if (st.from < to && i > st.from && i <= to) shift = -st.step;
    if (st.from > to && i >= to && i < st.from) shift = st.step;
    el.style.transform = shift ? `translateY(${shift}px)` : '';
  });
}

addEventListener('pointermove', (ev) => {
  if (!drag || ev.pointerId !== drag.pid) return;
  if (!drag.active) {
    if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 8) cancelHold();
    return;
  }
  moveDrag(ev.clientY);
});

// once the hold has fired, stop the page from scrolling under the finger
addEventListener('touchmove', (ev) => { if (drag?.active) ev.preventDefault(); }, { passive: false });
addEventListener('contextmenu', (ev) => { if (drag && ev.target.closest('.pay-list')) ev.preventDefault(); });

function endDrag(cancelled) {
  if (!drag) return;
  const st = drag;
  clearTimeout(st.timer);
  drag = null;
  if (!st.active) return;
  suppressClick = true;
  setTimeout(() => (suppressClick = false), 0);
  st.list.classList.remove('sorting');
  st.items.forEach((el) => { el.style.transform = ''; });
  st.li.classList.remove('lifting');
  if (!cancelled && st.to !== st.from && moveInDay(st.id, st.to)) { ui.fresh = null; commit(); }
}
addEventListener('pointerup', () => endDrag(false));
addEventListener('pointercancel', () => endDrag(true));
addEventListener('click', (ev) => { if (suppressClick) { ev.stopPropagation(); ev.preventDefault(); } }, true);

$('#payments').addEventListener('keydown', (ev) => {
  const btn = ev.target.closest('.pay');
  if (!btn || !ev.altKey || !['ArrowUp', 'ArrowDown'].includes(ev.key)) return;
  ev.preventDefault();
  const id = btn.dataset.id;
  const e = S.expenses.find((x) => x.id === id);
  const idx = S.expenses.filter((x) => x.date === e.date).indexOf(e);
  if (moveInDay(id, idx + (ev.key === 'ArrowUp' ? -1 : 1))) {
    commit();
    $(`.pay[data-id="${id}"]`)?.focus();
  }
});
