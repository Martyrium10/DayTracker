// Import des BeReal-Exports (Ordner mit memories.json / posts.json und Photos/…).
// Jede Aufnahme wird ein Eintrag im Bereich „foto“; Original und Vorschau gehen
// verschlüsselt nach Drive. Schon importierte Aufnahmen werden übersprungen, daher
// lässt sich ein abgebrochener Import einfach neu starten.

import { store } from './store.js';
import { PHOTO_COLL, storeFile, makeThumb } from './photos.js';
import { AuthError } from './drive.js';

const base = (path) => (path || '').split('/').pop();
const stem = (name) => name.replace(/\.[^.]+$/, '');
const pad = (n) => String(n).padStart(2, '0');
const localDay = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const media = (m) => (m?.path ? { name: base(m.path), mime: m.mimeType || '', w: m.width || 0, h: m.height || 0 } : null);

/** Liest den Export aus der Dateiliste des gewählten Ordners. Gibt { items, files } zurück. */
export async function readExport(fileList) {
  const files = new Map();
  let memories = null;
  let posts = null;
  for (const f of fileList) {
    if (f.name === 'memories.json') memories = f;
    else if (f.name === 'posts.json') posts = f;
    else files.set(f.name, f);
  }
  if (!memories && !posts) throw new Error('Im Ordner fehlt memories.json bzw. posts.json. Bitte den entpackten BeReal-Ordner wählen.');
  const raw = JSON.parse(await (memories || posts).text());
  if (!Array.isArray(raw)) throw new Error('Unbekanntes Format der BeReal-Datei.');
  const items = raw.map((m) => (memories ? fromMemory(m) : fromPost(m))).filter((x) => x && (x.back || x.front));
  return { items, files };
}

function common(m, takenAt) {
  const it = { takenAt };
  if (m.caption?.trim()) it.caption = m.caption.trim();
  if (m.location && Number.isFinite(m.location.latitude)) it.loc = { lat: m.location.latitude, lon: m.location.longitude };
  if (m.btsMedia?.path) it.bts = media(m.btsMedia);
  return it;
}

function fromMemory(m) {
  const back = media(m.backImage);
  const front = media(m.frontImage);
  const takenAt = m.takenTime || m.berealMoment || m.date;
  if (!takenAt || !(back || front)) return null;
  return {
    ...common(m, takenAt),
    id: 'br-' + stem((back || front).name),
    day: (m.date || '').slice(0, 10) || localDay(takenAt), // BeReal-Tag (zählt auch bei spätem Posten)
    moment: m.berealMoment || null,
    late: !!m.isLate,
    music: m.music?.track ? { track: m.music.track, artist: m.music.artist || '' } : null,
    back,
    front,
  };
}

function fromPost(p) {
  const back = media(p.primary);
  const front = media(p.secondary);
  if (!p.takenAt || !(back || front)) return null;
  return { ...common(p, p.takenAt), id: 'br-' + stem((back || front).name), day: localDay(p.takenAt), back, front };
}

/**
 * Importiert alle noch fehlenden Aufnahmen. onProgress({ done, total, skipped, missing, failed }).
 * signal.stop = true hält nach den laufenden Aufnahmen an. Wirft bei abgelaufener Anmeldung.
 */
export async function runImport({ items, files }, { onProgress = () => {}, signal = {}, parallel = 3 } = {}) {
  const have = new Set(await store.ids(PHOTO_COLL));
  const todo = items.filter((it) => !have.has(it.id));
  const st = { total: items.length, done: items.length - todo.length, already: items.length - todo.length, missing: 0, failed: 0 };
  onProgress({ ...st });
  let batch = [];
  const flush = async () => {
    const b = batch;
    batch = [];
    await store.putMany(PHOTO_COLL, b);
  };
  let fatal = null;
  let next = 0;

  async function one(it) {
    const rec = { day: it.day, takenAt: it.takenAt, src: 'bereal' };
    for (const k of ['moment', 'late', 'caption', 'loc', 'music']) if (it[k] != null && it[k] !== false) rec[k] = it[k];
    let any = false;
    for (const side of ['back', 'front']) {
      const m = it[side];
      const f = m && files.get(m.name);
      if (!f) continue;
      const mime = m.mime || f.type || 'image/webp';
      const o = await storeFile(`${it.id}-${side}-o`, new Uint8Array(await f.arrayBuffer()));
      const tb = await makeThumb(f);
      const t = tb ? await storeFile(`${it.id}-${side}-t`, tb, { keepLocal: true }) : null;
      rec[side] = { o, t, mime, w: m.w, h: m.h };
      any = true;
    }
    if (!any) {
      st.missing++;
      return;
    }
    const bf = it.bts && files.get(it.bts.name);
    if (bf) rec.bts = { o: await storeFile(`${it.id}-bts-o`, new Uint8Array(await bf.arrayBuffer())), mime: it.bts.mime || 'video/mp4' };
    batch.push({ id: it.id, data: rec });
    if (batch.length >= 20) await flush();
  }

  async function worker() {
    while (!fatal && !signal.stop && next < todo.length) {
      const it = todo[next++];
      try {
        await one(it);
      } catch (e) {
        if (e instanceof AuthError) {
          fatal = e;
          return;
        }
        st.failed++;
        console.warn('BeReal-Import', it.id, e);
      }
      st.done++;
      onProgress({ ...st });
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));
  await flush();
  if (fatal) throw fatal;
  return st;
}
