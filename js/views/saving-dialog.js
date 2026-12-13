/*
 * views/saving-dialog.js – "Lägg in pengar" på ett sparmål.
 *
 * Man kan lägga in hur lite som helst, hur många gånger som helst:
 * har målet 300 kr denna månad och du lägger in 50 kr idag, står det
 * "50 av 300 kr" och 250 kr kvar. Allt som läggs in samma månad summeras.
 *
 * Används från startsidan och från fliken Mål.
 */

import { getState, currentMonth, addSaving } from '../store.js';
import { planGoals } from '../budget.js';
import { formatKr, parseKr } from '../format.js';
import { monthLabel, addMonths } from '../dates.js';
import { openDialog, showToast } from '../ui.js';

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function openSavingDialog(goalId) {
  const state = getState();
  const month = currentMonth();
  const plan = planGoals(state, month).find((p) => p.goal.id === goalId);
  if (!plan) return;
  const goal = plan.goal;
  const planned = plan.plan[month] ?? 0;
  const left = Math.max(0, planned - plan.savedThisMonth);

  const options = Array.from({ length: 6 }, (_, i) => addMonths(month, -i))
    .map((m) => `<option value="${m}">${capitalize(monthLabel(m))}</option>`)
    .join('');

  openDialog({
    title: `Lägg in – ${goal.name}`,
    body: `
      <p class="muted">
        ${planned > 0
          ? `Denna månad: <strong>${formatKr(plan.savedThisMonth)} av ${formatKr(planned)}</strong>${left > 0 ? ` · ${formatKr(left)} kvar` : ' · klart ✓'}`
          : `Totalt sparat: ${formatKr(plan.savedTotal)} av ${formatKr(goal.target)}`}
      </p>
      <label class="amount-field">
        <span class="visually-hidden">Belopp i kronor</span>
        <input name="amount" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0">
        <span class="amount-suffix" aria-hidden="true">kr</span>
      </label>
      ${left > 0 ? `
        <div class="chips quick-amounts">
          <button type="button" class="chip" data-fill="${left}">Resten: ${formatKr(left)}</button>
        </div>` : ''}
      <label class="field">
        <span>Månad</span>
        <select name="month">${options}</select>
      </label>`,
    submitLabel: 'Lägg in',
    onOpen(form) {
      const input = form.elements.amount;
      input.focus();
      form.querySelector('[data-fill]')?.addEventListener('click', (event) => {
        input.value = event.currentTarget.dataset.fill;
        input.focus();
      });
    },
    onSubmit(fd) {
      const amount = parseKr(fd.get('amount'));
      if (!amount || amount <= 0) return 'Skriv ett belopp större än 0.';
      const forMonth = fd.get('month');
      addSaving({ goalId: goal.id, month: forMonth, amount });
      const nowLeft = forMonth === month && planned > 0 ? left - amount : null;
      showToast(
        nowLeft === null ? `${formatKr(amount)} lagt in på ${goal.name}`
          : nowLeft > 0 ? `${formatKr(amount)} inlagt · ${formatKr(nowLeft)} kvar denna månad`
          : `${formatKr(amount)} inlagt · ${goal.name} klart för ${monthLabel(month, { withYear: false })} ✓`
      );
    },
  });
}
