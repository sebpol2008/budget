/*
 * store.js – Appens minne under körning.
 *
 * Håller det aktuella state-objektet och är det ENDA stället som ändrar det.
 * Varje ändring går via update(), som:
 *   1. ändrar state
 *   2. sparar till lagringen (storage.js) i bakgrunden
 *   3. meddelar alla som prenumererar (subscribe) så att skärmen ritas om
 *
 * Vyerna läser med getState() och anropar "actions" som saveItem(),
 * deleteCategory() osv. De rör aldrig lagringen direkt.
 *
 * Synk (cloud.js): varje lokal ändring stämplas med updatedAt = nu.
 * Ändringar som kommer FRÅN molnet görs med { source: 'remote' } – de
 * behåller molnets tidsstämpel och skickas inte tillbaka upp igen.
 */

import { loadState, saveState, requestPersistence } from './storage.js';
import {
  createDefaultState, normalizeState, normalizeItem, normalizePurchase, normalizeGoal, createId,
  exampleItems, FALLBACK_CATEGORY_ID,
} from './model.js';
import { monthKey, dateKey, addMonths } from './dates.js';
import { planMonthClose } from './budget.js';

let state = null;
const listeners = new Set();
let saveQueue = Promise.resolve();

export async function initStore() {
  const saved = await loadState();
  state = saved ? normalizeState(saved) : createDefaultState();
  if (!saved) await saveState(state);
  requestPersistence(); // väntar inte på svaret
  return state;
}

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Ändra state. mutator får state och ändrar det direkt.
 * source: 'local' (användaren gjorde något) eller 'remote' (kom från molnet).
 */
export function update(mutator, { source = 'local' } = {}) {
  mutator(state);
  if (source === 'local') state.updatedAt = Date.now();
  // structuredClone: spara en kopia, så att senare ändringar inte påverkar
  // något som fortfarande håller på att skrivas.
  const snapshot = structuredClone(state);
  saveQueue = saveQueue
    .then(() => saveState(snapshot))
    .catch((err) => console.error('Kunde inte spara', err));
  for (const listener of listeners) listener(state, { source });
  return saveQueue;
}

/** Ersätter ALL data (import av backup, radera allt, data från molnet). */
export function replaceState(newState, { source = 'local' } = {}) {
  update((s) => {
    for (const key of Object.keys(s)) delete s[key];
    Object.assign(s, structuredClone(newState));
  }, { source });
}

// ---------- Inkomster och fasta poster ----------
// listName är 'incomes' eller 'expenses'

/** Lägger till eller ersätter en post (samma id = ersätt). */
function upsertItem(s, listName, data) {
  const categoryIds = listName === 'expenses' ? new Set(s.categories.map((c) => c.id)) : null;
  const item = normalizeItem(data, { categoryIds, currentMonth: s.activeMonth });
  const list = s[listName];
  const index = list.findIndex((x) => x.id === item.id);
  if (index >= 0) list[index] = item;
  else list.push(item);
}

export function saveItem(listName, data) {
  update((s) => upsertItem(s, listName, data));
}

export function deleteItem(listName, id) {
  update((s) => {
    s[listName] = s[listName].filter((x) => x.id !== id);
  });
}

export function loadExampleData() {
  const { incomes, expenses } = exampleItems();
  update((s) => {
    for (const item of incomes) upsertItem(s, 'incomes', item);
    for (const item of expenses) upsertItem(s, 'expenses', item);
  });
}

// ---------- Köp ----------

/** Sparar ett nytt eller ändrat köp. Returnerar det sparade köpet. */
export function savePurchase(data) {
  let saved;
  update((s) => {
    saved = normalizePurchase(data, { categoryIds: new Set(s.categories.map((c) => c.id)) });
    const index = s.purchases.findIndex((p) => p.id === saved.id);
    if (index >= 0) s.purchases[index] = saved;
    else s.purchases.push(saved);
  });
  return saved;
}

export function deletePurchase(id) {
  update((s) => {
    s.purchases = s.purchases.filter((p) => p.id !== id);
  });
}

// ---------- Ändringar för en enskild månad ----------

/**
 * Sätter ett avvikande belopp för en återkommande post en viss månad.
 * amount = null tar bort avvikelsen (tillbaka till vanligt belopp).
 */
export function setOverride(listName, id, month, amount) {
  update((s) => {
    const item = s[listName].find((x) => x.id === id);
    if (!item) return;
    if (amount === null || amount === item.amount) delete item.overrides[month];
    else item.overrides[month] = Math.max(0, Math.round(amount));
  });
}

/** Låter en återkommande post sluta gälla efter (och med) en viss månad. */
export function endItemAfter(listName, id, month) {
  update((s) => {
    const item = s[listName].find((x) => x.id === id);
    if (!item) return;
    item.endMonth = month;
    // Avvikelser efter slutet spelar ingen roll längre – städa bort dem.
    for (const key of Object.keys(item.overrides)) if (key > month) delete item.overrides[key];
  });
}

