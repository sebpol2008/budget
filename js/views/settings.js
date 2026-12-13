/*
 * views/settings.js – Vyn "Inställningar".
 *
 * Här lägger användaren in inkomster, fasta poster och kategorier,
 * samt ställer in minsta rörliga budget.
 *
 * Mönster som alla vyer följer:
 *   setupX(root)       körs EN gång: kopplar klick-lyssnare på root-elementet.
 *                      Vi använder "event delegation": en enda lyssnare som
 *                      tittar på data-action på det som klickades, i stället
 *                      för en lyssnare per knapp. Då behöver lyssnarna inte
 *                      kopplas om varje gång listan ritas om.
 *   renderX(root, state) körs varje gång datan ändras: bygger om HTML:en.
 */

import {
  getState, saveCategory, deleteCategory, categoryUsage,
  updateSettings, loadExampleData, currentMonth, togglePaid,
} from '../store.js';
import { totalForMonth, amountForMonth, itemStatus, monthBudget, planGoals } from '../budget.js';
import { formatKr, parseKr } from '../format.js';
import { monthLabel, dateLabel } from '../dates.js';
import { isPersisted } from '../storage.js';
import { escapeHtml, openDialog } from '../ui.js';
import { FALLBACK_CATEGORY_ID } from '../model.js';
import { openItemDialog, LIST_TEXT } from './item-dialog.js';
import { runExport, runImport, runReset, backupStatusText } from './backup-ui.js';
import { backupStatus } from '../backup.js';
import {
  getCloudStatus, signIn, signOut, parseFirebaseConfig, connectFirebase, disconnectFirebase,
} from '../cloud.js';

// ---------------------------------------------------------------- render

export function renderSettings(root, state) {
  const month = currentMonth();
  const budget = monthBudget(state, month);
  const isEmpty = state.incomes.length === 0 && state.expenses.length === 0;

  root.innerHTML = `
    <h1>Inställningar</h1>

    ${accountSectionHtml()}

    ${isEmpty ? `
      <div class="card card--highlight">
        <h2>Kom igång</h2>
        <p class="muted">Lägg in dina inkomster och fasta poster nedan – eller börja med exemplet
        (CSN, månadspeng, bostadskö, AI-prenumeration och boxning) och ändra sedan.</p>
        <button type="button" class="button button--primary" data-action="load-example">Fyll i exempel</button>
      </div>` : ''}

    <div class="card">
      <h2 class="card-title">${escapeHtml(capitalize(monthLabel(month)))}</h2>
      <dl class="summary">
        <div><dt>Inkomster</dt><dd>${formatKr(budget.income)}</dd></div>
        ${budget.carryOver ? `<div><dt>Överfört</dt><dd>${formatKr(budget.carryOver)}</dd></div>` : ''}
        <div><dt>Fasta poster</dt><dd>${formatKr(-budget.fixed)}</dd></div>
        <div><dt>Sparande</dt><dd>${formatKr(-budget.savings)}</dd></div>
        <div class="summary-total"><dt>Kvar att spendera</dt><dd class="${budget.flex < 0 ? 'text-danger' : ''}">${formatKr(budget.flex)}</dd></div>
      </dl>
    </div>

    ${renderItemSection('incomes', state, month)}
    ${renderItemSection('expenses', state, month)}
    ${renderGoalSection(state, month)}

    <section class="section">
      <h2 class="section-title">Kategorier</h2>
      <div class="chips">
        ${state.categories.map((c) => `
          <button type="button" class="chip" data-action="edit-category" data-id="${escapeHtml(c.id)}">${escapeHtml(c.name)}</button>
        `).join('')}
        <button type="button" class="chip chip--add" data-action="add-category">+ Ny kategori</button>
      </div>
    </section>

    <section class="section">
      <h2 class="section-title">Budget</h2>
      <label class="field">
        <span>Minsta rörliga budget per månad</span>
        <input name="minFlexBudget" inputmode="numeric" autocomplete="off"
               value="${state.settings.minFlexBudget || ''}" placeholder="0">
        <small class="muted">Appen varnar om sparmålen gör att du får mindre än så här att leva på.</small>
      </label>
    </section>

    <section class="section" aria-labelledby="backup-rubrik">
      <h2 class="section-title" id="backup-rubrik">Backup</h2>
      <p class="${backupStatus(state.settings).due ? 'text-warning' : 'muted'}">${backupStatusText(state.settings)}</p>
      <p class="muted small">Spara en backup-fil regelbundet, och alltid innan du byter mobil.
        På den nya mobilen: installera appen och välj "Importera backup".</p>
      <div class="button-stack">
        <button type="button" class="button button--primary button--block" data-action="export">Exportera backup</button>
        <button type="button" class="button button--secondary button--block" data-action="import">Importera backup</button>
      </div>
    </section>

    <section class="section">
      <h2 class="section-title">Lagring</h2>
      <p class="muted">${getCloudStatus().user
        ? 'Datan sparas på den här enheten och synkas till ditt Firebase-konto. Bara du kommer åt den.'
        : 'All data sparas bara på den här enheten. Inget skickas någonstans.'}</p>
      <p class="muted" data-persist-status>Kontrollerar lagring …</p>
      <button type="button" class="button button--danger button--block" data-action="reset">Radera all data</button>
    </section>
  `;

  isPersisted().then((ok) => {
    const el = root.querySelector('[data-persist-status]');
    if (!el) return;
    el.textContent = ok
      ? '✓ Beständig lagring är på – webbläsaren rensar inte datan automatiskt.'
      : 'Webbläsaren har inte beviljat beständig lagring. Installera appen på hemskärmen och gör backup regelbundet.';
  });
}

