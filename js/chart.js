/*
 * chart.js – Ett litet linjediagram i SVG, utan bibliotek.
 *
 *   lineChartHtml({ points, ariaLabel })  → HTML-sträng med <svg>
 *   attachLineChart(element)              → aktiverar hover/tryck
 *
 * points = [{ label: 'jan', title: 'januari 2027', value: 1200 }, …]
 *
 * Så fungerar SVG-koordinaterna: vi ritar i ett påhittat koordinatsystem
 * (viewBox 360 × 190) och låter webbläsaren skala bilden till rätt storlek.
 *   x(i): månadens position från vänster
 *   y(v): beloppets position – SVG räknar y NERÅT, därför "1 − v/top"
 *
 * Hover/tryck: ett lodrätt streck + en punkt + en etikett visar exakt
 * värde för den månad fingret/musen är närmast.
 */

import { formatKr, formatNumber } from './format.js';
import { escapeHtml } from './ui.js';

const W = 360;
const H = 190;
const PAD = { left: 50, right: 14, top: 14, bottom: 26 };

/** "Snygga" steg för y-axeln: 1, 2, 5, 10, 20, 50 … */
export function niceTicks(max, count = 3) {
  if (max <= 0) return { top: 100, ticks: [0, 50, 100] };
  const rough = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= rough);
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { top, ticks };
}

export function lineChartHtml({ points, ariaLabel }) {
  const n = points.length;
  const values = points.map((p) => p.value);
  const { top, ticks } = niceTicks(Math.max(...values));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (i) => PAD.left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const y = (v) => PAD.top + (1 - v / top) * plotH;
  const fmt = (v) => Number(v.toFixed(1));

  const xs = points.map((_, i) => fmt(x(i)));
  const ys = values.map((v) => fmt(y(v)));
  const line = xs.map((px, i) => `${i ? 'L' : 'M'}${px},${ys[i]}`).join(' ');
  const baseline = fmt(y(0));
  const area = `${line} L${xs[n - 1]},${baseline} L${xs[0]},${baseline} Z`;

  // Visa högst ~6 månadsetiketter så att de inte krockar.
  const every = Math.ceil(n / 6);

  return `
    <div class="chart" data-xs="${xs.join(',')}" data-ys="${ys.join(',')}"
         data-titles="${escapeHtml(points.map((p) => p.title).join('|'))}"
         data-values="${escapeHtml(values.map((v) => formatKr(v)).join('|'))}">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(ariaLabel)}">
        <g class="chart-grid">
          ${ticks.map((t) => `
            <line x1="${PAD.left}" x2="${W - PAD.right}" y1="${fmt(y(t))}" y2="${fmt(y(t))}"/>
            <text x="${PAD.left - 8}" y="${fmt(y(t))}" dy="0.35em" text-anchor="end">${formatNumber(t)}</text>`).join('')}
        </g>
        <g class="chart-x">
          ${points.map((p, i) => (i % every === 0 || i === n - 1) && !(i !== n - 1 && n - 1 - i < every)
            ? `<text x="${xs[i]}" y="${H - 6}" text-anchor="middle">${escapeHtml(p.label)}</text>` : '').join('')}
        </g>
        <path class="chart-area" d="${area}"/>
        <path class="chart-line" d="${line}"/>
        <circle class="chart-end" cx="${xs[n - 1]}" cy="${ys[n - 1]}" r="4"/>
        <line class="chart-cursor" x1="0" x2="0" y1="${PAD.top}" y2="${baseline}" visibility="hidden"/>
        <circle class="chart-dot" cx="0" cy="0" r="5" visibility="hidden"/>
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>`;
}

export function attachLineChart(container) {
  if (!container) return;
  const svg = container.querySelector('svg');
  const cursor = container.querySelector('.chart-cursor');
  const dot = container.querySelector('.chart-dot');
  const tooltip = container.querySelector('.chart-tooltip');
  const xs = container.dataset.xs.split(',').map(Number);
  const ys = container.dataset.ys.split(',').map(Number);
  const titles = container.dataset.titles.split('|');
  const values = container.dataset.values.split('|');

  function show(event) {
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / W;
    const px = (event.clientX - rect.left) / scale; // musens x i viewBox-koordinater
    // Närmaste månad
    let index = 0;
    for (let i = 1; i < xs.length; i++) {
      if (Math.abs(xs[i] - px) < Math.abs(xs[index] - px)) index = i;
    }
    cursor.setAttribute('x1', xs[index]);
    cursor.setAttribute('x2', xs[index]);
    dot.setAttribute('cx', xs[index]);
    dot.setAttribute('cy', ys[index]);
    cursor.setAttribute('visibility', 'visible');
    dot.setAttribute('visibility', 'visible');

    tooltip.innerHTML = `<span>${escapeHtml(titles[index])}</span><strong>${escapeHtml(values[index])}</strong>`;
    tooltip.hidden = false;
    // Placera etiketten ovanför punkten, men inte utanför kanterna.
    const left = Math.min(Math.max(xs[index] * scale, 60), rect.width - 60);
    tooltip.style.left = `${left}px`;
  }

  function hide() {
    cursor.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    tooltip.hidden = true;
  }

  container.addEventListener('pointermove', show);
  container.addEventListener('pointerdown', show);
  container.addEventListener('pointerleave', hide);
}
