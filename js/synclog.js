// Protokoll der Abgleiche und Anmeldungen (Einstellungen → Sync). Nur auf diesem Gerät, ohne Inhalte.
// Eintrag: { t, since, n, why (Auslöser), what (Daten, Kalender, Anmeldung), ok, text }. Gleiche Einträge direkt
// hintereinander werden zusammengefasst (n-mal seit since), sonst wäre die Liste nach wenigen Stunden voll.

const KEY = 'dt_syncLog';
const MAX = 100;
export const LOG_EVENT = 'dt-synclog';

/** Ältester Eintrag zuerst. */
export function entries() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** extra geht nur an die Zuhörer von LOG_EVENT (detail), wird nicht gespeichert. */
export function log(what, why, ok, text, extra = {}) {
  const list = entries();
  const t = Date.now();
  // Daten und Kalender wechseln sich ab, deshalb auch die vorletzten Einträge ansehen.
  const i = list.findLastIndex((e, k) => k >= list.length - 3 && e.what === what);
  const last = list[i];
  const same = last && last.why === why && last.ok === ok && last.text === text;
  if (same) list.splice(i, 1);
  list.push({ t, since: same ? last.since : t, n: same ? last.n + 1 : 1, why, what, ok, text });
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    /* Speicher voll: Abgleich geht vor */
  }
  window.dispatchEvent(new CustomEvent(LOG_EVENT, { detail: { what, why, ok, text, ...extra } }));
}

export function clearLog() {
  localStorage.removeItem(KEY);
  window.dispatchEvent(new CustomEvent(LOG_EVENT));
}
