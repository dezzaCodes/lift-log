/* Lift Log: Google sign-in + Firestore sync (Firebase), like the rewards app.
   Data lives at users/{uid}/sets/{setId}; rules allow only the owner.
   Firestore caches data and queues writes in IndexedDB, so logging works offline
   and syncs when you're back online. The app keeps its own localStorage copy too,
   so it also works signed out. Bridge: window.LiftApp (app.js) ⇄ window.LiftCloud. */
import { initializeApp } from './vendor/firebase/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut,
  connectAuthEmulator, signInWithCredential
} from './vendor/firebase/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentSingleTabManager, memoryLocalCache,
  collection, doc, onSnapshot, writeBatch, connectFirestoreEmulator, getDocs
} from './vendor/firebase/firebase-firestore.js';

const App = window.LiftApp;
const cfg = (window.LIFTLOG_CONFIG || {}).firebase;
const KNOWN_KEY = 'liftlog.cloud';
const SERVER_WAIT = 6000; // on open, wait this long for the server before trusting the cache

let auth = null, db = null, uid = null, user = null, unsub = null;
let reconciled = false, lastIds = new Set(), serverTimer = null, lastStatus = null;

function status(state, extra) {
  lastStatus = Object.assign({ state, user }, extra || {});
  App.onCloudStatus(lastStatus);
}

function profile(u) {
  return u ? { name: u.displayName || '', email: u.email || '', photo: u.photoURL || '' } : null;
}

function loadKnown(id) {
  try { const k = JSON.parse(localStorage.getItem(KNOWN_KEY)); return k && k.uid === id ? k.ids : []; } catch (e) { return []; }
}
function saveKnown(id, ids) {
  try { localStorage.setItem(KNOWN_KEY, JSON.stringify({ uid: id, ids: Array.from(ids) })); } catch (e) { /* non-critical */ }
}

function setsCol() { return collection(db, 'users', uid, 'sets'); }
function fields(s) { return { exercise: s.exercise, weightKg: s.weightKg, reps: s.reps, unit: s.unit, ts: s.ts }; }

// Firestore batches hold up to 500 writes.
function commitWrites(puts, dels) {
  const ops = puts.map((s) => ['set', s]).concat(dels.map((id) => ['del', id]));
  for (let i = 0; i < ops.length; i += 450) {
    const b = writeBatch(db);
    ops.slice(i, i + 450).forEach(([kind, v]) => {
      if (kind === 'set') b.set(doc(setsCol(), v.id), fields(v));
      else b.delete(doc(setsCol(), v));
    });
    // Resolves once the server has it; offline it stays queued (and persisted).
    b.commit().catch((err) => status('error', { message: messageFor(err) }));
  }
}

function snapshotStatus(meta) {
  if (meta.hasPendingWrites) status(navigator.onLine ? 'saving' : 'offline');
  else if (meta.fromCache) status('offline');
  else status('synced', { at: Date.now() });
}

function reconcileWith(cloudSets, meta) {
  clearTimeout(serverTimer);
  reconciled = true;
  const local = App.getState();
  const r = window.LiftSync.reconcile(local.sets, local.deleted, cloudSets, loadKnown(uid));
  if (r.upload.length || r.remove.length) commitWrites(r.upload, r.remove);
  lastIds = new Set(r.sets.map((s) => s.id));
  saveKnown(uid, lastIds);
  App.applyCloud(r.sets, { clearDeleted: true });
  snapshotStatus(meta);
}

function start(u) {
  if (unsub) { unsub(); unsub = null; }
  clearTimeout(serverTimer);
  reconciled = false;
  user = profile(u);
  uid = u ? u.uid : null;
  if (!u) { lastIds = new Set(); status('signedOut'); return; }

  status('syncing');
  let latest = null;
  unsub = onSnapshot(setsCol(), { includeMetadataChanges: true }, (snap) => {
    const cloudSets = snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
    latest = { cloudSets, meta: snap.metadata };
    if (!reconciled) {
      // Don't reconcile against a stale cache while online: wait for the server.
      if (snap.metadata.fromCache && navigator.onLine) {
        if (!serverTimer) serverTimer = setTimeout(() => { if (!reconciled && latest) reconcileWith(latest.cloudSets, latest.meta); }, SERVER_WAIT);
        return;
      }
      reconcileWith(cloudSets, snap.metadata);
      return;
    }
    lastIds = new Set(cloudSets.map((s) => s.id));
    saveKnown(uid, lastIds);
    App.applyCloud(cloudSets.filter(window.LiftSync.validSet).sort((a, b) => a.ts - b.ts));
    snapshotStatus(snap.metadata);
  }, (err) => status('error', { message: messageFor(err) }));
}

function messageFor(err) {
  const code = (err && err.code) || '';
  if (code.includes('unauthorized-domain')) return 'This site isn’t authorised for sign-in yet (Firebase › Authentication › Settings › Authorised domains).';
  if (code.includes('operation-not-allowed')) return 'Google sign-in isn’t switched on yet (Firebase › Authentication › Sign-in method).';
  if (code.includes('popup-blocked')) return 'The sign-in window was blocked. Tap Sign in again.';
  if (code.includes('network-request-failed')) return 'No connection. Try signing in when you’re online.';
  if (code.includes('permission-denied')) return 'The account database refused access. Try signing out and in again.';
  if (code.includes('unavailable')) return 'Can’t reach the server. Your sets are saved on this phone and will sync later.';
  return (err && err.message) || 'Something went wrong.';
}

window.LiftCloud = {
  enabled: !!(cfg && cfg.apiKey),

  // Must run inside a tap (opens Google's sign-in window).
  signIn() {
    if (!auth) return;
    status('signingIn');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    signInWithPopup(auth, provider).catch((err) => {
      const code = (err && err.code) || '';
      if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) { status('signedOut'); return; }
      status('signedOut', { message: messageFor(err) });
    });
  },

  signOut() { if (auth) signOut(auth); },

  // Called by the app after every local change: write the difference through.
  pushDiff() {
    if (!uid || !reconciled) return; // reconcile() will pick the change up
    const sets = App.getState().sets;
    const now = new Set(sets.map((s) => s.id));
    const puts = sets.filter((s) => !lastIds.has(s.id));
    const dels = Array.from(lastIds).filter((id) => !now.has(id));
    lastIds = now;
    if (puts.length || dels.length) commitWrites(puts, dels);
  },

  status() { return lastStatus; }
};

if (!window.LiftCloud.enabled) {
  status('disabled');
} else {
  try {
    const app = initializeApp(cfg);
    auth = getAuth(app);
    try {
      db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() }) });
    } catch (e) {
      db = initializeFirestore(app, { localCache: memoryLocalCache() });
    }
    // Local testing only: Firebase emulators, never on the live site.
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && localStorage.getItem('liftlog.emulator') === '1') {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
      window.LiftCloud.__test = {
        signIn: (sub, email) => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true }))),
        read: (path) => getDocs(collection(db, path)).then((s) => s.size)
      };
    }
    status('starting');
    onAuthStateChanged(auth, start);
    window.addEventListener('online', () => { if (lastStatus) App.onCloudStatus(lastStatus); });
    window.addEventListener('offline', () => { if (uid) status('offline'); });
  } catch (err) {
    status('error', { message: messageFor(err) });
  }
}
