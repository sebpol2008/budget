/*
 * views/home.js – Startsidan.
 *
 * Visar STORT: kvar denna vecka och kvar idag.
 * Mindre: kvar denna månad, spenderat, dagar kvar och sparat.
 *
 * Har en ny månad börjat visas ett kort överst för att avsluta förra månaden.
 * Under siffrorna: "Spara denna månad" (lägg in pengar på målen) och
 * "Att betala" (bocka av fasta poster när de är betalda).
 *
 * Vyn räknar inget själv – den hämtar färdiga siffror från budget.js
 * (monthBudget + computeOverview) och gör om dem till HTML.
 */

import { monthBudget, computeOverview, savedInMonth, pendingMonths, planGoals, paymentChecklist } from '../budget.js';
import { togglePaid } from '../store.js';
import { escapeHtml } from '../ui.js';
import { openSavingDialog } from './saving-dialog.js';
import { monthProgressHtml } from './goals.js';
import { formatKr } from '../format.js';
import { dateKey, dayLabel, monthLabel } from '../dates.js';
import { openMonthCloseDialog } from './month-close.js';
import { backupStatus } from '../backup.js';
import { runExport } from './backup-ui.js';

export function renderHome(root, state, now = new Date()) {
  const today = dateKey(now);
  const month = today.slice(0, 7);
  const budget = monthBudget(state, month);
  const o = computeOverview({ flex: budget.flex, purchases: state.purchases, today });
  const saved = savedInMonth(state.savings, month);
  const hasSetup = state.incomes.length > 0 || state.expenses.length > 0;
  const pending = pendingMonths(state, month);
  const backup = backupStatus(state.settings, now);

  root.innerHTML = `
    <h1 class="visually-hidden">Hem</h1>

    ${pending.length ? `
      <div class="card card--highlight">
        <h2>Ny månad!</h2>
        <p class="muted">${monthLabel(pending[0]).replace(/^./, (c) => c.toUpperCase())} är slut. Avsluta den och välj vad som ska hända med det som blev över.</p>
        <button type="button" class="button button--primary" data-action="close-month">Avsluta ${monthLabel(pending[0], { withYear: false })}</button>
      </div>` : ''}

    ${backup.due && hasSetup ? `
      <div class="alert alert--warning">
        <p><strong>Dags för backup.</strong> ${backup.never
          ? `Du har använt appen i ${backup.days} dagar utan att spara en backup.`
          : `Senaste backup gjordes för ${backup.days} dagar sedan.`}</p>
        <button type="button" class="button button--secondary" data-action="export">Exportera nu</button>
      </div>` : ''}

    ${hasSetup ? '' : `
      <div class="card card--highlight">
        <h2>Välkommen!</h2>
        <p class="muted">Lägg in dina inkomster och fasta poster så räknar appen ut hur mycket du kan spendera.</p>
        <a class="button button--primary" href="#installningar">Gå till inställningar</a>
      </div>`}

    <div class="hero">
      <p class="label">Kvar denna vecka</p>
      <p class="big-number${o.weekOver ? ' is-over' : ''}">${formatKr(o.weekRemaining)}</p>
      <p class="hero-sub">av ${formatKr(o.weekBudget)} · ${dayLabel(o.weekStart)} – ${dayLabel(o.weekEnd)}</p>
    </div>

    ${o.weekOver ? `
      <div class="alert alert--danger" role="status">
        Du har gått över veckobudgeten med <strong>${formatKr(-o.weekRemaining)}</strong>.
        Det tas från resten av månaden, så kommande veckor blir lite mindre.
      </div>` : ''}

    <div class="hero">
      <p class="label">Kvar idag</p>
      <p class="big-number big-number--secondary${o.todayOver ? ' is-over' : ''}">${formatKr(o.todayRemaining)}</p>
      <p class="hero-sub">Dagsbudget ${formatKr(o.todayBudget)}${o.spentToday ? ` · spenderat idag ${formatKr(o.spentToday)}` : ''}</p>
    </div>

    <div class="stat-grid">
      <div class="stat">
        <span class="label">Kvar denna månad</span>
        <span class="stat-value${o.monthRemaining < 0 ? ' is-over' : ''}">${formatKr(o.monthRemaining)}</span>
      </div>
      <div class="stat">
        <span class="label">Spenderat</span>
        <span class="stat-value">${formatKr(o.spentMonth)}</span>
      </div>
      <div class="stat">
        <span class="label">Dagar kvar</span>
        <span class="stat-value">${o.daysLeft}</span>
      </div>
      <div class="stat">
        <span class="label">Sparat</span>
        <span class="stat-value">${formatKr(saved)}</span>
      </div>
    </div>

    ${savingsSectionHtml(state, month)}
    ${paymentsSectionHtml(state, month)}

    <details class="card explain">
      <summary>Så räknas din budget</summary>
      <dl class="summary">
        <div><dt>Inkomster</dt><dd>${formatKr(budget.income)}</dd></div>
        ${budget.carryOver ? `<div><dt>Överfört från förra månaden</dt><dd>${formatKr(budget.carryOver)}</dd></div>` : ''}
        <div><dt>Fasta poster</dt><dd>${formatKr(-budget.fixed)}</dd></div>
        <div><dt>Planerat sparande</dt><dd>${formatKr(-budget.savings)}</dd></div>
        <div class="summary-total"><dt>Rörlig budget</dt><dd>${formatKr(budget.flex)}</dd></div>
      </dl>
      <p class="muted small">
        Dagsbudget = (rörlig budget − spenderat före idag) / dagar kvar i månaden.
        Veckobudgeten räknas fram på måndagen och ligger fast hela veckan.
        Veckor börjar på måndag och slutar vid månadsskiftet.
      </p>
    </details>
  `;
}

