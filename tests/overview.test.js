/*
 * Tester för startsidans beräkningar (computeOverview, monthBudget).
 * Kalender som används:
 *   2027-01-01 är en fredag, 2027-01-04 en måndag.
 *   2027-02-01 är en måndag (februari har 28 dagar).
 *   2027-03-29 är en måndag, 2027-03-31 en onsdag.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeOverview, monthBudget } from '../js/budget.js';
import { weekdayIndex, startOfWeek, addDays, dayLabel } from '../js/dates.js';

const buy = (date, amount) => ({ date, amount });

test('datumhjälpare: veckor börjar på måndag', () => {
  assert.equal(weekdayIndex('2027-01-04'), 0); // måndag
  assert.equal(weekdayIndex('2027-01-03'), 6); // söndag
  assert.equal(startOfWeek('2027-01-01'), '2026-12-28');
  assert.equal(startOfWeek('2027-01-04'), '2027-01-04');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2027-03-27', 2), '2027-03-29'); // över sommartid
  assert.equal(dayLabel('2026-12-07'), 'mån 7 dec');
});

test('inga köp: jämn fördelning', () => {
  // 3100 kr / 31 dagar = 100 kr/dag. Månaden börjar på fredag → första veckan fre–sön = 3 dagar.
  const o = computeOverview({ flex: 3100, purchases: [], today: '2027-01-01' });
  assert.equal(o.dailyRate, 100);
  assert.equal(o.todayRemaining, 100);
  assert.equal(o.weekStart, '2027-01-01'); // inte 28 december
  assert.equal(o.weekEnd, '2027-01-03');
  assert.equal(o.weekBudget, 300);
  assert.equal(o.weekRemaining, 300);
  assert.equal(o.daysLeft, 31);
  assert.equal(o.monthRemaining, 3100);
  assert.equal(o.weekOver, false);
});

test('mitt i veckan med köp före och under veckan', () => {
  const purchases = [
    buy('2027-01-02', 200), // före veckan
    buy('2027-01-04', 150), // måndag denna vecka
    buy('2027-01-06', 30),  // idag
    buy('2026-12-31', 999), // annan månad – ska ignoreras
  ];
  const o = computeOverview({ flex: 3100, purchases, today: '2027-01-06' });
  // veckobudget = (3100 − 200) / 28 dagar kvar från måndag × 7 = 725
  assert.equal(o.weekBudget, 725);
  assert.equal(o.spentWeek, 180);
  assert.equal(o.weekRemaining, 545);
  // dagsbelopp = (3100 − 350) / 26 = 105,77; veckans takt = (725 − 150) / 5 = 115 → min = 105,77
  assert.equal(o.dailyRate, 106);
  assert.equal(o.todayBudget, 106);
  assert.equal(o.todayRemaining, 76); // 105,77 − 30
  assert.equal(o.spentMonth, 380);
  assert.equal(o.monthRemaining, 2720);
  assert.equal(o.daysLeft, 26);
});

test('veckobudget överskriden → varning och negativt kvar idag', () => {
  // 700 kr i februari (28 dagar) → 175 kr/vecka. 300 kr på måndagen.
  const o = computeOverview({ flex: 700, purchases: [buy('2027-02-01', 300)], today: '2027-02-03' });
  assert.equal(o.weekBudget, 175);
  assert.equal(o.weekRemaining, -125);
  assert.equal(o.weekOver, true);
  // Månaden räcker till 15 kr/dag, men veckan är redan slut: (175 − 300) / 5 = −25
  assert.equal(o.todayBudget, -25);
  assert.equal(o.todayOver, true);
});

test('månadsskifte mitt i veckan: sista veckan klipps vid månadens slut', () => {
  const o = computeOverview({ flex: 3100, purchases: [], today: '2027-03-31' });
  assert.equal(o.weekStart, '2027-03-29');
  assert.equal(o.weekEnd, '2027-03-31'); // inte söndag 4 april
  assert.equal(o.daysLeft, 1);
  // Allt som är kvar av månaden får användas de tre sista dagarna
  assert.equal(o.weekBudget, 3100);
  assert.equal(o.todayRemaining, 3100);
});

test('köp i början av veckan som tillhör förra månaden räknas inte', () => {
  // Måndag 29 mars köp, idag torsdag 1 april → ny månad, ny vecka (tor–sön)
  const o = computeOverview({ flex: 3000, purchases: [buy('2027-03-29', 500)], today: '2027-04-01' });
  assert.equal(o.weekStart, '2027-04-01');
  assert.equal(o.weekEnd, '2027-04-04');
  assert.equal(o.spentWeek, 0);
  assert.equal(o.weekBudget, 400); // 3000 / 30 × 4
});

test('negativ rörlig budget ger negativa belopp och varning', () => {
  const o = computeOverview({ flex: -500, purchases: [], today: '2027-01-04' });
  assert.ok(o.dailyRate < 0);
  assert.ok(o.weekRemaining < 0);
  assert.equal(o.weekOver, true);
  assert.equal(o.monthRemaining, -500);
});

test('sista dagen i månaden: allt som är kvar gäller idag', () => {
  const o = computeOverview({ flex: 1000, purchases: [buy('2027-02-10', 600)], today: '2027-02-28' });
  assert.equal(o.daysLeft, 1);
  assert.equal(o.dailyRate, 400);
  assert.equal(o.todayRemaining, 400);
});

test('monthBudget: inkomster − fasta poster + överfört', () => {
  const item = (amount) => ({ amount, recurrence: 'monthly', overrides: {} });
  const state = {
    incomes: [item(1250), item(850)],
    expenses: [item(45), item(250), item(400)],
    months: { '2027-01': { carryOver: 120 } },
  };
  assert.equal(monthBudget(state, '2026-12').flex, 1405);
  assert.equal(monthBudget(state, '2027-01').flex, 1525);
  assert.equal(monthBudget(state, '2027-01').carryOver, 120);
});
