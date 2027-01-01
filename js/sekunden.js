// „Sekunde des Tages“: Daten. Bereich „sekunde“, ID = Tag (eine Sekunde pro Tag):
//   { day, takenAt: ISO, src: 'kamera'|'galerie', s, o, t, at, sig }
// s = fertige Sekunde, o = Ausschnitt mit Spielraum (bis 3 s, zum späteren Nachstellen), t = Vorschaubild
// (Drive-Datei-IDs, verschlüsselt im Ordner dt-fotos wie die Fotos), at = Stelle der Sekunde in o,
// sig = Videoeinstellungen (js/film.js).
// Neues liegt erst in der Warteschlange „secondPending“ auf dem Gerät: roh (raw + start), dann fertig
// geschnitten, dann hochgeladen. Wird die App vorher beendet, geht es beim nächsten Start weiter.

import { store, onChange } from './store.js';
import { blobs, meta } from './db.js';
import { randomId } from './crypto.js';
import * as drive from './drive.js';
import * as sync from './sync.js';
import { fileBytes, keepLocal, single } from './photos.js';
import { makeSecond } from './film.js';

const COLL = 'sekunde';
const PENDING_KEY = 'secondPending';
const FILES = ['s', 't', 'o'];
const RAW_MAX = 80e6; // größere Videos werden gleich geschnitten statt erst abgelegt
export const SECOND_EVENT = 'dt-seconds';

const getPending = async () => (await meta.get(PENDING_KEY)) || [];
const editPending = (fn) => meta.update(PENDING_KEY, (list) => fn(list || []));
const isLocal = (id) => id?.startsWith('local:');
const dropLocal = async (d) => {
  for (const id of [d?.raw?.o, ...FILES.map((k) => d?.[k])]) if (isLocal(id)) await blobs.del(id);
};
/** Hochladen ohne Klick erlaubt? (Schalter „Automatisch abgleichen“ in den Einstellungen) */
const autoUpload = () => localStorage.getItem('dt_autoSync') !== 'aus';

let cache = null;
const changed = () => {
  cache = null;
  window.dispatchEvent(new Event(SECOND_EVENT));
};
onChange((coll) => coll === COLL && changed());

/** Fehler beim Schneiden im Hintergrund: Tag → Meldung (nur bis zum Neuladen). */
export const failed = new Map();

/** Alle Sekunden nach Tag sortiert; noch nicht hochgeladene mit pending: true. */
export function allSeconds() {
  if (!cache) {
    const c = Promise.all([store.list(COLL), getPending()]).then(([rows, pend]) => {
      const byDay = new Map(rows.map((r) => [r.id, { ...r.data, day: r.id }]));
      for (const p of pend) byDay.set(p.data.day, { ...p.data, pending: true });
      return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
    });
    cache = c;
    c.catch(() => cache === c && (cache = null));
  }
  return cache;
}
export const secondOf = async (day) => (await allSeconds()).find((s) => s.day === day) || null;

/** Neuen Stand eines Tages in die Warteschlange legen; was dort schon für den Tag lag, entfällt. */
async function queue(data) {
  let old = null;
  await editPending((list) => {
    old = list.find((p) => p.data.day === data.day);
    return [...list.filter((p) => p !== old), { id: randomId(), data }];
  });
  failed.delete(data.day);
  const keep = new Set(FILES.map((k) => data[k]));
  if (old) {
    await dropLocal(Object.fromEntries(Object.entries(old.data).filter(([, v]) => !keep.has(v))));
    // Schon hochgeladene Teile, die sonst niemand mehr kennt; die des gespeicherten Eintrags räumt uploadSeconds auf.
    const saved = await store.get(COLL, data.day);
    removeFiles(FILES.map((k) => old.data[k]).filter((id) => !keep.has(id) && !FILES.some((k) => saved?.[k] === id)));
  }
  changed();
}

/** Ergebnis von makeSecond auf dem Gerät ablegen. */
async function keepMade(made) {
  const out = { s: await keepLocal(made.second), sig: made.sig, t: made.thumb ? await keepLocal(made.thumb) : null };
  if (made.spare) Object.assign(out, { o: await keepLocal(made.spare), at: made.at });
  return out;
}

const goOn = () => prepareSeconds().then(() => autoUpload() && uploadSeconds()).catch((e) => console.warn('Sekunde wird später fertig gespeichert', e));

