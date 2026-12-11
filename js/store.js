// Datenspeicher für alle Bereiche. Jeder Eintrag: { id, updatedAt, deleted, data }.
// Lokal liegen die Inhalte verschlüsselt in IndexedDB; Bereich, ID und Zeitstempel
// bleiben lesbar, damit der Abgleich ohne Entschlüsseln vergleichen kann.

import { meta, records } from './db.js';
import { encryptJSON, decryptJSON, randomId } from './crypto.js';

let key = null; // nicht auslesbarer CryptoKey des Geräts
const listeners = new Set();

export const keyring = {
  async load() {
    key = (await meta.get('deviceKey')) || null;
    return key;
  },
  async set(k) {
    key = k;
    await meta.set('deviceKey', k);
  },
  async forget() {
    key = null;
    await meta.del('deviceKey');
  },
  get key() {
    return key;
  },
};

/** Wird nach jeder lokalen Änderung aufgerufen (für den Abgleich). */
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const rowKey = (coll, id) => `${coll}:${id}`;

async function toRow(coll, rec) {
  const box = rec.deleted ? null : await encryptJSON(key, rec.data);
  return { key: rowKey(coll, rec.id), coll, id: rec.id, updatedAt: rec.updatedAt, deleted: !!rec.deleted, box };
}

async function fromRow(row) {
  return {
    id: row.id,
    updatedAt: row.updatedAt,
    deleted: row.deleted,
    data: row.deleted ? null : await decryptJSON(key, row.box),
  };
}

function changed(coll, source) {
  listeners.forEach((fn) => fn(coll, source));
}

export const store = {
  /** Eintrag anlegen oder ersetzen. Gibt die ID zurück. */
  async put(coll, data, id = randomId()) {
    await records.put(await toRow(coll, { id, updatedAt: Date.now(), deleted: false, data }));
    changed(coll, 'local');
    return id;
  },

  /** Mehrere Einträge auf einmal anlegen: [{ id, data }] (z. B. Import). */
  async putMany(coll, items) {
    if (!items.length) return;
    const now = Date.now();
    await records.putMany(await Promise.all(items.map((it) => toRow(coll, { id: it.id, updatedAt: now, deleted: false, data: it.data }))));
    changed(coll, 'local');
  },

  /** Nur die IDs (ohne Entschlüsseln). */
  async ids(coll) {
    return (await records.byColl(coll)).filter((r) => !r.deleted).map((r) => r.id);
  },

  async get(coll, id) {
    const row = await records.get(rowKey(coll, id));
    return row && !row.deleted ? (await fromRow(row)).data : null;
  },

  /** Alle nicht gelöschten Einträge eines Bereichs: [{ id, updatedAt, data }]. */
  async list(coll) {
    const rows = await records.byColl(coll);
    const out = await Promise.all(rows.filter((r) => !r.deleted).map(fromRow));
    return out.sort((a, b) => a.updatedAt - b.updatedAt);
  },

  /** Löschen = Markierung, damit der Abgleich es an andere Geräte weitergibt. */
  async remove(coll, id) {
    await records.put(await toRow(coll, { id, updatedAt: Date.now(), deleted: true }));
    changed(coll, 'local');
  },

  // --- für den Abgleich ---
  async collections() {
    const rows = await records.all();
    return [...new Set(rows.map((r) => r.coll))];
  },
  /** Alle Einträge inkl. gelöschter, entschlüsselt. */
  async dump(coll) {
    return Promise.all((await records.byColl(coll)).map(fromRow));
  },
  /** Einträge aus dem Abgleich übernehmen (ohne neuen Zeitstempel). */
  async apply(coll, recs) {
    if (!recs.length) return;
    const rows = await Promise.all(recs.map((r) => toRow(coll, r)));
    await records.putMany(rows);
    changed(coll, 'sync');
  },
};
