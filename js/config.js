// Öffentliche Einstellungen. Die OAuth-Client-ID ist nicht geheim (sie steht in
// jeder Web-App im Quelltext); Passwörter oder Schlüssel gehören NICHT hierher.

// Client-ID aus dem Google-Cloud-Projekt „daytracker“ (leer = Abgleich aus).
export const GOOGLE_CLIENT_ID = '430278202598-4tpl8gjm70tdl785oeo43kbsei92jn76.apps.googleusercontent.com';

export const APP_VERSION = '0.13.0';

// Gewohnheiten im Tracker (Reihenfolge = Spalten). Die ID ist der Speicher-Schlüssel:
// Namen dürfen sich ändern, die ID einer bestehenden Gewohnheit nicht.
// Hinzufügen: neue Zeile mit neuer ID (klein, ohne Leerzeichen) an die gewünschte Stelle.
// Löschen: Zeile entfernen; alte Einträge bleiben gespeichert, werden aber nicht mehr gezählt.
export const HABITS = [
  { id: 'aufstehen', label: 'Aufstehen' },
  { id: 'rausgehen', label: 'Rausgehen' },
  { id: 'sport', label: 'Sport' },
  { id: 'essen', label: 'Gut essen' },
  { id: 'kopfarbeit', label: 'Kopfarbeit', hint: 'Arbeit, Lernen, Uni' },
  { id: 'lesen', label: 'Lesen' },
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
export const habitsFor = (day) => (day.slice(0, 7) < HABITS_SINCE ? HABITS_2026 : HABITS);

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
