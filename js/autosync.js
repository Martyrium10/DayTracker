// Automatisch bei Google anmelden, wenn der Abgleich wartet (Status „auth“), und nach
// Fehlern erneut versuchen. Abschaltbar pro Gerät (Einstellungen → Sync).
// Im Browser braucht das Google-Fenster einen Klick, sonst blockt es der Pop-up-Schutz. Deshalb:
//   1. beim Öffnen und Zurückkehren direkt versuchen (klappt, wenn Pop-ups für die Seite erlaubt sind),
//   2. sonst beim nächsten Klick irgendwo in der App (nicht in Textfeldern).
// In der Handy-App erneuert drive.trySilent() ohne Fenster; nur wenn das scheitert, wird hier angemeldet.

import * as drive from './drive.js';
import * as sync from './sync.js';
import { keyring } from './store.js';
import { isApp } from './native.js';

export const AUTO_SYNC_KEY = 'dt_autoSync'; // „aus“ = nicht automatisch
export const autoSyncOn = () => localStorage.getItem(AUTO_SYNC_KEY) !== 'aus';
export const setAutoSync = (on) => (on ? localStorage.removeItem(AUTO_SYNC_KEY) : localStorage.setItem(AUTO_SYNC_KEY, 'aus'));

const PAUSE_MS = 30 * 60e3; // Fenster geschlossen oder abgelehnt: so lange nicht mehr von selbst fragen
const RETRY_MS = 5 * 60e3; // nach einem Fehler (z. B. kein Netz)
const LOOK_MS = 15 * 60e3; // im Browser: so oft nach Änderungen anderer Geräte schauen
const ARRIVE_MS = 15e3; // so lange nach Öffnen/Zurückkehren gilt der direkte Versuch

let pauseUntil = 0;
let arrivedAt = 0;
let running = false;
let fileClickAt = 0;

const TEXT = 'input, textarea, select, label, [contenteditable]';
// Klicks, die selbst etwas öffnen oder anmelden
const SKIP = `${TEXT}, a[target], a[download], #sync-pill, #sync-card`;

// Nie während die Kamera offen ist (.cam-video)
const waiting = () => autoSyncOn() && !running && !document.querySelector('.cam-video') && !drive.popupOpen() && !!keyring.key
  && sync.syncState().status === 'auth' && navigator.onLine && Date.now() >= pauseUntil;

async function attempt() {
  running = true;
  try {
    if (!drive.hasToken()) await drive.signIn();
    await sync.syncNow({ quiet: true });
  } catch (e) {
    // Vom Pop-up-Schutz geblockt oder Google nicht geladen: beim nächsten Klick wieder.
    if (!e.retry) pauseUntil = Date.now() + PAUSE_MS;
  } finally {
    running = false;
  }
}

function onState(st) {
  if (st.status !== 'auth' || !autoSyncOn()) return;
  if (!isApp()) drive.loadGis().catch(() => {}); // vorladen, damit das Fenster direkt am Klick hängt
  if (Date.now() - arrivedAt > ARRIVE_MS || document.visibilityState !== 'visible') return;
  if (document.activeElement?.matches(TEXT)) return; // nicht beim Tippen stören
  if (!waiting()) return;
  arrivedAt = 0;
  attempt();
}

function onClick(e) {
  if (!e.isTrusted || !waiting()) return;
  if (e.target.closest?.(SKIP) || Date.now() - fileClickAt < 1000) return;
  attempt();
}

export function initAutoSync() {
  const arrive = () => (arrivedAt = Date.now());
  arrive();
  sync.onSyncState(onState);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && arrive());
  document.addEventListener('click', (e) => {
    if (e.target.type === 'file') fileClickAt = Date.now();
  }, true);
  document.addEventListener('click', onClick);
  const again = () => {
    if (autoSyncOn() && document.visibilityState === 'visible') sync.syncNow({ quiet: true });
  };
  window.addEventListener('online', again);
  setInterval(() => sync.syncState().status === 'error' && again(), RETRY_MS);
  // Ein dauerhaft offener Tab bekäme sonst nichts Neues mit. Die Handy-App schaut beim Öffnen.
  if (!isApp()) setInterval(again, LOOK_MS);
}
