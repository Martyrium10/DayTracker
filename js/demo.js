// DayTracker – Beispieldaten für die ganze App (Schalter in den Einstellungen).
// Die Beispieldaten liegen nur im Speicher der Seite: nichts wird gespeichert oder abgeglichen,
// die echten Daten bleiben unberührt. Änderungen daran sind nach dem Neuladen wieder weg.

const KEY = 'dt_demo'; // „1“ = Beispieldaten an (pro Gerät)
const cache = new Map();

export const demoOn = () => localStorage.getItem(KEY) === '1';

export function setDemoOn(on) {
  if (on) localStorage.setItem(KEY, '1');
  else localStorage.removeItem(KEY);
  cache.clear(); // beim nächsten Einschalten frische Beispieldaten
}

/** Beispieldaten eines Bereichs (einmal erzeugt, dann geteilt), oder null, wenn aus. */
export function demoState(key, make) {
  if (!demoOn()) return null;
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}
