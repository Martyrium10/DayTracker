// Automatisch bei Google anmelden, wenn der Abgleich wartet (Status „auth“), und nach
// Fehlern erneut versuchen. Abschaltbar pro Gerät (Einstellungen → Sync).
// Im Browser braucht das Google-Fenster einen Klick, sonst blockt es der Pop-up-Schutz. Deshalb:
//   1. beim Öffnen und Zurückkehren direkt versuchen (klappt, wenn Pop-ups für die Seite erlaubt sind),
//   2. sonst beim nächsten Klick irgendwo in der App (nicht in Textfeldern).
// Dasselbe gilt für den Google-Kalender; bei gleichem Konto mit einem Fenster.
// Außerdem hier: Termine regelmäßig und beim Zurückkehren neu holen, der Abgleich per Klick (syncAll)
// und der gemeinsame Stand von Abgleich und Kalender für den Knopf oben (overall).
// In der Handy-App erneuert drive.trySilent() ohne Fenster; nur wenn das scheitert, wird hier angemeldet.

import * as drive from './drive.js';
import * as sync from './sync.js';
import { keyring } from './store.js';
import * as gcal from './gcal.js';
import { isApp } from './native.js';
import { demoOn } from './demo.js';
import { autoOn, AUTO_EVENT } from './auto.js';
import { log } from './synclog.js';
import { uploadPending, resolvePlaces } from './photos.js';
import { uploadSeconds } from './sekunden.js';

const PAUSE_MS = 30 * 60e3; // Fenster geschlossen oder abgelehnt: so lange nicht mehr von selbst fragen
const RETRY_MS = 5 * 60e3; // nach einem Fehler (z. B. kein Netz)
const RETRY_FAST_MS = [2e3, 5e3, 15e3, 30e3]; // davor schnell: Nach dem Aufwachen ist das Netz oft erst Sekunden später da
const LOOK_MS = 15 * 60e3; // im Browser: so oft nach Änderungen anderer Geräte schauen
const EVENTS_MS = 5 * 60e3; // so oft neue Termine holen
const STALE_MS = 24 * 60 * 60e3; // so lange nicht alles abgeglichen: Knopf warnt
const ARRIVE_MS = 15e3; // so lange nach Öffnen/Zurückkehren gilt der direkte Versuch

let pauseUntil = 0;
let arrivedAt = 0;
let running = false;
let fileClickAt = 0;

const TEXT = 'input, textarea, select, label, [contenteditable]';
// Klicks, die selbst etwas öffnen oder anmelden
const SKIP = `${TEXT}, a[target], a[download], #sync-pill, #sync-card, #cal-card, #cal-connect, #cal-relogin, #auth-expire`;

const driveWaits = () => autoOn() && sync.syncState().status === 'auth';
// Zählt der Google-Kalender mit? In der App nicht (Kalender des Handys), mit Beispieldaten auch nicht.
const calCounts = () => !isApp() && gcal.isOn() && !demoOn();
const calWaits = () => autoOn() && calCounts() && gcal.status() === 'auth' && !gcal.renews();
// Nie während die Kamera offen ist (.cam-video)
const waiting = () => (driveWaits() || calWaits()) && !running && !document.querySelector('.cam-video') && !drive.popupOpen() && !!keyring.key
  && navigator.onLine && Date.now() >= pauseUntil;

/** Google-Anmeldung mit Eintrag im Protokoll. */
async function logged(why, fn) {
  try {
    await fn();
    log('Anmeldung', why, true, 'angemeldet');
  } catch (e) {
    log('Anmeldung', why, false, !navigator.onLine ? 'kein Internet'
      : e.retry ? 'Google-Fenster ließ sich nicht öffnen, nächster Klick versucht es wieder'
      : `Google-Fenster geschlossen oder abgelehnt${why === 'Klick' ? '' : ', 30 Minuten Pause'}`);
    throw e;
  }
}

