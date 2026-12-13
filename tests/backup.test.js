import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackup, parseBackup, backupStatus } from '../js/backup.js';
import { normalizeState, exampleItems } from '../js/model.js';

const now = new Date('2026-12-13T12:00:00Z');

test('export → import ger tillbaka samma data', () => {
  const state = normalizeState({
    ...exampleItems(),
    purchases: [{ date: '2026-12-10', amount: 89, categoryId: 'mat', note: 'Lunch' }],
    goals: [{ name: 'Körkort', target: 6000, deadline: '2027-06-01' }],
  }, now);
  const text = JSON.stringify(createBackup(state, now));
  const result = parseBackup(text, now);
  assert.deepEqual(result.state, state);
  assert.equal(result.exportedAt, '2026-12-13T12:00:00.000Z');
});

test('backupfilen har ett omslag med app-namn och version', () => {
  const backup = createBackup(normalizeState({}, now), now);
  assert.equal(backup.app, 'studentbudget');
  assert.equal(backup.schemaVersion, 1);
  assert.ok(backup.data.categories);
});

test('import: trasiga eller fel filer ger begripliga fel', () => {
  assert.throws(() => parseBackup('inte json'), /giltig JSON/);
  assert.throws(() => parseBackup('null'), /ingen data/);
  assert.throws(() => parseBackup('{"hej": 1}'), /inte ut som en backup/);
  assert.throws(
    () => parseBackup(JSON.stringify({ app: 'studentbudget', schemaVersion: 99, data: { incomes: [] } })),
    /nyare version/
  );
});

test('import: "naken" state utan omslag fungerar också, och städas', () => {
  const { state, exportedAt } = parseBackup(JSON.stringify({ incomes: [{ name: 'CSN', amount: '1250' }] }), now);
  assert.equal(state.incomes[0].amount, 1250);
  assert.equal(state.categories.length, 5);
  assert.equal(exportedAt, null);
});

test('påminnelse efter mer än 30 dagar', () => {
  const day = (n) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000).toISOString();
  assert.deepEqual(backupStatus({ lastExportAt: day(10) }, now), { days: 10, due: false, never: false });
  assert.equal(backupStatus({ lastExportAt: day(30) }, now).due, false);
  assert.equal(backupStatus({ lastExportAt: day(31) }, now).due, true);
  // Aldrig exporterat: räkna från första användningen
  assert.deepEqual(backupStatus({ lastExportAt: null, firstUseAt: day(45) }, now), { days: 45, due: true, never: true });
  assert.equal(backupStatus({ lastExportAt: null, firstUseAt: day(5) }, now).due, false);
});
