/*
 * views/goals.js – Vyn "Mål" (sparmål).
 *
 *   - Denna månad: hur mycket som ska sparas, hur mycket som är registrerat
 *   - Val: jämnt fördelat / anpassat efter månaderna
 *   - Ett kort per mål (i prioritetsordning, flytta med ↑ ↓):
 *       förloppsindikator, rekommenderat belopp/mån, status (i fas/efter/
 *       går inte ihop), när målet nås med nuvarande takt, förslag om det
 *       inte går ihop, och knappen "Registrera sparande"
 *   - Totalt sparbehov per månad för kommande 12 månader
 *
 * All matte görs i budget.js → planGoals(). Den här filen visar bara resultatet.
 */

import {
  getState, currentMonth, saveGoal, deleteGoal, moveGoal, deleteSaving, updateSettings,
} from '../store.js';
import { planGoals, savingsNeedByMonth } from '../budget.js';
import { formatKr, parseKr } from '../format.js';
import { monthLabel, dateLabel, dateKey } from '../dates.js';
import { openSavingDialog } from './saving-dialog.js';
import { escapeHtml, openDialog, showToast } from '../ui.js';

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- render

export function renderGoals(root, state) {
  const month = currentMonth();
  const plans = planGoals(state, month);
  const goalIds = new Set(state.goals.map((g) => g.id));
  const plannedNow = plans.reduce((s, p) => s + (p.plan[month] ?? 0), 0);
  const registeredNow = state.savings
    .filter((s) => s.month === month)
    .reduce((sum, s) => sum + s.amount, 0);
  const generalNow = state.savings
    .filter((s) => s.month === month && !goalIds.has(s.goalId))
    .reduce((sum, s) => sum + s.amount, 0);
  const toRegister = Math.max(0, plannedNow + generalNow - registeredNow);

  root.innerHTML = `
    <h1>Sparmål</h1>

    ${plans.length ? `
      <div class="card">
        <h2 class="card-title">${capitalize(monthLabel(month))}</h2>
        <dl class="summary">
          <div><dt>Planerat sparande</dt><dd>${formatKr(plannedNow)}</dd></div>
          <div><dt>Registrerat</dt><dd>${formatKr(registeredNow)}</dd></div>
          <div class="summary-total"><dt>Kvar att spara</dt><dd>${formatKr(toRegister)}</dd></div>
        </dl>
      </div>

      <fieldset class="segmented" aria-describedby="fordelning-info">
        <legend>Fördelning</legend>
        <label><input type="radio" name="distribution" value="even" ${state.settings.savingsDistribution === 'even' ? 'checked' : ''}><span>Jämnt fördelat</span></label>
        <label><input type="radio" name="distribution" value="adaptive" ${state.settings.savingsDistribution === 'adaptive' ? 'checked' : ''}><span>Anpassat</span></label>
      </fieldset>
      <p class="muted small" id="fordelning-info">
        ${state.settings.savingsDistribution === 'adaptive'
          ? 'Anpassat: spara mer de månader du har mer pengar över (t.ex. sommarjobb) och mindre när det är tight.'
          : 'Jämnt fördelat: samma belopp varje månad fram till deadline.'}
        ${state.settings.minFlexBudget ? `Minsta rörliga budget: ${formatKr(state.settings.minFlexBudget)}/mån.` : ''}
      </p>

      <ol class="goal-list">
        ${plans.map((p, i) => goalCardHtml(p, i, plans.length, month, state)).join('')}
      </ol>
    ` : `
      <div class="card card--highlight">
        <h2>Inget sparmål ännu</h2>
        <p class="muted">Skapa ett mål, t.ex. "Körkort 6 000 kr till 1 juni", så räknar appen ut hur mycket du behöver spara varje månad.</p>
      </div>`}

    <button type="button" class="button button--primary button--block" data-action="add-goal">+ Nytt sparmål</button>

    ${plans.length ? needTableHtml(state, month) : ''}
  `;
}

