// Öffentliche Einstellungen. Die OAuth-Client-ID ist nicht geheim (sie steht in
// jeder Web-App im Quelltext); Passwörter oder Schlüssel gehören NICHT hierher.

// Client-ID aus dem Google-Cloud-Projekt „daytracker“ (leer = Abgleich aus).
export const GOOGLE_CLIENT_ID = '430278202598-4tpl8gjm70tdl785oeo43kbsei92jn76.apps.googleusercontent.com';

// Adresse des eigenen Google-Skripts (google-skript/Code.gs) für die dauerhafte Anmeldung im Browser. Darf öffentlich
// sein: Es gibt Zugänge nur an gekoppelte Geräte aus und koppelt nur das eigene Google-Konto.
// Leer = Koppeln aus, die Anmeldung gilt im Browser eine Stunde und braucht dann einen Klick.
export const GOOGLE_SCRIPT_URL = '';

// Steht in der Kopfzeile, Format x.xx. Jeder Pull Request zählt eins weiter (1.27, 1.28 …): hier 1.27,
// in package.json und package-lock.json 1.27.0 (npm version 1.27.0 --no-git-tag-version). Android liest package.json.
export const APP_VERSION = '1.35';

// Gewohnheiten im Tracker (Reihenfolge = Spalten). Die ID ist der Speicher-Schlüssel:
// Namen dürfen sich ändern, die ID einer bestehenden Gewohnheit nicht.
// Hinzufügen: neue Zeile mit neuer ID (klein, ohne Leerzeichen) an die gewünschte Stelle.
// Löschen: Zeile entfernen; alte Einträge bleiben gespeichert, werden aber nicht mehr gezählt.
export const HABITS = [
  { id: 'aufstehen', label: 'Aufstehen' },
  { id: 'rausgehen', label: 'Rausgehen' },
  { id: 'sport', label: 'Sport' },
  { id: 'essen', label: 'Essen & Trinken' },
  { id: 'fokus', label: 'Produktiv', hint: 'Etwas geschafft: Arbeit, Lernen, Uni' },
  { id: 'kreativ', label: 'Kreativität' },
  { id: 'posaune', label: 'Posaune' },
  { id: 'freunde', label: 'Soziales' },
  { id: 'offline', label: 'Offline', hint: 'Kein Doomscrolling, wenig Bildschirmzeit' },
  { id: 'schlafen', label: 'Schlafenszeit' },
];

// Bis Dezember 2026 galten andere Kategorien. Ältere Monate zeigen und zählen weiter diese.
const HABITS_SINCE = '2027-01';
const HABITS_2026 = [
  { id: 'aufstehen', label: 'Aufstehen' },
  { id: 'rausgehen', label: 'Rausgehen' },
  { id: 'sport', label: 'Sport' },
  { id: 'kochen', label: 'Kochen' },
  { id: 'lesen', label: 'Lesen' },
  { id: 'kreativ', label: 'Kreativ' },
  { id: 'posaune', label: 'Posaune' },
  { id: 'freunde', label: 'Freunde' },
  { id: 'gesundheit', label: 'Gesundheit' },
  { id: 'schlafen', label: 'Schlafen gehen' },
];

/** Gewohnheiten, die an einem Tag (JJJJ-MM-TT) oder in einem Monat (JJJJ-MM) gelten. */
export const habitsFor = (day) => ordered(day.slice(0, 7) < HABITS_SINCE ? HABITS_2026 : HABITS);

// Eigene Reihenfolge (js/reihenfolge.js): IDs; leer = Reihenfolge von oben.
let order = [];
export const setHabitOrder = (ids) => (order = ids);
function ordered(list) {
  if (!order.length) return list;
  const out = list.filter((x) => order.includes(x.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  // Später dazugekommene: hinter die Gewohnheit, nach der sie oben stehen
  list.forEach((x, i) => {
    if (!order.includes(x.id)) out.splice(i ? out.indexOf(list[i - 1]) + 1 : 0, 0, x);
  });
  return out;
}

/** Alle Gewohnheiten zum Sortieren. Bis zum Wechsel stehen alte und neue zusammen, mit Hinweis (note). */
export function allHabits(day) {
  if (day.slice(0, 7) >= HABITS_SINCE) return ordered(HABITS);
  const both = HABITS.map((x) => (HABITS_2026.some((y) => y.id === x.id) ? x : { ...x, note: 'ab Januar' }));
  HABITS_2026.forEach((x, i) => {
    if (!HABITS.some((y) => y.id === x.id)) both.splice(both.findIndex((y) => y.id === HABITS_2026[i - 1]?.id) + 1, 0, { ...x, note: 'nur bis Dezember' });
  });
  return ordered(both);
}

// Überschriften im Monatstracker: Umschalter oben, der zweite Name auch als Spalte für alle kleinen zusammen.
export const MONTH_NAMES = { gross: 'Gewohnheiten', klein: 'Routinen' };

// Höchstpunktzahl pro Tag (voll = 1, halb = 0,5). Man muss nicht alles machen:
// Mehr Punkte als das Maximum werden nicht gezählt. Feste Zahl (nicht an die Anzahl gekoppelt).
export const MAX_POINTS = 7;

// Startlisten der To-dos. In der App lassen sich Listen anlegen, umbenennen, sortieren
// und löschen; diese Einträge gelten nur, bis man sie dort ändert.
export const TODO_LISTS = [
  { id: 'privat', name: 'Privat' },
  { id: 'haushalt', name: 'Haushalt' },
  { id: 'einkauf', name: 'Einkauf' },
];
