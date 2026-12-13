/*
 * budget.js – All beräkningslogik.
 *
 * Reglerna för modulen:
 *   - Bara "rena" funktioner: samma indata ger alltid samma utdata.
 *   - Ingen DOM, ingen lagring, inget new Date() inuti funktionerna –
 *     dagens datum skickas in som parameter. Det gör allt enkelt att testa
 *     (se tests/budget.test.js).
 *
 * Fylls på i kommande steg (sparmål, prognos …).
 */

import { daysInMonth, startOfWeek, addDays, addMonths, monthRange, monthsBetween } from './dates.js';

/**
 * Hur mycket en inkomst/fast post är värd en viss månad.
 *
 * Återkommande ("monthly"): gäller från startMonth till och med endMonth
 * (båda valfria). En månad kan ha ett avvikande belopp i item.overrides,
 * t.ex. { "2027-06": 0 } för att hoppa över juni.
 * Engångs ("once"): gäller bara i item.month.
 */
export function amountForMonth(item, month) {
  if (!item) return 0;
  if (item.recurrence === 'once') {
    return item.month === month ? item.amount : 0;
  }
  if (item.startMonth && month < item.startMonth) return 0;
  if (item.endMonth && month > item.endMonth) return 0;
  if (item.overrides && Object.hasOwn(item.overrides, month)) {
    return item.overrides[month];
  }
  return item.amount;
}

/** Summan av alla poster i en lista för en viss månad. */
export function totalForMonth(items, month) {
  return items.reduce((sum, item) => sum + amountForMonth(item, month), 0);
}

/**
 * Var befinner sig posten i tiden, sett från månaden month?
 * 'active' | 'upcoming' (har inte börjat) | 'ended' (har passerat)
 */
export function itemStatus(item, month) {
  if (item.recurrence === 'once') {
    if (item.month === month) return 'active';
    return item.month > month ? 'upcoming' : 'ended';
  }
  if (item.startMonth && month < item.startMonth) return 'upcoming';
  if (item.endMonth && month > item.endMonth) return 'ended';
  return 'active';
}

// ---------------------------------------------------------------------------
// Nuvarande månad: rörlig budget, dag och vecka
// ---------------------------------------------------------------------------

const sum = (list) => list.reduce((total, x) => total + x.amount, 0);

/**
 * Sparande som dras från en månads budget.
 *   Tidigare månader: det som faktiskt registrerades.
 *   Denna och kommande månader: planen från sparmålen (planGoals), plus
 *   registrerat sparande som inte hör till något mål ("allmänt sparande").
 */
export function plannedSavingsForMonth(state, month) {
  const current = state.activeMonth ?? month;
  const savings = state.savings ?? [];
  if (month < current) return savedInMonth(savings, month);

  const goalIds = new Set((state.goals ?? []).map((g) => g.id));
  const general = sum(savings.filter((s) => s.month === month && !goalIds.has(s.goalId)));
  const plans = planGoals(state, current);
  return general + plans.reduce((total, p) => total + (p.plan[month] ?? 0), 0);
}

/** Faktiskt registrerat sparande en månad. */
export function savedInMonth(savings = [], month) {
  return sum(savings.filter((s) => s.month === month));
}

/**
 * Rörlig budget för en månad:
 *   inkomster + överfört från förra månaden − fasta poster − planerat sparande
 * (överföringen fylls i vid månadsbyte, steg 7)
 */
export function monthBudget(state, month) {
  const income = totalForMonth(state.incomes, month);
  const fixed = totalForMonth(state.expenses, month);
  const savings = plannedSavingsForMonth(state, month);
  const carryOver = state.months?.[month]?.carryOver ?? 0;
  return { income, fixed, savings, carryOver, flex: income + carryOver - fixed - savings };
}