function renderItemSection(listName, state, month) {
  const text = LIST_TEXT[listName];
  const items = sortItems(state[listName]);
  const categoryName = (id) => state.categories.find((c) => c.id === id)?.name ?? '';
  const paid = new Set(state.months[month]?.paid ?? []);

  const rows = items.map((item) => {
    const status = itemStatus(item, month);
    const thisMonth = amountForMonth(item, month);
    const parts = [];
    if (listName === 'expenses') parts.push(categoryName(item.categoryId));
    parts.push(describeTiming(item));
    if (status === 'upcoming') parts.push('Kommande');
    if (status === 'ended') parts.push('Avslutad');
    if (status === 'active' && thisMonth !== item.amount) parts.push(`denna månad ${formatKr(thisMonth)}`);

    // Fasta poster som ska betalas denna månad får en bock för "betald".
    const payable = listName === 'expenses' && thisMonth > 0;
    const isPaid = paid.has(item.id);
    const check = payable ? `
        <button type="button" class="paid-toggle${isPaid ? ' is-paid' : ''}" data-action="toggle-paid"
                data-id="${escapeHtml(item.id)}" aria-pressed="${isPaid}"
                aria-label="${escapeHtml(item.name)} betald ${monthLabel(month, { withYear: false })}">
          <span class="checkbox" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
        </button>` : '';

    return `
      <li class="${payable ? 'has-check' : ''}">${check}
        <button type="button" class="row${status === 'active' ? '' : ' row--inactive'}"
                data-action="edit-item" data-list="${listName}" data-id="${escapeHtml(item.id)}">
          <span class="row-main">
            <span class="row-title">${escapeHtml(item.name)}</span>
            <span class="row-sub">${escapeHtml(parts.filter(Boolean).join(' · '))}</span>
          </span>
          <span class="row-amount">${formatKr(item.amount)}</span>
        </button>
      </li>`;
  });

  return `
    <section class="section">
      <h2 class="section-title">${text.title}
        <span class="section-sum">${formatKr(totalForMonth(state[listName], month))}/mån</span>
      </h2>
      ${rows.length ? `<ul class="list">${rows.join('')}</ul>` : `<p class="muted">${text.empty}</p>`}
      ${listName === 'expenses' && rows.length ? `<p class="muted small">Bocka i när du har betalat en post denna månad. Bockarna nollställs varje ny månad.</p>` : ''}
      <button type="button" class="button button--secondary button--block" data-action="add-item" data-list="${listName}">
        + ${text.add}
      </button>
    </section>`;
}

/**
 * Sparmålen som "poster": vad varje mål kräver denna månad. Räknas fram
 * automatiskt av planGoals() – ändras genom att ändra målet under Mål.
 */
