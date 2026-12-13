/*
 * format.js – Formatering och tolkning av belopp.
 *
 * Alla belopp i appen är hela kronor (heltal). Vi formaterar som "1 205 kr"
 * med ett hårt mellanslag ( ) så att beloppet aldrig radbryts mitt i.
 */

const NBSP = ' ';
const MINUS = '−'; // typografiskt minustecken "−"

/** 1205 → "1 205", -40 → "−40" */
export function formatNumber(value) {
  const rounded = Math.round(Number(value) || 0);
  const digits = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, NBSP); // mellanslag var tredje siffra
  return (rounded < 0 ? MINUS : '') + digits;
}

/** 1205 → "1 205 kr" */
export function formatKr(value) {
  return `${formatNumber(value)}${NBSP}kr`;
}

/**
 * Tolkar det användaren skrivit: "1 250", "1250 kr", "99,50" → heltal.
 * Returnerar null om texten inte är ett giltigt belopp.
 */
export function parseKr(input) {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? Math.round(input) : null;
  }
  const cleaned = String(input ?? '')
    .replace(/[\s ]/g, '')
    .replace(/kr$/i, '')
    .replace(',', '.')
    .replace(MINUS, '-');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned));
}
