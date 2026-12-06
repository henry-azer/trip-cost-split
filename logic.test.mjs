import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from './logic.js';

const P = (id) => ({ id, name: id.toUpperCase(), c: 0 });
const eq = (id, amount, payerId, ids) => ({ id, title: id, amount, payerId, date: '', split: { mode: 'equal', parts: ids.map((x) => ({ id: x, value: null })) } });

test('parseMoney handles formats', () => {
  assert.equal(L.parseMoney('12.5'), 1250);
  assert.equal(L.parseMoney('1,250.75'), 125075);
  assert.equal(L.parseMoney('1250,50'), 125050);
  assert.equal(L.parseMoney('١٢٥٠٫٥'), 125050);
  assert.equal(L.parseMoney('1.005'), 101);
  assert.equal(L.parseMoney('abc'), null);
  assert.equal(L.parseMoney(''), null);
});

test('distribute never loses a cent', () => {
  const d = L.distribute(1000, [1, 1, 1]);
  assert.equal(d.reduce((a, b) => a + b, 0), 1000);
  assert.deepEqual(d, [334, 333, 333]);
});

test('amounts mode: fixed first, remainder split equally', () => {
  const r = L.expenseShares({ amount: 10000, split: { mode: 'amounts', parts: [{ id: 'a', value: 3000 }, { id: 'b', value: null }, { id: 'c', value: null }] } });
  assert.deepEqual(r.shares, { a: 3000, b: 3500, c: 3500 });
  assert.equal(r.error, undefined);
});

test('amounts mode reports over / under', () => {
  const over = L.expenseShares({ amount: 1000, split: { mode: 'amounts', parts: [{ id: 'a', value: 1500 }, { id: 'b', value: null }] } });
  assert.equal(over.error.type, 'over');
  const under = L.expenseShares({ amount: 1000, split: { mode: 'amounts', parts: [{ id: 'a', value: 400 }, { id: 'b', value: 400 }] } });
  assert.deepEqual(under.error, { type: 'under', cents: 200 });
});

test('shares mode weights', () => {
  const r = L.expenseShares({ amount: 900, split: { mode: 'shares', parts: [{ id: 'a', value: 2 }, { id: 'b', value: 1 }] } });
  assert.deepEqual(r.shares, { a: 600, b: 300 });
});

test('balances sum to zero and settlement clears everyone', () => {
  const state = {
    trip: { name: 'T', currency: 'EGP' },
    people: ['a', 'b', 'c', 'd'].map(P),
    expenses: [eq('e1', 10000, 'a', ['a', 'b', 'c', 'd']), eq('e2', 3333, 'b', ['b', 'c', 'd']), eq('e3', 999, 'c', ['a', 'd'])],
  };
  const rows = L.balances(state);
  assert.equal(rows.reduce((s, r) => s + r.net, 0), 0);
  const t = L.settle(rows);
  assert.ok(t.length <= 3);
  const net = Object.fromEntries(rows.map((r) => [r.id, r.net]));
  for (const x of t) { net[x.from] += x.amount; net[x.to] -= x.amount; }
  assert.ok(Object.values(net).every((v) => v === 0));
});

test('file round trip and validation', () => {
  const state = { trip: { name: 'Rome', currency: 'EUR' }, people: ['a', 'b'].map(P), expenses: [eq('e1', 500, 'a', ['a', 'b'])] };
  const back = L.parseFile(L.serialize(state));
  assert.equal(back.expenses[0].amount, 500);
  assert.equal(back.trip.currency, 'EUR');
  assert.throws(() => L.parseFile('nope'), /not valid JSON/);
  assert.throws(() => L.parseFile('{"people":[],"expenses":[{"amount":1}]}'), /damaged/);
});

test('message mentions transfers', () => {
  const state = { trip: { name: 'Rome', currency: 'EUR' }, people: ['a', 'b'].map(P), expenses: [eq('e1', 1000, 'a', ['a', 'b'])] };
  const msg = L.buildMessage(state, (c) => (c / 100).toFixed(2));
  assert.match(msg, /\*B\* ➜ \*A\*\n    5\.00/);
});

test('several payers: fixed part + remainder split', () => {
  const e = { amount: 10000, payers: [{ id: 'a', value: 7000 }, { id: 'b', value: null }, { id: 'c', value: null }] };
  assert.deepEqual(L.payerAmounts(e).amounts, { a: 7000, b: 1500, c: 1500 });
});

test('balances with two payers, and legacy payerId files migrate', () => {
  const state = {
    trip: { name: 'T', currency: 'EGP' },
    people: ['a', 'b', 'c'].map(P),
    expenses: [{ id: 'e', title: 'x', amount: 9000, payers: [{ id: 'a', value: 6000 }, { id: 'b', value: null }], date: '', split: { mode: 'equal', parts: ['a', 'b', 'c'].map((id) => ({ id, value: null })) } }],
  };
  const net = Object.fromEntries(L.balances(state).map((r) => [r.id, r.net]));
  assert.deepEqual(net, { a: 3000, b: 0, c: -3000 });
  const legacy = JSON.stringify({ people: [{ id: 'a', name: 'A' }], expenses: [{ id: 'e', title: 't', amount: 100, payerId: 'a', split: { mode: 'equal', parts: [{ id: 'a' }] } }] });
  assert.deepEqual(L.parseFile(legacy).expenses[0].payers, [{ id: 'a', value: null }]);
});

test('message lists every payment with payers and split', () => {
  const state = {
    trip: { name: 'Rome', currency: 'EUR' },
    people: ['a', 'b', 'c'].map(P),
    expenses: [
      { id: 'e1', title: 'Hotel', amount: 9000, payers: [{ id: 'a', value: 6000 }, { id: 'b', value: null }], date: '2026-11-12', split: { mode: 'equal', parts: ['a', 'b', 'c'].map((id) => ({ id, value: null })) } },
      { id: 'e2', title: 'Taxi', amount: 1000, payers: [{ id: 'c', value: null }], date: '2026-11-13', split: { mode: 'amounts', parts: [{ id: 'a', value: 400 }, { id: 'c', value: null }] } },
    ],
  };
  const msg = L.buildMessage(state, (c) => (c / 100).toFixed(2));
  assert.match(msg, /🧾 \*PAYMENTS\*/);
  assert.match(msg, /💳 A 60\.00 \+ B 30\.00\n    👥 Equally: A, B, C/);
  assert.match(msg, /💳 C\n    👥 Custom: A 4\.00, C 6\.00/);
  assert.ok(msg.indexOf('📅 *2026-11-13*') < msg.indexOf('📅 *2026-11-12*'));
  assert.doesNotMatch(L.buildMessage(state, (c) => c, { payments: false }), /PAYMENTS/);
});
