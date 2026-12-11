// Tagesfotos: Daten und Bilder.
// Bereich „foto“ (ein Eintrag pro Aufnahme, läuft über den normalen Abgleich):
//   { day: 'JJJJ-MM-TT', takenAt: ISO, src: 'bereal'|'kamera', late, moment, caption,
//     loc: { lat, lon }, music: { track, artist },
//     back: { o, t, mime, w, h }, front: { … }, bts: { o, mime } }
// o / t = Drive-Datei-ID von Original / Vorschau. Die Dateien liegen verschlüsselt im
// Drive-Unterordner dt-fotos; einmal geladen, bleiben sie verschlüsselt im Gerätespeicher.

import { store, keyring, onChange } from './store.js';
import { blobs } from './db.js';
import { encryptBytes, decryptBytes } from './crypto.js';
import * as drive from './drive.js';

export const PHOTO_COLL = 'foto';
export const THUMB_W = 360;

// ---------- Einträge (im Seitenspeicher, bis sich etwas ändert) ----------
let cache = null;
onChange((coll) => {
  if (coll === PHOTO_COLL) cache = null;
});

/** Alle Fotos, nach Aufnahmezeit sortiert: [{ id, ...data }]. */
export async function allPhotos() {
  if (!cache) {
    cache = store.list(PHOTO_COLL).then((rows) =>
      rows.map((r) => ({ id: r.id, ...r.data })).sort((a, b) => (a.takenAt || '').localeCompare(b.takenAt || '')));
    cache.catch(() => (cache = null));
  }
  return cache;
}

/** { 'JJJJ-MM-TT': [fotos] } */
export async function photosByDay() {
  const out = {};
  for (const p of await allPhotos()) (out[p.day] ||= []).push(p);
  return out;
}

export async function photosOf(day) {
  return (await photosByDay())[day] || [];
}

/** Gleicher Kalendertag in früheren Jahren: [{ years, day, photos }], neueste zuerst. */
export async function onThisDay(day) {
  const byDay = await photosByDay();
  const [y, md] = [Number(day.slice(0, 4)), day.slice(5)];
  const out = [];
  for (let yy = y - 1; yy >= 2000; yy--) {
    const d = `${yy}-${md}`;
    if (byDay[d]) out.push({ years: y - yy, day: d, photos: byDay[d] });
    if (yy < y - 30) break;
  }
  return out;
}

// ---------- Bilder ----------
const urls = new Map(); // Drive-ID → Objekt-URL
const pending = new Map();
let active = 0;
const queue = [];
const MAX_PARALLEL = 6;

function limited(fn) {
  return new Promise((resolve, reject) => {
    queue.push(() => fn().then(resolve, reject));
    pump();
  });
}
function pump() {
  while (active < MAX_PARALLEL && queue.length) {
    const job = queue.shift();
    active++;
    job().finally(() => {
      active--;
      pump();
    });
  }
}

/** Objekt-URL für eine Datei (Vorschau oder Original). Lädt bei Bedarf aus Drive. */
export function fileUrl(id, mime = 'image/webp') {
  if (!id) return Promise.resolve(null);
  if (urls.has(id)) return Promise.resolve(urls.get(id));
  if (pending.has(id)) return pending.get(id);
  const p = limited(async () => {
    let enc = await blobs.get(id);
    if (!enc) {
      enc = await drive.downloadBytes(id);
      await blobs.set(id, enc);
    }
    const plain = await decryptBytes(keyring.key, enc);
    const url = URL.createObjectURL(new Blob([plain], { type: mime }));
    urls.set(id, url);
    return url;
  }).finally(() => pending.delete(id));
  pending.set(id, p);
  return p;
}

/** Verschlüsseln, hochladen und gleich im Gerätespeicher behalten. Gibt die Drive-ID zurück. */
export async function storeFile(name, bytes, { keepLocal = false } = {}) {
  const enc = await encryptBytes(keyring.key, bytes);
  const id = await drive.uploadBytes(name, enc);
  if (keepLocal) await blobs.set(id, enc.buffer);
  return id;
}

/** Vorschau (360 px breit, WebP) aus einem Bild oder Video. null, wenn es nicht geht. */
export async function makeThumb(file) {
  try {
    let src;
    let w;
    let hgt;
    if ((file.type || '').startsWith('video/')) {
      src = await videoFrame(file);
      if (!src) return null;
      [w, hgt] = [src.videoWidth, src.videoHeight];
    } else {
      src = await createImageBitmap(file);
      [w, hgt] = [src.width, src.height];
    }
    const scale = Math.min(1, THUMB_W / w);
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(hgt * scale);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    src.close?.();
    if (src instanceof HTMLVideoElement) URL.revokeObjectURL(src.src);
    const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.75));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

function videoFrame(file) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      if (!ok) URL.revokeObjectURL(url); // bei Erfolg erst nach dem Zeichnen frei (makeThumb)
      resolve(ok ? v : null);
    };
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => (v.currentTime = Math.min(0.2, v.duration || 0));
    v.onseeked = () => done(true);
    v.onerror = () => done(false);
    setTimeout(() => done(false), 8000);
    v.src = url;
  });
}
