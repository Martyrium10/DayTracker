// Google-Kalender, nur lesen. Termine werden nur angezeigt: nie gespeichert und nie
// abgeglichen (nur kurz im Speicher der Seite, damit nicht jeder Seitenwechsel neu lädt).
// Eigene Anmeldung mit eigener Berechtigung (calendar.readonly), unabhängig vom Drive-Abgleich.

import { GOOGLE_CLIENT_ID } from './config.js';
import { loadGis } from './drive.js';
import { isApp, APP_LATER } from './native.js';

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const API = 'https://www.googleapis.com/calendar/v3';
const TOKEN_KEY = 'dt_calToken';
const ON_KEY = 'dt_calOn'; // „1“ = auf diesem Gerät verbunden
const SEL_KEY = 'dt_calSel'; // gewählte Kalender (IDs), fehlt = in Google sichtbare Kalender
const CACHE_MS = 5 * 60e3;

const cache = new Map(); // `${von}|${bis}` → { at, events }
let calendarsCache = null;

export const configured = () => !!GOOGLE_CLIENT_ID;
export const isOn = () => localStorage.getItem(ON_KEY) === '1';

function savedToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY));
    return t && t.exp > Date.now() + 60000 ? t.token : null;
  } catch {
    return null;
  }
}
export const hasToken = () => !!savedToken();

/** Status für die Anzeige: off (nicht verbunden), auth (Anmeldung abgelaufen), ok. */
export const status = () => (!isOn() ? 'off' : hasToken() ? 'ok' : 'auth');

export class CalAuthError extends Error {}

/** Google-Fenster öffnen (muss aus einem Klick kommen). consent = beim ersten Verbinden. */
export async function connect({ consent = false } = {}) {
  if (!configured()) throw new Error('Google ist noch nicht eingerichtet (Client-ID fehlt).');
  if (isApp()) throw new Error(APP_LATER);
  await loadGis();
  await new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error) return reject(new Error(resp.error_description || resp.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) return reject(new Error('Kalender-Zugriff wurde nicht erlaubt.'));
        localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: resp.access_token, exp: Date.now() + resp.expires_in * 1000 }));
        resolve();
      },
      error_callback: (err) => reject(new Error(err.message || 'Anmeldung abgebrochen.')),
    });
    client.requestAccessToken({ prompt: consent ? 'consent' : '' });
  });
  localStorage.setItem(ON_KEY, '1');
  cache.clear();
}

export function disconnect() {
  const t = savedToken();
  if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {});
  [TOKEN_KEY, ON_KEY, SEL_KEY].forEach((k) => localStorage.removeItem(k));
  cache.clear();
  calendarsCache = null;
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

/** [{ id, name, primary, on }] */
export async function calendars() {
  if (!calendarsCache) {
    const data = await call('/users/me/calendarList', { fields: 'items(id,summary,summaryOverride,primary,selected)', maxResults: '250' });
    calendarsCache = data.items || [];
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
  const cals = (await calendars()).filter((c) => c.on);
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
  const out = lists.flat().sort((a, b) => a.start - b.start);
  cache.set(key, { at: Date.now(), events: out });
  return out;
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

/** Termine, die einen Tag (JJJJ-MM-TT) berühren. */
export function onDay(list, day) {
  const a = parseDay(day);
  const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1);
  return list.filter((e) => e.start < b && e.end > a || (+e.start === +e.end && e.start >= a && e.start < b));
}
export { isoDay };
