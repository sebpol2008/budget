/*
 * pwa.js – Registrerar service workern och upptäcker nya versioner.
 *
 * Flödet när du pushar en ny version (med höjd CACHE_VERSION i sw.js):
 *   1. Webbläsaren hittar en ändrad sw.js och installerar den i bakgrunden.
 *   2. Den nya versionen hamnar i läget "waiting" (väntar).
 *   3. Vi anropar onUpdateReady → appen visar bannern.
 *   4. Användaren trycker → vi skickar SKIP_WAITING till den nya service workern.
 *   5. Den tar över ("controllerchange") → vi laddar om sidan med de nya filerna.
 */

export async function registerServiceWorker({ onUpdateReady }) {
  if (!('serviceWorker' in navigator)) return;

  let updateRequested = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Ladda bara om när användaren själv bett om uppdateringen
    // (inte vid allra första installationen).
    if (updateRequested) {
      updateRequested = false;
      window.location.reload();
    }
  });

  let registration;
  try {
    registration = await navigator.serviceWorker.register('./sw.js');
  } catch (err) {
    console.warn('Kunde inte registrera service worker:', err);
    return;
  }

  const applyUpdate = () => {
    if (registration.waiting) {
      updateRequested = true;
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  };

  // En ny version kan redan ligga och vänta (t.ex. om appen var stängd).
  if (registration.waiting && navigator.serviceWorker.controller) {
    onUpdateReady(applyUpdate);
  }

  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      // "installed" + det finns redan en aktiv version = det här är en uppdatering.
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        onUpdateReady(applyUpdate);
      }
    });
  });

  // En installerad app på hemskärmen kan ligga öppen länge. Leta efter
  // uppdateringar varje gång den visas igen.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      registration.update().catch(() => {});
    }
  });
}
