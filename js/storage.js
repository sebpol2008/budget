/*
 * storage.js – Sparar och läser appens data på enheten.
 *
 * Det här är den ENDA filen som vet VAR datan ligger. Resten av appen
 * anropar bara:
 *     loadState()        → Promise<state eller null>
 *     saveState(state)   → Promise<void>
 *
 * Vill du senare flytta datan till en egen server (t.ex. Node.js/Express +
 * SQLite på en Raspberry Pi) byter du bara innehållet i de två funktionerna:
 *
 *     export async function loadState() {
 *       const res = await fetch('./api/state');
 *       return res.ok ? res.json() : null;
 *     }
 *     export async function saveState(state) {
 *       await fetch('./api/state', { method: 'PUT', body: JSON.stringify(state),
 *         headers: { 'Content-Type': 'application/json' } });
 *     }
 *
 * Just nu används IndexedDB (webbläsarens inbyggda databas). Om den inte
 * finns eller krånglar (t.ex. i vissa privata lägen) används localStorage.
 */

const DB_NAME = 'studentbudget';
const DB_VERSION = 1;
const STORE_NAME = 'data';
const STATE_KEY = 'state';
const LOCAL_STORAGE_KEY = 'studentbudget-state';

let dbPromise = null;

function openDb() {
  if (!('indexedDB' in globalThis)) {
    return Promise.reject(new Error('IndexedDB saknas'));
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      // Körs första gången (och när DB_VERSION höjs): skapa "tabellen".
      request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((err) => {
      dbPromise = null; // försök igen nästa gång
      throw err;
    });
  }
  return dbPromise;
}

/** Kör en enkel IndexedDB-förfrågan och väntar på svaret. */
async function idbRequest(mode, makeRequest) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const request = makeRequest(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function loadState() {
  try {
    const state = await idbRequest('readonly', (store) => store.get(STATE_KEY));
    if (state) return state;
  } catch (err) {
    console.warn('IndexedDB kunde inte läsas, provar localStorage', err);
  }
  try {
    const json = localStorage.getItem(LOCAL_STORAGE_KEY);
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

export async function saveState(state) {
  try {
    await idbRequest('readwrite', (store) => store.put(state, STATE_KEY));
  } catch (err) {
    console.warn('IndexedDB kunde inte skriva, använder localStorage', err);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  }
}

/**
 * Ber webbläsaren att inte rensa vår data när enheten får ont om utrymme.
 * Returnerar true om lagringen är beständig.
 */
export async function requestPersistence() {
  if (!navigator.storage?.persist) return false;
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function isPersisted() {
  try {
    return Boolean(await navigator.storage?.persisted?.());
  } catch {
    return false;
  }
}
