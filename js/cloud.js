/*
 * cloud.js – Inloggning med Google och synk via Firebase.
 *
 * Så fungerar synken:
 *   - Datan sparas ALLTID först lokalt (storage.js). Appen fungerar offline.
 *   - När du är inloggad skickas hela state-objektet till Firestore, i
 *     dokumentet users/{ditt uid}, ca 1,5 s efter senaste ändringen.
 *   - Appen lyssnar på dokumentet. Ändrar du något på datorn kommer det in
 *     på mobilen direkt (om den är öppen), annars nästa gång den öppnas.
 *   - Vem vinner? Den som ändrades senast (state.updatedAt). Har du ändrat
 *     på båda enheterna samtidigt utan internet vinner den senaste helt.
 *   - Första gången du loggar in på en enhet som redan har egen data, och det
 *     också finns data i molnet, får du välja vilken som ska behållas.
 *
 * Firebase laddas från Googles CDN (gstatic.com) – ingen byggprocess behövs.
 *
 * Vilket Firebase-projekt som används står i firebase-config.js.
 */

import { firebaseConfig } from './firebase-config.js';
import { getState, subscribe, replaceState } from './store.js';
import { normalizeState } from './model.js';
import { openDialog, showToast } from './ui.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1';
const SYNCED_UID_KEY = 'studentbudget-synced-uid'; // vilket konto den här enheten senast synkade med
const PUSH_DELAY_MS = 1500;

let fb = null;            // { auth, db, A: auth-funktioner, F: firestore-funktioner }
let user = null;
let docRef = null;
let unsubscribeSnapshot = null;
let pushTimer = null;
let ready = false;        // första avstämningen mot molnet är klar
let status = { state: 'off', at: null, message: '' };
const statusListeners = new Set();

// ---------------------------------------------------------------- status

export const isConfigured = () => Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

/** { state, at, message, user: { name, email } | null } */
export function getCloudStatus() {
  return {
    ...status,
    user: user ? { name: user.displayName, email: user.email } : null,
  };
}

export function onCloudStatus(listener) {
  statusListeners.add(listener);
}

/**
 * state: 'off'        inte uppsatt (firebase-config.js tom)
 *        'loading'    Firebase laddas
 *        'signed-out' redo, inte inloggad
 *        'syncing'    skickar/hämtar
 *        'synced'     allt är uppe i molnet
 *        'offline'    ingen anslutning – synkar när den kommer tillbaka
 *        'error'      något gick fel (message förklarar)
 */
function setStatus(state, message = '') {
  status = { state, message, at: state === 'synced' ? new Date() : status.at };
  for (const listener of statusListeners) listener(getCloudStatus());
}

// ---------------------------------------------------------------- start

async function loadFirebase() {
  if (fb) return fb;
  const [app, A, F] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const firebaseApp = app.initializeApp(firebaseConfig);
  fb = { auth: A.getAuth(firebaseApp), db: F.getFirestore(firebaseApp), A, F };
  return fb;
}

/** Körs en gång när appen startar. */
export async function initCloud() {
  if (!isConfigured()) return setStatus('off');
  setStatus('loading');
  try {
    await loadFirebase();
  } catch (err) {
    console.warn('Kunde inte ladda Firebase', err);
    return setStatus('offline', 'Kunde inte nå Google. Appen fungerar ändå – den synkar när du är online.');
  }

  const { A, auth } = fb;
  try {
    await A.getRedirectResult(auth); // om inloggningen gjordes via omdirigering
  } catch (err) {
    console.warn(err);
    showToast(signInErrorText(err));
  }

  A.onAuthStateChanged(auth, (u) => {
    user = u;
    if (u) startSync(u);
    else {
      stopSync();
      setStatus('signed-out');
    }
  });

  // Lokala ändringar → skicka upp (inte de som själva kom från molnet).
  subscribe((_state, info) => {
    if (user && ready && info?.source !== 'remote') schedulePush();
  });

  window.addEventListener('online', () => {
    if (user && ready) schedulePush(0);
  });
}

// ---------------------------------------------------------------- inloggning

export async function signIn() {
  const { A, auth } = await loadFirebase();
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await A.signInWithPopup(auth, provider);
  } catch (err) {
    const useRedirect = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'];
    if (useRedirect.includes(err.code)) {
      await A.signInWithRedirect(auth, provider); // laddar om sidan
    } else if (err.code !== 'auth/popup-closed-by-user' && err.code !== 'auth/cancelled-popup-request') {
      showToast(signInErrorText(err));
    }
  }
}

export async function signOut() {
  if (!fb) return;
  await fb.A.signOut(fb.auth);
  showToast('Utloggad. Datan finns kvar på den här enheten.');
}

function signInErrorText(err) {
  if (err.code === 'auth/unauthorized-domain') {
    return 'Den här adressen är inte godkänd i Firebase (Authentication → Settings → Authorized domains).';
  }
  if (err.code === 'auth/configuration-not-found' || err.code === 'auth/operation-not-allowed') {
    return 'Google-inloggning är inte påslagen i Firebase än. Gå till Authentication → Sign-in method → Google → Enable → Spara.';
  }
  if (err.code === 'auth/network-request-failed') return 'Ingen internetanslutning.';
  return `Inloggningen misslyckades (${err.code ?? err.message}).`;
}

// ---------------------------------------------------------------- synk

