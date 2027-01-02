// Google-Kalender, nur lesen. Termine werden nur angezeigt: nie gespeichert und nie
// abgeglichen (nur kurz im Speicher der Seite, damit nicht jeder Seitenwechsel neu lädt).
// Eigene Berechtigung (calendar.readonly). Läuft der Drive-Abgleich über dasselbe Google-Konto, erneuert
// dessen Anmeldung den Kalender mit (setPartner); sonst eigenes Google-Fenster.
// Aktuell halten: refresh() (Takt und Anlässe in autosync.js) meldet EVENTS_EVENT, offene Seiten laden dann nach.
// Automatik aus (auto.js): Nach dem Öffnen wird erst nach einem Klick geladen, Geladenes bleibt bis zum nächsten Klick.
// In der Handy-App stattdessen direkt der Kalender des Handys (alle Konten dort, ohne Google-Login).

import { GOOGLE_CLIENT_ID } from './config.js';
import { loadGis, withPopup, setPartner, usesToken, renewsPartner, trySilent } from './drive.js';
import { isApp, plugin } from './native.js';
import { autoOn } from './auto.js';
import { log } from './synclog.js';

const Cal = () => plugin('Calendar');

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const API = 'https://www.googleapis.com/calendar/v3';
const TOKEN_KEY = 'dt_calToken';
const ON_KEY = 'dt_calOn'; // „1“ = auf diesem Gerät verbunden
const SEL_KEY = 'dt_calSel'; // gewählte Kalender (IDs), fehlt = in Google sichtbare Kalender
const HINT_KEY = 'dt_calHint'; // Konto des Kalenders, nur auf diesem Gerät
const LAST_KEY = 'dt_calLast'; // wann zuletzt Termine geholt wurden (nur die Zeit)
const EVENTS_EVENT = 'dt-termine';
export const INFO_EVENT = 'dt-kalenderstand';
const CACHE_MS = 5 * 60e3;

const cache = new Map(); // `${von}|${bis}` → { at, events }
let calendarsCache = null;

export const configured = () => isApp() || !!GOOGLE_CLIENT_ID;
export const isOn = () => localStorage.getItem(ON_KEY) === '1';

function savedToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY));
    return t && t.exp > Date.now() + 60000 ? t.token : null;
  } catch {
    return null;
  }
}
const saveToken = (token, seconds) => localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + seconds * 1000 }));

let lastError = '';
/** Stand für die Anzeige: { last: Zeitpunkt oder null, error } */
export const info = () => ({ last: Number(localStorage.getItem(LAST_KEY)) || null, error: lastError });
function setInfo(error) {
  lastError = error;
  if (!error) localStorage.setItem(LAST_KEY, Date.now());
  window.dispatchEvent(new Event(INFO_EVENT));
}

let released = false; // Automatik aus: Seit dem Öffnen wurde schon per Klick geladen
// Die App liest nur den Kalender des Handys, dort gilt der Schalter nicht.
const manual = () => !isApp() && !autoOn();

const account = (mail) => (mail || '').toLowerCase().replace('@googlemail.com', '@gmail.com');
setPartner({
  scope: SCOPE,
  wanted: (driveAccount) => isOn() && !!driveAccount && account(driveAccount) === account(localStorage.getItem(HINT_KEY)),
  save: (token, seconds) => {
    saveToken(token, seconds);
    refreshing = refresh('Anmeldung');
  },
});
let refreshing = null; // läuft nach einer gemeinsamen Anmeldung

/** Gekoppelter Browser: abgelaufene Anmeldung ohne Fenster erneuern (holt dabei gleich die Termine). */
export const renew = async () => !savedToken() && renewsPartner() && (await trySilent()) && !!savedToken();
/** Wird die Anmeldung gerade von selbst erneuert? */
export const renews = () => !isApp() && renewsPartner();

/** Termine von heute neu holen und offene Seiten benachrichtigen, die dann ihren Zeitraum neu laden. */
export async function refresh(why = 'Klick') {
  if (!isOn()) return;
  released = true;
  cache.forEach((c) => (c.at = 0));
  calendarsCache = null;
  if (!hasToken() && (await renew())) return refreshing;
  if (hasToken()) {
    const now = new Date();
    try {
      const list = await events(isoDay(now), isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)));
      log('Kalender', why, true, `${list.length} ${list.length === 1 ? 'Termin' : 'Termine'} heute`);
    } catch (e) {
      log('Kalender', why, false, e instanceof CalAuthError ? 'Anmeldung nötig' : navigator.onLine ? e.message : 'kein Internet');
    }
  } else log('Kalender', why, false, 'Anmeldung nötig');
  window.dispatchEvent(new Event(EVENTS_EVENT));
}

