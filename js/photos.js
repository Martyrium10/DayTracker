// Tagesfotos: Daten und Bilder.
// Bereich „foto“ (ein Eintrag pro Aufnahme, läuft über den normalen Abgleich):
//   { day: 'JJJJ-MM-TT', takenAt: ISO, src: 'bereal'|'kamera', late, moment, caption,
//     loc: { lat, lon }, music: { track, artist },
//     place: { district, city, country } (ungefährer Ort, nur Namen), placeQ: { lat, lon } (gerundet;
//       nur solange die Namen noch nicht geholt werden konnten, z. B. ohne Netz),
//     back: { o, t, mime, w, h }, front: { … }, bts: { o, mime } }
// o / t = Drive-Datei-ID von Original / Vorschau. Die Dateien liegen verschlüsselt im
// Drive-Unterordner dt-fotos; einmal geladen, bleiben sie verschlüsselt im Gerätespeicher.

import { store, keyring, onChange } from './store.js';
import { blobs, meta } from './db.js';
import { encryptBytes, decryptBytes, randomId } from './crypto.js';
import { autoOn } from './auto.js';
import * as drive from './drive.js';
import { placeName } from './ort.js';

export const PHOTO_COLL = 'foto';
export const THUMB_W = 360;

// ---------- Einträge (im Seitenspeicher, bis sich etwas ändert) ----------
let cache = null;
const changed = () => {
  cache = null;
  window.dispatchEvent(new Event('dt-photos'));
};
onChange((coll) => {
  if (coll === PHOTO_COLL) changed();
});

