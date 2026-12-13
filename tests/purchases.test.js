import { test } from 'node:test';
import assert from 'node:assert/strict';
import { purchasesInMonth, spendingByCategory } from '../js/budget.js';
import { normalizePurchase, FALLBACK_CATEGORY_ID } from '../js/model.js';

const p = (date, amount, categoryId, createdAt = `${date}T12:00:00Z`) => ({ date, amount, categoryId, createdAt });

const purchases = [
  p('2026-12-01', 100, 'mat'),
  p('2026-12-05', 50, 'noje'),
  p('2026-12-05', 30, 'mat', '2026-12-05T18:00:00Z'),
  p('2026-11-30', 999, 'mat'),
  p('2027-01-01', 999, 'noje'),
];

test('purchasesInMonth: bara rätt månad, nyaste först', () => {
  const list = purchasesInMonth(purchases, '2026-12');
  assert.deepEqual(list.map((x) => x.amount), [30, 50, 100]); // samma dag: senast registrerat först
});

test('spendingByCategory: summa och andel per kategori, störst först', () => {
  const rows = spendingByCategory(purchases, '2026-12');
  assert.deepEqual(rows.map((r) => [r.categoryId, r.amount]), [['mat', 130], ['noje', 50]]);
  assert.equal(Math.round(rows[0].share * 100), 72);
  assert.equal(rows.reduce((s, r) => s + r.share, 0), 1);
});

test('spendingByCategory: tom månad ger tom lista', () => {
  assert.deepEqual(spendingByCategory(purchases, '2025-01'), []);
});

test('normalizePurchase: avrundar belopp, okänd kategori blir Övrigt, saknat datum blir idag', () => {
  const now = new Date(2026, 11, 13, 10, 0);
  const result = normalizePurchase(
    { amount: '45.4', categoryId: 'finns-inte', note: '  Kaffe ' },
    { categoryIds: new Set(['mat', FALLBACK_CATEGORY_ID]), now }
  );
  assert.equal(result.amount, 45);
  assert.equal(result.categoryId, FALLBACK_CATEGORY_ID);
  assert.equal(result.note, 'Kaffe');
  assert.equal(result.date, '2026-12-13');
  assert.ok(result.id);
});
