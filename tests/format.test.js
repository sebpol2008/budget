// Kör alla tester från projektmappen: node --test   (hittar alla *.test.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatKr, formatNumber, parseKr } from '../js/format.js';

const NBSP = ' ';

test('formatKr: tusentalsavgränsare och "kr"', () => {
  assert.equal(formatKr(1205), `1${NBSP}205${NBSP}kr`);
  assert.equal(formatKr(0), `0${NBSP}kr`);
  assert.equal(formatKr(999), `999${NBSP}kr`);
  assert.equal(formatKr(1234567), `1${NBSP}234${NBSP}567${NBSP}kr`);
});

test('formatKr: avrundar till hela kronor', () => {
  assert.equal(formatNumber(1204.6), `1${NBSP}205`);
  assert.equal(formatNumber(12.4), '12');
});

test('formatKr: negativa belopp får minustecken', () => {
  assert.equal(formatKr(-1205), `−1${NBSP}205${NBSP}kr`);
});

test('parseKr: tolkar olika skrivsätt', () => {
  assert.equal(parseKr('1250'), 1250);
  assert.equal(parseKr('1 250'), 1250);
  assert.equal(parseKr('1 250 kr'), 1250);
  assert.equal(parseKr('99,50'), 100);
  assert.equal(parseKr(45), 45);
});

test('parseKr: ogiltigt blir null', () => {
  assert.equal(parseKr(''), null);
  assert.equal(parseKr('abc'), null);
  assert.equal(parseKr('12abc'), null);
  assert.equal(parseKr(NaN), null);
});
