/*
 * views/planning.js – Vyn "Planering".
 *
 * Två lägen:
 *   1. Tidslinjen: diagram över totalt sparat + ett kort per månad
 *      (denna månad och 12 framåt, "Visa fler" lägger till 12 åt gången).
 *      Varje kort visar inkomster, fasta poster, sparande och rörlig budget,
 *      och märken för det som avviker (extra inkomst, engångsutgift …).
 *   2. En enskild månad (när man trycker på ett kort): alla poster som gäller
 *      just den månaden. Här kan man ändra en post BARA för den månaden,
 *      hoppa över den, låta den sluta gälla, eller lägga till engångsposter.
 *
 * Alla månader "ärver" inkomster och fasta poster automatiskt – det är
 * amountForMonth() i budget.js som räknar ut vad som gäller varje månad.
 */

import { getState, currentMonth, setOverride, endItemAfter } from '../store.js';
import { forecast, monthChanges, amountForMonth, itemStatus, monthBudget } from '../budget.js';
import { formatKr, parseKr } from '../format.js';
import { monthLabel } from '../dates.js';
import { escapeHtml, openDialog } from '../ui.js';
import { lineChartHtml, attachLineChart } from '../chart.js';
import { openItemDialog } from './item-dialog.js';

const STEP = 12;
const MAX_MONTHS = 36;

let openMonth = null;     // vald månad, eller null = tidslinjen
let monthsAhead = STEP;   // hur många månader framåt som visas

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- render

export function renderPlanning(root, state) {
  if (openMonth && openMonth < currentMonth()) openMonth = null;
  root.innerHTML = openMonth ? monthDetailHtml(state, openMonth) : timelineHtml(state);
  attachLineChart(root.querySelector('.chart'));
}

function timelineHtml(state) {
  const start = currentMonth();
  const rows = forecast(state, start, monthsAhead + 1);
  const hasSavings = rows.some((r) => r.cumulativeSaved > 0);
  const negative = rows.filter((r) => r.flex < 0);

  return `
    <h1>Planering</h1>

    <section class="section" aria-labelledby="sparat-over-tid">
      <h2 class="section-title" id="sparat-over-tid">Totalt sparat
        ${hasSavings ? `<span class="section-sum">${formatKr(rows.at(-1).cumulativeSaved)} i ${monthLabel(rows.at(-1).month, { short: true })}</span>` : ''}
      </h2>
      ${hasSavings
        ? lineChartHtml({
            points: rows.map((r) => ({
              label: monthLabel(r.month, { short: true, withYear: false }),
              title: capitalize(monthLabel(r.month)),
              value: r.cumulativeSaved,
            })),
            ariaLabel: `Totalt sparat över tid, från ${formatKr(rows[0].cumulativeSaved)} till ${formatKr(rows.at(-1).cumulativeSaved)}`,
          })
        : `<p class="placeholder">Här visas hur ditt sparande växer månad för månad när du har lagt till ett sparmål under <a href="#mal">Mål</a>.</p>`}
    </section>

    ${negative.length ? `
      <div class="alert alert--danger" role="status">
        ${negative.length === 1 ? 'En månad går' : `${negative.length} månader går`} back:
        ${negative.map((r) => monthLabel(r.month, { short: true })).join(', ')}. Tryck på månaden för att se varför.
      </div>` : ''}

    <section class="section" aria-labelledby="manader">
      <h2 class="section-title" id="manader">Månader <span class="section-sum">rörlig budget</span></h2>
      <ul class="timeline">
        ${rows.map((r) => monthCardHtml(state, r, r.month === start)).join('')}
      </ul>
      ${monthsAhead < MAX_MONTHS ? `
        <button type="button" class="button button--secondary button--block" data-action="more-months">
          Visa ${STEP} månader till
        </button>` : ''}
    </section>
  `;
}