function savingsSectionHtml(state, month) {
  const plans = planGoals(state, month)
    .filter((p) => !p.done && ((p.plan[month] ?? 0) > 0 || p.savedThisMonth > 0));
  if (!plans.length) return '';
  const planned = plans.reduce((s, p) => s + (p.plan[month] ?? 0), 0);
  const saved = plans.reduce((s, p) => s + p.savedThisMonth, 0);
  return `
    <section class="section" aria-labelledby="spara-rubrik">
      <h2 class="section-title" id="spara-rubrik">Spara denna månad
        <span class="section-sum">${formatKr(saved)} av ${formatKr(planned)}</span>
      </h2>
      <ul class="list">
        ${plans.map((p) => `
          <li class="goal-row">
            <div class="goal-row-main">
              <span class="row-title">${escapeHtml(p.goal.name)}</span>
              ${monthProgressHtml(p.savedThisMonth, p.plan[month] ?? 0)}
            </div>
            <button type="button" class="button button--secondary button--compact" data-action="add-saving"
                    data-id="${escapeHtml(p.goal.id)}" aria-label="Lägg in pengar på ${escapeHtml(p.goal.name)}">+ Lägg in</button>
          </li>`).join('')}
      </ul>
    </section>`;
}

function paymentsSectionHtml(state, month) {
  const list = paymentChecklist(state, month);
  if (!list.rows.length) return '';
  return `
    <section class="section" aria-labelledby="betala-rubrik">
      <h2 class="section-title" id="betala-rubrik">Att betala
        <span class="section-sum${list.unpaidAmount ? '' : ' text-accent'}">${list.unpaidAmount
          ? `${formatKr(list.unpaidAmount)} kvar · ${list.paidCount}/${list.rows.length}`
          : 'Allt betalt ✓'}</span>
      </h2>
      <ul class="list">
        ${list.rows.map((r) => paidRowHtml(r)).join('')}
      </ul>
    </section>`;
}

/** En rad med bock. Används även i Inställningar. */
export function paidRowHtml({ item, amount, paid }, { sub = '' } = {}) {
  return `
    <li>
      <button type="button" class="row check-row${paid ? ' is-paid' : ''}" data-action="toggle-paid"
              data-id="${escapeHtml(item.id)}" aria-pressed="${paid}">
        <span class="checkbox" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
        </span>
        <span class="row-main">
          <span class="row-title">${escapeHtml(item.name)}</span>
          <span class="row-sub">${paid ? 'Betald' : 'Ej betald'}${sub ? ` · ${escapeHtml(sub)}` : ''}</span>
        </span>
        <span class="row-amount">${formatKr(amount)}</span>
      </button>
    </li>`;
}

export function setupHome(root) {
  root.addEventListener('click', (event) => {
    const paidButton = event.target.closest('[data-action="toggle-paid"]');
    if (paidButton) togglePaid(dateKey().slice(0, 7), paidButton.dataset.id);
    const saveButton = event.target.closest('[data-action="add-saving"]');
    if (saveButton) openSavingDialog(saveButton.dataset.id);
    if (event.target.closest('[data-action="close-month"]')) openMonthCloseDialog();
    if (event.target.closest('[data-action="export"]')) runExport();
  });
}