/** Alle Fotos, nach Aufnahmezeit sortiert: [{ id, ...data }]. Noch nicht hochgeladene mit pending: true. */
export async function allPhotos() {
  if (!cache) {
    cache = Promise.all([store.list(PHOTO_COLL), getPending()]).then(([rows, pend]) =>
      [...rows.map((r) => ({ id: r.id, ...r.data })), ...pend.map((p) => ({ id: p.id, ...p.data, pending: true }))]
        .sort((a, b) => (a.takenAt || '').localeCompare(b.takenAt || '')));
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

/** Gleicher Kalendertag in früheren Jahren: [{ years, day, photos, exact }], neueste zuerst.
 *  Fehlt an genau dem Tag ein Foto, kommt das zeitlich nächste in diesem Jahr (höchstens
 *  NEAR_DAYS Tage entfernt, bei Gleichstand das frühere); exact ist dann false. */
export const NEAR_DAYS = 30;
export async function onThisDay(day) {
  const byDay = await photosByDay();
  const days = Object.keys(byDay).sort();
  if (!days.length) return [];
  const [y, m, d] = day.split('-').map(Number);
  const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const firstYear = Number(days[0].slice(0, 4));
  const out = [];
  for (let yy = y - 1; yy >= Math.max(firstYear - 1, y - 31); yy--) {
    const target = `${yy}-${day.slice(5)}`;
    if (byDay[target]) {
      out.push({ years: y - yy, day: target, photos: byDay[target], exact: true });
      continue;
    }
    // 29. Februar in Nicht-Schaltjahren: Date rechnet auf den 1. März weiter, das passt als Mitte.
    for (let k = 1; k <= NEAR_DAYS; k++) {
      const before = iso(new Date(yy, m - 1, d - k));
      const after = iso(new Date(yy, m - 1, d + k));
      const hit = byDay[before] ? before : byDay[after] ? after : null;
      if (hit) {
        out.push({ years: y - yy, day: hit, photos: byDay[hit], exact: false });
        break;
      }
    }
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

/** Entschlüsselter Inhalt einer Datei; lädt bei Bedarf aus Drive und behält sie verschlüsselt auf dem Gerät. */
export async function fileBytes(id) {
  let enc = await blobs.get(id);
  if (!enc) {
    enc = await drive.downloadBytes(id);
    await blobs.set(id, enc);
  }
  return decryptBytes(keyring.key, enc);
}

/** Objekt-URL für eine Datei (Vorschau oder Original). Lädt bei Bedarf aus Drive. */
export function fileUrl(id, mime = 'image/webp') {
  if (!id) return Promise.resolve(null);
  if (urls.has(id)) return Promise.resolve(urls.get(id));
  if (pending.has(id)) return pending.get(id);
  const p = limited(async () => {
    const plain = await fileBytes(id);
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
    const thumb = thumbFrom(src, w, hgt);
    src.close?.();
    if (src instanceof HTMLVideoElement) URL.revokeObjectURL(src.src);
    return await thumb;
  } catch {
    return null;
  }
}

/** Vorschau aus einem schon geladenen Bild; gezeichnet wird sofort, src darf danach geschlossen werden. */
async function thumbFrom(src, w, hgt) {
  const scale = Math.min(1, THUMB_W / w);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(hgt * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.75));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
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

// ---------- Neue Fotos (Kamera / Galerie) ----------
// 1. savePhoto legt die Aufnahme unverändert, aber verschlüsselt auf dem Gerät ab (Warteschlange
//    „photoPending“, Dateien unter „local:…“). Das geht schnell; danach ist das Foto sicher.
// 2. preparePending macht im Hintergrund den langsamen Teil: Selfie zurückspiegeln, Vorschau, Maße.
//    Bis dahin trägt die Seite raw: true (und flip: true, wenn sie noch gespiegelt ist).
//    Wird die App vorher beendet, geht es beim nächsten Start weiter.
// 3. uploadPending lädt fertige Fotos nach Drive. Ohne Netz bleibt das Foto sichtbar und wird später hochgeladen.
const PENDING_KEY = 'photoPending';
const SIDES = ['back', 'front'];
const JPEG_Q = 0.92;
const getPending = async () => (await meta.get(PENDING_KEY)) || [];
const editPending = (fn) => meta.update(PENDING_KEY, (list) => fn(list || []));
const isRaw = (item) => SIDES.some((s) => item.data[s]?.raw);

/** Bytes verschlüsselt auf dem Gerät ablegen, bis sie hochgeladen sind. Gibt „local:…“ zurück. */
export async function keepLocal(bytes) {
  const key = 'local:' + randomId();
  await blobs.set(key, (await encryptBytes(keyring.key, bytes)).buffer);
  return key;
}

/** Läuft nie doppelt; ein Aufruf währenddessen startet danach noch einen Durchgang. */
export function single(fn) {
  let running = null;
  let again = false;
  const run = () => {
    if (running) {
      again = true;
      return running;
    }
    running = fn().finally(() => {
      running = null;
      if (again) {
        again = false;
        run();
      }
    });
    return running;
  };
  return run;
}

/**
 * Neues Tagesfoto speichern. back/front: Blob (front optional). flipFront: Frontfoto ist noch gespiegelt.
 * Gibt die ID zurück, sobald die Aufnahme sicher auf dem Gerät liegt; der Rest läuft im Hintergrund.
 */
export async function savePhoto({ day, takenAt = new Date().toISOString(), src = 'kamera', back, front, flipFront = false, caption = '', place = null, pos = null }) {
  const data = { day, takenAt, src };
  if (caption.trim()) data.caption = caption.trim();
  if (place) data.place = place;
  else if (pos) data.placeQ = pos;
  const keep = async (blob, flip) => blob
    && { o: await keepLocal(new Uint8Array(await blob.arrayBuffer())), t: null, mime: blob.type || 'image/jpeg', w: 0, h: 0, raw: true, ...(flip ? { flip } : {}) };
  const [b, f] = await Promise.all([keep(back, false), keep(front, flipFront)]);
  if (b || f) data.back = b || f;
  if (b && f) data.front = f;
  const id = (src === 'kamera' ? 'k-' : 'g-') + randomId();
  await editPending((list) => [...list, { id, data }]);
  changed();
  preparePending().then(() => autoOn() && uploadPending()).catch((e) => console.warn('Foto wird später fertig gespeichert', e));
  if (data.placeQ) resolvePlaces();
  return id;
}

/** Eine Seite fertig machen: spiegeln, Vorschau, Maße. Unlesbare Bilder bleiben, wie sie sind (ohne Vorschau). */
async function prepareSide(m) {
  const { raw, flip, ...out } = m;
  const plain = await decryptBytes(keyring.key, await blobs.get(m.o));
  let bmp;
  try {
    bmp = await createImageBitmap(new Blob([plain], { type: m.mime }));
  } catch {
    return out;
  }
  Object.assign(out, { w: bmp.width, h: bmp.height });
  let img = bmp;
  if (flip) {
    img = document.createElement('canvas');
    img.width = bmp.width;
    img.height = bmp.height;
    const ctx = img.getContext('2d');
    ctx.setTransform(-1, 0, 0, 1, img.width, 0);
    ctx.drawImage(bmp, 0, 0);
    const blob = await new Promise((r) => img.toBlob(r, 'image/jpeg', JPEG_Q));
    if (!blob) throw new Error('Selfie konnte nicht gespiegelt werden');
    out.o = await keepLocal(new Uint8Array(await blob.arrayBuffer()));
    out.mime = 'image/jpeg';
  }
  const tb = await thumbFrom(img, out.w, out.h);
  bmp.close?.();
  if (tb) out.t = await keepLocal(tb);
  return out;
}

/** Neue Aufnahmen im Hintergrund fertig machen (auch nach einem Neustart der App). */
export const preparePending = single(async () => {
  const skip = new Set(); // in diesem Durchgang gescheitert: nächstes Mal wieder versuchen
  for (let item; (item = (await getPending()).find((p) => isRaw(p) && !skip.has(p.id))); ) {
    try {
      for (const side of SIDES) {
        const old = item.data[side];
        if (!old?.raw) continue;
        const done = await prepareSide(old);
        let used = false;
        await editPending((list) => list.map((p) => {
          if (p.id !== item.id || p.data[side]?.o !== old.o || !p.data[side].raw) return p; // inzwischen gelöscht oder schon fertig
          used = true;
          return { ...p, data: { ...p.data, [side]: done } };
        }));
        // Übrig ist entweder die alte Datei (ersetzt) oder das neue Ergebnis (nicht mehr gebraucht).
        if (used && done.o !== old.o) await blobs.del(old.o);
        if (!used) for (const k of [done.o, done.t]) if (k && k !== old.o) await blobs.del(k);
      }
      changed();
    } catch (e) {
      console.warn('Foto wird später fertig gespeichert', e);
      skip.add(item.id);
    }
  }
});

/** Angaben eines Fotos ändern (z. B. Beschreibung, Ort). Felder mit null/'' werden entfernt. */
export async function updatePhoto(p, patch) {
  const apply = (data) => {
    const out = { ...data, ...patch };
    for (const k of Object.keys(patch)) if (patch[k] == null || patch[k] === '') delete out[k];
    return out;
  };
  let found = false;
  await editPending((list) => list.map((x) => {
    if (x.id !== p.id) return x;
    found = true;
    return { ...x, data: apply(x.data) };
  }));
  if (!found) {
    const { id, pending: _p, ...data } = p;
    const cur = (await store.get(PHOTO_COLL, id)) || data;
    await store.put(PHOTO_COLL, apply(cur), id);
  }
  changed();
}

let resolving = null;
/** Ortsnamen für Fotos nachholen, bei denen es beim Speichern nicht ging (placeQ → place). */
export function resolvePlaces() {
  resolving ||= (async () => {
    for (const p of await allPhotos()) {
      if (!p.placeQ || p.place) continue;
      try {
        const place = await placeName(p.placeQ);
        await updatePhoto(p, { place, placeQ: null });
      } catch {
        return; // kein Netz: beim nächsten Mal
      }
    }
  })().finally(() => (resolving = null));
  return resolving;
}

/** Wartende Fotos nach Drive bringen. true = Warteschlange leer. */
export const uploadPending = single(doUpload);
async function doUpload() {
  if (!(await getPending()).length) return true;
  if (!drive.hasToken() && !(await drive.trySilent())) return false;
  await preparePending();
  // Immer neu lesen: Während des Hochladens können weitere Fotos dazukommen.
  for (let item; (item = (await getPending()).find((p) => !isRaw(p))); ) {
    try {
      const data = structuredClone(item.data);
      for (const side of ['back', 'front']) {
        const m = data[side];
        if (!m) continue;
        for (const k of ['o', 't']) {
          if (!m[k]?.startsWith('local:')) continue;
          const enc = await blobs.get(m[k]);
          const id = await drive.uploadBytes(`${item.id}-${side}-${k}`, enc);
          await blobs.set(id, enc);
          if (urls.has(m[k])) urls.set(id, urls.get(m[k]));
          m[k] = id;
        }
      }
      const now = (await getPending()).find((p) => p.id === item.id);
      if (!now) { // inzwischen gelöscht
        for (const side of ['back', 'front']) for (const k of ['o', 't']) if (data[side]?.[k]) drive.deleteFile(data[side][k]).catch(() => {});
        continue;
      }
      // Angaben aus dem aktuellen Stand: Beschreibung oder Ort können sich beim Hochladen geändert haben.
      await store.put(PHOTO_COLL, { ...now.data, ...Object.fromEntries(SIDES.filter((x) => data[x]).map((x) => [x, data[x]])) }, item.id);
      await editPending((list) => list.filter((p) => p.id !== item.id));
      changed();
    } catch (e) {
      console.warn('Foto-Upload später erneut', e);
      return false;
    }
  }
  return !(await getPending()).length;
}

/** Foto löschen (Eintrag + Dateien in Drive, soweit erreichbar). */
export async function deletePhoto(p) {
  const files = ['back', 'front', 'bts'].flatMap((s) => [p[s]?.o, p[s]?.t]).filter(Boolean);
  if (p.pending) await editPending((list) => list.filter((x) => x.id !== p.id));
  else await store.remove(PHOTO_COLL, p.id);
  changed();
  for (const id of files) if (!id.startsWith('local:')) drive.deleteFile(id).catch(() => {});
}