/**
 * Räknar ut allt som startsidan visar.
 *
 *   flex       rörlig budget för månaden (från monthBudget)
 *   purchases  alla köp (filtreras här på månad)
 *   today      dagens datum, "ÅÅÅÅ-MM-DD"
 *
 * DAG
 *   dagsbelopp  = (rörlig budget − spenderat FÖRE idag) / dagar kvar i månaden (inkl. idag)
 *   Dagens köp räknas inte in i dagsbeloppet – annars skulle "kvar idag"
 *   minska dubbelt när man handlar.
 *
 * VECKA (måndag–söndag, men aldrig utanför månaden)
 *   Veckobudgeten räknas fram vid veckans början och ligger fast hela veckan:
 *     veckobudget = (rörlig budget − spenderat före veckan)
 *                   / dagar kvar i månaden från veckans start × antal dagar i veckan
 *   kvar denna vecka = veckobudget − spenderat denna vecka
 *   Börjar månaden på en onsdag blir första "veckan" ons–sön (5 dagar).
 *   Slutar den på en tisdag blir sista veckan mån–tis (2 dagar).
 *
 * KVAR IDAG
 *   Dagsbeloppet, men aldrig mer än det som räcker för resten av veckan:
 *     idag = min(dagsbelopp, (veckobudget − spenderat i veckan före idag) / dagar kvar i veckan)
 *   kvar idag = idag − spenderat idag
 *
 * Alla belopp avrundas till hela kronor först i slutet.
 */
export function computeOverview({ flex, purchases, today }) {
  const month = today.slice(0, 7);
  const totalDays = daysInMonth(month);
  const firstDay = `${month}-01`;
  const lastDay = `${month}-${String(totalDays).padStart(2, '0')}`;
  const dayOf = (key) => Number(key.slice(8, 10));

  const inMonth = purchases.filter((p) => p.date.startsWith(month));
  const spentWhere = (test) => sum(inMonth.filter((p) => test(p.date)));

  // --- Månad och dag
  const spentMonth = sum(inMonth);
  const spentBeforeToday = spentWhere((d) => d < today);
  const spentToday = spentWhere((d) => d === today);
  const daysLeft = totalDays - dayOf(today) + 1;
  const dailyRate = (flex - spentBeforeToday) / daysLeft;

  // --- Vecka, avklippt vid månadens gränser
  const monday = startOfWeek(today);
  const weekStart = monday < firstDay ? firstDay : monday;
  const sunday = addDays(monday, 6);
  const weekEnd = sunday > lastDay ? lastDay : sunday;
  const weekDays = dayOf(weekEnd) - dayOf(weekStart) + 1;
  const daysLeftFromWeekStart = totalDays - dayOf(weekStart) + 1;

  const spentBeforeWeek = spentWhere((d) => d < weekStart);
  const weekBudget = ((flex - spentBeforeWeek) / daysLeftFromWeekStart) * weekDays;
  const spentWeek = spentWhere((d) => d >= weekStart && d <= weekEnd);
  const weekRemaining = weekBudget - spentWeek;

  // --- Idag
  const spentWeekBeforeToday = spentWhere((d) => d >= weekStart && d < today);
  const daysLeftInWeek = dayOf(weekEnd) - dayOf(today) + 1;
  const weekDailyRate = (weekBudget - spentWeekBeforeToday) / daysLeftInWeek;
  const todayBudget = Math.min(dailyRate, weekDailyRate);
  const todayRemaining = todayBudget - spentToday;

  const r = Math.round;
  return {
    month,
    flex: r(flex),
    spentMonth: r(spentMonth),
    monthRemaining: r(flex - spentMonth),
    daysLeft,
    dailyRate: r(dailyRate),
    todayBudget: r(todayBudget),
    spentToday: r(spentToday),
    todayRemaining: r(todayRemaining),
    todayOver: todayRemaining < 0,
    weekStart,
    weekEnd,
    weekBudget: r(weekBudget),
    spentWeek: r(spentWeek),
    weekRemaining: r(weekRemaining),
    weekOver: weekRemaining < 0,
  };
}

// ---------------------------------------------------------------------------
// Månadsöversikt
// ---------------------------------------------------------------------------

