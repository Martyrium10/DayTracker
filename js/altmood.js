// Importierte Einträge aus einer früheren Mood-Tracker-App (CSV). Liegen getrennt von den eigenen
// Tagen im Bereich „altmood“ und sind dort dauerhaft als Import gekennzeichnet (src: 'import').
//   ID = Datum: { src, from, importedAt, entries: [{ t, mood, acts: [], scales, title, note }] }
//   ID „zuordnung“: { moods: { Name: 1–5 }, acts: { Name: Aktion } }
// Gespeichert werden die Original-Bezeichnungen; erst beim Anzeigen übersetzt die Zuordnung.
// So lässt sie sich später ändern, ohne neu zu importieren.
// Dieses Modul enthält nur Daten und Umrechnung, keine Oberfläche.

import { store, onChange } from './store.js';
import { demoState } from './demo.js';

export const ALT_COLL = 'altmood';
export const SRC = 'import'; // Kennzeichen für Auswertung und späteren Export
const FROM = 'Mood-Tracker (CSV)';
const MAP_ID = 'zuordnung';

// ---------- CSV lesen ----------
/** CSV mit Komma, Semikolon oder Tab; Anführungszeichen nach RFC 4180. Gibt Zeilen aus Feldern zurück. */
export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const head = text.slice(0, (text.indexOf('\n') + 1 || text.length + 1) - 1);
  const sep = ['\t', ';', ','].map((s) => [s, head.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      cell = '';
      quoted = true;
    } else if (c === sep) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return rows;
}