async function attempt(why) {
  running = true;
  try {
    // Pro Klick lässt der Browser nur ein Fenster zu. Verschiedene Konten: der Kalender folgt beim nächsten Klick.
    const together = calWaits() && sync.syncState().status !== 'off' && drive.sharesSignIn();
    if (driveWaits() || together) {
      if (together || !drive.hasToken()) await logged(why, drive.signIn);
      if (together && calWaits()) pauseUntil = Date.now() + PAUSE_MS; // Kalender nicht erlaubt: nicht bei jedem Klick fragen
      await sync.syncNow({ quiet: true, why: 'Anmeldung' });
    } else await logged(why, gcal.connect);
  } catch (e) {
    // Vom Pop-up-Schutz geblockt oder Google nicht geladen: beim nächsten Klick wieder.
    if (!e.retry) pauseUntil = Date.now() + PAUSE_MS;
  } finally {
    running = false;
    notifyOverall();
  }
}

function tryNow() {
  if (!driveWaits() && !calWaits()) return;
  if (!isApp()) drive.loadGis().catch(() => {}); // vorladen, damit das Fenster direkt am Klick hängt
  if (Date.now() - arrivedAt > ARRIVE_MS || document.visibilityState !== 'visible') return;
  if (document.activeElement?.matches(TEXT)) return; // nicht beim Tippen stören
  if (!waiting()) return;
  arrivedAt = 0;
  attempt('Geöffnet oder zurückgekehrt');
}

function onClick(e) {
  if (!e.isTrusted || !waiting()) return;
  if (e.target.closest?.(SKIP) || Date.now() - fileClickAt < 1000) return;
  attempt('Klick in der App');
}

let working = false; // Abgleich per Klick läuft

/** Alles auf Klick: Daten (Drive) und Google-Kalender, mit Anmeldung, falls nötig. */
export async function syncAll() {
  const driveOn = sync.syncState().status !== 'off';
  let error = null;
  try {
    if (driveOn && !drive.hasToken() && !(await drive.trySilent())) {
      if (drive.silentRetry()) throw new Error(drive.lastSilentError());
      await logged('Klick', drive.signIn); // gleiches Konto: gilt auch für den Kalender
    }
    pauseUntil = 0;
  } catch (e) {
    error = e;
  }
  try {
    // Zweites Fenster (anderes Konto) kann der Pop-up-Schutz blocken: Dann zeigt der Knopf weiter „Anmelden“.
    if (calCounts() && !gcal.hasToken() && !error && !(await gcal.renew()) && !drive.silentRetry()) await logged('Klick', gcal.connect);
  } catch (e) {
    error = e;
  }
  setWorking(true);
  try {
    await Promise.all([gcal.refresh(), driveOn && drive.hasToken() && syncDrive()]);
  } finally {
    setWorking(false);
  }
  if (error) throw error;
}

async function syncDrive() {
  await sync.syncNow();
  if (autoOn() || sync.syncState().status !== 'ok') return;
  // Ohne Automatik muss ein Klick reichen: wartende Fotos und Sekunden mitnehmen und deren Einträge gleich hochladen.
  await Promise.all([uploadPending(), uploadSeconds(), resolvePlaces()]);
  if (await sync.hasPending()) await sync.syncNow();
}

const overallListeners = new Set();
const notifyOverall = () => overallListeners.forEach((fn) => fn(overall()));
function setWorking(on) {
  working = on;
  notifyOverall();
}
sync.onSyncState(notifyOverall);
[gcal.INFO_EVENT, 'dt-termine', AUTO_EVENT].forEach((n) => window.addEventListener(n, notifyOverall));
export const onOverall = (fn) => (overallListeners.add(fn), () => overallListeners.delete(fn));

/**
 * Gemeinsamer Stand: { status, stale, pending, last, drive, cal }. last = seit wann wirklich alles abgeglichen ist,
 * also der ältere der beiden Zeitpunkte; null, wenn einer fehlt. drive/cal: { last, text } oder null (nicht verbunden).
 */
export function overall() {
  const d = sync.syncState();
  const c = gcal.info();
  const driveOn = d.status !== 'off';
  const calOn = calCounts();
  const calAuth = calOn && gcal.status() === 'auth';
  const times = [...(driveOn ? [d.lastSync] : []), ...(calOn ? [c.last] : [])];
  let status = 'ok';
  if (!driveOn && !calOn) status = 'off';
  else if (working || d.status === 'busy') status = 'busy';
  else if (d.status === 'error') status = 'error';
  else if (d.status === 'manual' || (!driveOn && !autoOn())) status = 'manual';
  else if (d.status === 'auth' || calAuth) status = 'auth';
  else if (calOn && c.error) status = 'error';
  const last = times.length && times.every(Boolean) ? Math.min(...times) : null;
  return {
    status,
    stale: status !== 'off' && !!last && Date.now() - last > STALE_MS,
    pending: driveOn && d.pending && d.status === 'manual',
    last,
    drive: driveOn ? { last: d.lastSync, text: d.message } : null,
    cal: calOn ? { last: c.last, text: calAuth ? 'Anmeldung abgelaufen' : c.error } : null,
  };
}

