/*
 * views/log.js – Vyn "Logga": månadsöversikt.
 *
 *   - Bläddra mellan månader (‹ ›)
 *   - Spenderat jämfört med månadens rörliga budget
 *   - Diagram: spenderat per kategori (liggande staplar, störst först).
 *     Staplarna är vanliga <div>:ar med bredd i procent – inget bibliotek behövs.
 *     Längsta stapeln = största kategorin; procenten visar andel av totalen.
 *   - Lista med alla köp, grupperade per dag. Tryck på ett köp för att ändra.
 */

import { getState } from '../store.js';
import { purchasesInMonth, spendingByCategory, monthBudget } from '../budget.js';
import { formatKr } from '../format.js';
import { monthKey, dateKey, addDays, addMonths, monthLabel, dayLabel } from '../dates.js';
import { escapeHtml } from '../ui.js';
import { openPurchaseDialog } from './purchase-dialog.js';

let viewedMonth = null; // vilken månad som visas; null = innevarande

function monthBounds(state) {
  const current = monthKey();
  const earliest = state.purchases.reduce(
    (min, p) => (p.date.slice(0, 7) < min ? p.date.slice(0, 7) : min),
    current
  );
  return { earliest, current };
}

export function renderLog(root, state) {
  const { earliest, current } = monthBounds(state);
  if (!viewedMonth || viewedMonth > current) viewedMonth = current;
  if (viewedMonth < earliest) viewedMonth = earliest;
  const month = viewedMonth;

  const purchases = purchasesInMonth(state.purchases, month);
  const byCategory = spendingByCategory(state.purchases, month);
  const spent = purchases.reduce((s, p) => s + p.amount, 0);
  const { flex } = monthBudget(state, month);
  const categoryName = (id) => state.categories.find((c) => c.id === id)?.name ?? 'Okänd';
  const maxAmount = byCategory[0]?.amount ?? 0;

  root.innerHTML = `
    <h1>Logga</h1>

    <div class="month-nav">
      <button type="button" class="icon-button" data-action="prev-month" aria-label="Föregående månad"
              ${month <= earliest ? 'disabled' : ''}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
      </button>
      <h2>${escapeHtml(capitalize(monthLabel(month)))}</h2>
      <button type="button" class="icon-button" data-action="next-month" aria-label="Nästa månad"
              ${month >= current ? 'disabled' : ''}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </button>
    </div>

    <div class="card">
      <dl class="summary">
        <div><dt>Spenderat</dt><dd>${formatKr(spent)}</dd></div>
        <div><dt>Rörlig budget</dt><dd>${formatKr(flex)}</dd></div>
        <div class="summary-total"><dt>Kvar</dt><dd class="${flex - spent < 0 ? 'text-danger' : ''}">${formatKr(flex - spent)}</dd></div>
      </dl>
    </div>

    ${byCategory.length ? `
      <section class="section" aria-labelledby="per-kategori">
        <h2 class="section-title" id="per-kategori">Per kategori</h2>
        <ul class="bars">
          ${byCategory.map((row) => {
            const pct = Math.round(row.share * 100);
            const name = escapeHtml(categoryName(row.categoryId));
            return `
              <li class="bar-row">
                <div class="bar-head">
                  <span>${name}</span>
                  <span class="bar-value">${formatKr(row.amount)} <span class="muted">${pct} %</span></span>
                </div>
                <div class="bar-track" aria-hidden="true">
                  <div class="bar-fill" style="width:${Math.max(1, (row.amount / maxAmount) * 100)}%"></div>
                </div>
              </li>`;
          }).join('')}
        </ul>
      </section>` : ''}

    <section class="section" aria-labelledby="alla-kop">
      <h2 class="section-title" id="alla-kop">Köp <span class="section-sum">${purchases.length} st</span></h2>
      ${purchases.length ? renderGroupedList(purchases, categoryName) : `
        <p class="muted">Inga köp ${month === current ? 'ännu den här månaden' : 'den här månaden'}.
        Tryck på <strong>+</strong> för att logga ett köp.</p>`}
    </section>
  `;
}

function renderGroupedList(purchases, categoryName) {
  const today = dateKey();
  const yesterday = addDays(today, -1);
  const groups = new Map();
  for (const p of purchases) {
    if (!groups.has(p.date)) groups.set(p.date, []);
    groups.get(p.date).push(p);
  }

  return [...groups].map(([date, items]) => {
    const label = date === today ? 'Idag' : date === yesterday ? 'Igår' : capitalize(dayLabel(date));
    const total = items.reduce((s, p) => s + p.amount, 0);
    return `
      <h3 class="day-heading"><span>${label}</span><span>${formatKr(total)}</span></h3>
      <ul class="list">
        ${items.map((p) => `
          <li>
            <button type="button" class="row" data-action="edit-purchase" data-id="${escapeHtml(p.id)}">
              <span class="row-main">
                <span class="row-title">${escapeHtml(p.note || categoryName(p.categoryId))}</span>
                ${p.note ? `<span class="row-sub">${escapeHtml(categoryName(p.categoryId))}</span>` : ''}
              </span>
              <span class="row-amount">${formatKr(p.amount)}</span>
            </button>
          </li>`).join('')}
      </ul>`;
  }).join('');
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function setupLog(root, rerender) {
  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || target.disabled) return;
    switch (target.dataset.action) {
      case 'prev-month':
        viewedMonth = addMonths(viewedMonth, -1);
        rerender();
        break;
      case 'next-month':
        viewedMonth = addMonths(viewedMonth, 1);
        rerender();
        break;
      case 'edit-purchase': {
        const purchase = getState().purchases.find((p) => p.id === target.dataset.id);
        if (purchase) openPurchaseDialog(purchase);
        break;
      }
    }
  });
}