/** Notiz als reiner Text: Zeilenumbrüche behalten, HTML entfernen. */
export function plainNote(html) {
  const marked = String(html || '').replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '\n');
  const text = new DOMParser().parseFromString(marked, 'text/html').body.textContent; // führt nichts aus
  return text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function parseDate(s) {
  const t = s.trim();
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const de = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/); // z. B. nach Speichern in Excel
  const [y, m, d] = iso ? iso.slice(1).map(Number) : de ? [de[3], de[2], de[1]].map(Number) : [];
  if (!y) return null;
  const date = new Date(y, m - 1, d);
  if (date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function parseTime(s) {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?/i);
  if (!m) return '';
  let hour = Number(m[1]);
  if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${m[2]}`;
}

/** Export lesen: { days: { Datum: [Einträge] }, count, skipped }. Wirft bei einer fremden Datei. */
export function readMoodCSV(text) {
  const rows = parseCSV(text);
  const head = (rows.shift() || []).map((c) => c.trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  if (col('full_date') < 0 || col('mood') < 0) throw new Error('Das ist kein passender Export: Die Spalten „full_date“ und „mood“ fehlen.');
  const days = {};
  let count = 0, skipped = 0;
  for (const r of rows) {
    const get = (name) => (r[col(name)] || '').trim();
    const day = parseDate(get('full_date'));
    const mood = get('mood');
    if (!day || !mood) {
      skipped++;
      continue;
    }
    (days[day] ||= []).push({
      t: parseTime(get('time')), mood,
      acts: [...new Set(get('activities').split('|').map((a) => a.trim()).filter(Boolean))],
      scales: get('scales'), title: plainNote(get('note_title')), note: plainNote(get('note')),
    });
    count++;
  }
  if (!count) throw new Error('In der Datei steht kein lesbarer Eintrag.');
  for (const list of Object.values(days)) list.sort((a, b) => a.t.localeCompare(b.t));
  return { days, count, skipped };
}

/** Datei als Text; ältere Excel-Dateien sind nicht in UTF-8 gespeichert. */
export async function fileText(file) {
  const bytes = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
}

// ---------- Zuordnung ----------
// Aktionen: 'tag' nur Tagesseite · 'gef' Gefühl · 'sp' eigene Spalte · 'sp:Name' oder 'sp:Name:voll|halb' gemeinsame Spalte
//           'auf:voll|halb|leer' Aufstehen · 'bett:voll|halb|leer' ins Bett (leer = spät, nicht „keine Angabe“) · 'sq:gut|mittel|schlecht' Schlafqualität
const MOODS = {
  5: ['super', 'fantastisch', 'toll', 'großartig', 'sehr gut', 'rad', 'great'],
  4: ['gut', 'good'],
  3: ['neutral', 'ok', 'okay', 'mittel', 'geht so', 'meh'],
  2: ['schlecht', 'nicht gut', 'bad'],
  1: ['furchtbar', 'schrecklich', 'lausig', 'mies', 'sehr schlecht', 'awful'],
};
// Übliche Bezeichnungen aus Stimmungs-Apps. Unbekanntes wird eine eigene Spalte und steht
// in der Vorschau oben zum Prüfen. Groß-/Kleinschreibung zählt („Mittel“ Essen, „mittel“ Zocken).
const KNOWN = {
  Schlaf: {
    Gut: 'sq:gut', Mäßig: 'sq:mittel', Schlecht: 'sq:schlecht',
    'Guter Schlaf': 'sq:gut', 'Mittlerer Schlaf': 'sq:mittel', 'Schlechter Schlaf': 'sq:schlecht',
    'Früh im Bett': 'bett:voll', 'Normal im Bett': 'bett:halb', 'Spät im Bett': 'bett:leer',
    'Früh aufgestanden': 'auf:voll', 'Normal aufgestanden': 'auf:halb', 'Spät aufgestanden': 'auf:leer',
    'Morgens Müde': 'tag', 'Morgens wach': 'tag', 'Abends müde': 'tag', 'Abends wach': 'tag',
  },
  Gefühle: Object.fromEntries(['Glücklich', 'Entspannt', 'Dankbar', 'Aufgeregt', 'Gelangweilt', 'Angespannt', 'Wütend', 'Gestresst',
    'Traurig', 'Verzweifelt', 'Melancholie', 'Gut gelaunt', 'Neutral', 'Schlecht gelaunt', 'Ängstlich', 'Einsam', 'Stolz', 'Verliebt',
    'Zuversichtlich', 'Unsicher'].map((n) => [n, 'gef'])),
  Wohlbefinden: { Erschöpft: 'gef', Energiegeladen: 'gef', Müde: 'gef' },
  Gesundheit: { Sport: 'sp', 'Fahrrad fahren': 'sp', Spazieren: 'sp', Laufen: 'sp', 'Wasser trinken': 'sp' },
  Ernährung: {
    'Groß Kochen': 'sp:Kochen:voll', 'Klein Kochen': 'sp:Kochen:halb', Hauskost: 'tag', Mensa: 'tag', Restaurant: 'tag',
    Gesund: 'sp:Gesund essen:voll', Mittel: 'sp:Gesund essen:halb', Ungesund: 'tag',
  },
  Beschäftigungen: { Zocken: 'sp', YouTube: 'sp', Podcast: 'sp', 'Filme/Serien': 'sp', 'Social Media': 'sp', 'Musik machen': 'sp', Lesen: 'sp', Entspannen: 'sp' },
  Zocken: { wenig: 'sp:Zocken:halb', mittel: 'sp:Zocken:voll', viel: 'sp:Zocken:voll', 'war spaßig': 'tag', 'war meh': 'tag' },
  'Soziale Aktivitäten': { Freunde: 'sp', Familie: 'sp', Party: 'sp', Besuche: 'tag' },
  Haushalt: { Einkaufen: 'sp', Kochen: 'sp:Kochen:voll', Wäsche: 'sp', Aufräumen: 'sp', Putzen: 'sp' },
  Produktivität: {
    'Nix gemacht': 'tag', 'wenig geschafft': 'sp:Produktiv:halb', 'okay viel geschafft': 'sp:Produktiv:voll', 'viel geschafft': 'sp:Produktiv:voll',
    ...Object.fromEntries(['Hatte nix vor', 'Früher Start', 'Später Start', 'Konzentration', 'Prokrastinieren', 'Zufrieden', 'Unzufrieden',
      'Eigenarbeit', 'Veranstaltungen', 'War einfach', 'Musste mich aufraffen', 'Zuhause'].map((n) => [n, 'tag'])),
  },
  Uni: { Vorlesung: 'sp', Tutorium: 'sp', Seminar: 'sp', Lernen: 'sp', Zettel: 'sp', Prüfung: 'sp' },
  Orte: { 'zu Hause': 'tag', Uni: 'tag', Arbeit: 'tag', Reisen: 'tag', Natur: 'tag', Heimat: 'tag' },
  Wetter: { Sonnig: 'tag', Wolkig: 'tag', Regnerisch: 'tag', Schnee: 'tag', Hitze: 'tag', Wind: 'tag' },
};
export const UNKNOWN = 'Weitere';
const exact = new Map(), loose = new Map();
for (const [group, items] of Object.entries(KNOWN)) for (const [name, action] of Object.entries(items)) {
  exact.set(name, { group, action });
  if (!loose.has(name.toLowerCase())) loose.set(name.toLowerCase(), { group, action });
}
const known = (name) => exact.get(name) || loose.get(name.toLowerCase());
export const groupOf = (name) => known(name)?.group || UNKNOWN;
export const GROUP_ORDER = [...Object.keys(KNOWN), UNKNOWN];

const guessMood = (name) => Number(Object.keys(MOODS).find((v) => MOODS[v].includes(name.toLowerCase()))) || null;

/** Alle Bezeichnungen mit Häufigkeit: { moods: [[Name, Anzahl]], acts: [[Name, Anzahl]] }. */
export function names(days) {
  const count = (pick) => {
    const m = new Map();
    for (const list of Object.values(days)) for (const e of list) for (const n of pick(e)) m.set(n, (m.get(n) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  };
  return { moods: count((e) => [e.mood]), acts: count((e) => e.acts) };
}

/** Zuordnung mit Vorschlägen auffüllen; schon Gewähltes bleibt. Unbekannte Stimmung = null. */
export function fillMap(days, old = {}) {
  const n = names(days);
  return {
    moods: { ...Object.fromEntries(n.moods.map(([m]) => [m, guessMood(m)])), ...(old.moods || {}) },
    acts: { ...Object.fromEntries(n.acts.map(([a]) => [a, known(a)?.action || 'sp'])), ...(old.acts || {}) },
  };
}

const ACTION = /^(tag|gef|auf:(voll|halb|leer)|bett:(voll|halb|leer)|sq:(gut|mittel|schlecht)|sp(:[^:|]{1,40}(:(voll|halb))?)?)$/;
/** Woanders vorbereitete Zuordnung als Text: {"zuordnung":1,"acts":{"Stichwort":"Aktion"}}.
 *  Gibt { acts, hits } zurück; hits = wie viele Bezeichnungen aus der Datei (known) damit zugeordnet sind. */
export function readMapText(text, known) {
  let given;
  try {
    given = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)).acts;
  } catch { /* unten gemeldet */ }
  const valid = Object.entries(given || {}).filter(([, a]) => typeof a === 'string' && ACTION.test(a));
  if (!valid.length) throw new Error('Das ist keine Zuordnung. Bitte den ganzen kopierten Text einfügen.');
  const acts = Object.fromEntries(valid);
  const low = Object.fromEntries(valid.map(([n, a]) => [n.toLowerCase(), a]));
  let hits = 0;
  for (const n of known) {
    const a = acts[n] || low[n.toLowerCase()]; // genaue Schreibweise geht vor
    if (!a) continue;
    acts[n] = a;
    hits++;
  }
  return { acts, hits };
}

/** Energie 1–5 aus der Spalte „scales“ („Energie: 3“, „Energie 3/5“), sonst null. */
export function energyOf(scales) {
  const m = String(scales || '').match(/(?:energie|energy)[^\d|;,]*(\d+)(?!\d*\s*%)/i);
  const v = m ? Number(m[1]) : NaN;
  return v >= 1 && v <= 5 ? v : null;
}

/** Ganze Stufe eines Tages. Mehrere Einträge: gerundeter Durchschnitt, bei ,5 zur Seite des letzten. */
export function wholeLevel(vals) {
  const v = vals.filter((x) => x != null);
  if (!v.length) return null;
  const avg = v.reduce((a, b) => a + b, 0) / v.length;
  return avg % 1 === 0.5 ? (v[v.length - 1] > avg ? Math.ceil(avg) : Math.floor(avg)) : Math.round(avg);
}

const firstLine = (note) => note.split('\n').find((l) => l) || '';
const headKey = (line) => line.replace(/[:\s]+$/, '').toLowerCase();

/** Einen importierten Tag zum Anzeigen übersetzen. heads = wiederkehrende Überschriften in Notizen. */
function view(rec, map, heads) {
  const out = { entries: [], auf: '', bett: '', sleepQ: '', cols: {}, feelings: [], title: '', importedAt: rec.importedAt };
  const strong = {}; // Spalten, deren Stärke ausdrücklich angegeben ist
  for (const e of rec.entries) {
    out.entries.push({ ...e, level: map.moods[e.mood] ?? null, energy: energyOf(e.scales) });
    for (const a of e.acts) {
      const [kind, x, y] = (map.acts[a] || 'sp').split(':');
      if (kind === 'auf' || kind === 'bett') out[kind] = x;
      else if (kind === 'sq') out.sleepQ = x;
      else if (kind === 'gef') {
        if (!out.feelings.includes(a)) out.feelings.push(a);
      } else if (kind === 'sp') {
        const name = x || a;
        if (y) strong[name] = strong[name] === 'voll' ? 'voll' : y;
        out.cols[name] = strong[name] || 'voll';
      }
    }
    if (!out.title) {
      const lines = e.note.split('\n').filter(Boolean);
      // „Überschrift“, die in vielen Notizen gleich ist, sagt nichts über den Tag: nächste Zeile nehmen
      out.title = e.title || (lines.length > 1 && heads.has(headKey(lines[0])) ? lines[1] : lines[0]) || '';
    }
  }
  out.mood = wholeLevel(out.entries.map((e) => e.level));
  out.energy = wholeLevel(out.entries.map((e) => e.energy));
  return out;
}

// ---------- Speicher ----------
let cache = null;
onChange((coll) => {
  if (coll === ALT_COLL) cache = null;
});

function build(raw, map) {
  const firsts = {};
  for (const rec of Object.values(raw)) for (const e of rec.entries) {
    const k = headKey(firstLine(e.note));
    if (k) firsts[k] = (firsts[k] || 0) + 1;
  }
  const heads = new Set(Object.keys(firsts).filter((k) => firsts[k] > 1));
  const days = Object.fromEntries(Object.entries(raw).map(([id, rec]) => [id, view(rec, map, heads)]));
  const freq = {};
  for (const d of Object.values(days)) for (const c of Object.keys(d.cols)) freq[c] = (freq[c] || 0) + 1;
  const levels = {}; // Stufe → Name (häufigster, falls mehrere)
  for (const [name] of names(Object.fromEntries(Object.entries(raw).map(([id, r]) => [id, r.entries]))).moods) if (map.moods[name]) levels[map.moods[name]] ||= name;
  return { raw, map, days, freq, levels };
}

/** Alle importierten Tage: { raw, map, days: { Datum: Ansicht }, freq, levels }. */
export function loadAlt() {
  const demo = demoState('altmood', () => {
    const raw = demoRaw();
    return build(raw, fillMap(Object.fromEntries(Object.entries(raw).map(([id, r]) => [id, r.entries]))));
  });
  if (demo) return Promise.resolve(demo);
  return realAlt();
}
/** Wie loadAlt, aber immer die echten Daten (für die Einstellungen). */
export function realAlt() {
  if (!cache) {
    const p = store.list(ALT_COLL).then((rows) => {
      const map = rows.find((r) => r.id === MAP_ID)?.data || {};
      const raw = Object.fromEntries(rows.filter((r) => r.id !== MAP_ID).map((r) => [r.id, r.data]));
      return build(raw, { moods: map.moods || {}, acts: map.acts || {} });
    });
    p.catch(() => cache === p && (cache = null));
    cache = p;
  }
  return cache;
}

export const saveMap = (map) => store.put(ALT_COLL, map, MAP_ID);

/** Import speichern. Gleiche Tage eines früheren Imports werden ersetzt, eigene Einträge nie angefasst. */
export function saveImport(days, map) {
  const importedAt = new Date().toISOString();
  return store.putMany(ALT_COLL, [
    ...Object.entries(days).map(([id, entries]) => ({ id, data: { src: SRC, from: FROM, importedAt, entries } })),
    { id: MAP_ID, data: map },
  ]);
}

export async function removeImport() {
  for (const id of await store.ids(ALT_COLL)) await store.remove(ALT_COLL, id);
}

// ---------- Beispieldaten ----------
export const DEMO_RANGE = ['2026-01', '2026-07']; // danach Pause bis November, ab Dezember eigene Einträge
function demoRaw() {
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const notes = ['Ausflug an den See\nLange in der Sonne gesessen', 'Viel Regen, gutes Buch', 'Schöne Momente:\nEis gegessen', 'Schöne Momente\nAnruf von früher', 'Langer Tag'];
  const out = {};
  for (let d = new Date(2026, 0, 9); d <= new Date(2026, 6, 26); d.setDate(d.getDate() + 1)) {
    if (rnd() < 0.14) continue;
    const id = `2026-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const acts = [pick(['Gut', 'Mäßig', 'Mäßig', 'Schlecht']), pick(['Früh im Bett', 'Normal im Bett', 'Spät im Bett']), pick(['Früh aufgestanden', 'Normal aufgestanden', 'Spät aufgestanden'])];
    for (const [a, p] of [['Dankbar', 0.3], ['Gestresst', 0.25], ['Gut gelaunt', 0.4], ['Sport', 0.3], ['Lesen', 0.4], ['Klein Kochen', 0.4], ['Groß Kochen', 0.15], ['Freunde', 0.35],
      ['Lernen', 0.5], ['Putzen', 0.15], ['Zocken', 0.3], ['Einkaufen', 0.25], ['Vorlesung', 0.3], ['Musik machen', 0.25], ['Familie', 0.12], ['Podcast', 0.1], ['Wäsche', 0.1], ['viel geschafft', 0.3], ['Sonnig', 0.4]]) if (rnd() < p) acts.push(a);
    const entry = (t) => ({ t, mood: pick(['Super', 'Gut', 'Gut', 'Gut', 'Neutral', 'Neutral', 'Schlecht', 'Furchtbar']), acts, scales: `Energie: ${1 + Math.floor(rnd() * 5)}`, title: '', note: rnd() < 0.35 ? pick(notes) : '' });
    out[id] = { src: SRC, from: FROM, importedAt: '2027-01-01T12:00:00.000Z', entries: rnd() < 0.15 ? [entry('12:30'), { ...entry('22:45'), acts: [] }] : [entry('22:10')] };
  }
  return out;
}