/** fn aufrufen, wenn Termine neu zu laden sind, solange `root` auf der Seite steht (ohne root: immer). */
export function onRefresh(fn, root) {
  const run = () => (!root || root.isConnected ? fn() : window.removeEventListener(EVENTS_EVENT, run));
  window.addEventListener(EVENTS_EVENT, run);
}

/** Zuletzt geladene Termine eines Zeitraums (falls gerade nicht geladen werden kann). */
export const lastEvents = (from, to) => cache.get(`${from}|${to}`)?.events || [];

// App: Erlaubnis fehlt erst beim Lesen auf (dann Status „auth“).
export const hasToken = () => isApp() || !!savedToken();

/** Bis wann die Anmeldung im Browser noch benutzt wird (ms), null = abgelaufen. */
export const tokenUntil = () => (savedToken() ? JSON.parse(localStorage.getItem(TOKEN_KEY)).exp - 60000 : null);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

/** Status für die Anzeige: off (nicht verbunden), auth (Anmeldung abgelaufen), ok. */
export const status = () => (!isOn() ? 'off' : hasToken() ? 'ok' : 'auth');

export class CalAuthError extends Error {}
/** Automatik aus und noch nicht geklickt. */
export class CalManualError extends Error {}

/** Termine auf Klick laden, mit Google-Fenster nur wenn nötig. state = Status der Anzeige. */
export const loadNow = (state) => (state === 'auth' || state === 'off' || !hasToken() ? connect({ consent: state === 'off' }) : refresh());

/** Google-Fenster öffnen (muss aus einem Klick kommen). consent = beim ersten Verbinden. */
export const connect = (opts) => withPopup(() => doConnect(opts));

async function doConnect({ consent = false } = {}) {
  if (isApp()) return connectDevice();
  if (!configured()) throw new Error('Google ist noch nicht eingerichtet (Client-ID fehlt).');
  await loadGis();
  if (consent) localStorage.removeItem(HINT_KEY);
  const hint = localStorage.getItem(HINT_KEY);
  await new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      ...(hint ? { login_hint: hint } : {}),
      callback: (resp) => {
        if (resp.error) return reject(new Error(resp.error_description || resp.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) return reject(new Error('Kalender-Zugriff wurde nicht erlaubt.'));
        saveToken(resp.access_token, resp.expires_in);
        resolve();
      },
      error_callback: (err) => reject(Object.assign(new Error(err.message || 'Anmeldung abgebrochen.'), { retry: err.type === 'popup_failed_to_open' })),
    });
    client.requestAccessToken({ prompt: consent ? 'consent' : '' });
  });
  localStorage.setItem(ON_KEY, '1');
  cache.clear();
  await refresh('Anmeldung');
}

async function connectDevice() {
  if (!Cal()) throw new Error('Kalender-Baustein fehlt in dieser App-Version.');
  const r = await Cal().requestPermissions({ permissions: ['readCalendar'] });
  if (r.readCalendar !== 'granted') {
    throw new Error('Kalender-Zugriff nicht erlaubt. Ändern in Android: Einstellungen → Apps → Tagwerk → Berechtigungen → Kalender.');
  }
  localStorage.setItem(ON_KEY, '1');
  cache.clear();
  calendarsCache = null;
}

export function disconnect() {
  const t = savedToken();
  // Gemeinsames Token nicht widerrufen, sonst wäre auch der Abgleich abgemeldet.
  if (t && !usesToken(t) && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {});
  [TOKEN_KEY, ON_KEY, SEL_KEY, HINT_KEY, LAST_KEY].forEach((k) => localStorage.removeItem(k));
  cache.clear();
  calendarsCache = null;
  lastError = '';
  window.dispatchEvent(new Event(INFO_EVENT));
}

