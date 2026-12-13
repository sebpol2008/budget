import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentChecklist } from '../js/budget.js';
import { normalizeState } from '../js/model.js';

const monthly = (id, amount, extra = {}) => ({ id, name: id, amount, recurrence: 'monthly', startMonth: null, endMonth: null, overrides: {}, ...extra });

const state = {
  expenses: [
    monthly('Boxning', 400, { overrides: { '2027-07': 0 } }),
    monthly('AI', 250),
    { id: 'Present', name: 'Present', amount: 300, recurrence: 'once', month: '2027-03', overrides: {} },
  ],
  months: { '2026-12': { paid: ['AI'] } },
};

test('checklista: bara poster som ska betalas den månaden, med betald-status', () => {
  const list = paymentChecklist(state, '2026-12');
  assert.deepEqual(list.rows.map((r) => [r.item.id, r.amount, r.paid]), [['AI', 250, true], ['Boxning', 400, false]]);
  assert.equal(list.paidCount, 1);
  assert.equal(list.total, 650);
  assert.equal(list.unpaidAmount, 400);
});

test('checklista: engångspost bara sin månad, hoppad månad syns inte, ny månad = inget betalt', () => {
  assert.deepEqual(paymentChecklist(state, '2027-03').rows.map((r) => r.item.id), ['AI', 'Boxning', 'Present']);
  assert.deepEqual(paymentChecklist(state, '2027-07').rows.map((r) => r.item.id), ['AI']);
  assert.equal(paymentChecklist(state, '2027-01').paidCount, 0);
});

test('normalizeState behåller betalda poster och städar dubbletter/skräp', () => {
  const s = normalizeState({ months: { '2026-12': { paid: ['a', 'a', 5, 'b'] }, '2027-01': { paid: [] } } });
  assert.deepEqual(s.months, { '2026-12': { paid: ['a', 'b'] } });
});
