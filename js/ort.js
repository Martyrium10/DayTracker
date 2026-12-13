// Ungefährer Ort eines Tagesfotos: Stadtteil, Stadt, Land.
// Position über die Standortfunktion des Browsers bzw. der App-WebView (Android fragt einmal:
// „genau“ oder „ungefähr“). Die Namen kommen von OpenStreetMap (Nominatim); dorthin geht nur die
// auf etwa 100 m gerundete Position. Gespeichert werden nur die Namen, keine Koordinaten.

export const PLACE_KEY = 'dt_photoPlace'; // '0' = aus, sonst an (pro Gerät)
export const placeOn = () => localStorage.getItem(PLACE_KEY) !== '0';
export const setPlaceOn = (on) => localStorage.setItem(PLACE_KEY, on ? '1' : '0');

const round = (x) => Math.round(x * 1000) / 1000; // 3 Nachkommastellen ≈ 100 m

/** Aktuelle Position, gerundet: { lat, lon } oder null (keine Erlaubnis, kein Signal, aus). */
export function currentPosition({ timeout = 20000 } = {}) {
  if (!placeOn() || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: round(p.coords.latitude), lon: round(p.coords.longitude) }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout, maximumAge: 5 * 60 * 1000 },
    );
  });
}

// Nominatim erlaubt höchstens eine Anfrage pro Sekunde.
let last = Promise.resolve();
const cache = new Map();

/** { district, city, country } (fehlende Teile weggelassen) oder null. Wirft bei Netzfehler. */
export function placeName(pos) {
  const key = `${round(pos.lat)},${round(pos.lon)}`;
  if (cache.has(key)) return cache.get(key);
  const job = last.then(async () => {
    const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&accept-language=de'
      + `&lat=${round(pos.lat)}&lon=${round(pos.lon)}`;
    const res = await fetch(url, { referrerPolicy: 'origin' });
    if (!res.ok) throw new Error('Ortssuche: ' + res.status);
    return parsePlace(await res.json());
  });
  last = job.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1100)));
  cache.set(key, job);
  job.catch(() => cache.delete(key));
  return job;
}

/** Antwort von Nominatim → { district, city, country }. */
export function parsePlace(j) {
  const a = j?.address || {};
  const city = a.city || a.town || a.village || a.municipality || a.hamlet || a.county || '';
  let district = a.suburb || a.city_district || a.borough || a.quarter || a.neighbourhood || '';
  if (!a.city && !a.town && a.village && !district) district = ''; // Dorf: kein Stadtteil
  if (district === city) district = '';
  const out = {};
  if (district) out.district = district;
  if (city) out.city = city;
  if (a.country) out.country = a.country;
  return Object.keys(out).length ? out : null;
}

/** „Altstadt, Köln, Deutschland“ */
export const placeText = (pl) => (pl ? [pl.district, pl.city, pl.country].filter(Boolean).join(', ') : '');
