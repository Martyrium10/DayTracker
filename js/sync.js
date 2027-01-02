// Abgleich zwischen Gerät und Cloud-Speicher (vorerst Google Drive).
// In der Cloud liegen nur verschlüsselte Dateien:
//   dt-keys.json      – verschlossener Hauptschlüssel (Passwort + Notfallschlüssel)
//   dt-c-<bereich>.json – alle Einträge eines Bereichs, verschlüsselt
// Regel: pro Eintrag gewinnt die neueste Änderung (updatedAt).

import * as drive from './drive.js';
import { meta } from './db.js';
import { store, keyring, onChange } from './store.js';
import { encryptJSON, decryptJSON } from './crypto.js';
import { autoOn } from './auto.js';
import { log } from './synclog.js';

const KEYS_FILE = 'dt-keys.json';
const collFile = (c) => `dt-c-${c}.json`;
const DEBOUNCE_MS = 3000;

// status: off (nicht verbunden), manual (nur per Klick, wartet), busy, ok, auth (Anmeldung nötig), error
const state = { status: 'off', message: '', lastSync: null, busy: false, pending: false };
const listeners = new Set();
let timer = null;
const changedDuringSync = new Set();

export const syncState = () => ({ ...state });
export const onSyncState = (fn) => (listeners.add(fn), () => listeners.delete(fn));

function setState(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(syncState()));
}

async function getSyncMeta() {
  return (await meta.get('sync')) || { connected: false, known: {}, dirty: [], lastSync: null };
}
const saveSyncMeta = (m) => meta.set('sync', m);

/** Merkt sich geänderte Bereiche und startet den Abgleich nach kurzer Pause. */
export function initSync() {
  onChange(async (coll, source) => {
    if (source !== 'local') return;
    if (state.busy) changedDuringSync.add(coll);
    const m = await getSyncMeta();
    if (!m.dirty.includes(coll)) m.dirty.push(coll);
    await saveSyncMeta(m);
    if (m.connected) schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') autoSync('Zurückgekehrt');
  });
  getSyncMeta().then((m) => {
    state.lastSync = m.lastSync;
    if (!drive.configured()) setState({ status: 'off', message: 'Abgleich nicht eingerichtet' });
    else if (!m.connected) setState({ status: 'off', message: 'Nicht mit Google verbunden' });
    else autoSync('Geöffnet');
  });
}

/** Abgleich von selbst (why = Auslöser fürs Protokoll). Ist die Automatik aus, nur anzeigen, ob Änderungen auf einen Klick warten. */
export async function autoSync(why) {
  if (autoOn()) return syncNow({ quiet: true, why });
  const m = await getSyncMeta();
  if (!drive.configured() || !m.connected || state.busy || state.status === 'error') return;
  const pending = m.dirty.length > 0;
  setState({ status: 'manual', pending, message: pending ? 'Änderungen warten auf den Abgleich' : 'Nur per Klick', lastSync: m.lastSync });
}

/** Gibt es lokale Änderungen, die noch nicht hochgeladen sind? */
export const hasPending = async () => (await getSyncMeta()).dirty.length > 0;

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => autoSync('Änderung'), autoOn() ? DEBOUNCE_MS : 0);
}

export async function isConnected() {
  return (await getSyncMeta()).connected;
}

/** Schlüsseldatei aus der Cloud holen (für „schon auf anderem Gerät eingerichtet“). */
export async function fetchRemoteKeyfile() {
  const files = await drive.listFiles();
  if (!files[KEYS_FILE]) return null;
  return drive.readFile(files[KEYS_FILE].id);
}

/** Nach Google-Anmeldung: Gerät als verbunden markieren und abgleichen. */
export async function connect() {
  const m = await getSyncMeta();
  m.connected = true;
  // Beim ersten Verbinden alles hochladen, was lokal schon existiert.
  m.dirty = [...new Set([...m.dirty, ...(await store.collections())])];
  m.keysSyncedAt = null;
  await saveSyncMeta(m);
  return syncNow({ why: 'Verbunden' });
}

export async function disconnect() {
  const m = await getSyncMeta();
  m.connected = false;
  m.known = {};
  await saveSyncMeta(m);
  drive.uncouple();
  drive.clearToken();
  drive.forgetAccount();
  drive.appSignOut();
  setState({ status: 'off', message: 'Nicht mit Google verbunden' });
}

/** Lokale Schlüsseldatei hat sich geändert (z. B. neues Passwort). */
export async function keysChanged() {
  if ((await getSyncMeta()).connected) schedule();
}

function merge(local, remote) {
  const byId = new Map(local.map((r) => [r.id, r]));
  const toLocal = [];
  for (const r of remote) {
    const l = byId.get(r.id);
    if (!l || r.updatedAt > l.updatedAt) {
      byId.set(r.id, r);
      toLocal.push(r);
    }
  }
  const remoteById = new Map(remote.map((r) => [r.id, r]));
  const behind = [...byId.values()].filter((r) => {
    const x = remoteById.get(r.id);
    return !x || x.updatedAt < r.updatedAt;
  }).length;
  return { merged: [...byId.values()], toLocal, behind };
}

