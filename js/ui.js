/*
 * ui.js – Små återanvändbara byggstenar för gränssnittet.
 *
 *   escapeHtml(text)   – gör text säker att stoppa in i HTML. Använd ALLTID
 *                        på text som användaren skrivit (namn, noteringar),
 *                        annars kan t.ex. "<b>" i ett namn förstöra sidan.
 *   openDialog({...})  – öppnar ett formulär som ett "bottom sheet" (glider
 *                        upp från botten på mobil). Används av alla vyer.
 *   monthOptions(...)  – <option>-lista med månader till en <select>.
 *   showToast(...)     – kort notis längst ner, med valfri "Ångra"-knapp.
 */

import { addMonths, monthLabel } from './dates.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Öppnar en dialog med ett formulär.
 *
 *   title        rubrik
 *   body         HTML med formulärfälten
 *   submitLabel  text på spara-knappen
 *   onSubmit(formData, form)  körs vid spara. Returnera en felmeddelande-
 *                             sträng för att stoppa och visa felet.
 *   onDelete()   valfri – visar en "Ta bort"-knapp
 *   deleteConfirm  text i bekräftelserutan innan borttagning
 *   onOpen(form) valfri – körs direkt efter att dialogen visats
 *   extraButtons valfri – [{ label, onClick }] extra val ovanför spara-knappen.
 *                Dialogen stängs först, sedan körs onClick.
 */
export function openDialog({
  title, body, submitLabel = 'Spara', onSubmit,
  onDelete, deleteLabel = 'Ta bort', deleteConfirm = 'Vill du ta bort detta?',
  onOpen, extraButtons = [],
}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet';
  dialog.innerHTML = `
    <form class="sheet-form" novalidate>
      <header class="sheet-header">
        <h2>${escapeHtml(title)}</h2>
        <button type="button" class="icon-button" data-close aria-label="Stäng">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </header>
      <div class="sheet-body">${body}</div>
      <p class="form-error" role="alert" hidden></p>
      ${extraButtons.length ? `<div class="sheet-extra">
        ${extraButtons.map((b, i) => `<button type="button" class="button button--secondary button--block" data-extra="${i}">${escapeHtml(b.label)}</button>`).join('')}
      </div>` : ''}
      <div class="sheet-actions">
        ${onDelete ? `<button type="button" class="button button--danger" data-delete>${escapeHtml(deleteLabel)}</button>` : ''}
        <button type="submit" class="button button--primary">${escapeHtml(submitLabel)}</button>
      </div>
    </form>`;
  document.body.append(dialog);

  const form = dialog.querySelector('form');
  const errorEl = dialog.querySelector('.form-error');

  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  // Tryck utanför rutan (på den mörka bakgrunden) stänger.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const error = onSubmit(new FormData(form), form);
    if (error) {
      errorEl.textContent = error;
      errorEl.hidden = false;
      return;
    }
    dialog.close();
  });

  for (const button of dialog.querySelectorAll('[data-extra]')) {
    button.addEventListener('click', () => {
      dialog.close();
      extraButtons[Number(button.dataset.extra)].onClick();
    });
  }

  dialog.querySelector('[data-delete]')?.addEventListener('click', () => {
    // deleteConfirm: null = ingen bekräftelse (t.ex. när det finns "Ångra")
    if (!deleteConfirm || window.confirm(deleteConfirm)) {
      onDelete();
      dialog.close();
    }
  });

  dialog.showModal();
  onOpen?.(form);
  return dialog;
}

/**
 * <option>-taggar för månader, från `before` månader bakåt till `after` framåt.
 * emptyLabel ger ett tomt val överst (för valfria fält).
 */
export function monthOptions({ around, selected = '', before = 12, after = 36, emptyLabel = null }) {
  const months = [];
  for (let i = -before; i <= after; i++) months.push(addMonths(around, i));
  if (selected && !months.includes(selected)) {
    months.push(selected);
    months.sort();
  }
  const options = months.map(
    (m) => `<option value="${m}"${m === selected ? ' selected' : ''}>${monthLabel(m)}</option>`
  );
  if (emptyLabel !== null) {
    options.unshift(`<option value=""${selected ? '' : ' selected'}>${escapeHtml(emptyLabel)}</option>`);
  }
  return options.join('');
}

/** <option>-taggar för kategorier. */
export function categoryOptions(categories, selected) {
  return categories
    .map((c) => `<option value="${escapeHtml(c.id)}"${c.id === selected ? ' selected' : ''}>${escapeHtml(c.name)}</option>`)
    .join('');
}

/**
 * Visar en kort notis längst ner, t.ex. "Köp sparat" med en "Ångra"-knapp.
 * Försvinner av sig själv efter några sekunder.
 */
let toastTimer = null;
export function showToast(message, { actionLabel, onAction, duration = 4500 } = {}) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  toast.innerHTML = `
    <span>${escapeHtml(message)}</span>
    ${actionLabel ? `<button type="button">${escapeHtml(actionLabel)}</button>` : ''}`;
  toast.querySelector('button')?.addEventListener('click', () => {
    toast.remove();
    onAction?.();
  });
  document.body.append(toast);
  toastTimer = setTimeout(() => toast.remove(), duration);
}
