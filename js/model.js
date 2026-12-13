/*
 * model.js – Datamodellen: hur all data ser ut.
 *
 * Hela appens data är ETT objekt ("state"). Det sparas som en enhet,
 * exporteras som en JSON-fil och kan senare skickas till en server.
 *
 * {
 *   schemaVersion: 1,
 *   updatedAt:  1734000000000      senaste ändring (millisekunder), för synk
 *   incomes:    [Post]         inkomster (CSN, månadspeng …)
 *   expenses:   [Post]         fasta poster (har även categoryId)
 *   categories: [{ id, name, builtin }]
 *   purchases:  [{ id, amount, categoryId, note, date, createdAt }]   rörliga köp
 *   goals:      [{ id, name, target, deadline, startSaved, priority, createdMonth }]
 *               deadline "ÅÅÅÅ-MM-DD", startSaved = redan sparat när målet skapades,
 *               priority 0 = viktigast
 *   savings:    [{ id, goalId, month, amount, date }]   faktiskt sparande
 *   months:     { "ÅÅÅÅ-MM": { carryOver, paid, closed, surplus, action, goalId } }
 *               carryOver = överfört FRÅN förra månaden (kan vara negativt)
 *               paid = id:n på fasta poster som är markerade som betalda
 *               closed/surplus/action = vad som hände när månaden avslutades
 *   activeMonth: "ÅÅÅÅ-MM"             månaden appen räknar på (steg 7)
 *   settings:   { minFlexBudget, savingsDistribution, lastExportAt, firstUseAt }
 * }
 *
 * Post = {
 *   id, name, amount,
 *   recurrence: 'monthly' | 'once',
 *   startMonth, endMonth   (för 'monthly', valfria, "ÅÅÅÅ-MM" eller null)
 *   month                  (för 'once', "ÅÅÅÅ-MM")
 *   overrides: { "ÅÅÅÅ-MM": belopp }   avvikande belopp en enskild månad
 * }
 *
 * normalizeState() tar emot data av okänd kvalitet (från lagringen eller en
 * importerad fil) och returnerar ett giltigt state. Saknade fält fylls i
 * med standardvärden, så att äldre backup-filer fortsätter att fungera.
 */

import { isMonthKey, isDateKey, monthKey, dateKey } from './dates.js';

export const SCHEMA_VERSION = 1;
export const FALLBACK_CATEGORY_ID = 'ovrigt';

export const DEFAULT_CATEGORIES = [
  { id: 'mat', name: 'Mat' },
  { id: 'noje', name: 'Nöje' },
  { id: 'klader', name: 'Kläder' },
  { id: 'transport', name: 'Transport' },
  { id: FALLBACK_CATEGORY_ID, name: 'Övrigt' },
];

export function createId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createDefaultState(today = new Date()) {
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: 0, // senaste ändring (ms) – används för synk mellan enheter
    incomes: [],
    expenses: [],
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, builtin: true })),
    purchases: [],
    goals: [],
    savings: [],
    months: {},
    activeMonth: monthKey(today),
    settings: {
      minFlexBudget: 0,
      savingsDistribution: 'even', // 'even' = jämnt fördelat, 'adaptive' = anpassat efter månaderna
      lastExportAt: null,
      firstUseAt: new Date(today).toISOString(), // för backup-påminnelsen
    },
  };
}

// ---------- Små hjälpare för att städa värden ----------

const toText = (v, fallback = '') => (typeof v === 'string' ? v.trim() : fallback);
const toAmount = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const toList = (v) => (Array.isArray(v) ? v : []);
const toObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/**
 * Städar en inkomst eller fast post.
 * categoryIds skickas bara med för fasta poster (som har kategori).
 */
export function normalizeItem(raw, { categoryIds = null, currentMonth = monthKey() } = {}) {
  const r = toObject(raw);
  const recurrence = r.recurrence === 'once' ? 'once' : 'monthly';

  const overrides = {};
  for (const [key, value] of Object.entries(toObject(r.overrides))) {
    if (isMonthKey(key)) overrides[key] = Math.max(0, Math.round(Number(value) || 0));
  }

  const item = {
    id: r.id ? String(r.id) : createId(),
    name: toText(r.name) || 'Namnlös',
    amount: toAmount(r.amount),
    recurrence,
    startMonth: recurrence === 'monthly' && isMonthKey(r.startMonth) ? r.startMonth : null,
    endMonth: recurrence === 'monthly' && isMonthKey(r.endMonth) ? r.endMonth : null,
    month: recurrence === 'once' ? (isMonthKey(r.month) ? r.month : currentMonth) : null,
    overrides,
  };

  if (categoryIds) {
    item.categoryId = categoryIds.has(r.categoryId) ? r.categoryId : FALLBACK_CATEGORY_ID;
  }
  return item;
}

/** Städar ett köp. Saknas datum blir det dagens datum. */
export function normalizePurchase(raw, { categoryIds, now = new Date() }) {
  const r = toObject(raw);
  return {
    id: r.id ? String(r.id) : createId(),
    amount: toAmount(r.amount),
    categoryId: categoryIds.has(r.categoryId) ? r.categoryId : FALLBACK_CATEGORY_ID,
    note: toText(r.note),
    date: isDateKey(r.date) ? r.date : dateKey(now),
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date(now).toISOString(),
  };
}

