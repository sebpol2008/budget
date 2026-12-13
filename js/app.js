/*
 * app.js – Appens startpunkt.
 *
 * Laddas från index.html som en ES-modul (<script type="module">).
 * Ansvarar för:
 *   - att läsa in sparad data (store.js) innan något visas
 *   - navigering mellan vyerna (Hem, Logga, Planering, Mål, Inställningar)
 *   - att rita om den synliga vyn när datan ändras
 *   - att starta service workern och visa uppdateringsbannern
 *   - att starta synken (cloud.js) om Firebase är uppsatt
 *
 * Navigeringen använder "hash"-adresser (#hem, #logga …). Det fungerar perfekt
 * på GitHub Pages eftersom servern alltid bara ser index.html – allt efter #
 * stannar i webbläsaren. Bakåtknappen fungerar också automatiskt.
 */

import { registerServiceWorker } from './pwa.js';
import { initStore, getState, subscribe } from './store.js';
import { setupSettings, renderSettings } from './views/settings.js';
import { setupHome, renderHome } from './views/home.js';
import { openMonthCloseDialog } from './views/month-close.js';
import { setupLog, renderLog } from './views/log.js';
import { openPurchaseDialog } from './views/purchase-dialog.js';
import { setupPlanning, renderPlanning } from './views/planning.js';
import { setupGoals, renderGoals } from './views/goals.js';
import { initCloud, onCloudStatus } from './cloud.js';

const DEFAULT_VIEW = 'hem';

// Varje vy: setup körs en gång, render varje gång vyn visas eller datan ändras.
// fab: true = visa "+"-knappen i den vyn.
const VIEWS = {
  hem: { setup: setupHome, render: renderHome, fab: true },
  logga: { setup: setupLog, render: renderLog, fab: true },
  planering: { setup: setupPlanning, render: renderPlanning },
  mal: { setup: setupGoals, render: renderGoals },
  installningar: { setup: setupSettings, render: renderSettings },
};

function currentView() {
  const name = window.location.hash.slice(1);
  return name in VIEWS ? name : DEFAULT_VIEW;
}

function rootFor(name) {
  return document.querySelector(`.view[data-view="${name}"]`);
}

function renderView(name) {
  VIEWS[name].render?.(rootFor(name), getState());
}

function showView(name) {
  for (const section of document.querySelectorAll('.view')) {
    section.hidden = section.dataset.view !== name;
  }
  for (const link of document.querySelectorAll('.bottom-nav a')) {
    if (link.getAttribute('href') === `#${name}`) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }
  document.getElementById('fab').hidden = !VIEWS[name].fab;
  renderView(name);
  window.scrollTo(0, 0);
}

async function start() {
  try {
    await initStore();
  } catch (err) {
    console.error(err);
    document.querySelector('main').innerHTML =
      '<p class="placeholder">Kunde inte läsa sparad data. Prova att ladda om appen.</p>';
    return;
  }

  for (const [name, view] of Object.entries(VIEWS)) {
    // Andra argumentet låter vyn rita om sig själv (t.ex. vid månadsbläddring).
    view.setup?.(rootFor(name), () => renderView(name));
  }

  document.getElementById('fab').addEventListener('click', () => openPurchaseDialog());

  // När datan ändras: rita om den vy som syns just nu.
  subscribe(() => renderView(currentView()));

  window.addEventListener('hashchange', () => showView(currentView()));
  showView(currentView());

  // Har en ny månad börjat sedan sist? Då frågas användaren direkt.
  openMonthCloseDialog();

  // Inloggning och synk (gör ingenting om Firebase inte är uppsatt).
  // Inställningar ritas om när synkstatusen ändras ("Synkar …" → "✓ Synkad").
  onCloudStatus(() => {
    if (currentView() === 'installningar') renderView('installningar');
  });
  initCloud();

  // En app på hemskärmen kan ligga i bakgrunden i flera dagar. Rita om när
  // den visas igen, så att "idag" och "denna vecka" alltid stämmer.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      renderView(currentView());
      openMonthCloseDialog();
    }
  });
}

start();

// --- Uppdateringsbanner ---------------------------------------------------
const banner = document.getElementById('update-banner');
const bannerButton = document.getElementById('update-button');

registerServiceWorker({
  onUpdateReady(applyUpdate) {
    banner.hidden = false;
    bannerButton.onclick = () => {
      bannerButton.disabled = true;
      bannerButton.textContent = 'Uppdaterar …';
      applyUpdate();
    };
  },
});
