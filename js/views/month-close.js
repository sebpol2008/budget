/*
 * views/month-close.js – Dialogen "November är slut".
 *
 * Öppnas automatiskt när appen startar (eller visas igen) i en ny månad,
 * och från kortet på startsidan. Har flera månader passerat avslutas de
 * en i taget, äldst först – eller alla på en gång med "Hoppa över".
 *
 * Överskottet räknas om direkt när man kryssar i/ur planerat sparande,
 * så att man ser exakt vad som blir kvar innan man väljer.
 */

import { getState, closeMonth, skipToMonth } from '../store.js';
import { monthCloseSummary, closingSurplus, pendingMonths } from '../budget.js';
import { formatKr } from '../format.js';
import { monthKey, monthLabel, addMonths } from '../dates.js';
import { escapeHtml, openDialog, showToast } from '../ui.js';

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Månader som väntar på att avslutas (äldst först). */
export function getPendingMonths() {
  return pendingMonths(getState(), monthKey());
}

export function openMonthCloseDialog() {
  if (document.querySelector('dialog.sheet[open]')) return; // en dialog i taget
  const pending = getPendingMonths();
  if (!pending.length) return;

  const state = getState();
  const month = pending[0];
  const next = addMonths(month, 1);
  const name = monthLabel(month, { withYear: false });
  const nextName = monthLabel(next, { withYear: false });
  const summary = monthCloseSummary(state, month);
  const goals = [...state.goals].sort((a, b) => a.priority - b.priority);

  const body = `
    <dl class="summary">
      <div><dt>Inkomster</dt><dd>${formatKr(summary.income)}</dd></div>
      ${summary.carryOver ? `<div><dt>Överfört</dt><dd>${formatKr(summary.carryOver)}</dd></div>` : ''}
      <div><dt>Fasta poster</dt><dd>${formatKr(-summary.fixed)}</dd></div>
      <div><dt>Spenderat</dt><dd>${formatKr(-summary.spent)}</dd></div>
      ${summary.saved ? `<div><dt>Sparat</dt><dd>${formatKr(-summary.saved)}</dd></div>` : ''}
    </dl>

    ${summary.missingSavings.length ? `
      <fieldset class="checks">
        <legend>Planerat sparande som inte är registrerat – sparade du det?</legend>
        ${summary.missingSavings.map((x) => `
          <label class="check">
            <input type="checkbox" name="confirm" value="${escapeHtml(x.goal.id)}" checked>
            <span>${escapeHtml(x.goal.name)}: <strong>${formatKr(x.missing)}</strong>
              <small class="muted">(planerat ${formatKr(x.planned)}, registrerat ${formatKr(x.registered)})</small></span>
          </label>`).join('')}
      </fieldset>` : ''}

    <p class="close-result" data-result></p>

    <fieldset class="choices" data-when="surplus">
      <legend>Vad ska hända med överskottet?</legend>
      <label class="choice"><input type="radio" name="action" value="carry" checked>
        <span>För över till ${nextName}<small>Du får mer att spendera nästa månad</small></span></label>
      ${goals.length ? `
        <label class="choice"><input type="radio" name="action" value="goal">
          <span>Lägg på sparmål
            <select name="goalId" aria-label="Välj sparmål">
              ${goals.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`).join('')}
            </select></span></label>` : ''}
      <label class="choice"><input type="radio" name="action" value="general">
        <span>Allmänt sparande<small>Räknas som sparat, utan särskilt mål</small></span></label>
    </fieldset>

    <fieldset class="choices" data-when="deficit">
      <legend>Vad ska hända med underskottet?</legend>
      <label class="choice"><input type="radio" name="deficitAction" value="carry" checked>
        <span>Dra av från ${nextName}<small>Nästa månads rörliga budget blir mindre</small></span></label>
      <label class="choice"><input type="radio" name="deficitAction" value="reset">
        <span>Nollställ<small>T.ex. om det täcktes med sparpengar</small></span></label>
    </fieldset>`;

  openDialog({
    title: `${capitalize(monthLabel(month))} är slut`,
    body,
    submitLabel: `Avsluta ${name}`,
    onOpen(form) {
      const update = () => {
        const confirmed = [...form.querySelectorAll('input[name="confirm"]:checked')].map((i) => i.value);
        const surplus = closingSurplus(summary, confirmed);
        const result = form.querySelector('[data-result]');
        result.textContent = surplus > 0 ? `Överskott: ${formatKr(surplus)}`
          : surplus < 0 ? `Underskott: ${formatKr(-surplus)}`
          : 'Budgeten gick precis jämnt ut.';
        result.className = `close-result ${surplus < 0 ? 'text-danger' : surplus > 0 ? 'text-accent' : ''}`;
        form.querySelector('[data-when="surplus"]').hidden = surplus <= 0;
        form.querySelector('[data-when="deficit"]').hidden = surplus >= 0;
      };
      // Att välja ett mål i listan väljer också "Lägg på sparmål".
      form.elements.goalId?.addEventListener('change', () => { form.querySelector('input[value="goal"]').checked = true; });
      form.addEventListener('change', update);
      update();
    },
    onSubmit(fd) {
      const confirmedGoalIds = fd.getAll('confirm');
      const surplus = closingSurplus(summary, confirmedGoalIds);
      const action = surplus < 0 ? fd.get('deficitAction') : fd.get('action');
      const result = closeMonth(month, { confirmedGoalIds, action, goalId: fd.get('goalId') });
      if (result) showToast(toastText(result, nextName));
      // Fler månader kvar? Öppna nästa när den här dialogen har stängts.
      setTimeout(openMonthCloseDialog, 300);
    },
    extraButtons: pending.length > 1 ? [{
      label: `Hoppa över alla ${pending.length} månader`,
      onClick: () => {
        if (window.confirm(`Hoppa fram till ${monthLabel(monthKey())} utan att föra över eller spara något?`)) {
          skipToMonth(monthKey());
        }
      },
    }] : [],
  });
}

function toastText(result, nextName) {
  const amount = formatKr(Math.abs(result.surplus));
  switch (result.record.action) {
    case 'carry': return result.surplus >= 0 ? `${amount} förs över till ${nextName}` : `${amount} dras av från ${nextName}`;
    case 'goal': return `${amount} lagt på sparmål`;
    case 'general': return `${amount} sparat`;
    default: return `Välkommen till ${nextName}!`;
  }
}