function monthCardHtml(state, row, isCurrent) {
  const changes = monthChanges(state, row.month);
  return `
    <li>
      <button type="button" class="month-card" data-action="open-month" data-month="${row.month}">
        <span class="month-card-head">
          <span class="month-card-name">${capitalize(monthLabel(row.month))}${isCurrent ? ' <span class="tag">Nu</span>' : ''}</span>
          <span class="month-card-flex${row.flex < 0 ? ' text-danger' : ''}">${formatKr(row.flex)}</span>
        </span>
        <span class="month-card-meta">
          In ${formatKr(row.income)} · Fasta ${formatKr(row.fixed)}${row.savings ? ` · Spara ${formatKr(row.savings)}` : ''}${row.carryOver ? ` · Överfört ${formatKr(row.carryOver)}` : ''}
        </span>
        ${row.cumulativeSaved > 0 ? `<span class="month-card-meta">Totalt sparat: ${formatKr(row.cumulativeSaved)}</span>` : ''}
        ${changes.length ? `<span class="badges">${changes.map(badgeHtml).join('')}</span>` : ''}
      </button>
    </li>`;
}

/**
 * Märke för en avvikelse. Grönt = mer pengar den månaden, rött = mindre.
 */
function badgeHtml({ kind, listName, item, amount }) {
  const name = escapeHtml(item.name);
  const isIncome = listName === 'incomes';
  let text;
  let moreMoney;
  switch (kind) {
    case 'once':
      text = `${name} ${isIncome ? '+' : '−'}${formatKr(amount)}`;
      moreMoney = isIncome;
      break;
    case 'start':
      text = `${name} börjar`;
      moreMoney = isIncome;
      break;
    case 'end':
      text = `${name} har slutat`;
      moreMoney = !isIncome;
      break;
    case 'override':
      text = amount === 0 ? `${name} hoppas över` : `${name} ${formatKr(amount)}`;
      moreMoney = isIncome ? amount > item.amount : amount < item.amount;
      break;
  }
  return `<span class="badge badge--${moreMoney ? 'plus' : 'minus'}">${text}</span>`;
}

function monthDetailHtml(state, month) {
  const budget = monthBudget(state, month);
  const label = monthLabel(month);

  return `
    <button type="button" class="back-link" data-action="close-month">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg> Alla månader
    </button>
    <h1>${capitalize(label)}</h1>

    <div class="card">
      <dl class="summary">
        <div><dt>Inkomster</dt><dd>${formatKr(budget.income)}</dd></div>
        ${budget.carryOver ? `<div><dt>Överfört</dt><dd>${formatKr(budget.carryOver)}</dd></div>` : ''}
        <div><dt>Fasta poster</dt><dd>${formatKr(-budget.fixed)}</dd></div>
        <div><dt>Planerat sparande</dt><dd>${formatKr(-budget.savings)}</dd></div>
        <div class="summary-total"><dt>Rörlig budget</dt><dd class="${budget.flex < 0 ? 'text-danger' : ''}">${formatKr(budget.flex)}</dd></div>
      </dl>
    </div>

    ${itemsInMonthHtml(state, 'incomes', month, 'Inkomster', `+ Extra inkomst i ${monthLabel(month, { withYear: false })}`)}
    ${itemsInMonthHtml(state, 'expenses', month, 'Fasta poster', `+ Engångsutgift i ${monthLabel(month, { withYear: false })}`)}

    <p class="muted small">Tryck på en återkommande post för att ändra den bara för ${label}.
    Ändringar för alla månader gör du under Inställningar.</p>
  `;
}

