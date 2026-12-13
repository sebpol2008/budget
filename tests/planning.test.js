import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecast, monthChanges, savedSoFar } from '../js/budget.js';
import { niceTicks } from '../js/chart.js';

const monthly = (id, amount, extra = {}) => ({ id, name: id, amount, recurrence: 'monthly', startMonth: null, endMonth: null, overrides: {}, ...extra });
const once = (id, amount, month) => ({ id, name: id, amount, recurrence: 'once', month, overrides: {} });

const baseState = (extra = {}) => ({
  incomes: [monthly('csn', 1250), monthly('peng', 850)],
  expenses: [monthly('ko', 45), monthly('ai', 250), monthly('box', 400)],
  goals: [],
  savings: [],
  months: {},
  ...extra,
});

test('forecast: varje månad ärver inkomster och fasta poster', () => {
  const rows = forecast(baseState(), '2026-12', 13);
  assert.equal(rows.length, 13);
  assert.equal(rows[0].month, '2026-12');
  assert.equal(rows[12].month, '2027-12');
  for (const r of rows) {
    assert.equal(r.income, 2100);
    assert.equal(r.fixed, 695);
    assert.equal(r.flex, 1405);
  }
});

test('forecast: sommarjobb, engångsutgift, post som upphör och hoppad månad', () => {
  const state = baseState({
    incomes: [monthly('csn', 1250, { endMonth: '2027-05' }), monthly('peng', 850), once('sommarjobb', 15000, '2027-06')],
    expenses: [monthly('box', 400, { overrides: { '2027-07': 0 } }), once('födelsedag', 300, '2027-03')],
  });
  const byMonth = Object.fromEntries(forecast(state, '2027-01', 12).map((r) => [r.month, r]));
  assert.equal(byMonth['2027-03'].flex, 2100 - 400 - 300);
  assert.equal(byMonth['2027-05'].income, 2100);
  assert.equal(byMonth['2027-06'].income, 850 + 15000); // CSN slut, sommarjobb in
  assert.equal(byMonth['2027-07'].fixed, 0);            // boxning hoppas över
  assert.equal(byMonth['2027-08'].income, 850);
});

test('forecast: totalt sparat startar från det som redan är sparat', () => {
  const state = baseState({
    goals: [{ startSaved: 1000 }],
    savings: [{ month: '2026-11', amount: 200 }],
  });
  assert.equal(savedSoFar(state), 1200);
  const rows = forecast(state, '2026-12', 3);
  // Inget planerat sparande ännu (sparmål kommer i steg 6) → kurvan ligger still
  assert.deepEqual(rows.map((r) => r.cumulativeSaved), [1200, 1200, 1200]);
});

test('forecast: negativ månad syns som negativ rörlig budget', () => {
  const state = baseState({ expenses: [monthly('hyra', 3000)] });
  assert.equal(forecast(state, '2027-01', 1)[0].flex, -900);
});

test('monthChanges hittar avvikelserna', () => {
  const state = baseState({
    incomes: [monthly('csn', 1250, { endMonth: '2027-05' }), once('sommarjobb', 15000, '2027-06')],
    expenses: [
      monthly('box', 400, { overrides: { '2027-07': 0, '2027-08': 400 } }),
      monthly('gym', 300, { startMonth: '2027-08' }),
    ],
  });
  const kinds = (month) => monthChanges(state, month).map((c) => `${c.kind}:${c.item.id}`).sort();
  assert.deepEqual(kinds('2027-06'), ['end:csn', 'once:sommarjobb']);
  assert.deepEqual(kinds('2027-07'), ['override:box']);
  assert.deepEqual(kinds('2027-08'), ['start:gym']); // override med samma belopp räknas inte
  assert.deepEqual(kinds('2027-09'), []);
});

test('niceTicks ger jämna steg som täcker maxvärdet', () => {
  assert.deepEqual(niceTicks(1405), { top: 1500, ticks: [0, 500, 1000, 1500] });
  assert.deepEqual(niceTicks(6000), { top: 6000, ticks: [0, 2000, 4000, 6000] });
  assert.deepEqual(niceTicks(0).ticks, [0, 50, 100]);
});
