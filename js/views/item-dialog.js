/*
 * views/item-dialog.js – Formuläret för en inkomst eller fast post.
 *
 * Används från både Inställningar och Planering.
 *   openItemDialog('incomes', item)        ändra en befintlig post
 *   openItemDialog('expenses', null, {...}) ny post, med förifyllda värden
 *     t.ex. { recurrence: 'once', month: '2027-06' } för en engångsutgift i juni.
 */

import { getState, saveItem, deleteItem, currentMonth } from '../store.js';
import { parseKr } from '../format.js';
import { escapeHtml, openDialog, monthOptions, categoryOptions } from '../ui.js';
import { FALLBACK_CATEGORY_ID } from '../model.js';

export const LIST_TEXT = {
  incomes: { title: 'Inkomster', add: 'Lägg till inkomst', one: 'inkomst', empty: 'Inga inkomster ännu.' },
  expenses: { title: 'Fasta poster', add: 'Lägg till fast post', one: 'fast post', empty: 'Inga fasta poster ännu.' },
};

export function openItemDialog(listName, item, preset = {}) {
  const state = getState();
  const text = LIST_TEXT[listName];
  const month = currentMonth();
  const isNew = !item;
  const data = item ?? { name: '', amount: '', recurrence: 'monthly', categoryId: FALLBACK_CATEGORY_ID, ...preset };
  const recurrence = data.recurrence;

  const body = `
    <label class="field">
      <span>Namn</span>
      <input name="name" maxlength="60" autocomplete="off" required
             value="${escapeHtml(data.name)}" ${isNew ? 'autofocus' : ''}
             placeholder="${listName === 'incomes' ? 't.ex. CSN' : 't.ex. Gymkort'}">
    </label>
    <label class="field">
      <span>Belopp (kr)</span>
      <input name="amount" inputmode="numeric" pattern="[0-9 ]*" autocomplete="off" required
             value="${data.amount || ''}" placeholder="0">
    </label>
    ${listName === 'expenses' ? `
      <label class="field">
        <span>Kategori</span>
        <select name="categoryId">${categoryOptions(state.categories, data.categoryId)}</select>
      </label>` : ''}

    <fieldset class="segmented">
      <legend>Typ</legend>
      <label><input type="radio" name="recurrence" value="monthly" ${recurrence === 'monthly' ? 'checked' : ''}><span>Varje månad</span></label>
      <label><input type="radio" name="recurrence" value="once" ${recurrence === 'once' ? 'checked' : ''}><span>Engångs</span></label>
    </fieldset>

    <div class="field-row" data-show-when="monthly">
      <label class="field">
        <span>Från</span>
        <select name="startMonth">${monthOptions({ around: month, selected: data.startMonth ?? '', emptyLabel: 'Från början' })}</select>
      </label>
      <label class="field">
        <span>Till och med</span>
        <select name="endMonth">${monthOptions({ around: month, selected: data.endMonth ?? '', emptyLabel: 'Tills vidare' })}</select>
      </label>
    </div>

    <label class="field" data-show-when="once">
      <span>Månad</span>
      <select name="month">${monthOptions({ around: month, selected: data.month ?? month })}</select>
    </label>`;

  openDialog({
    title: isNew ? text.add : `Redigera ${text.one}`,
    body,
    onOpen(form) {
      // Visa bara datumfälten som hör till vald typ.
      const sync = () => {
        const type = form.elements.recurrence.value;
        for (const el of form.querySelectorAll('[data-show-when]')) {
          el.hidden = el.dataset.showWhen !== type;
        }
      };
      form.addEventListener('change', sync);
      sync();
    },
    onSubmit(fd) {
      const name = String(fd.get('name')).trim();
      const amount = parseKr(fd.get('amount'));
      const type = fd.get('recurrence');
      const startMonth = fd.get('startMonth') || null;
      const endMonth = fd.get('endMonth') || null;

      if (!name) return 'Skriv ett namn.';
      if (amount === null || amount <= 0) return 'Skriv ett belopp större än 0.';
      if (type === 'monthly' && startMonth && endMonth && endMonth < startMonth) {
        return '"Till och med" kan inte vara före "Från".';
      }

      saveItem(listName, {
        ...item, // behåll id och ev. avvikande månader (overrides)
        name,
        amount,
        recurrence: type,
        startMonth,
        endMonth,
        month: fd.get('month'),
        categoryId: fd.get('categoryId'),
      });
    },
    onDelete: isNew ? null : () => deleteItem(listName, item.id),
    deleteConfirm: `Ta bort "${item?.name}"? Den försvinner från alla månader, även tidigare.\n\nTips: vill du bara att den ska sluta gälla, välj "Till och med" i stället.`,
  });
}
