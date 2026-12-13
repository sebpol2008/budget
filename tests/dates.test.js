import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  monthKey, dateKey, addMonths, monthsBetween, monthRange, daysInMonth,
  monthLabel, isMonthKey,
} from '../js/dates.js';

test('monthKey och dateKey använder lokal tid', () => {
  const d = new Date(2026, 11, 5); // 5 december 2026 (månader räknas från 0 i Date)
  assert.equal(monthKey(d), '2026-12');
  assert.equal(dateKey(d), '2026-12-05');
});

test('addMonths över årsskifte, framåt och bakåt', () => {
  assert.equal(addMonths('2026-11', 3), '2027-02');
  assert.equal(addMonths('2027-01', -1), '2026-12');
  assert.equal(addMonths('2026-12', 0), '2026-12');
  assert.equal(addMonths('2026-12', 24), '2028-12');
});

test('monthsBetween', () => {
  assert.equal(monthsBetween('2026-12', '2027-06'), 6);
  assert.equal(monthsBetween('2027-06', '2026-12'), -6);
  assert.equal(monthsBetween('2026-12', '2026-12'), 0);
});

test('monthRange ger rätt antal månader i följd', () => {
  assert.deepEqual(monthRange('2026-11', 3), ['2026-11', '2026-12', '2027-01']);
});

test('daysInMonth hanterar skottår', () => {
  assert.equal(daysInMonth('2027-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(daysInMonth('2026-12'), 31);
  assert.equal(daysInMonth('2027-04'), 30);
});

test('monthLabel på svenska', () => {
  assert.equal(monthLabel('2027-03'), 'mars 2027');
  assert.equal(monthLabel('2027-05', { short: true }), 'maj 2027');
  assert.equal(monthLabel('2027-10', { withYear: false }), 'oktober');
});

test('isMonthKey', () => {
  assert.ok(isMonthKey('2027-01'));
  assert.ok(!isMonthKey('2027-13'));
  assert.ok(!isMonthKey('2027-1'));
  assert.ok(!isMonthKey(null));
});