async function call(path, params = {}) {
  const token = savedToken();
  if (!token) throw new CalAuthError('Bitte beim Kalender anmelden.');
  const q = new URLSearchParams(params);
  const res = await fetch(`${API}${path}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    throw new CalAuthError('Kalender-Anmeldung abgelaufen.');
  }
  if (!res.ok) throw new Error(`Google Kalender: Fehler ${res.status}`);
  return res.json();
}

async function deviceCall(fn) {
  try {
    if ((await Cal().checkPermissions()).readCalendar !== 'granted') throw new CalAuthError('Kalender-Zugriff ist nicht erlaubt.');
    return await fn(Cal());
  } catch (e) {
    if (e instanceof CalAuthError) throw e;
    throw new Error(`Handy-Kalender: ${e?.message || e}`);
  }
}

/** [{ id, name, primary, on }] */
export async function calendars() {
  if (!calendarsCache && isApp()) {
    const r = await deviceCall((c) => c.listCalendars());
    calendarsCache = (r.calendars || []).map((c) => ({ id: String(c.id), summary: c.displayName || c.name, primary: !!c.isPrimary, selected: true }));
  }
  if (!calendarsCache) {
    const data = await call('/users/me/calendarList', { fields: 'items(id,summary,summaryOverride,primary,selected)', maxResults: '250' });
    calendarsCache = data.items || [];
    const main = calendarsCache.find((c) => c.primary)?.id; // = Adresse des Kontos
    if (main) localStorage.setItem(HINT_KEY, main);
  }
  const sel = selection();
  return calendarsCache.map((c) => ({
    id: c.id,
    name: c.summaryOverride || c.summary || c.id,
    primary: !!c.primary,
    on: sel ? sel.includes(c.id) : !!(c.selected || c.primary),
  }));
}

function selection() {
  try {
    const s = JSON.parse(localStorage.getItem(SEL_KEY));
    return Array.isArray(s) ? s : null;
  } catch {
    return null;
  }
}
export async function setSelected(ids) {
  localStorage.setItem(SEL_KEY, JSON.stringify(ids));
  cache.clear();
}

const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Termine zwischen zwei Tagen (von inkl., bis exkl., JJJJ-MM-TT), sortiert. */
export async function events(from, to) {
  const key = `${from}|${to}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.events;
  if (manual()) {
    if (hit?.at) return hit.events;
    if (!released) throw new CalManualError('Termine werden nur per Klick geladen.');
  }
  try {
    const out = await load(from, to);
    cache.set(key, { at: Date.now(), events: out });
    setInfo('');
    return out;
  } catch (e) {
    if (!(e instanceof CalAuthError)) setInfo(e.message);
    throw e;
  }
}

async function load(from, to) {
  const cals = (await calendars()).filter((c) => c.on);
  if (isApp()) {
    const byId = new Map(cals.map((c) => [c.id, c]));
    const r = await deviceCall((c) => c.findEvents({ startDate: parseDay(from).getTime(), endDate: parseDay(to).getTime() }));
    return (r.events || []).filter((e) => byId.has(String(e.calendarId))).map((e) => fromDevice(e, byId.get(String(e.calendarId))))
      .sort((a, b) => a.start - b.start);
  }
  const lists = await Promise.all(cals.map(async (c) => {
    const data = await call(`/calendars/${encodeURIComponent(c.id)}/events`, {
      timeMin: parseDay(from).toISOString(),
      timeMax: parseDay(to).toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
      fields: 'items(id,status,summary,location,start,end)',
    });
    return (data.items || []).filter((e) => e.status !== 'cancelled').map((e) => toEvent(e, c));
  }));
  return lists.flat().sort((a, b) => a.start - b.start);
}

function toEvent(e, cal) {
  const allDay = !!e.start?.date;
  return {
    id: cal.id + '|' + e.id,
    title: e.summary || '(ohne Titel)',
    location: e.location || '',
    allDay,
    // ganztägig: Ende ist in Google der Folgetag (exklusiv)
    start: allDay ? parseDay(e.start.date) : new Date(e.start.dateTime),
    end: allDay ? parseDay(e.end?.date || e.start.date) : new Date(e.end?.dateTime || e.start.dateTime),
    cal: cal.name,
  };
}

// Android speichert ganztägige Termine als Mitternacht UTC (Ende exklusiv).
const utcDay = (ms) => {
  const d = new Date(ms);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};
function fromDevice(e, cal) {
  const allDay = !!e.isAllDay;
  return {
    id: `${cal.id}|${e.id}|${e.startDate}`,
    title: e.title || '(ohne Titel)',
    location: e.location || '',
    allDay,
    start: allDay ? utcDay(e.startDate) : new Date(e.startDate),
    end: allDay ? utcDay(e.endDate || e.startDate) : new Date(e.endDate || e.startDate),
    cal: cal.name,
  };
}

/** Termine, die einen Tag (JJJJ-MM-TT) berühren. */
export function onDay(list, day) {
  const a = parseDay(day);
  const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1);
  return list.filter((e) => e.start < b && e.end > a || (+e.start === +e.end && e.start >= a && e.start < b));
}
export { isoDay };