// ---------- Sparmål ----------

export function saveGoal(data) {
  update((s) => {
    const existing = s.goals.find((g) => g.id === data.id);
    const goal = normalizeGoal(
      { ...existing, ...data, priority: existing?.priority ?? s.goals.length },
      { currentMonth: s.activeMonth }
    );
    if (existing) Object.assign(existing, goal);
    else s.goals.push(goal);
  });
}

/** Tar bort ett mål. Det som sparats till målet blir "allmänt sparande". */
export function deleteGoal(id) {
  update((s) => {
    s.goals = s.goals.filter((g) => g.id !== id);
    s.goals.forEach((g, i) => { g.priority = i; });
    for (const saving of s.savings) if (saving.goalId === id) saving.goalId = null;
  });
}

/** Flyttar ett mål upp (delta = -1) eller ner (+1) i prioritet. */
export function moveGoal(id, delta) {
  update((s) => {
    const goals = [...s.goals].sort((a, b) => a.priority - b.priority);
    const from = goals.findIndex((g) => g.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= goals.length) return;
    [goals[from], goals[to]] = [goals[to], goals[from]];
    goals.forEach((g, i) => { g.priority = i; });
    s.goals = goals;
  });
}

/** Registrerar faktiskt sparande. goalId = null → allmänt sparande. */
export function addSaving({ goalId = null, month, amount }) {
  update((s) => {
    s.savings.push({
      id: createId(),
      goalId,
      month,
      amount: Math.max(0, Math.round(amount)),
      date: dateKey(),
    });
  });
}

export function deleteSaving(id) {
  update((s) => {
    s.savings = s.savings.filter((x) => x.id !== id);
  });
}

// ---------- Betalda fasta poster ----------

/** Bockar i/ur att en fast post är betald en viss månad. */
export function togglePaid(month, itemId) {
  update((s) => {
    const entry = (s.months[month] ??= {});
    const paid = new Set(entry.paid ?? []);
    if (paid.has(itemId)) paid.delete(itemId);
    else paid.add(itemId);
    if (paid.size) entry.paid = [...paid];
    else delete entry.paid;
    if (Object.keys(entry).length === 0) delete s.months[month];
  });
}

// ---------- Månadsbyte ----------

/**
 * Avslutar en månad. choices = { confirmedGoalIds, action, goalId }
 * (se planMonthClose i budget.js för vad de betyder)
 */
export function closeMonth(month, choices) {
  let result;
  update((s) => {
    if (s.activeMonth !== month) return; // redan avslutad (t.ex. dubbeltryck)
    result = planMonthClose(s, month, choices);
    for (const saving of result.newSavings) {
      s.savings.push({ id: createId(), ...saving, date: dateKey() });
    }
    if (result.carryOver) {
      const next = (s.months[result.nextMonth] ??= {});
      next.carryOver = (next.carryOver ?? 0) + result.carryOver;
    }
    s.months[month] = { ...s.months[month], ...result.record };
    s.activeMonth = result.nextMonth;
  });
  return result;
}

/** Hoppar fram till todayMonth utan att föra över något (t.ex. efter lång tid utan appen). */
export function skipToMonth(todayMonth) {
  update((s) => {
    for (let m = s.activeMonth; m < todayMonth; m = addMonths(m, 1)) {
      s.months[m] = { ...s.months[m], closed: true, surplus: 0, action: 'reset', goalId: null };
    }
    s.activeMonth = todayMonth;
  });
}

// ---------- Kategorier ----------

export function saveCategory({ id, name }) {
  update((s) => {
    const existing = id && s.categories.find((c) => c.id === id);
    if (existing) existing.name = name;
    else s.categories.push({ id: createId(), name, builtin: false });
  });
}

/** Tar bort en kategori. Köp och poster i den flyttas till "Övrigt". */
export function deleteCategory(id) {
  if (id === FALLBACK_CATEGORY_ID) return;
  update((s) => {
    s.categories = s.categories.filter((c) => c.id !== id);
    for (const list of [s.expenses, s.purchases]) {
      for (const x of list) if (x.categoryId === id) x.categoryId = FALLBACK_CATEGORY_ID;
    }
  });
}

export function categoryUsage(id) {
  return (
    state.expenses.filter((x) => x.categoryId === id).length +
    state.purchases.filter((x) => x.categoryId === id).length
  );
}

// ---------- Inställningar ----------

export function updateSettings(patch) {
  update((s) => {
    Object.assign(s.settings, patch);
  });
}

/** Månaden appen räknar på. Byts vid månadsskifte (steg 7). */
export function currentMonth() {
  return state?.activeMonth ?? monthKey();
}
