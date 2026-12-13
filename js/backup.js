/*
 * backup.js – Export och import av all data som en JSON-fil.
 *
 * Filformat:
 *   {
 *     "app": "studentbudget",
 *     "exportedAt": "2026-12-13T10:15:00.000Z",
 *     "schemaVersion": 1,
 *     "data": { …hela state-objektet… }
 *   }
 *
 * De tre första funktionerna är "rena" (ingen DOM) och testas i
 * tests/backup.test.js. De två sista pratar med webbläsaren.
 */

import { normalizeState, SCHEMA_VERSION } from './model.js';
import { dateKey } from './dates.js';

const APP_ID = 'studentbudget';
const REMIND_AFTER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Bygger backup-objektet. */
export function createBackup(state, now = new Date()) {
  return {
    app: APP_ID,
    exportedAt: now.toISOString(),
    schemaVersion: SCHEMA_VERSION,
    data: state,
  };
}

/**
 * Tolkar texten i en backup-fil. Returnerar { state, exportedAt }
 * eller kastar ett Error med ett begripligt meddelande på svenska.
 */
export function parseBackup(text, now = new Date()) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Filen är inte en giltig JSON-fil.');
  }
  if (!json || typeof json !== 'object') throw new Error('Filen innehåller ingen data.');

  // Tillåt även en "naken" state-fil (utan omslag), t.ex. om någon redigerat för hand.
  const data = json.app === APP_ID ? json.data : json;
  if (!data || typeof data !== 'object' || !('incomes' in data || 'purchases' in data || 'goals' in data)) {
    throw new Error('Det här ser inte ut som en backup från Budget-appen.');
  }
  if (json.schemaVersion > SCHEMA_VERSION) {
    throw new Error('Backupen kommer från en nyare version av appen. Uppdatera appen först.');
  }
  return {
    state: normalizeState(data, now),
    exportedAt: typeof json.exportedAt === 'string' ? json.exportedAt : null,
  };
}

/**
 * Hur länge sedan senaste backup? { days, due }
 * Har man aldrig exporterat räknas tiden från när appen började användas.
 */
export function backupStatus(settings, now = new Date()) {
  const since = settings.lastExportAt ?? settings.firstUseAt;
  if (!since) return { days: null, due: false, never: true };
  const days = Math.floor((now.getTime() - new Date(since).getTime()) / DAY_MS);
  return { days, due: days > REMIND_AFTER_DAYS, never: !settings.lastExportAt };
}

// ---------------------------------------------------------------- webbläsaren

/**
 * Sparar backupen. På mobil öppnas dela-menyn (iPhone: "Spara i Filer"),
 * på dator laddas filen ner. Returnerar true om exporten gick igenom.
 */
export async function exportBackup(state) {
  const json = JSON.stringify(createBackup(state), null, 2);
  const filename = `budget-backup-${dateKey()}.json`;
  const file = new File([json], filename, { type: 'application/json' });

  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  if (isTouch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Budget-backup' });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false; // användaren avbröt
      // annars: fall tillbaka till vanlig nedladdning
    }
  }

  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** Låter användaren välja en fil. Returnerar filens text, eller null om inget valdes. */
export function pickBackupFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      resolve(file ? await file.text() : null);
    });
    input.click();
  });
}
