/*
 * views/backup-ui.js – Knapparna för backup (används av Inställningar och Hem).
 *
 *   runExport()  sparar en JSON-fil och kommer ihåg datumet (för påminnelsen)
 *   runImport()  läser en fil, visar vad den innehåller, ersätter all data
 *   runReset()   raderar all data på enheten (efter dubbel bekräftelse)
 */

import { getState, updateSettings, replaceState } from '../store.js';
import { exportBackup, pickBackupFile, parseBackup, backupStatus } from '../backup.js';
import { createDefaultState } from '../model.js';
import { showToast } from '../ui.js';

export async function runExport() {
  const ok = await exportBackup(getState());
  if (ok) {
    updateSettings({ lastExportAt: new Date().toISOString() });
    showToast('Backup sparad');
  }
}

export async function runImport() {
  const text = await pickBackupFile();
  if (!text) return;

  let result;
  try {
    result = parseBackup(text);
  } catch (err) {
    window.alert(`Kunde inte läsa filen.\n\n${err.message}`);
    return;
  }

  const s = result.state;
  const when = result.exportedAt
    ? new Date(result.exportedAt).toLocaleString('sv-SE', { dateStyle: 'long', timeStyle: 'short' })
    : 'okänt datum';
  const ok = window.confirm(
    `Backup från ${when}:\n` +
    `• ${s.incomes.length} inkomster, ${s.expenses.length} fasta poster\n` +
    `• ${s.purchases.length} köp, ${s.goals.length} sparmål\n\n` +
    'All nuvarande data på den här enheten ersätts. Fortsätt?'
  );
  if (!ok) return;

  // Datan på enheten är nu lika med backupen → räkna det som senaste backup.
  s.settings.lastExportAt = result.exportedAt ?? s.settings.lastExportAt;
  replaceState(s);
  showToast('Backupen är återställd');
}

export function runReset() {
  if (!window.confirm('Radera ALL data på den här enheten? Inkomster, köp, sparmål – allt.')) return;
  if (!window.confirm('Är du helt säker? Det går inte att ångra om du inte har en backup.')) return;
  replaceState(createDefaultState());
  showToast('All data är raderad');
}

/** Text till Inställningar: "Senaste backup: för 12 dagar sedan" */
export function backupStatusText(settings) {
  const status = backupStatus(settings);
  if (!settings.lastExportAt) return 'Du har inte gjort någon backup ännu.';
  if (status.days === 0) return 'Senaste backup: idag.';
  if (status.days === 1) return 'Senaste backup: igår.';
  return `Senaste backup: för ${status.days} dagar sedan.`;
}