function statusHtml(p) {
  if (p.done) return '<span class="status status--ok">✓ Klart</span>';
  if (p.overdue) return '<span class="status status--danger">Deadline passerad</span>';
  if (!p.feasible) return '<span class="status status--danger">Går inte ihop</span>';
  if (p.behindBy > 0) return `<span class="status status--warning">Efter ${formatKr(p.behindBy)}</span>`;
  return '<span class="status status--ok">I fas</span>';
}

function goalCardHtml(p, index, count, month, state) {
  const g = p.goal;
  const pct = Math.round(p.progress * 100);
  const thisMonthPlan = p.plan[month] ?? 0;
  const history = state.savings
    .filter((s) => s.goalId === g.id)
    .sort((a, b) => b.month.localeCompare(a.month));

  let planText = '';
  if (p.done) {
    planText = 'Målet är nått! 🎉';
  } else if (p.overdue) {
    planText = `Deadline var ${dateLabel(g.deadline)}. ${formatKr(p.remaining)} saknas.`;
  } else if (p.mode === 'adaptive') {
    const used = p.amounts.filter((a) => a > 0);
    const min = used.length ? Math.min(...used) : 0;
    const max = used.length ? Math.max(...used) : 0;
    planText = `Spara <strong>${min === max ? formatKr(min) : `${formatKr(min)}–${formatKr(max)}`}/mån</strong> till ${dateLabel(g.deadline)} (${p.months.length} mån)`;
  } else {
    planText = `Spara <strong>${formatKr(p.monthly)}/mån</strong> till ${dateLabel(g.deadline)} (${p.months.length} mån)`;
  }

  let paceText = '';
  // En prognos "enligt planen" är missvisande om planen inte går ihop.
  const showPace = p.feasible || p.paceSource === 'actual';
  if (!p.done && p.projectedMonth && showPace) {
    paceText = `${p.paceSource === 'actual' ? `Med nuvarande takt (${formatKr(p.pace)}/mån)` : 'Enligt planen'} nås målet i ${monthLabel(p.projectedMonth)}.`;
  } else if (!p.done && showPace) {
    paceText = 'Inget sparande registrerat ännu.';
  }

  return `
    <li class="goal-card${p.done ? ' goal-card--done' : ''}">
      <div class="goal-head">
        <button type="button" class="goal-title" data-action="edit-goal" data-id="${escapeHtml(g.id)}">
          <span class="goal-rank">${index + 1}</span>${escapeHtml(g.name)}
        </button>
        ${statusHtml(p)}
      </div>

      <div class="progress" role="progressbar" aria-label="Sparat till ${escapeHtml(g.name)}"
           aria-valuemin="0" aria-valuemax="${g.target}" aria-valuenow="${Math.min(p.savedTotal, g.target)}">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>
      <p class="goal-amounts"><strong>${formatKr(p.savedTotal)}</strong> av ${formatKr(g.target)} <span class="muted">· ${pct} %</span></p>

      <p class="goal-plan">${planText}</p>
      ${paceText ? `<p class="muted small${p.projectedLate ? ' text-warning' : ''}">${paceText}${p.projectedLate ? ' Det är efter deadline.' : ''}</p>` : ''}

      ${p.suggestions ? suggestionsHtml(p, state) : ''}

      ${!p.done ? `
        ${monthProgressHtml(p.savedThisMonth, thisMonthPlan)}
        <div class="goal-actions">
          <button type="button" class="button button--secondary" data-action="register" data-id="${escapeHtml(g.id)}">
            + Lägg in pengar
          </button>
          <button type="button" class="icon-button" data-action="move-up" data-id="${escapeHtml(g.id)}"
                  aria-label="Flytta upp ${escapeHtml(g.name)}" ${index === 0 ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>
          </button>
          <button type="button" class="icon-button" data-action="move-down" data-id="${escapeHtml(g.id)}"
                  aria-label="Flytta ner ${escapeHtml(g.name)}" ${index === count - 1 ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>
        </div>` : ''}

      ${history.length ? `
        <details class="goal-history">
          <summary>Registrerat sparande (${history.length})</summary>
          <ul class="list">
            ${history.map((s) => `
              <li>
                <button type="button" class="row" data-action="delete-saving" data-id="${escapeHtml(s.id)}">
                  <span class="row-main"><span class="row-title">${capitalize(monthLabel(s.month))}</span>
                  <span class="row-sub">Tryck för att ta bort</span></span>
                  <span class="row-amount">${formatKr(s.amount)}</span>
                </button>
              </li>`).join('')}
          </ul>
        </details>` : ''}
    </li>`;
}

/** "Denna månad: 50 av 300 kr" med en liten stapel. Används även på startsidan. */
export function monthProgressHtml(saved, planned) {
  if (planned <= 0 && saved <= 0) return '';
  const pct = planned > 0 ? Math.min(100, Math.round((saved / planned) * 100)) : 100;
  const left = Math.max(0, planned - saved);
  return `
    <div class="month-progress">
      <div class="month-progress-text">
        <span>Denna månad: <strong>${formatKr(saved)}</strong> av ${formatKr(planned)}</span>
        <span class="${left ? 'muted' : 'text-accent'}">${left ? `${formatKr(left)} kvar` : 'Klart ✓'}</span>
      </div>
      <div class="mini-progress" aria-hidden="true"><div style="width:${pct}%"></div></div>
    </div>`;
}

function suggestionsHtml(p, state) {
  const s = p.suggestions;
  const g = p.goal;
  const items = [];
  if (s.adaptiveFits) {
    items.push(`<button type="button" class="suggestion" data-action="use-adaptive">Byt till <strong>anpassat</strong> sparande – då går det ihop</button>`);
  }
  if (s.adaptiveDeadline) {
    items.push(`<button type="button" class="suggestion" data-action="set-deadline-adaptive" data-id="${escapeHtml(g.id)}" data-value="${s.adaptiveDeadline}">
      Flytta deadline till <strong>${dateLabel(s.adaptiveDeadline)}</strong> och byt till anpassat sparande</button>`);
  }
  if (s.deadline) {
    items.push(`<button type="button" class="suggestion" data-action="set-deadline" data-id="${escapeHtml(g.id)}" data-value="${s.deadline}">
      Flytta deadline till <strong>${dateLabel(s.deadline)}</strong></button>`);
  }
  if (s.target) {
    items.push(`<button type="button" class="suggestion" data-action="set-target" data-id="${escapeHtml(g.id)}" data-value="${s.target}">
      Sänk målet till <strong>${formatKr(s.target)}</strong></button>`);
  }
  const expenses = s.bigExpenses.length
    ? `<p class="small">Största fasta posterna: ${s.bigExpenses.map((x) => `${escapeHtml(x.item.name)} ${formatKr(x.amount)}`).join(', ')}.
       <a href="#installningar">Ändra fasta poster</a></p>`
    : '';

  const problemText = p.overdue
    ? 'Deadline har redan passerat.'
    : `Den rörliga budgeten hamnar under ${state.settings.minFlexBudget ? `din minimigräns (${formatKr(state.settings.minFlexBudget)})` : '0 kr'}
       i ${p.problems.length === 1 ? monthLabel(p.problems[0].month) : `${p.problems.length} månader`}
       – som mest ${formatKr(Math.max(...p.problems.map((x) => x.shortfall)))} för lite.`;

  return `
    <div class="alert alert--danger">
      <p><strong>${problemText}</strong></p>
      ${items.length ? `<p class="small">Förslag – tryck för att använda:</p><div class="suggestions">${items.join('')}</div>` : ''}
      ${expenses}
    </div>`;
}

function needTableHtml(state, month) {
  const rows = savingsNeedByMonth(state, month, 12);
  return `
    <section class="section" aria-labelledby="sparbehov">
      <h2 class="section-title" id="sparbehov">Sparbehov per månad</h2>
      <table class="need-table">
        <thead><tr><th scope="col">Månad</th><th scope="col">Sparande</th><th scope="col">Rörligt kvar</th></tr></thead>
        <tbody>
          ${rows.map((r) => `
            <tr>
              <th scope="row">${capitalize(monthLabel(r.month, { short: true }))}</th>
              <td>${formatKr(r.savings)}</td>
              <td class="${r.belowMin ? 'text-danger' : ''}">${formatKr(r.flex)}${r.belowMin ? ' <span class="small">⚠ för lite</span>' : ''}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </section>`;
}

// ---------------------------------------------------------------- händelser

export function setupGoals(root) {
  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || target.disabled) return;
    const { action, id, value } = target.dataset;
    const goal = id && getState().goals.find((g) => g.id === id);

    switch (action) {
      case 'add-goal':
        openGoalDialog(null);
        break;
      case 'edit-goal':
        if (goal) openGoalDialog(goal);
        break;
      case 'move-up':
        moveGoal(id, -1);
        break;
      case 'move-down':
        moveGoal(id, 1);
        break;
      case 'register':
        openSavingDialog(id);
        break;
      case 'use-adaptive':
        updateSettings({ savingsDistribution: 'adaptive' });
        break;
      case 'set-deadline':
        saveGoal({ id, deadline: value });
        showToast(`Ny deadline: ${dateLabel(value)}`);
        break;
      case 'set-deadline-adaptive':
        updateSettings({ savingsDistribution: 'adaptive' });
        saveGoal({ id, deadline: value });
        showToast(`Ny deadline: ${dateLabel(value)}, anpassat sparande`);
        break;
      case 'set-target':
        saveGoal({ id, target: Number(value) });
        showToast(`Nytt mål: ${formatKr(Number(value))}`);
        break;
      case 'delete-saving': {
        const saving = getState().savings.find((s) => s.id === id);
        if (saving && window.confirm(`Ta bort ${formatKr(saving.amount)} registrerat i ${monthLabel(saving.month)}?`)) {
          deleteSaving(id);
        }
        break;
      }
    }
  });

  root.addEventListener('change', (event) => {
    if (event.target.name === 'distribution') {
      updateSettings({ savingsDistribution: event.target.value });
    }
  });
}

// ---------------------------------------------------------------- dialoger

function openGoalDialog(goal) {
  const isNew = !goal;
  const today = dateKey();
  openDialog({
    title: isNew ? 'Nytt sparmål' : 'Redigera sparmål',
    body: `
      <label class="field">
        <span>Namn</span>
        <input name="name" maxlength="40" autocomplete="off" required ${isNew ? 'autofocus' : ''}
               value="${escapeHtml(goal?.name ?? '')}" placeholder="t.ex. Körkort">
      </label>
      <div class="field-row">
        <label class="field">
          <span>Målbelopp (kr)</span>
          <input name="target" inputmode="numeric" pattern="[0-9 ]*" autocomplete="off" required
                 value="${goal?.target ?? ''}" placeholder="6000">
        </label>
        <label class="field">
          <span>Redan sparat (kr)</span>
          <input name="startSaved" inputmode="numeric" pattern="[0-9 ]*" autocomplete="off"
                 value="${goal?.startSaved || ''}" placeholder="0">
        </label>
      </div>
      <label class="field">
        <span>Deadline</span>
        <input type="date" name="deadline" required value="${goal?.deadline ?? ''}" min="${today}">
      </label>
      ${!isNew ? '<p class="muted small">"Redan sparat" är det du hade när målet skapades. Sparande efter det registrerar du med knappen på målet.</p>' : ''}`,
    onSubmit(fd) {
      const name = String(fd.get('name')).trim();
      const target = parseKr(fd.get('target'));
      const startSaved = parseKr(fd.get('startSaved') || '0');
      const deadline = fd.get('deadline');
      if (!name) return 'Skriv ett namn.';
      if (!target || target <= 0) return 'Skriv ett målbelopp större än 0.';
      if (startSaved === null || startSaved < 0) return 'Skriv hur mycket som redan är sparat (eller lämna tomt).';
      if (!deadline) return 'Välj en deadline.';
      saveGoal({ ...goal, name, target, startSaved, deadline });
    },
    onDelete: isNew ? null : () => deleteGoal(goal.id),
    deleteConfirm: `Ta bort målet "${goal?.name}"? Det du redan sparat till målet räknas som allmänt sparande.`,
  });
}