async function syncKeys(files, m) {
  const local = await meta.get('keyfile');
  const remoteInfo = files[KEYS_FILE];
  if (!remoteInfo) {
    const r = await drive.writeFile(KEYS_FILE, local);
    m.known[KEYS_FILE] = r.modifiedTime;
    m.keysSyncedAt = local.updatedAt;
    return;
  }
  if (m.known[KEYS_FILE] === remoteInfo.modifiedTime && m.keysSyncedAt === local.updatedAt) return;
  const remote = await drive.readFile(remoteInfo.id);
  if (remote.keyId !== local.keyId) {
    throw new Error('In Google Drive liegt ein anderer Tagwerk-Schlüssel. Dieses Gerät wurde getrennt eingerichtet.');
  }
  let current = local;
  if (remote.updatedAt > local.updatedAt) {
    await meta.set('keyfile', remote);
    current = remote;
  } else if (remote.updatedAt < local.updatedAt) {
    const r = await drive.writeFile(KEYS_FILE, local, remoteInfo.id);
    remoteInfo.modifiedTime = r.modifiedTime;
  }
  m.known[KEYS_FILE] = remoteInfo.modifiedTime;
  m.keysSyncedAt = current.updatedAt;
}

// Während des Abgleichs geänderte Bereiche nicht verlieren.
async function finishMeta(m) {
  m.dirty = [...new Set([...m.dirty, ...changedDuringSync])];
  await saveSyncMeta(m);
  if (changedDuringSync.size) schedule();
  changedDuringSync.clear();
}

let running = null;
/** Einen kompletten Abgleich durchführen. Läuft schon einer, wird auf diesen gewartet. */
export function syncNow(opts) {
  running ||= run(opts).finally(() => (running = null));
  return running;
}

async function run({ quiet = false, why = 'Klick' } = {}) {
  let m = await getSyncMeta();
  if (!drive.configured() || !m.connected || !keyring.key) return;
  if (!drive.hasToken() && !(await drive.trySilent())) {
    const cause = drive.lastSilentError(); // nur in der App und bei gekoppeltem Browser
    if (drive.silentRetry()) { // Verbindung fehlt gerade: kein Grund, neu anzumelden
      log('Daten', why, false, cause);
      setState({ status: 'error', message: cause });
      if (!quiet) throw new Error(cause);
      return;
    }
    log('Daten', why, false, `Anmeldung nötig${cause ? ` (${cause})` : ''}`);
    setState({ status: 'auth', message: 'Für den Abgleich bei Google anmelden' });
    return;
  }
  changedDuringSync.clear();
  setState({ busy: true, status: 'busy', message: 'Gleiche ab …' });
  m = await getSyncMeta(); // neu lesen: Während der Anmeldung kann sich etwas geändert haben
  let got = 0;
  let sent = 0;
  let remoteAt = 0; // wann ein anderes Gerät zuletzt etwas hochgeladen hat, das hier fehlte
  try {
    const files = await drive.listFiles();
    await syncKeys(files, m);

    const colls = new Set(await store.collections());
    for (const name of Object.keys(files)) if (name.startsWith('dt-c-')) colls.add(name.slice(5, -5));

    for (const coll of colls) {
      const name = collFile(coll);
      const info = files[name];
      const isDirty = m.dirty.includes(coll);
      const remoteChanged = info && m.known[name] !== info.modifiedTime;
      if (!isDirty && !remoteChanged && info) continue;

      let remote = [];
      if (info) remote = (await decryptJSON(keyring.key, await drive.readFile(info.id))).records || [];
      const local = await store.dump(coll);
      const { merged, toLocal, behind } = merge(local, remote);
      await store.apply(coll, toLocal);
      got += toLocal.length;
      if (toLocal.length) remoteAt = Math.max(remoteAt, Date.parse(info.modifiedTime) || 0);
      if (behind || !info) {
        const box = await encryptJSON(keyring.key, { records: merged });
        const r = await drive.writeFile(name, { v: 1, ...box }, info && info.id);
        m.known[name] = r.modifiedTime;
        sent += behind;
      } else {
        m.known[name] = info.modifiedTime;
      }
      m.dirty = m.dirty.filter((c) => c !== coll);
    }
    m.lastSync = Date.now();
    await finishMeta(m);
    log('Daten', why, true, [got && `${got} geholt`, sent && `${sent} hochgeladen`].filter(Boolean).join(', ') || 'nichts Neues', { remoteAt });
    setState({ busy: false, status: 'ok', message: 'Abgeglichen', lastSync: m.lastSync });
  } catch (e) {
    await finishMeta(m);
    const auth = e instanceof drive.AuthError;
    log('Daten', why, false, auth ? 'Anmeldung nötig' : navigator.onLine ? e.message : 'kein Internet');
    setState({ busy: false, status: auth ? 'auth' : 'error', message: e.message });
    if (!quiet && !auth) throw e;
  }
}
