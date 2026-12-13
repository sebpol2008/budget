/*
 * Tester för månadsbytet. Grundläge: inkomster 2 100, fasta poster 695.
 * Sparmål Körkort 6 000 kr till 1 juni 2027 → 1 000 kr/mån.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingMonths, monthCloseSummary, closingSurplus, planMonthClose, monthBudget } from '../js/budget.js';
import { normalizeState } from '../js/model.js';

const monthly = (id, amount) => ({ id, name: id, amount, recurrence: 'monthly', startMonth: null, endMonth: null, overrides: {} });

function makeState(extra = {}) {
  return {
    activeMonth: '2026-11',
    incomes: [monthly('csn', 1250), monthly('peng', 850)],
    expenses: [monthly('ko', 45), monthly('ai', 250), monthly('box', 400)],
    goals: [{ id: 'k', name: 'Körkort', target: 6000, deadline: '2027-06-01', startSaved: 0, priority: 0, createdMonth: '2026-11' }],
    savings: [],
    purchases: [
      { date: '2026-11-03', amount: 150, categoryId: 'mat' },
      { date: '2026-11-20', amount: 100, categoryId: 'noje' },
      { date: '2026-12-01', amount: 999, categoryId: 'mat' }, // ny månad – räknas inte
    ],
    months: {},
    settings: { minFlexBudget: 0, savingsDistribution: 'even' },
    ...extra,
  };
}

test('pendingMonths: alla passerade månader, äldst först', () => {
  assert.deepEqual(pendingMonths(makeState(), '2026-11'), []);
  assert.deepEqual(pendingMonths(makeState(), '2026-12'), ['2026-11']);
  assert.deepEqual(pendingMonths(makeState(), '2027-02'), ['2026-11', '2026-12', '2027-01']);
});

test('summering: planerat sparande som saknas', () => {
  // Plan i november: 6000 / 7 mån (nov–maj) = 858 (avrundat uppåt för första månaden)
  const state = makeState({ savings: [{ id: 's', goalId: 'k', month: '2026-11', amount: 400 }] });
  const s = monthCloseSummary(state, '2026-11');
  assert.equal(s.income, 2100);
  assert.equal(s.fixed, 695);
  assert.equal(s.spent, 250);
  assert.equal(s.saved, 400);
  assert.equal(s.missingSavings.length, 1);
  assert.equal(s.missingSavings[0].planned, 858);
  assert.equal(s.missingSavings[0].missing, 458);
});

test('överskott beror på om man bekräftar planerat sparande', () => {
  const state = makeState({ savings: [{ id: 's', goalId: 'k', month: '2026-11', amount: 400 }] });
  const s = monthCloseSummary(state, '2026-11');
  assert.equal(closingSurplus(s, []), 2100 - 695 - 250 - 400);        // 755
  assert.equal(closingSurplus(s, ['k']), 2100 - 695 - 250 - 400 - 458); // 297
});

test('för över överskott till nästa månad', () => {
  const state = makeState();
  const r = planMonthClose(state, '2026-11', { confirmedGoalIds: ['k'], action: 'carry' });
  assert.equal(r.surplus, 2100 - 695 - 250 - 858);
  assert.equal(r.nextMonth, '2026-12');
  assert.equal(r.carryOver, r.surplus);
  assert.deepEqual(r.newSavings, [{ goalId: 'k', month: '2026-11', amount: 858 }]);
  assert.equal(r.record.action, 'carry');

  // Så som store.js tillämpar resultatet:
  state.savings.push(...r.newSavings);
  state.months['2026-12'] = { carryOver: r.carryOver };
  state.activeMonth = '2026-12';
  assert.equal(monthBudget(state, '2026-12').carryOver, 297);
  // Körkort har nu 858 sparat; december–maj (6 mån) delar på 5142 → 857
  assert.equal(monthBudget(state, '2026-12').savings, 857);
  // Den avslutade månaden visar faktiskt sparande
  assert.equal(monthBudget(state, '2026-11').savings, 858);
});

test('lägg överskottet på ett sparmål', () => {
  const r = planMonthClose(makeState(), '2026-11', { confirmedGoalIds: [], action: 'goal', goalId: 'k' });
  assert.equal(r.surplus, 1155);
  assert.equal(r.carryOver, 0);
  assert.deepEqual(r.newSavings, [{ goalId: 'k', month: '2026-11', amount: 1155 }]);
});

test('allmänt sparande', () => {
  const r = planMonthClose(makeState(), '2026-11', { action: 'general' });
  assert.deepEqual(r.newSavings, [{ goalId: null, month: '2026-11', amount: 1155 }]);
  assert.equal(r.record.action, 'general');
});

test('okänt mål → allmänt sparande', () => {
  const r = planMonthClose(makeState(), '2026-11', { action: 'goal', goalId: 'finns-inte' });
  assert.equal(r.record.action, 'general');
  assert.equal(r.newSavings[0].goalId, null);
});

test('underskott: dras av från nästa månad eller nollställs, kan aldrig "sparas"', () => {
  const state = makeState({ purchases: [{ date: '2026-11-10', amount: 2000, categoryId: 'mat' }] });
  const carry = planMonthClose(state, '2026-11', { action: 'carry' });
  assert.equal(carry.surplus, 2100 - 695 - 2000); // −595
  assert.equal(carry.carryOver, -595);

  const save = planMonthClose(state, '2026-11', { action: 'general' });
  assert.equal(save.record.action, 'reset');
  assert.deepEqual(save.newSavings, []);
  assert.equal(save.carryOver, 0);
});

test('överfört från förra månaden räknas in i överskottet', () => {
  const state = makeState({ months: { '2026-11': { carryOver: 200 } } });
  assert.equal(planMonthClose(state, '2026-11', { action: 'carry' }).surplus, 1355);
});

test('normalizeState behåller giltig månadsdata och städar bort skräp', () => {
  const state = normalizeState({
    months: {
      '2026-11': { closed: true, surplus: '297', action: 'carry' },
      '2026-12': { carryOver: 297.4 },
      'hej': { carryOver: 5 },
      '2027-01': { carryOver: 0 },
    },
  });
  assert.deepEqual(state.months, {
    '2026-11': { closed: true, surplus: 297, action: 'carry', goalId: null },
    '2026-12': { carryOver: 297 },
  });
});