function normalizeMonths(raw) {
  const result = {};
  for (const [key, value] of Object.entries(toObject(raw))) {
    if (!isMonthKey(key)) continue;
    const v = toObject(value);
    const carryOver = Math.round(Number(v.carryOver) || 0);
    const entry = {};
    if (carryOver) entry.carryOver = carryOver;
    if (Array.isArray(v.paid)) {
      const paid = [...new Set(v.paid.filter((id) => typeof id === 'string'))];
      if (paid.length) entry.paid = paid;
    }
    if (v.closed) {
      entry.closed = true;
      entry.surplus = Math.round(Number(v.surplus) || 0);
      entry.action = ['carry', 'goal', 'general', 'reset'].includes(v.action) ? v.action : 'reset';
      entry.goalId = v.goalId ? String(v.goalId) : null;
    }
    if (Object.keys(entry).length) result[key] = entry;
  }
  return result;
}

/** Städar ett sparmål. */
export function normalizeGoal(raw, { index = 0, currentMonth = monthKey() } = {}) {
  const g = toObject(raw);
  return {
    id: g.id ? String(g.id) : createId(),
    name: toText(g.name) || 'Sparmål',
    target: toAmount(g.target),
    deadline: isDateKey(g.deadline) ? g.deadline : null,
    startSaved: toAmount(g.startSaved),
    priority: Number.isFinite(Number(g.priority)) ? Number(g.priority) : index,
    createdMonth: isMonthKey(g.createdMonth) ? g.createdMonth : currentMonth,
  };
}

function normalizeCategories(raw) {
  const result = [];
  const seen = new Set();
  for (const c of toList(raw)) {
    const id = c && c.id ? String(c.id) : null;
    const name = toText(c?.name);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name, builtin: Boolean(c.builtin) });
  }
  // "Övrigt" måste alltid finnas – det är dit poster flyttas när en kategori tas bort.
  if (!seen.has(FALLBACK_CATEGORY_ID)) {
    result.push({ id: FALLBACK_CATEGORY_ID, name: 'Övrigt', builtin: true });
  }
  return result;
}

export function normalizeState(raw, today = new Date()) {
  const r = toObject(raw);
  const defaults = createDefaultState(today);
  const currentMonth = monthKey(today);

  const categories = r.categories ? normalizeCategories(r.categories) : defaults.categories;
  const categoryIds = new Set(categories.map((c) => c.id));
  const validCategory = (id) => (categoryIds.has(id) ? id : FALLBACK_CATEGORY_ID);

  const settings = toObject(r.settings);

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: Number.isFinite(Number(r.updatedAt)) ? Number(r.updatedAt) : 0,
    incomes: toList(r.incomes).map((i) => normalizeItem(i, { currentMonth })),
    expenses: toList(r.expenses).map((i) => normalizeItem(i, { categoryIds, currentMonth })),
    categories,
    purchases: toList(r.purchases)
      .filter((p) => p && isDateKey(p.date) && toAmount(p.amount) > 0)
      .map((p) => normalizePurchase(p, { categoryIds, now: today })),
    goals: toList(r.goals)
      .filter((g) => g && toText(g.name))
      .map((g, index) => normalizeGoal(g, { index, currentMonth }))
      .sort((a, b) => a.priority - b.priority)
      .map((g, index) => ({ ...g, priority: index })), // prioritet 0, 1, 2 … utan luckor
    savings: toList(r.savings)
      .filter((s) => s && isMonthKey(s.month) && toAmount(s.amount) > 0)
      .map((s) => ({
        id: s.id ? String(s.id) : createId(),
        goalId: s.goalId ? String(s.goalId) : null,
        month: s.month,
        amount: toAmount(s.amount),
        date: isDateKey(s.date) ? s.date : null,
      })),
    months: normalizeMonths(r.months),
    activeMonth: isMonthKey(r.activeMonth) ? r.activeMonth : currentMonth,
    settings: {
      minFlexBudget: toAmount(settings.minFlexBudget),
      savingsDistribution: settings.savingsDistribution === 'adaptive' ? 'adaptive' : 'even',
      lastExportAt: typeof settings.lastExportAt === 'string' ? settings.lastExportAt : null,
      firstUseAt: typeof settings.firstUseAt === 'string' ? settings.firstUseAt : defaults.settings.firstUseAt,
    },
  };
}

/** Exempeldata från uppdragsbeskrivningen – praktiskt för att prova appen. */
export function exampleItems() {
  return {
    incomes: [
      { name: 'CSN', amount: 1250, recurrence: 'monthly' },
      { name: 'Månadspeng', amount: 850, recurrence: 'monthly' },
    ],
    expenses: [
      { name: 'Bostadskö', amount: 45, recurrence: 'monthly', categoryId: 'ovrigt' },
      { name: 'AI-prenumeration', amount: 250, recurrence: 'monthly', categoryId: 'ovrigt' },
      { name: 'Boxning', amount: 400, recurrence: 'monthly', categoryId: 'noje' },
    ],
  };
}