/** Stand der Google-Anmeldung: { on, coupled, until (ms, null = abgelaufen), pausedUntil (ms oder null) } */
export function signInInfo() {
  const driveOn = sync.syncState().status !== 'off';
  const all = [...(driveOn ? [drive.tokenUntil()] : []), ...(calCounts() ? [gcal.tokenUntil()] : [])];
  return {
    on: all.length > 0,
    coupled: drive.coupled(),
    until: all.length && all.every(Boolean) ? Math.min(...all) : null,
    pausedUntil: autoOn() && pauseUntil > Date.now() ? pauseUntil : null,
  };
}

/** Zum Testen: so tun, als wäre die Anmeldung abgelaufen. Google selbst merkt davon nichts. */
export function expireSignIn() {
  drive.clearToken();
  if (!isApp()) gcal.clearToken();
  pauseUntil = 0;
  arrivedAt = 0; // sonst ginge durch diesen Klick sofort das Google-Fenster auf
  if (!isApp() && autoOn()) { // die App würde sich sofort still erneuern, dort beim nächsten Öffnen
    if (sync.syncState().status !== 'off') sync.autoSync('Test');
    gcal.refresh('Test');
  }
  notifyOverall();
}

export function initAutoSync() {
  const arrive = () => (arrivedAt = Date.now());
  arrive();
  sync.onSyncState((st) => st.status !== 'busy' && tryNow());
  setTimeout(() => {
    tryNow(); // Kalender auch ohne eingerichteten Abgleich
    if (Date.now() - (gcal.info().last || 0) > EVENTS_MS) freshEvents('Geöffnet'); // Seiten ohne Termine holen sie sonst nicht
  }, 1000);
  window.addEventListener(AUTO_EVENT, () => {
    sync.autoSync('Automatik eingeschaltet');
    freshEvents('Automatik eingeschaltet');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    arrive();
    freshEvents('Zurückgekehrt');
    setTimeout(tryNow, 1000);
  });
  document.addEventListener('click', (e) => {
    if (e.target.type === 'file') fileClickAt = Date.now();
  }, true);
  document.addEventListener('click', onClick);
  const again = (why) => {
    if (document.visibilityState === 'visible') sync.autoSync(why);
  };
  const freshEvents = (why) => {
    if ((!autoOn() && !isApp()) || document.visibilityState !== 'visible') return;
    gcal.refresh(why);
    if (calWaits()) drive.loadGis().catch(() => {}); // vorladen für den nächsten Klick
  };
  setInterval(notifyOverall, 10 * 60e3); // damit die Warnung auch ohne neuen Abgleich erscheint
  window.addEventListener('online', () => again('Wieder online'));
  window.addEventListener('online', () => freshEvents('Wieder online'));
  setInterval(() => freshEvents('Regelmäßig'), EVENTS_MS);
  // Gekoppelt hilft ein neuer Versuch auch, wenn Google den Zugang abgelehnt hat.
  const stuck = () => sync.syncState().status === 'error' || (sync.syncState().status === 'auth' && drive.coupled());
  setInterval(() => stuck() && again('Neuer Versuch nach Fehler'), RETRY_MS);
  let tries = 0;
  sync.onSyncState((st) => {
    if (st.status === 'ok') tries = 0;
    if (stuck() && autoOn() && tries < RETRY_FAST_MS.length) {
      setTimeout(() => stuck() && again('Neuer Versuch nach Fehler'), RETRY_FAST_MS[tries++]);
    }
  });
  // Gekoppelt: gleich nach Ablauf erneuern, damit der nächste Abgleich nicht darauf warten muss.
  setInterval(() => {
    if (drive.coupled() && autoOn() && !drive.hasToken() && sync.syncState().status === 'ok') again('Anmeldung abgelaufen');
  }, 20e3);
  // Ein dauerhaft offener Tab bekäme sonst nichts Neues mit. Die Handy-App schaut beim Öffnen.
  if (!isApp()) setInterval(() => again('Regelmäßig'), LOOK_MS);
}