function itemsInMonthHtml(state, listName, month, title, addLabel) {
  const items = state[listName]
    .filter((item) => itemStatus(item, month) === 'active')
    .sort((a, b) => (a.recurrence === b.recurrence ? a.name.localeCompare(b.name, 'sv') : a.recurrence === 'once' ? 1 : -1));

  const rows = items.map((item) => {
    const amount = amountForMonth(item, month);
    let sub = 'Varje månad';
    if (item.recurrence === 'once') sub = 'Engångs';
    else if (amount === 0) sub = `Hoppas över (vanligtvis ${formatKr(item.amount)})`;
    else if (amount !== item.amount) sub = `Ändrad denna månad (vanligtvis ${formatKr(item.amount)})`;
    if (item.recurrence === 'monthly' && item.endMonth === month) sub += ' · sista månaden';

    return `
      <li>
        <button type="button" class="row${amount === 0 ? ' row--inactive' : ''}" data-action="edit-month-item"
                data-list="${listName}" data-id="${escapeHtml(item.id)}">
          <span class="row-main">
            <span class="row-title">${escapeHtml(item.name)}</span>
            <span class="row-sub">${escapeHtml(sub)}</span>
          </span>
          <span class="row-amount">${formatKr(amount)}</span>
        </button>
      </li>`;
  });

  return `
    <section class="section">
      <h2 class="section-title">${title} <span class="section-sum">${formatKr(items.reduce((s, i) => s + amountForMonth(i, month), 0))}</span></h2>
      ${rows.length ? `<ul class="list">${rows.join('')}</ul>` : '<p class="muted">Inga denna månad.</p>'}
      <button type="button" class="button button--secondary button--block" data-action="add-once" data-list="${listName}">
        ${escapeHtml(addLabel)}
      </button>
    </section>`;
}

// ---------------------------------------------------------------- händelser

export function setupPlanning(root, rerender) {
  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const { action, list, id, month } = target.dataset;

    switch (action) {
      case 'more-months':
        monthsAhead = Math.min(MAX_MONTHS, monthsAhead + STEP);
        rerender();
        break;
      case 'open-month':
        openMonth = month;
        rerender();
        window.scrollTo(0, 0);
        break;
      case 'close-month':
        openMonth = null;
        rerender();
        break;
      case 'add-once':
        openItemDialog(list, null, { recurrence: 'once', month: openMonth });
        break;
      case 'edit-month-item': {
        const item = getState()[list].find((x) => x.id === id);
        if (!item) return;
        if (item.recurrence === 'once') openItemDialog(list, item);
        else openMonthItemDialog(list, item, openMonth);
        break;
      }
    }
  });
}

/** Ändra en återkommande post bara för en viss månad. */
function openMonthItemDialog(listName, item, month) {
  const label = monthLabel(month);
  const current = amountForMonth(item, month);
  const hasOverride = Object.hasOwn(item.overrides, month);
  const isLastMonth = item.endMonth === month;

  openDialog({
    title: `${item.name} – ${label}`,
    body: `
      <p class="muted">Vanligt belopp: ${formatKr(item.amount)} per månad. Det du ändrar här gäller bara ${label}.</p>
      <label class="field">
        <span>Belopp i ${label}</span>
        <input name="amount" inputmode="numeric" pattern="[0-9 ]*" autocomplete="off" value="${current}">
      </label>`,
    submitLabel: 'Spara för denna månad',
    onSubmit(fd) {
      const amount = parseKr(fd.get('amount'));
      if (amount === null || amount < 0) return 'Skriv ett belopp (0 eller mer).';
      setOverride(listName, item.id, month, amount);
    },
    extraButtons: [
      current !== 0 && { label: 'Hoppa över denna månad', onClick: () => setOverride(listName, item.id, month, 0) },
      hasOverride && { label: `Återställ till ${formatKr(item.amount)}`, onClick: () => setOverride(listName, item.id, month, null) },
      !isLastMonth && {
        label: `Sluta gälla efter ${monthLabel(month, { short: true })}`,
        onClick: () => endItemAfter(listName, item.id, month),
      },
      { label: 'Ändra för alla månader …', onClick: () => openItemDialog(listName, item) },
    ].filter(Boolean),
  });
}
