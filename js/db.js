// IndexedDB-Zugriff. Eigener Datenbankname, damit nichts mit Fokus-Tube
// (gleiche Herkunft martyrium10.github.io) kollidiert.

const DB_NAME = 'daytracker';
const DB_VERSION = 2; // 2: Foto-Zwischenspeicher „blobs“
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('records')) {
        const s = db.createObjectStore('records', { keyPath: 'key' });
        s.createIndex('coll', 'coll');
      }
      // Fotos: verschlüsselte Dateien wie in Drive, Schlüssel = Drive-Datei-ID
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let result;
        Promise.resolve(fn(s)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      })
  );
}

const wrap = (req) => new Promise((res, rej) => ((req.onsuccess = () => res(req.result)), (req.onerror = () => rej(req.error))));

export const meta = {
  get: (k) => tx('meta', 'readonly', (s) => wrap(s.get(k))),
  set: (k, v) => tx('meta', 'readwrite', (s) => s.put(v, k)),
  del: (k) => tx('meta', 'readwrite', (s) => s.delete(k)),
  /** Lesen und Schreiben in einem Zug (nichts kann dazwischenkommen). fn(alt) → neu. */
  update: (k, fn) => tx('meta', 'readwrite', (s) => wrap(s.get(k)).then((v) => void s.put(fn(v), k))),
};

export const records = {
  get: (key) => tx('records', 'readonly', (s) => wrap(s.get(key))),
  put: (row) => tx('records', 'readwrite', (s) => s.put(row)),
  putMany: (rows) => tx('records', 'readwrite', (s) => rows.forEach((r) => s.put(r))),
  byColl: (coll) => tx('records', 'readonly', (s) => wrap(s.index('coll').getAll(coll))),
  all: () => tx('records', 'readonly', (s) => wrap(s.getAll())),
};

export const blobs = {
  get: (k) => tx('blobs', 'readonly', (s) => wrap(s.get(k))),
  set: (k, v) => tx('blobs', 'readwrite', (s) => s.put(v, k)),
  del: (k) => tx('blobs', 'readwrite', (s) => s.delete(k)),
};

/** Alles löschen (nur für „Gerät zurücksetzen“). */
export async function wipe() {
  await tx('meta', 'readwrite', (s) => s.clear());
  await tx('records', 'readwrite', (s) => s.clear());
  await tx('blobs', 'readwrite', (s) => s.clear());
}
