// DayTracker – Beispieldaten für die ganze App (Schalter in den Einstellungen).
// Die Beispieldaten liegen nur im Speicher der Seite: nichts wird gespeichert oder abgeglichen,
// die echten Daten bleiben unberührt. Änderungen daran sind nach dem Neuladen wieder weg.

const KEY = 'dt_demo'; // „1“ = Beispieldaten an (pro Gerät)
const NIGHT_KEY = 'dt_demoNight'; // „1“ = Beispiel „nach 0 Uhr“: die App tut so, als wäre es 0:30 Uhr in der kommenden Nacht
const cache = new Map();

export const demoOn = () => localStorage.getItem(KEY) === '1';

export function setDemoOn(on) {
  if (on) localStorage.setItem(KEY, '1');
  else localStorage.removeItem(KEY);
  localStorage.removeItem(NIGHT_KEY);
  cache.clear(); // beim nächsten Einschalten frische Beispieldaten
}

/** Uhrzeit im Beispiel „nach 0 Uhr“, sonst null. Der Tag der App bleibt dabei derselbe (0:30 Uhr zählt noch dazu). */
export const demoNight = () => (demoOn() && localStorage.getItem(NIGHT_KEY) === '1' ? '00:30' : null);
export function setDemoNight(on) {
  if (!on) return localStorage.removeItem(NIGHT_KEY);
  if (!demoOn()) setDemoOn(true);
  localStorage.setItem(NIGHT_KEY, '1');
}

/** Beispieldaten eines Bereichs (einmal erzeugt, dann geteilt), oder null, wenn aus. */
export function demoState(key, make) {
  if (!demoOn()) return null;
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}