const hasData = (s) =>
  s.incomes.length + s.expenses.length + s.purchases.length + s.goals.length + s.savings.length > 0;

/** Jämför innehållet, utan tidsstämpeln. */
const sameContent = (a, b) =>
  JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });

function parseRemote(snapshot) {
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  try {
    const state = normalizeState(JSON.parse(data.state));
    state.updatedAt = Number(data.updatedAt) || 0;
    return state;
  } catch (err) {
    console.warn('Kunde inte läsa datan i molnet', err);
    return null;
  }
}

function applyRemote(remote) {
  replaceState(remote, { source: 'remote' });
}

async function startSync(u) {
  const { F, db } = fb;
  ready = false;
  docRef = F.doc(db, 'users', u.uid);
  setStatus('syncing');

  try {
    const remote = parseRemote(await F.getDoc(docRef));
    const local = getState();
    const firstTimeOnDevice = localStorage.getItem(SYNCED_UID_KEY) !== u.uid;

    if (!remote) {
      await push(); // tomt moln → ladda upp det som finns här
    } else if (!hasData(local)) {
      applyRemote(remote); // tom enhet → hämta från molnet
    } else if (firstTimeOnDevice && !sameContent(local, remote)) {
      const choice = await askWhichToKeep(local, remote);
      if (choice === 'cloud') applyRemote(remote);
      else if (choice === 'local') await push();
      else {
        await signOut(); // dialogen stängdes utan val
        return;
      }
    } else if (remote.updatedAt > local.updatedAt) {
      applyRemote(remote);
    } else if (local.updatedAt > remote.updatedAt) {
      await push();
    }
    localStorage.setItem(SYNCED_UID_KEY, u.uid);
    ready = true;
    setStatus('synced');
  } catch (err) {
    console.warn(err);
    setStatus(navigator.onLine ? 'error' : 'offline', firestoreErrorText(err));
    return;
  }

  // Lyssna på ändringar från andra enheter.
  unsubscribeSnapshot = F.onSnapshot(docRef, (snapshot) => {
    if (snapshot.metadata.hasPendingWrites) return; // vår egen ändring, inte bekräftad än
    const remote = parseRemote(snapshot);
    if (remote && remote.updatedAt > getState().updatedAt) {
      applyRemote(remote);
      showToast('Uppdaterat från din andra enhet');
    }
    if (!pushTimer) setStatus('synced');
  }, (err) => {
    console.warn(err);
    setStatus('error', firestoreErrorText(err));
  });
}

function stopSync() {
  unsubscribeSnapshot?.();
  unsubscribeSnapshot = null;
  clearTimeout(pushTimer);
  pushTimer = null;
  docRef = null;
  ready = false;
}

function schedulePush(delay = PUSH_DELAY_MS) {
  clearTimeout(pushTimer);
  setStatus(navigator.onLine ? 'syncing' : 'offline');
  pushTimer = setTimeout(async () => {
    pushTimer = null;
    try {
      await push();
      setStatus('synced');
    } catch (err) {
      console.warn(err);
      setStatus(navigator.onLine ? 'error' : 'offline', firestoreErrorText(err));
    }
  }, delay);
}

/**
 * Skickar hela state till molnet. Sparas som JSON-text: enkelt, och Firestore
 * klagar inte på t.ex. tomma värden. (Max ca 1 MB – räcker för tusentals köp.)
 */
async function push() {
  if (!docRef) return;
  const state = getState();
  await fb.F.setDoc(docRef, {
    state: JSON.stringify(state),
    updatedAt: state.updatedAt,
    savedAt: fb.F.serverTimestamp(),
  });
}

function firestoreErrorText(err) {
  if (err?.code === 'permission-denied') {
    return 'Firebase nekade åtkomst. Kontrollera säkerhetsreglerna (firestore.rules) i Firebase Console.';
  }
  if (!navigator.onLine) return 'Ingen internetanslutning – synkar när du är online igen.';
  return `Synken misslyckades (${err?.code ?? err?.message ?? 'okänt fel'}).`;
}

// ---------------------------------------------------------------- konflikt

function describe(s) {
  const when = s.updatedAt
    ? new Date(s.updatedAt).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })
    : 'okänt';
  return `${s.purchases.length} köp, ${s.goals.length} mål, ${s.incomes.length + s.expenses.length} poster · ändrad ${when}`;
}

/** Frågar vilken data som ska behållas. Svarar 'cloud', 'local' eller null. */
function askWhichToKeep(local, remote) {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (value) => {
      answered = true;
      resolve(value);
    };
    const dialog = openDialog({
      title: 'Vilken data vill du använda?',
      body: `
        <p class="muted">Det finns redan data både i ditt konto och på den här enheten. Välj vilken som ska gälla –
        den andra skrivs över. (Gör gärna en backup först under Inställningar om du är osäker.)</p>
        <dl class="summary">
          <div><dt>I molnet</dt><dd class="small">${describe(remote)}</dd></div>
          <div><dt>På den här enheten</dt><dd class="small">${describe(local)}</dd></div>
        </dl>`,
      submitLabel: 'Använd molnets data',
      onSubmit() {
        answer('cloud');
      },
      extraButtons: [{ label: 'Använd den här enhetens data', onClick: () => answer('local') }],
    });
    dialog.addEventListener('close', () => {
      // Låt eventuella knapptryck hinna först.
      setTimeout(() => { if (!answered) answer(null); }, 0);
    });
  });
}
