import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountForMonth, totalForMonth, itemStatus } from '../js/budget.js';

const monthly = (amount, extra = {}) => ({ amount, recurrence: 'monthly', startMonth: null, endMonth: null, overrides: {}, ...extra });
const once = (amount, month) => ({ amount, recurrence: 'once', month, overrides: {} });

test('återkommande post gäller varje månad', () => {
  const csn = monthly(1250);
  assert.equal(amountForMonth(csn, '2026-12'), 1250);
  assert.equal(amountForMonth(csn, '2030-06'), 1250);
});

test('återkommande post med start- och slutmånad (båda inklusive)', () => {
  const item = monthly(400, { startMonth: '2027-01', endMonth: '2027-05' });
  assert.equal(amountForMonth(item, '2026-12'), 0);
  assert.equal(amountForMonth(item, '2027-01'), 400);
  assert.equal(amountForMonth(item, '2027-05'), 400);
  assert.equal(amountForMonth(item, '2027-06'), 0);
});

test('engångspost gäller bara sin månad', () => {
  const summerJob = once(15000, '2027-06');
  assert.equal(amountForMonth(summerJob, '2027-06'), 15000);
  assert.equal(amountForMonth(summerJob, '2027-07'), 0);
});

test('avvikande belopp (override) en enskild månad', () => {
  const item = monthly(400, { overrides: { '2027-07': 0, '2027-08': 200 } });
  assert.equal(amountForMonth(item, '2027-06'), 400);
  assert.equal(amountForMonth(item, '2027-07'), 0);
  assert.equal(amountForMonth(item, '2027-08'), 200);
});

test('override utanför start/slut ignoreras', () => {
  const item = monthly(400, { endMonth: '2027-03', overrides: { '2027-05': 999 } });
  assert.equal(amountForMonth(item, '2027-05'), 0);
});

test('totalForMonth: exemplet ur uppdraget', () => {
  const incomes = [monthly(1250), monthly(850)];
  const expenses = [monthly(45), monthly(250), monthly(400)];
  assert.equal(totalForMonth(incomes, '2026-12'), 2100);
  assert.equal(totalForMonth(expenses, '2026-12'), 695);
  assert.equal(totalForMonth([], '2026-12'), 0);
});

test('itemStatus', () => {
  assert.equal(itemStatus(monthly(1), '2026-12'), 'active');
  assert.equal(itemStatus(monthly(1, { startMonth: '2027-02' }), '2026-12'), 'upcoming');
  assert.equal(itemStatus(monthly(1, { endMonth: '2026-11' }), '2026-12'), 'ended');
  assert.equal(itemStatus(once(1, '2026-12'), '2026-12'), 'active');
  assert.equal(itemStatus(once(1, '2027-03'), '2026-12'), 'upcoming');
  assert.equal(itemStatus(once(1, '2026-01'), '2026-12'), 'ended');
});