/** Sekunde ab start aus einem Video speichern. Fertig, sobald die Aufnahme sicher auf dem Gerät liegt. */
export async function saveSecond({ day, blob, start, src, onProgress }) {
  const data = { day, takenAt: new Date().toISOString(), src };
  if (blob.size <= RAW_MAX) {
    Object.assign(data, { raw: { o: await keepLocal(new Uint8Array(await blob.arrayBuffer())), mime: blob.type || 'video/mp4' }, start });
  } else Object.assign(data, await keepMade(await makeSecond(blob, start, { onProgress })));
  await queue(data);
  goOn();
}

/** Andere Stelle aus dem aufgehobenen Ausschnitt wählen. */
export async function moveSecond(entry, blob, start, onProgress) {
  const made = await makeSecond(blob, start, { spare: false, onProgress });
  const { pending: _p, ...data } = entry;
  await queue({ ...data, ...(await keepMade(made)), at: start });
  goOn();
}

/** Abgelegte Rohvideos schneiden (auch nach einem Neustart der App). */
export const prepareSeconds = single(async () => {
  const skip = new Set();
  for (let item; (item = (await getPending()).find((p) => p.data.raw && !skip.has(p.id))); ) {
    const { raw, start, ...rest } = item.data;
    try {
      const made = await keepMade(await makeSecond(new Blob([await fileBytes(raw.o)], { type: raw.mime }), start));
      let used = false;
      await editPending((list) => list.map((p) => (p.id === item.id ? ((used = true), { ...p, data: { ...rest, ...made } }) : p)));
      await dropLocal(used ? { raw } : made);
      if (used) changed();
    } catch (e) {
      console.warn('Sekunde konnte nicht geschnitten werden', e);
      skip.add(item.id);
      failed.set(rest.day, e.message || String(e));
      changed();
    }
  }
});

const removeFiles = (ids) => ids.filter((id) => id && !isLocal(id)).forEach((id) => drive.deleteFile(id).catch(() => {}));

/** Fertige Sekunden nach Drive bringen. */
export const uploadSeconds = single(async () => {
  if (!(await getPending()).length) return;
  if (!drive.hasToken() && !(await drive.trySilent())) return;
  for (let item; (item = (await getPending()).find((p) => !p.data.raw)); ) {
    const data = { ...item.data };
    try {
      for (const k of FILES) {
        const local = data[k];
        if (!isLocal(local)) continue;
        const enc = await blobs.get(local);
        const id = await drive.uploadBytes(`sek-${data.day}-${k}-${item.id}`, enc);
        if (k !== 'o') await blobs.set(id, enc); // den Ausschnitt braucht man selten: nur in Drive
        data[k] = id;
        let current = false;
        await editPending((list) => list.map((p) => (p.id === item.id ? ((current = true), { ...p, data: { ...p.data, [k]: id } }) : p)));
        if (!current) { // inzwischen ersetzt oder gelöscht
          removeFiles([id]);
          break;
        }
        await blobs.del(local);
        changed();
      }
      if (!(await getPending()).some((p) => p.id === item.id)) continue;
      const before = await store.get(COLL, data.day);
      const { day, ...rest } = data;
      await store.put(COLL, rest, day);
      await editPending((list) => list.filter((p) => p.id !== item.id));
      changed();
      const keep = new Set(FILES.map((k) => data[k]));
      if (before) removeFiles(FILES.map((k) => before[k]).filter((id) => !keep.has(id)));
    } catch (e) {
      console.warn('Sekunde wird später hochgeladen', e);
      return;
    }
  }
});

/** Sekunde eines Tages löschen (Eintrag und Dateien). */
export async function deleteSecond(day) {
  const pend = (await getPending()).filter((p) => p.data.day === day).map((p) => p.data);
  const saved = await store.get(COLL, day);
  await editPending((list) => list.filter((p) => p.data.day !== day));
  if (saved) await store.remove(COLL, day);
  failed.delete(day);
  changed();
  for (const d of pend) await dropLocal(d);
  removeFiles([...new Set([saved, ...pend].flatMap((d) => FILES.map((k) => d?.[k])))]);
}

/** Datei („s“ = Sekunde, „o“ = Ausschnitt) als Blob. Liest den Eintrag frisch: Beim Hochladen ändert sich die ID. */
export async function secondBlob(day, kind) {
  for (let i = 0; ; i++) {
    const id = (await secondOf(day))?.[kind];
    if (!id) throw new Error('Diese Sekunde ist noch nicht fertig gespeichert.');
    try {
      return new Blob([await fileBytes(id)], { type: 'video/mp4' });
    } catch (e) {
      if (i || !isLocal(id)) throw e;
    }
  }
}

sync.onSyncState((st) => st.status === 'ok' && uploadSeconds());
