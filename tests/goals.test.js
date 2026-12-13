/*
 * Tester för sparmålen (planGoals m.fl.).
 * Grundläge: inkomster 2 100 kr, fasta poster 695 kr → 1 405 kr utrymme/månad.
 * Innevarande månad: december 2026.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planGoals, savingMonths, distributeEvenly, distributeByCapacity,
  monthBudget, forecast, savingsNeedByMonth,
} from '../js/budget.js';

const monthly = (id, amount, extra = {}) => ({ id, name: id, amount, recurrence: 'monthly', startMonth: null, endMonth: null, overrides: {}, ...extra });
const once = (id, amount, month) => ({ id, name: id, amount, recurrence: 'once', month, overrides: {} });
const goal = (id, target, deadline, extra = {}) => ({ id, name: id, target, deadline, startSaved: 0, priority: 0, createdMonth: '2026-12', ...extra });

function makeState(extra = {}) {
  return {
    activeMonth: '2026-12',
    incomes: [monthly('csn', 1250), monthly('peng', 850)],
    expenses: [monthly('ko', 45), monthly('ai', 250), monthly('box', 400)],
    goals: [],
    savings: [],
    months: {},
    settings: { minFlexBudget: 0, savingsDistribution: 'even' },
    ...extra,
  };
}
const withSettings = (state, patch) => ({ ...state, settings: { ...state.settings, ...patch } });

// ---------- Hjälpfunktioner

test('savingMonths: månader som tar slut senast på deadline', () => {
  assert.deepEqual(savingMonths('2027-06-01', '2026-12'), ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
  assert.equal(savingMonths('2027-06-30', '2026-12').length, 7);
  assert.deepEqual(savingMonths('2026-12-20', '2026-12'), ['2026-12']); // deadline senare denna månad
  assert.deepEqual(savingMonths('2026-10-01', '2026-12'), []);            // passerad
  assert.deepEqual(savingMonths(null, '2026-12'), []);
});

test('distributeEvenly: summan stämmer exakt', () => {
  assert.deepEqual(distributeEvenly(1000, 3), [334, 333, 333]);
  assert.deepEqual(distributeEvenly(0, 2), [0, 0]);
  assert.deepEqual(distributeEvenly(500, 0), []);
});

test('distributeByCapacity: proportionellt, negativt utrymme = 0, null om det inte räcker', () => {
  assert.deepEqual(distributeByCapacity(300, [100, 200, -50]), [100, 200, 0]);
  assert.deepEqual(distributeByCapacity(100, [100, 100, 100]).reduce((a, b) => a + b), 100);
  assert.equal(distributeByCapacity(500, [100, 100]), null);
});

// ---------- Exemplet från uppdraget

test('Körkort 6 000 kr till 1 juni: 1 000 kr/mån i 6 månader', () => {
  const state = makeState({ goals: [goal('korkort', 6000, '2027-06-01')] });
  const [p] = planGoals(state, '2026-12');
  assert.equal(p.months.length, 6);
  assert.equal(p.monthly, 1000);
  assert.deepEqual(p.amounts, [1000, 1000, 1000, 1000, 1000, 1000]);
  assert.equal(p.feasible, true);
  assert.equal(p.behindBy, 0);
  assert.equal(p.projectedMonth, '2027-05');
  // Sparandet dras från den rörliga budgeten
  assert.equal(monthBudget(state, '2026-12').flex, 405);
  assert.equal(monthBudget(state, '2027-05').flex, 405);
  assert.equal(monthBudget(state, '2027-06').flex, 1405);
});

test('redan sparat minskar behovet', () => {
  const state = makeState({ goals: [goal('korkort', 6000, '2027-06-01', { startSaved: 1200 })] });
  const [p] = planGoals(state, '2026-12');
  assert.equal(p.monthly, 800);
  assert.equal(Math.round(p.progress * 100), 20);
});

// ---------- Kantfall

test('mål redan nått: inget planerat sparande', () => {
  const state = makeState({ goals: [goal('korkort', 6000, '2027-06-01', { startSaved: 6000 })] });
  const [p] = planGoals(state, '2026-12');
  assert.equal(p.done, true);
  assert.equal(p.remaining, 0);
  assert.ok(p.amounts.every((a) => a === 0));
  assert.equal(monthBudget(state, '2026-12').flex, 1405);
});

test('deadline har passerat: varning, inget planerat, förslag på ny deadline', () => {
  const state = makeState({ goals: [goal('korkort', 6000, '2026-10-01', { createdMonth: '2026-06' })] });
  const [p] = planGoals(state, '2026-12');
  assert.equal(p.overdue, true);
  assert.equal(p.feasible, false);
  assert.deepEqual(p.months, []);
  assert.equal(monthBudget(state, '2026-12').savings, 0);
  // 6000 / 5 = 1200 ≤ 1405 → 5 månader → sista april
  assert.equal(p.suggestions.deadline, '2027-04-30');
});

test('deadline senare denna månad: hela behovet denna månad', () => {
  const state = makeState({ goals: [goal('present', 500, '2026-12-20')] });
  const [p] = planGoals(state, '2026-12');
  assert.deepEqual(p.amounts, [500]);
  assert.equal(p.feasible, true);
});

test('går inte ihop med minimigräns: varning och förslag', () => {
  const state = withSettings(makeState({ goals: [goal('korkort', 6000, '2027-06-01')] }), { minFlexBudget: 500 });
  const [p] = planGoals(state, '2026-12');
  // Utrymme 1405 − 500 = 905 < 1000
  assert.equal(p.feasible, false);
  assert.equal(p.problems.length, 6);
  assert.equal(p.problems[0].shortfall, 95);
  assert.equal(p.suggestions.deadline, '2027-06-30'); // 6000/7 = 858 ≤ 905
  assert.equal(p.suggestions.target, 5430);           // 905 × 6
  assert.equal(p.suggestions.adaptiveDeadline, null);  // anpassat går inte fortare här
  assert.equal(p.suggestions.adaptiveFits, false);
  assert.equal(p.suggestions.bigExpenses[0].item.id, 'box');
  // Budgeten visar fortfarande planen, så att man ser konsekvensen
  assert.equal(monthBudget(state, '2026-12').flex, 405);
  assert.equal(savingsNeedByMonth(state, '2026-12', 1)[0].belowMin, true);
});

test('månad med negativ budget: jämnt fördelat går inte ihop, anpassat gör det', () => {
  const expenses = [monthly('ko', 45), monthly('ai', 250), monthly('box', 400), once('resa', 2000, '2027-03')];
  const even = makeState({ expenses, goals: [goal('korkort', 6000, '2027-06-01')] });
  const [pe] = planGoals(even, '2026-12');
  assert.equal(pe.feasible, false);
  assert.deepEqual(pe.problems.map((x) => x.month), ['2027-03']);
  assert.equal(pe.suggestions.adaptiveFits, true);

  const adaptive = withSettings(even, { savingsDistribution: 'adaptive' });
  const [pa] = planGoals(adaptive, '2026-12');
  assert.equal(pa.feasible, true);
  assert.equal(pa.mode, 'adaptive');
  assert.equal(pa.plan['2027-03'], 0); // inget sparande i minusmånaden
  assert.equal(pa.amounts.reduce((a, b) => a + b), 6000);
});

test('anpassat: sparar mest den månad det finns mest pengar (sommarjobb)', () => {
  const state = withSettings(makeState({
    incomes: [monthly('csn', 1250), monthly('peng', 850), once('sommarjobb', 15000, '2027-06')],
    goals: [goal('korkort', 6000, '2027-07-01')],
  }), { savingsDistribution: 'adaptive' });
  const [p] = planGoals(state, '2026-12');
  assert.equal(p.amounts.reduce((a, b) => a + b), 6000);
  const max = Math.max(...p.amounts);
  assert.equal(p.plan['2027-06'], max);
  assert.ok(p.plan['2027-06'] > 3 * p.plan['2026-12']);
});

test('för lite sparat förra månaden → rekommendationen räknas om och målet ligger efter', () => {
  const state = makeState({
    activeMonth: '2027-01',
    goals: [goal('korkort', 6000, '2027-06-01')],
    savings: [{ id: 's1', goalId: 'korkort', month: '2026-12', amount: 500 }],
  });
  const [p] = planGoals(state, '2027-01');
  assert.equal(p.months.length, 5);
  assert.equal(p.monthly, 1100); // (6000 − 500) / 5
  assert.equal(p.behindBy, 500); // borde ha sparat 1000
  // Nuvarande takt: 500 kr/mån → 5500 kvar tar 11 månader → nov 2027, för sent
  assert.equal(p.paceSource, 'actual');
  assert.equal(p.pace, 500);
  assert.equal(p.projectedMonth, '2027-11');
  assert.equal(p.projectedLate, true);
  // December (passerad månad) visar faktiskt sparande i budgeten
  assert.equal(monthBudget(state, '2026-12').savings, 500);
});

test('sparat mer än planen denna månad → resten fördelas om', () => {
  const state = makeState({
    goals: [goal('korkort', 6000, '2027-06-01')],
    savings: [{ id: 's1', goalId: 'korkort', month: '2026-12', amount: 1500 }],
  });
  const [p] = planGoals(state, '2026-12');
  assert.deepEqual(p.amounts, [1500, 900, 900, 900, 900, 900]);
  assert.equal(monthBudget(state, '2026-12').savings, 1500);
});

test('förslag: anpassat sparande ger tidigare deadline än jämnt när en månad är tight', () => {
  const expenses = [monthly('ko', 45), monthly('ai', 250), monthly('box', 400), once('resa', 1400, '2027-01')];
  const state = makeState({ expenses, goals: [goal('korkort', 6000, '2027-04-01')] });
  const [p] = planGoals(state, '2026-12');
  assert.equal(p.feasible, false);
  // Jämnt: januari har bara 5 kr utrymme → det dröjer länge. Anpassat: 1405×4 + 5 ≥ 6000 → maj.
  assert.equal(p.suggestions.adaptiveDeadline, '2027-05-31');
  assert.ok(p.suggestions.deadline === null || p.suggestions.deadline > '2027-05-31');
});

test('flera mål: prioritet bestämmer vem som får utrymmet först', () => {
  const a = goal('a', 6000, '2027-06-01', { priority: 0 }); // 1000/mån
  const b = goal('b', 3000, '2027-06-01', { priority: 1 }); // 500/mån
  const [pa, pb] = planGoals(makeState({ goals: [a, b] }), '2026-12');
  assert.equal(pa.feasible, true);
  assert.equal(pb.feasible, false); // bara 405 kvar
  assert.equal(pb.problems[0].shortfall, 95);

  const swapped = planGoals(makeState({ goals: [{ ...a, priority: 1 }, { ...b, priority: 0 }] }), '2026-12');
  assert.equal(swapped[0].goal.id, 'b');
  assert.equal(swapped[0].feasible, true);
  assert.equal(swapped[1].feasible, false);

  // Totalt sparbehov per månad
  const need = savingsNeedByMonth(makeState({ goals: [a, b] }), '2026-12', 7);
  assert.equal(need[0].savings, 1500);
  assert.equal(need[0].flex, -95);
  assert.equal(need[6].savings, 0);
});

test('allmänt sparande (utan mål) dras från budgeten och minskar utrymmet', () => {
  const state = makeState({
    goals: [goal('korkort', 6000, '2027-06-01')],
    savings: [{ id: 's1', goalId: null, month: '2026-12', amount: 300 }],
  });
  assert.equal(monthBudget(state, '2026-12').savings, 1300);
  assert.equal(planGoals(state, '2026-12')[0].feasible, true); // 1405 − 300 = 1105 ≥ 1000
});

test('forecast: totalt sparat växer med planen', () => {
  const state = makeState({ goals: [goal('korkort', 6000, '2027-06-01', { startSaved: 600 })] });
  const rows = forecast(state, '2026-12', 8);
  assert.deepEqual(rows.map((r) => r.cumulativeSaved), [1500, 2400, 3300, 4200, 5100, 6000, 6000, 6000]);
});
