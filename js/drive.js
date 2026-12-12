// Google Drive, versteckter App-Ordner (appDataFolder). Nur dieser Ordner ist
// für DayTracker sichtbar; andere Drive-Dateien bleiben unberührt.

import { GOOGLE_CLIENT_ID } from './config.js';
import { isApp, plugin } from './native.js';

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
  if (isApp()) return appSignIn();
  await loadGis();
  return new Promise((resolve, reject) => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error) return reject(new Error(resp.error_description || resp.error));
        saveToken(resp.access_token, resp.expires_in);
        resolve();
      },
      error_callback: (err) => reject(new Error(err.message || 'Anmeldung abgebrochen.')),
    });
    tokenClient.requestAccessToken({ prompt: consent ? 'consent' : '' });
  });
}

function saveToken(token, seconds) {
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + seconds * 1000 }));
}

// ---- Handy-App: nativer Google-Login (Capgo Social Login) ----
// Google sperrt die Anmeldung in eingebetteten WebViews. In der App meldet sich deshalb
// Android selbst an (Konto vom Handy). webClientId = der Web-Client; der Android-Client im
// Google-Cloud-Projekt (Paketname + SHA-1) muss nur existieren. Token gilt ca. 1 Stunde.
const APP_TOKEN_SECONDS = 50 * 60;
let appReady = null;

function socialLogin() {
  const p = plugin('SocialLogin');
  if (!p) throw new Error('Google-Anmeldung fehlt in dieser App-Version.');
  if (!appReady) {
    appReady = p.initialize({ google: { webClientId: GOOGLE_CLIENT_ID } }).catch((e) => {
      appReady = null;
      throw e;
    });
  }
  return appReady.then(() => p);
}

async function appSignIn() {
  const p = await socialLogin();
  let res;
  try {
    res = await p.login({ provider: 'google', options: { scopes: [SCOPE] } });
  } catch (e) {
    throw new Error(`Google-Anmeldung fehlgeschlagen: ${e?.message || e}`);
  }
  const token = res?.result?.accessToken?.token;
  if (!token) throw new Error('Google hat keinen Zugriff auf den Drive-App-Ordner erteilt.');
  saveToken(token, APP_TOKEN_SECONDS);
}

/** Nur in der App: abgelaufenes Token ohne Fenster erneuern. true = geklappt. */
export async function trySilent() {
  if (!isApp() || !configured()) return false;
  try {
    const p = await socialLogin();
    await p.refresh({ provider: 'google', options: { scopes: [SCOPE] } });
    const r = await p.getAuthorizationCode({ provider: 'google' });
    if (!r?.accessToken) return false;
    saveToken(r.accessToken, APP_TOKEN_SECONDS);
    return true;
  } catch {
    return false;
  }
}

/** In der App zusätzlich beim Handy abmelden (beim Trennen). */
export async function appSignOut() {
  if (!isApp()) return;
  try {
    await (await socialLogin()).logout({ provider: 'google' });
  } catch {
    /* egal */
  }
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
    // Nur die oberste Ebene: Fotos liegen im Unterordner dt-fotos und bleiben hier außen vor.
    const q = new URLSearchParams({ spaces: 'appDataFolder', q: "'appDataFolder' in parents and trashed = false", fields: 'nextPageToken,files(id,name,modifiedTime)', pageSize: '1000' });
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

// ---- Fotos: verschlüsselte Binärdateien im Unterordner dt-fotos ----
const FOLDER_MIME = 'application/vnd.google-apps.folder';
let folderId = null;

/** Ordner dt-fotos im App-Ordner suchen oder anlegen. */
export async function photoFolder() {
  if (folderId) return folderId;
  const q = new URLSearchParams({ spaces: 'appDataFolder', q: `name = 'dt-fotos' and mimeType = '${FOLDER_MIME}' and trashed = false`, fields: 'files(id)' });
  const found = (await (await call(`${API}/files?${q}`)).json()).files || [];
  if (found.length) return (folderId = found[0].id);
  const res = await call(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'dt-fotos', mimeType: FOLDER_MIME, parents: ['appDataFolder'] }),
  });
  return (folderId = (await res.json()).id);
}

/** Bei Überlastung (429/5xx) kurz warten und es erneut versuchen. */
async function retry(fn, tries = 4) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const status = Number(/Fehler (\d+)/.exec(e.message)?.[1] || 0);
      const again = !(e instanceof AuthError) && (status === 429 || status >= 500 || e instanceof TypeError);
      if (!again || i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i + Math.random() * 500));
    }
  }
}

/** Lädt Bytes als neue Datei hoch, gibt die Datei-ID zurück. */
export async function uploadBytes(name, bytes) {
  const parent = await photoFolder();
  return retry(async () => {
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name, parents: [parent] })], { type: 'application/json' }));
    form.append('file', new Blob([bytes], { type: 'application/octet-stream' }));
    const res = await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', body: form });
    return (await res.json()).id;
  });
}

export async function downloadBytes(id) {
  return retry(async () => (await call(`${API}/files/${id}?alt=media`)).arrayBuffer());
}

export async function deleteFile(id) {
  await call(`${API}/files/${id}`, { method: 'DELETE' });
}