function renderGoalSection(state, month) {
  const plans = planGoals(state, month);
  const total = plans.reduce((s, p) => s + (p.plan[month] ?? 0), 0);

  const rows = plans.map((p) => {
    const amount = p.plan[month] ?? 0;
    const parts = [];
    if (p.done) parts.push('Klart');
    else if (p.overdue) parts.push('Deadline passerad');
    else {
      parts.push(`Till ${dateLabel(p.goal.deadline)}`);
      parts.push(`${p.months.length} mån kvar`);
      const used = p.amounts.filter((a) => a > 0);
      if (p.mode === 'adaptive' && used.length && Math.min(...used) !== Math.max(...used)) {
        parts.push(`varierar ${formatKr(Math.min(...used))}–${formatKr(Math.max(...used))}`);
      }
      if (!p.feasible) parts.push('går inte ihop');
    }
    return `
      <li>
        <a class="row${p.done ? ' row--inactive' : ''}" href="#mal">
          <span class="row-main">
            <span class="row-title">${escapeHtml(p.goal.name)}</span>
            <span class="row-sub${!p.feasible && !p.done ? ' text-danger' : ''}">${escapeHtml(parts.join(' · '))}</span>
          </span>
          <span class="row-amount">${formatKr(amount)}</span>
        </a>
      </li>`;
  });

  return `
    <section class="section">
      <h2 class="section-title">Sparmål
        <span class="section-sum">${formatKr(total)} denna mån</span>
      </h2>
      ${rows.length
        ? `<ul class="list">${rows.join('')}</ul>
           <p class="muted small">Räknas ut automatiskt från dina mål. Tryck för att ändra under Mål.</p>`
        : `<p class="muted">Inga sparmål ännu.</p>
           <a class="button button--secondary button--block" href="#mal">+ Nytt sparmål</a>`}
    </section>`;
}

/** Dialog där man klistrar in firebaseConfig från Firebase Console. */
function openConnectDialog() {
  openDialog({
    title: 'Koppla Firebase',
    body: `
      <p class="muted small">Firebase Console → kugghjulet → <strong>Projektinställningar</strong> → rulla ner till
      <strong>Dina appar</strong> → kopiera hela <code>firebaseConfig</code> och klistra in här.</p>
      <label class="field">
        <span>firebaseConfig</span>
        <textarea name="config" rows="8" autocomplete="off" autocapitalize="off" spellcheck="false"
                  placeholder="const firebaseConfig = {&#10;  apiKey: &quot;…&quot;,&#10;  authDomain: &quot;…&quot;,&#10;  …&#10;};"></textarea>
      </label>
      <p class="muted small">Sparas bara på den här enheten. Gör samma sak en gång på varje enhet du vill synka.</p>`,
    submitLabel: 'Koppla',
    onSubmit(fd) {
      const config = parseFirebaseConfig(fd.get('config'));
      if (!config) return 'Hittade inte apiKey, authDomain, projectId och appId. Kopiera hela firebaseConfig.';
      connectFirebase(config);
    },
  });
}

/** Konto och synk (Google-inloggning via Firebase, se cloud.js). */
function accountSectionHtml() {
  const cloud = getCloudStatus();
  if (cloud.state === 'off') {
    return `
      <div class="card">
        <h2 class="card-title">Synka mellan mobil och dator</h2>
        <p class="muted">Koppla appen till ditt Firebase-projekt för att kunna logga in med Google.
        Inställningarna sparas bara på den här enheten – inte i koden.</p>
        <button type="button" class="button button--secondary button--block" data-action="connect-firebase">Koppla Firebase</button>
      </div>`;
  }

  if (!cloud.user) {
    return `
      <div class="card">
        <h2 class="card-title">Synka mellan mobil och dator</h2>
        <p class="muted">Logga in med ditt Google-konto så finns samma data på alla dina enheter.</p>
        ${cloud.message ? `<p class="small text-warning">${escapeHtml(cloud.message)}</p>` : ''}
        <button type="button" class="button button--google button--block" data-action="sign-in"
                ${cloud.state === 'loading' ? 'disabled' : ''}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.2-4.8 3.2-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8l3.7-2.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>
          ${cloud.state === 'loading' ? 'Laddar …' : 'Logga in med Google'}
        </button>
        <button type="button" class="link-button" data-action="disconnect-firebase">Koppla bort Firebase från den här enheten</button>
      </div>`;
  }

  const time = cloud.at ? cloud.at.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }) : '';
  const statusText = {
    syncing: 'Synkar …',
    synced: `✓ Synkad${time ? ` ${time}` : ''}`,
    offline: 'Offline – synkar när du är online igen',
    error: cloud.message || 'Synken misslyckades',
    loading: 'Ansluter …',
  }[cloud.state] ?? '';
  const tone = cloud.state === 'synced' ? 'text-accent' : cloud.state === 'error' ? 'text-danger' : 'muted';

  return `
    <div class="card">
      <h2 class="card-title">Konto</h2>
      <p class="account-name">${escapeHtml(cloud.user.name ?? '')}<br><span class="muted small">${escapeHtml(cloud.user.email ?? '')}</span></p>
      <p class="small ${tone}" role="status">${escapeHtml(statusText)}</p>
      <button type="button" class="button button--secondary button--block" data-action="sign-out">Logga ut</button>
    </div>`;
}

