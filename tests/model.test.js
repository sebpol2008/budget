import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState, normalizeState, normalizeItem, FALLBACK_CATEGORY_ID } from '../js/model.js';

const today = new Date(2026, 11, 13);

test('standardläget har de fem förvalda kategorierna', () => {
  const state = createDefaultState(today);
  assert.deepEqual(state.categories.map((c) => c.name), ['Mat', 'Nöje', 'Kläder', 'Transport', 'Övrigt']);
  assert.equal(state.activeMonth, '2026-12');
});

test('normalizeState klarar tomt/trasigt indata', () => {
  for (const raw of [null, undefined, 'hej', 42, [], {}]) {
    const state = normalizeState(raw, today);
    assert.deepEqual(state.incomes, []);
    assert.equal(state.categories.length, 5);
    assert.equal(state.settings.savingsDistribution, 'even');
  }
});

test('normalizeState är stabil (normalisera två gånger = samma resultat)', () => {
  const once = normalizeState({
    incomes: [{ id: 'a', name: 'CSN', amount: 1250 }],
    expenses: [{ id: 'b', name: 'Gym', amount: 300, categoryId: 'noje' }],
  }, today);
  assert.deepEqual(normalizeState(once, today), once);
});

test('okänd kategori på en fast post blir Övrigt', () => {
  const state = normalizeState({ expenses: [{ name: 'X', amount: 10, categoryId: 'finns-inte' }] }, today);
  assert.equal(state.expenses[0].categoryId, FALLBACK_CATEGORY_ID);
});

test('Övrigt läggs tillbaka om den saknas', () => {
  const state = normalizeState({ categories: [{ id: 'mat', name: 'Mat' }] }, today);
  assert.ok(state.categories.some((c) => c.id === FALLBACK_CATEGORY_ID));
});

test('normalizeItem: belopp avrundas, negativa blir 0, ogiltiga månader rensas', () => {
  const item = normalizeItem({ name: '  Boxning ', amount: '399.6', startMonth: 'hej', endMonth: '2027-05' });
  assert.equal(item.name, 'Boxning');
  assert.equal(item.amount, 400);
  assert.equal(item.startMonth, null);
  assert.equal(item.endMonth, '2027-05');
  assert.equal(normalizeItem({ name: 'x', amount: -50 }).amount, 0);
});

test('normalizeItem: engångspost utan månad får aktuell månad', () => {
  const item = normalizeItem({ name: 'Present', amount: 300, recurrence: 'once' }, { currentMonth: '2027-03' });
  assert.equal(item.month, '2027-03');
  assert.equal(item.startMonth, null);
});
