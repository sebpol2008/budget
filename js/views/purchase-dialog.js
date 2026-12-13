/*
 * views/purchase-dialog.js – Formuläret för att logga (eller ändra) ett köp.
 *
 * Byggt för att gå på under 5 sekunder:
 *   1. Tryck "+"  → dialogen öppnas med markören direkt i beloppsfältet
 *                   och sifftangentbordet uppe (inputmode="numeric").
 *   2. Skriv beloppet.
 *   3. Tryck på en kategori (förvald: samma som ditt senaste köp).
 *   4. Tryck "Spara".
 * Datum är förifyllt med idag, notering är valfri.
 *
 * OBS iPhone: tangentbordet öppnas bara om focus() anropas direkt i samma
 * tryck-händelse. Därför öppnas dialogen och fokuseras synkront (ingen await).
 */

import { getState, savePurchase, deletePurchase } from '../store.js';
import { parseKr, formatKr } from '../format.js';
import { dateKey } from '../dates.js';
import { escapeHtml, openDialog, showToast } from '../ui.js';

function defaultCategoryId(state) {
  const latest = [...state.purchases].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (latest) return latest.categoryId;
  return state.categories[0]?.id;
}

export function openPurchaseDialog(purchase = null) {
  const state = getState();
  const isNew = !purchase;
  const today = dateKey();
  const selected = purchase?.categoryId ?? defaultCategoryId(state);
  const categoryName = (id) => state.categories.find((c) => c.id === id)?.name ?? '';

  const body = `
    <label class="amount-field">
      <span class="visually-hidden">Belopp i kronor</span>
      <input name="amount" inputmode="numeric" pattern="[0-9]*" autocomplete="off"
             placeholder="0" value="${purchase?.amount ?? ''}" enterkeyhint="done">
      <span class="amount-suffix" aria-hidden="true">kr</span>
    </label>

    <fieldset class="chip-picker">
      <legend>Kategori</legend>
      ${state.categories.map((c) => `
        <label>
          <input type="radio" name="categoryId" value="${escapeHtml(c.id)}" ${c.id === selected ? 'checked' : ''}>
          <span>${escapeHtml(c.name)}</span>
        </label>`).join('')}
    </fieldset>

    <div class="field-row">
      <label class="field">
        <span>Notering (valfritt)</span>
        <input name="note" maxlength="80" autocomplete="off" value="${escapeHtml(purchase?.note ?? '')}"
               placeholder="t.ex. Lunch">
      </label>
      <label class="field">
        <span>Datum</span>
        <input type="date" name="date" value="${purchase?.date ?? today}" max="${today > (purchase?.date ?? '') ? today : purchase.date}" required>
      </label>
    </div>`;

  openDialog({
    title: isNew ? 'Logga köp' : 'Ändra köp',
    body,
    submitLabel: isNew ? 'Spara köp' : 'Spara',
    onOpen(form) {
      const input = form.elements.amount;
      input.focus();
      input.select();
    },
    onSubmit(fd) {
      const amount = parseKr(fd.get('amount'));
      if (amount === null || amount <= 0) return 'Skriv ett belopp större än 0.';
      const date = fd.get('date') || today;

      const saved = savePurchase({
        ...purchase, // behåll id och createdAt vid ändring
        amount,
        categoryId: fd.get('categoryId'),
        note: String(fd.get('note') ?? '').trim(),
        date,
      });

      if (isNew) {
        showToast(`${formatKr(saved.amount)} · ${categoryName(saved.categoryId)} sparat`, {
          actionLabel: 'Ångra',
          onAction: () => deletePurchase(saved.id),
        });
      }
    },
    onDelete: isNew ? null : () => {
      deletePurchase(purchase.id);
      showToast('Köpet togs bort', {
        actionLabel: 'Ångra',
        onAction: () => savePurchase(purchase),
      });
    },
    deleteConfirm: null, // "Ångra" i notisen räcker
  });
}
