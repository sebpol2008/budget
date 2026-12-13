/*
 * dates.js – Hjälpfunktioner för månader och datum.
 *
 * En månad representeras överallt i appen som en textnyckel "ÅÅÅÅ-MM",
 * t.ex. "2027-03". Fördelen: nycklarna kan jämföras direkt som text
 * ("2027-03" < "2027-11") och fungerar bra i JSON och som objektnycklar.
 * Datum representeras som "ÅÅÅÅ-MM-DD".
 */

export const MONTH_NAMES = [
  'januari', 'februari', 'mars', 'april', 'maj', 'juni',
  'juli', 'augusti', 'september', 'oktober', 'november', 'december',
];
export const MONTH_SHORT = [
  'jan', 'feb', 'mar', 'apr', 'maj', 'jun',
  'jul', 'aug', 'sep', 'okt', 'nov', 'dec',
];

const pad = (n) => String(n).padStart(2, '0');

/** Date → "2026-12" (lokal tid) */
export function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

/** Date → "2026-12-13" (lokal tid) */
export function dateKey(date = new Date()) {
  return `${monthKey(date)}-${pad(date.getDate())}`;
}

export function isMonthKey(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value);
}

/** "2027-03" → { year: 2027, month: 3 }  (month 1–12) */
export function parseMonthKey(key) {
  const [year, month] = key.split('-').map(Number);
  return { year, month };
}

/** "2026-11" + 3 → "2027-02". Fungerar även bakåt med negativa tal. */
export function addMonths(key, count) {
  const { year, month } = parseMonthKey(key);
  const index = year * 12 + (month - 1) + count;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** Antal månader från a till b: ("2026-12", "2027-03") → 3 */
export function monthsBetween(a, b) {
  const pa = parseMonthKey(a);
  const pb = parseMonthKey(b);
  return (pb.year - pa.year) * 12 + (pb.month - pa.month);
}

/** ["2026-12", "2027-01", …] – count stycken med start på start */
export function monthRange(start, count) {
  return Array.from({ length: count }, (_, i) => addMonths(start, i));
}

export function daysInMonth(key) {
  const { year, month } = parseMonthKey(key);
  return new Date(year, month, 0).getDate(); // dag 0 i nästa månad = sista dagen i denna
}

// ---------- Dagar ----------
// Datumräkning görs i UTC så att sommartid aldrig ger 23- eller 25-timmarsdygn.

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_SHORT = ['mån', 'tis', 'ons', 'tor', 'fre', 'lör', 'sön'];

function utcFromDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function dateKeyFromUtc(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** "2026-12-30" + 3 → "2027-01-02" */
export function addDays(key, count) {
  return dateKeyFromUtc(utcFromDateKey(key) + count * DAY_MS);
}

/** Veckodag med måndag = 0 … söndag = 6 (svensk vecka). */
export function weekdayIndex(key) {
  const sundayFirst = new Date(utcFromDateKey(key)).getUTCDay(); // söndag = 0
  return (sundayFirst + 6) % 7;
}

/** Måndagen i samma vecka som key. */
export function startOfWeek(key) {
  return addDays(key, -weekdayIndex(key));
}

/** "2026-12-07" → "mån 7 dec" */
export function dayLabel(key) {
  const [, m, d] = key.split('-').map(Number);
  return `${WEEKDAY_SHORT[weekdayIndex(key)]} ${d} ${MONTH_SHORT[m - 1]}`;
}

/** "2027-03" → "mars 2027", eller "mar 2027" med short: true */
export function monthLabel(key, { short = false, withYear = true } = {}) {
  if (!isMonthKey(key)) return '';
  const { year, month } = parseMonthKey(key);
  const name = (short ? MONTH_SHORT : MONTH_NAMES)[month - 1];
  return withYear ? `${name} ${year}` : name;
}

/** "2027-06-01" → "1 jun 2027" */
export function dateLabel(key) {
  if (!key) return '';
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MONTH_SHORT[m - 1]} ${y}`;
}