/** Köpen en viss månad, nyaste först (datum, sedan när de registrerades). */
export function purchasesInMonth(purchases, month) {
  return purchases
    .filter((p) => p.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

/**
 * Spenderat per kategori en månad, störst först.
 * → [{ categoryId, amount, share }]   share = andel av totalen (0–1)
 */
export function spendingByCategory(purchases, month) {
  const totals = new Map();
  for (const p of purchases) {
    if (!p.date.startsWith(month)) continue;
    totals.set(p.categoryId, (totals.get(p.categoryId) ?? 0) + p.amount);
  }
  const total = [...totals.values()].reduce((a, b) => a + b, 0);
  return [...totals]
    .map(([categoryId, amount]) => ({ categoryId, amount, share: total ? amount / total : 0 }))
    .sort((a, b) => b.amount - a.amount);
}

// ---------------------------------------------------------------------------
// Planering och prognos
// ---------------------------------------------------------------------------

/**
 * Allt som är sparat hittills: "redan sparat" på varje mål när det skapades
 * + allt registrerat sparande (steg 6).
 */
export function savedSoFar(state) {
  const start = (state.goals ?? []).reduce((total, g) => total + (g.startSaved ?? 0), 0);
  return start + sum(state.savings ?? []);
}

/**
 * Prognos för count månader från startMonth.
 * Varje rad: { month, income, fixed, savings, carryOver, flex, cumulativeSaved }
 *
 * cumulativeSaved = totalt sparat vid månadens slut om planen följs.
 * Det som redan registrerats en månad räknas inte två gånger: från planen
 * läggs bara den del till som ännu inte är registrerad.
 */
export function forecast(state, startMonth, count) {
  let total = savedSoFar(state);
  return monthRange(startMonth, count).map((month) => {
    const budget = monthBudget(state, month);
    const registered = savedInMonth(state.savings, month);
    total += Math.max(0, budget.savings - registered);
    return { month, ...budget, cumulativeSaved: total };
  });
}

/**
 * Det som är speciellt med en månad jämfört med "vanligt", för att kunna
 * markera det i tidslinjen.
 * → [{ kind, listName, item, amount }]
 *   kind: 'once'     engångspost denna månad
 *         'override' återkommande post med ändrat belopp denna månad (0 = hoppas över)
 *         'start'    återkommande post som börjar denna månad
 *         'end'      återkommande post som slutade förra månaden (finns inte längre)
 */
export function monthChanges(state, month) {
  const changes = [];
  const previous = addMonths(month, -1);
  for (const listName of ['incomes', 'expenses']) {
    for (const item of state[listName]) {
      if (item.recurrence === 'once') {
        if (item.month === month) changes.push({ kind: 'once', listName, item, amount: item.amount });
        continue;
      }
      if (item.startMonth === month) {
        changes.push({ kind: 'start', listName, item, amount: amountForMonth(item, month) });
      } else if (
        itemStatus(item, month) === 'active' &&
        Object.hasOwn(item.overrides, month) &&
        item.overrides[month] !== item.amount
      ) {
        changes.push({ kind: 'override', listName, item, amount: item.overrides[month] });
      }
      if (item.endMonth === previous) {
        changes.push({ kind: 'end', listName, item, amount: item.amount });
      }
    }
  }
  return changes;
}

// ---------------------------------------------------------------------------
// Sparmål
// ---------------------------------------------------------------------------
//
// REGLER
//
// Sparmånader: en månad räknas om den tar slut senast på deadline-dagen.
//   Deadline 1 juni 2027, idag december 2026 → dec, jan, feb, mar, apr, maj (6 st).
//   Deadline 30 juni → även juni. Ligger deadline senare i innevarande månad
//   räknas innevarande månad. Har deadline passerat finns inga sparmånader.
//
// Rekommendation (planen räknas alltid om från början av innevarande månad):
//   behov = målbelopp − sparat FÖRE denna månad
//   Jämnt fördelat:  behov / antal sparmånader (avrundat så att summan stämmer)
//   Anpassat:        behovet fördelas i proportion till hur mycket "utrymme"
//                    varje månad har (se nedan) → mer de månader det finns mer.
//   Har man redan sparat MER än planen denna månad fördelas resten om på
//   kommande månader. Har man sparat för lite en tidigare månad blir behovet
//   större, och kommande månader får ta mer – automatiskt.
//
// Utrymme en månad = inkomster + överfört − fasta poster − minsta rörliga budget
//   (− allmänt sparande). Målen får utrymme i prioritetsordning: mål 1 tar
//   först, mål 2 får det som är kvar osv.
//
// Går inte ihop: om ett måls planerade belopp någon månad är större än det
//   utrymme som finns kvar → varning + förslag (senare deadline, lägre mål,
//   byta till anpassat, största fasta poster).
//
// I fas: jämför sparat före denna månad med en rak linje från startbeloppet
//   (när målet skapades) till målbeloppet vid deadline.
//
// Nuvarande takt: genomsnittligt sparande per hel månad sedan målet skapades.
//   Finns ingen historik än används planens belopp.

const lastDayOfMonth = (month) => `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;

/** Sparmånaderna inför en deadline ("ÅÅÅÅ-MM-DD"), från och med fromMonth. */
export function savingMonths(deadline, fromMonth, limit = 120) {
  if (!deadline || deadline.slice(0, 7) < fromMonth) return [];
  const months = [];
  for (let m = fromMonth; lastDayOfMonth(m) <= deadline && months.length < limit; m = addMonths(m, 1)) {
    months.push(m);
  }
  if (months.length === 0) months.push(fromMonth); // deadline senare i denna månad
  return months;
}

/** Fördelar total på count delar, hela kronor, summan stämmer exakt. 1000/3 → [334, 333, 333] */
export function distributeEvenly(total, count) {
  if (count <= 0) return [];
  if (total <= 0) return Array(count).fill(0);
  const base = Math.floor(total / count);
  let rest = total - base * count;
  return Array.from({ length: count }, () => base + (rest-- > 0 ? 1 : 0));
}

/**
 * Fördelar total i proportion till utrymmet varje månad (negativt räknas som 0).
 * Returnerar null om utrymmet inte räcker.
 */
export function distributeByCapacity(total, capacities) {
  if (total <= 0) return capacities.map(() => 0);
  const available = capacities.map((c) => Math.max(0, c));
  const totalAvailable = available.reduce((a, b) => a + b, 0);
  if (totalAvailable < total) return null;
  const raw = available.map((a) => (total * a) / totalAvailable);
  const result = raw.map(Math.floor);
  let rest = total - result.reduce((a, b) => a + b, 0);
  // Kronorna som blev över av avrundningen går till de största decimalerna.
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    result[i] += 1;
    rest -= 1;
  }
  return result;
}

function allocate(total, capacities, mode) {
  if (mode === 'adaptive') {
    const adaptive = distributeByCapacity(total, capacities);
    if (adaptive) return { amounts: adaptive, mode: 'adaptive' };
  }
  return { amounts: distributeEvenly(total, capacities.length), mode: 'even' };
}

/** Tidigaste deadline (sista dagen i en månad) då behovet går ihop. */
function findDeadline(need, fromMonth, capacityOf, mode, maxMonths = 60) {
  const caps = [];
  for (let n = 1; n <= maxMonths; n++) {
    const month = addMonths(fromMonth, n - 1);
    caps.push(capacityOf(month));
    const fits = mode === 'adaptive'
      ? caps.reduce((a, c) => a + Math.max(0, c), 0) >= need
      : Math.ceil(need / n) <= Math.min(...caps);
    if (fits) return lastDayOfMonth(month);
  }
  return null;
}

/**
 * Räknar ut planen för alla sparmål.
 * Returnerar en lista i prioritetsordning, ett objekt per mål:
 * {
 *   goal, savedTotal, savedBefore, savedThisMonth, progress (0–1),
 *   need, remaining, months, amounts, plan: { "ÅÅÅÅ-MM": belopp },
 *   monthly          rekommenderat belopp per månad (jämnt) eller denna månads belopp
 *   mode             'even' | 'adaptive' (faller tillbaka till 'even' om anpassat inte går)
 *   done, overdue, feasible,
 *   problems         [{ month, shortfall }] månader där det inte går ihop
 *   behindBy         kr efter den raka linjen (0 = i fas)
 *   pace, paceSource ('actual' | 'plan'), projectedMonth, projectedLate,
 *   suggestions      { deadline, adaptiveDeadline, target, adaptiveFits, bigExpenses }
 * }
 */
export function planGoals(state, currentMonth) {
  const goals = [...(state.goals ?? [])].sort((a, b) => a.priority - b.priority);
  const savings = state.savings ?? [];
  const minFlex = state.settings?.minFlexBudget ?? 0;
  const mode = state.settings?.savingsDistribution === 'adaptive' ? 'adaptive' : 'even';
  const goalIds = new Set(goals.map((g) => g.id));

  // Kvarvarande utrymme per månad. Minskas allteftersom målen får sina belopp.
  const capacity = new Map();
  const capacityOf = (month) => {
    if (!capacity.has(month)) {
      const general = sum(savings.filter((s) => s.month === month && !goalIds.has(s.goalId)));
      capacity.set(
        month,
        totalForMonth(state.incomes, month) + (state.months?.[month]?.carryOver ?? 0)
          - totalForMonth(state.expenses, month) - minFlex - general
      );
    }
    return capacity.get(month);
  };

  return goals.map((goal) => {
    const own = savings.filter((s) => s.goalId === goal.id);
    const target = goal.target ?? 0;
    const startSaved = goal.startSaved ?? 0;
    const savedBefore = startSaved + sum(own.filter((s) => s.month < currentMonth));
    const savedThisMonth = sum(own.filter((s) => s.month === currentMonth));
    const savedTotal = startSaved + sum(own);
    const need = Math.max(0, target - savedBefore);
    const months = savingMonths(goal.deadline, currentMonth);
    const caps = months.map(capacityOf);

    // --- Fördela behovet
    let amounts = months.map(() => 0);
    let usedMode = mode;
    if (need > 0 && months.length) {
      ({ amounts, mode: usedMode } = allocate(need, caps, mode));
      if (savedThisMonth > amounts[0]) {
        const rest = allocate(Math.max(0, need - savedThisMonth), caps.slice(1), mode);
        amounts = [savedThisMonth, ...rest.amounts];
      }
    }
    const plan = Object.fromEntries(months.map((m, i) => [m, amounts[i]]));
    // Registrerat denna månad dras alltid från budgeten, även utanför planen.
    plan[currentMonth] = Math.max(plan[currentMonth] ?? 0, savedThisMonth);

    // --- Går det ihop? Dra sedan av från utrymmet inför nästa mål.
    const problems = [];
    for (const [month, amount] of Object.entries(plan)) {
      const before = capacityOf(month);
      // shortfall = hur mycket under minimigränsen den rörliga budgeten hamnar
      if (amount > 0 && amount > before) problems.push({ month, shortfall: amount - before });
      capacity.set(month, before - amount);
    }

    const done = savedTotal >= target && target > 0;
    const overdue = !done && months.length === 0;
    const feasible = problems.length === 0 && !overdue;

    // --- I fas?
    const createdMonth = goal.createdMonth ?? currentMonth;
    const fullPlan = savingMonths(goal.deadline, createdMonth < currentMonth ? createdMonth : currentMonth);
    const elapsed = fullPlan.filter((m) => m < currentMonth).length;
    const expectedNow = fullPlan.length
      ? startSaved + ((target - startSaved) * elapsed) / fullPlan.length
      : target;
    const behindBy = done ? 0 : Math.max(0, Math.round(expectedNow - savedBefore));

    // --- Nuvarande takt och prognos
    const fullMonths = Math.max(0, monthsBetween(createdMonth, currentMonth));
    const actualPace = fullMonths > 0 ? (savedBefore - startSaved) / fullMonths : 0;
    const planPace = months.length ? need / months.length : 0;
    const pace = actualPace > 0 ? actualPace : planPace;
    const paceSource = actualPace > 0 ? 'actual' : 'plan';
    const projectedMonth = done || pace <= 0
      ? null
      : addMonths(currentMonth, Math.max(1, Math.ceil((target - savedBefore) / pace)) - 1);
    const projectedLate = Boolean(projectedMonth && goal.deadline && lastDayOfMonth(projectedMonth) > goal.deadline);

    // --- Förslag när det inte går ihop
    let suggestions = null;
    if (!done && !feasible) {
      // Utrymmet INNAN det här målet drogs av
      const capsBefore = (month) => capacityOf(month) + (plan[month] ?? 0);
      const deadline = findDeadline(need, currentMonth, capsBefore, mode);
      // Med jämn fördelning: gå det fortare med anpassat? Då föreslås det också.
      const adaptiveDeadline = mode === 'even'
        ? findDeadline(need, currentMonth, capsBefore, 'adaptive')
        : null;
      const capsInPlan = months.map(capsBefore);
      const affordable = usedMode === 'adaptive' || mode === 'adaptive'
        ? capsInPlan.reduce((a, c) => a + Math.max(0, c), 0)
        : Math.max(0, Math.min(...capsInPlan, Infinity)) * months.length;
      const lowerTarget = months.length && savedBefore + affordable < target
        ? Math.floor(savedBefore + affordable)
        : null;
      const firstProblem = problems[0]?.month ?? currentMonth;
      const bigExpenses = state.expenses
        .map((item) => ({ item, amount: amountForMonth(item, firstProblem) }))
        .filter((x) => x.amount > 0)
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 3);
      suggestions = {
        deadline,
        adaptiveDeadline: adaptiveDeadline && (!deadline || adaptiveDeadline < deadline) ? adaptiveDeadline : null,
        target: lowerTarget && lowerTarget > savedBefore ? lowerTarget : null,
        adaptiveFits: mode === 'even' && months.length > 0 && distributeByCapacity(need, capsInPlan) !== null,
        bigExpenses,
      };
    }

    return {
      goal,
      savedTotal,
      savedBefore,
      savedThisMonth,
      progress: target > 0 ? Math.min(1, savedTotal / target) : 0,
      need,
      remaining: Math.max(0, target - savedTotal),
      months,
      amounts,
      plan,
      monthly: usedMode === 'even' ? Math.ceil(need / Math.max(1, months.length)) : amounts[0] ?? 0,
      mode: usedMode,
      done,
      overdue,
      feasible,
      problems,
      behindBy,
      pace: Math.round(pace),
      paceSource,
      projectedMonth,
      projectedLate,
      suggestions,
    };
  });
}

/**
 * Totalt sparbehov per månad (alla mål) och hur mycket rörlig budget som blir kvar.
 * → [{ month, savings, flex, belowMin }]
 */
export function savingsNeedByMonth(state, startMonth, count) {
  const minFlex = state.settings?.minFlexBudget ?? 0;
  return monthRange(startMonth, count).map((month) => {
    const budget = monthBudget(state, month);
    return { month, savings: budget.savings, flex: budget.flex, belowMin: budget.flex < minFlex };
  });
}

// ---------------------------------------------------------------------------
// Månadsbyte
// ---------------------------------------------------------------------------
//
// state.activeMonth är månaden appen "står i". När kalendern har passerat den
// (t.ex. activeMonth = november, idag = 3 december) ska november avslutas:
//   1. Planerat sparande som inte registrerats: sparade du det? (förikryssat)
//   2. Överskott = inkomster + överfört − fasta poster − spenderat − sparat
//   3. Användaren väljer vad som händer med överskottet:
//        'carry'   för över till nästa månad (blir "överfört" där)
//        'goal'    läggs på ett sparmål (registreras som sparande)
//        'general' allmänt sparande
//        'reset'   ingenting (t.ex. ett underskott som täcktes på annat sätt)
//      Ett underskott kan föras över (dras av nästa månad) eller nollställas.
//   4. activeMonth blir nästa månad. Köpen "nollställs" av sig själva, eftersom
//      alla beräkningar bara tittar på köp i aktuell månad.

/** Månader som väntar på att avslutas, äldst först. */
export function pendingMonths(state, todayMonth) {
  const result = [];
  for (let m = state.activeMonth; m && m < todayMonth && result.length < 120; m = addMonths(m, 1)) {
    result.push(m);
  }
  return result;
}

/** Siffrorna för en månad som ska avslutas. */
export function monthCloseSummary(state, month) {
  const income = totalForMonth(state.incomes, month);
  const fixed = totalForMonth(state.expenses, month);
  const carryOver = state.months?.[month]?.carryOver ?? 0;
  const spent = sum(state.purchases.filter((p) => p.date.startsWith(month)));
  const saved = savedInMonth(state.savings, month);

  const missingSavings = planGoals(state, month)
    .map((p) => ({ goal: p.goal, planned: p.plan[month] ?? 0, registered: p.savedThisMonth }))
    .map((x) => ({ ...x, missing: Math.max(0, x.planned - x.registered) }))
    .filter((x) => x.missing > 0);

  return { month, income, fixed, carryOver, spent, saved, missingSavings };
}

/** Överskott (eller underskott om negativt) givet vilka mål man bekräftar att man sparat till. */
export function closingSurplus(summary, confirmedGoalIds = []) {
  const confirmed = summary.missingSavings
    .filter((x) => confirmedGoalIds.includes(x.goal.id))
    .reduce((total, x) => total + x.missing, 0);
  return summary.income + summary.carryOver - summary.fixed - summary.spent - summary.saved - confirmed;
}

/**
 * Räknar ut vad som ska hända när en månad avslutas. Ändrar ingenting –
 * store.js tar resultatet och sparar det.
 * → { surplus, nextMonth, newSavings: [{ goalId, month, amount }], carryOver, record }
 */
export function planMonthClose(state, month, { confirmedGoalIds = [], action = 'carry', goalId = null } = {}) {
  const summary = monthCloseSummary(state, month);
  const surplus = closingSurplus(summary, confirmedGoalIds);
  const nextMonth = addMonths(month, 1);

  const newSavings = summary.missingSavings
    .filter((x) => confirmedGoalIds.includes(x.goal.id))
    .map((x) => ({ goalId: x.goal.id, month, amount: x.missing }));

  // Bara ett överskott kan sparas; ett underskott kan bara föras över eller nollställas.
  let effective = action;
  if (surplus <= 0 && (action === 'goal' || action === 'general')) effective = 'reset';
  if (surplus === 0) effective = 'reset';
  if (effective === 'goal' && !(state.goals ?? []).some((g) => g.id === goalId)) effective = 'general';

  if (effective === 'goal') newSavings.push({ goalId, month, amount: surplus });
  if (effective === 'general') newSavings.push({ goalId: null, month, amount: surplus });

  return {
    surplus,
    nextMonth,
    newSavings,
    carryOver: effective === 'carry' ? surplus : 0,
    record: { closed: true, surplus, action: effective, goalId: effective === 'goal' ? goalId : null },
  };
}

// ---------------------------------------------------------------------------
// Checklista: betalda fasta poster
// ---------------------------------------------------------------------------

/**
 * Fasta poster som ska betalas en månad, och vilka som är markerade som betalda.
 * Påverkar inte budgeten (posterna är redan avdragna) – det är en att-göra-lista.
 * → { rows: [{ item, amount, paid }], paidCount, total, unpaidAmount }
 */
export function paymentChecklist(state, month) {
  const paid = new Set(state.months?.[month]?.paid ?? []);
  const rows = state.expenses
    .map((item) => ({ item, amount: amountForMonth(item, month), paid: paid.has(item.id) }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => a.item.name.localeCompare(b.item.name, 'sv'));
  return {
    rows,
    paidCount: rows.filter((r) => r.paid).length,
    total: sum(rows),
    unpaidAmount: sum(rows.filter((r) => !r.paid)),
  };
}