/** Återkommande först (i bokstavsordning), sedan engångs i datumordning. */
function sortItems(items) {
  return [...items].sort((a, b) => {
    if (a.recurrence !== b.recurrence) return a.recurrence === 'monthly' ? -1 : 1;
    if (a.recurrence === 'once') return a.month.localeCompare(b.month);
    return a.name.localeCompare(b.name, 'sv');
  });
}

function describeTiming(item) {
  if (item.recurrence === 'once') return `Engångs, ${monthLabel(item.month)}`;
  let text = 'Varje månad';
  if (item.startMonth) text += ` från ${monthLabel(item.startMonth, { short: true })}`;
  if (item.endMonth) text += ` t.o.m. ${monthLabel(item.endMonth, { short: true })}`;
  return text;
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- händelser

export function setupSettings(root) {
  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const { action, list, id } = target.dataset;

    switch (action) {
      case 'add-item':
        openItemDialog(list, null);
        break;
      case 'edit-item':
        openItemDialog(list, getState()[list].find((x) => x.id === id));
        break;
      case 'add-category':
        openCategoryDialog(null);
        break;
      case 'edit-category':
        openCategoryDialog(getState().categories.find((c) => c.id === id));
        break;
      case 'load-example':
        loadExampleData();
        break;
      case 'export':
        runExport();
        break;
      case 'import':
        runImport();
        break;
      case 'reset':
        runReset();
        break;
      case 'connect-firebase':
        openConnectDialog();
        break;
      case 'disconnect-firebase':
        if (window.confirm('Ta bort Firebase-inställningarna från den här enheten? Din data på enheten finns kvar.')) {
          disconnectFirebase();
        }
        break;
      case 'sign-in':
        signIn();
        break;
      case 'sign-out':
        if (window.confirm('Logga ut? Datan finns kvar på den här enheten men synkas inte längre.')) signOut();
        break;
      case 'toggle-paid':
        togglePaid(currentMonth(), id);
        break;
    }
  });

  // Minsta rörliga budget sparas när fältet lämnas.
  root.addEventListener('change', (event) => {
    if (event.target.name === 'minFlexBudget') {
      const value = parseKr(event.target.value);
      updateSettings({ minFlexBudget: value && value > 0 ? value : 0 });
    }
  });
}

// ---------------------------------------------------------------- dialoger

function openCategoryDialog(category) {
  const isNew = !category;
  const canDelete = !isNew && category.id !== FALLBACK_CATEGORY_ID;
  const usage = isNew ? 0 : categoryUsage(category.id);

  openDialog({
    title: isNew ? 'Ny kategori' : 'Redigera kategori',
    body: `
      <label class="field">
        <span>Namn</span>
        <input name="name" maxlength="30" autocomplete="off" required autofocus
               value="${escapeHtml(category?.name ?? '')}" placeholder="t.ex. Kaffe">
      </label>
      ${canDelete && usage > 0 ? `<p class="muted">Används av ${usage} st. Tar du bort kategorin flyttas de till Övrigt.</p>` : ''}`,
    onSubmit(fd) {
      const name = String(fd.get('name')).trim();
      if (!name) return 'Skriv ett namn.';
      const duplicate = getState().categories.some(
        (c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== category?.id
      );
      if (duplicate) return 'Det finns redan en kategori med det namnet.';
      saveCategory({ id: category?.id, name });
    },
    onDelete: canDelete ? () => deleteCategory(category.id) : null,
    deleteConfirm: `Ta bort kategorin "${category?.name}"?`,
  });
}
