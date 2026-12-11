// Google Drive, versteckter App-Ordner (appDataFolder). Nur dieser Ordner ist
// für DayTracker sichtbar; andere Drive-Dateien bleiben unberührt.

import { GOOGLE_CLIENT_ID } from './config.js';
import { isApp, APP_LATER } from './native.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const TOKEN_KEY = 'dt_driveToken';

let gisLoaded = null;
let tokenClient = null;

export const configured = () => !!GOOGLE_CLIENT_ID;

export function loadGis() {
  if (gisLoaded) return gisLoaded;
  gisLoaded = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => {
      gisLoaded = null;
      reject(new Error('Google-Anmeldung konnte nicht geladen werden.'));
    };
    document.head.appendChild(s);
  });
  return gisLoaded;
}

function savedToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY));
    return t && t.exp > Date.now() + 60000 ? t.token : null;
  } catch {
    return null;
  }
}

export function hasToken() {
  return !!savedToken();
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

/** Öffnet das Google-Fenster. Muss aus einem Klick heraus aufgerufen werden. */
export async function signIn({ consent = false } = {}) {
  if (!configured()) throw new Error('Abgleich ist noch nicht eingerichtet (Google-Client-ID fehlt).');
  if (isApp()) throw new Error(APP_LATER);
  await loadGis();
  return new Promise((resolve, reject) => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error) return reject(new Error(resp.error_description || resp.error));
        localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: resp.access_token, exp: Date.now() + resp.expires_in * 1000 }));
        resolve();
      },
      error_callback: (err) => reject(new Error(err.message || 'Anmeldung abgebrochen.')),
    });
    tokenClient.requestAccessToken({ prompt: consent ? 'consent' : '' });
  });
}

export class AuthError extends Error {}

async function call(url, opts = {}) {
  const token = savedToken();
  if (!token) throw new AuthError('Bitte bei Google anmelden.');
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    clearToken();
    throw new AuthError('Google-Anmeldung abgelaufen.');
  }
  if (!res.ok) throw new Error(`Google Drive: Fehler ${res.status}`);
  return res;
}

/** { name: { id, modifiedTime } } */
export async function listFiles() {
  const out = {};
  let pageToken = '';
  do {
    const q = new URLSearchParams({ spaces: 'appDataFolder', fields: 'nextPageToken,files(id,name,modifiedTime)', pageSize: '1000' });
    if (pageToken) q.set('pageToken', pageToken);
    const data = await (await call(`${API}/files?${q}`)).json();
    for (const f of data.files || []) out[f.name] = { id: f.id, modifiedTime: f.modifiedTime };
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return out;
}

export async function readFile(id) {
  return (await call(`${API}/files/${id}?alt=media`)).json();
}

/** Legt an (ohne id) oder überschreibt. Gibt { id, modifiedTime } zurück. */
export async function writeFile(name, obj, id) {
  const body = JSON.stringify(obj);
  if (id) {
    const res = await call(`${UPLOAD}/files/${id}?uploadType=media&fields=id,modifiedTime`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    return res.json();
  }
  const boundary = 'dt' + Math.random().toString(36).slice(2);
  const metaPart = JSON.stringify({ name, parents: ['appDataFolder'] });
  const multipart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaPart}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  const res = await call(`${UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipart,
  });
  return res.json();
}
