// To-dos: Listen, Horizont Aktiv/Irgendwann, Priorität, „Vorgenommen für“ (Feld `due`) mit
// Erinnerung und Wiederholung, Deadline, Teilschritte, Notiz, Sortieren (von Hand / Datum / Priorität).
// „Geplant für“ (Feld `planned`) setzt nur die Abendroutine bzw. die Auswahl auf Heute.
// Bereiche: „todo“ (ein verschlüsselter Eintrag pro Aufgabe), „todoliste“ (Listen),
// „todometa“ (ID „review“: letzte Durchsicht der Irgendwann-Liste).
// Startlisten stehen in js/config.js und werden erst gespeichert, wenn man sie ändert.

import { h } from './ui.js';
import { store, onChange } from './store.js';
import * as sync from './sync.js';
import { TODO_LISTS } from './config.js';
import { seeded } from './pen.js';
import { demoState, demoNight } from './demo.js';
import { sortOn, apartLists, isApart, isApartList, showsElsewhere, withApart, firstList, loadListConf } from './listen.js';

export const COLL = 'todo';
export const LIST_COLL = 'todoliste';
export const META_COLL = 'todometa';
const SORT_KEY = 'dt_todoSort';
const STEPS_DONE_KEY = 'dt_stepsDoneOpen'; // '1' = abgehakte Teilschritte im Bearbeiten ausgeklappt
const DRAFT_OPEN_KEY = 'dt_newTaskOpen'; // '1' = Angaben unter „Neue Aufgabe“ ausgeklappt
const STEP_FADE_MS = 1000; // abgehakter Teilschritt verblasst so lange, dann ausgeblendet
const DAY = 864e5;
export const STALE_DAYS = 30; // aktive Aufgabe so lange unberührt → Frage „nach Irgendwann?“
export const REVIEW_DAYS = 30; // Durchsicht der Irgendwann-Liste
const TABS = [['aktiv', 'Aktiv'], ['irgendwann', 'Irgendwann'], ['erledigt', 'Erledigt']];
// Einkauf und eigene Listen laufen nicht bei den anderen mit, sondern haben je einen eigenen Knopf (js/listen.js).
const SHOP_LIST = 'einkauf';
const SHOP_KEEP_DAYS = 14; // so lange steht Abgehaktes dort unter „Zuletzt gekauft“ bzw. „Zuletzt erledigt“
// Priorität 1–5 (5 = am wichtigsten, 3 = Standard ohne Zeichen). Feld prio ist eine Zahl;
// alte Werte (hoch/normal/niedrig) werden beim Lesen umgerechnet.
export const PRIO_DEFAULT = 3;
export const PRIO_LEVELS = [
  [1, 'Sehr niedrig'],
  [2, 'Niedrig'],
  [3, 'Normal'],
  [4, 'Erhöht'],
  [5, 'Hoch'],
];
const OLD_PRIO = { hoch: 5, normal: 3, niedrig: 2 };
/** Stufe 1–5 einer Aufgabe (auch für alte Werte). */
export function prioLevel(t) {
  const p = t?.prio;
  if (typeof p === 'string' && p in OLD_PRIO) return OLD_PRIO[p];
  const n = Math.round(Number(p));
  return n >= 1 && n <= 5 ? n : PRIO_DEFAULT;
}
/** Priorität eine Stufe hoch (höchstens 5). Speichert nicht selbst. */
export function prioUp(t) {
  t.prio = Math.min(5, prioLevel(t) + 1);
  return t.prio;
}
// Darstellung der Stufe (Einstellung pro Gerät): Balken wie beim Handy-Empfang, Pfeile,
// Punkte oder nur ein farbiger Abhakkreis.
export const PRIO_STYLE_KEY = 'dt_prioStyle';
export const PRIO_STYLES = [['balken', 'Balken'], ['pfeile', 'Pfeile'], ['punkte', 'Punkte'], ['kreis', 'Farbiger Kreis']];
export const prioStyle = () => {
  const v = localStorage.getItem(PRIO_STYLE_KEY);
  return PRIO_STYLES.some(([id]) => id === v) ? v : 'balken';
};
const ARROWS = ['', '↓↓', '↓', '–', '↑', '↑↑'];

/** Symbol der Stufe. In der Meta-Zeile hat Stufe 3 kein Symbol und die Variante „Kreis“
 *  keins (dort färbt sich der Abhakkreis); always = true zeigt es trotzdem (Auswahl, Einstellungen). */
export function prioMark(level, always = false, style = prioStyle()) {
  if (!always && (level === PRIO_DEFAULT || style === 'kreis')) return null;
  const label = PRIO_LEVELS[level - 1][1];
  const wrap = h('span', { class: `m-prio p${level} ps-${style}`, title: `Priorität ${level}: ${label}`, role: 'img', 'aria-label': `Priorität ${level}: ${label}` });
  if (style === 'pfeile') {
    wrap.textContent = ARROWS[level];
    return wrap;
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const shapes = [];
  if (style === 'kreis') {
    svg.setAttribute('viewBox', '0 0 14 14');
    shapes.push(['circle', { cx: 7, cy: 7, r: 5.5, class: 'ring' + (level >= 4 ? ' strong' : '') }]);
  } else if (style === 'punkte') {
    svg.setAttribute('viewBox', '0 0 34 8');
    for (let i = 1; i <= 5; i++) shapes.push(['circle', { cx: 3.5 + (i - 1) * 6.75, cy: 4, r: 2.8, class: i <= level ? 'lit' : '' }]);
  } else {
    svg.setAttribute('viewBox', '0 0 24 14');
    for (let i = 1; i <= 5; i++) {
      const hgt = 2 + i * 2.4;
      shapes.push(['rect', { x: (i - 1) * 5, y: 14 - hgt, width: 3.4, height: hgt, rx: 0.8, class: i <= level ? 'lit' : '' }]);
    }
  }
  svg.setAttribute('class', `prio-ico ico-${style}`);
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of shapes) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== '') el.setAttribute(k, v);
    svg.append(el);
  }
  wrap.append(svg);
  return wrap;
}

// Einstellung: Aufgaben nach Priorität leicht farbig hinterlegen (pro Gerät, Standard aus).
export const PRIO_COLOR_KEY = 'dt_prioColor';
export const prioColorOn = () => localStorage.getItem(PRIO_COLOR_KEY) === '1';
export const prioClass = (t) => `prio-${prioLevel(t)}${prioColorOn() ? ' pc' : ''}${prioStyle() === 'kreis' ? ' pk' : ''}`;
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const REMIND_HOUR = '10:00'; // Erinnerung „x Tage vorher“ kommt um diese Uhrzeit
export const REMIND_BEFORE = [['0', 'Am Tag'], ['1', '1'], ['2', '2'], ['3', '3'], ['7', '7']];
// Abendroutine: Aufgaben mit Deadline in so vielen Tagen stehen unter „Deadline naht“ (Einstellung pro Gerät).
export const DEADLINE_DAYS_KEY = 'dt_deadlineDays';
export const DEADLINE_DAYS_DEFAULT = 7;
export const deadlineDays = () => {
  const n = Number(localStorage.getItem(DEADLINE_DAYS_KEY));
  return n >= 1 && n <= 60 ? Math.round(n) : DEADLINE_DAYS_DEFAULT;
};
// Abendroutine: Hinweis nach Mitternacht, welcher Tag zählt (Einstellung pro Gerät, Standard an).
const DAY_NOTE_KEY = 'dt_dayNoteOff';
export const dayNoteOn = () => localStorage.getItem(DAY_NOTE_KEY) !== '1';
export const setDayNote = (on) => (on ? localStorage.removeItem(DAY_NOTE_KEY) : localStorage.setItem(DAY_NOTE_KEY, '1'));
// Abendroutine: hinter dem Wochentag zusätzlich „(heute)“ / „(morgen)“ (Einstellung pro Gerät, Standard aus).
const DAY_HINT_KEY = 'dt_dayHint';
export const dayHintOn = () => localStorage.getItem(DAY_HINT_KEY) === '1';
export const setDayHint = (on) => (on ? localStorage.setItem(DAY_HINT_KEY, '1') : localStorage.removeItem(DAY_HINT_KEY));
/** Zusatz für Tag s beim Planen von Tag D. „heute“ ist der Tag der App (bis 5 Uhr) bzw. der neue Tag, wenn man den schon abschließt. */
export const dayHint = (s, D) => {
  if (!s || !dayHintOn()) return '';
  const ref = [logicalToday(), addDays(D, -1)].sort().pop();
  return s === ref ? ' (heute)' : s === addDays(ref, 1) ? ' (morgen)' : '';
};
// Was klein unter einer Aufgabe steht (To-dos, Heute, Abendroutine). Einstellung pro Gerät;
// gespeichert sind nur die ausgeschalteten Teile, damit neue Teile standardmäßig sichtbar sind.
const META_KEY = 'dt_todoMetaOff';
const META_PARTS = [['prio', 'Priorität'], ['deadline', 'Deadline'], ['due', 'Vorgenommen für'], ['remind', 'Erinnerung']];
const metaOff = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(META_KEY) || '[]'));
  } catch {
    return new Set();
  }
};
/** Zeigt die Zeile unter der Aufgabe diesen Teil ('prio', 'deadline', 'due', 'remind')? */
export const metaShown = (part) => !metaOff().has(part);

/** Karte für die Einstellungen: welche Angaben unter einer Aufgabe stehen. */
export function todoMetaCard() {
  const off = metaOff();
  return h('div', { class: 'card', id: 'todo-meta-card' },
    h('h3', {}, 'To-dos: Angaben unter der Aufgabe'),
    h('p', { class: 'small muted' }, 'Was klein unter jeder Aufgabe steht (To-dos, Heute, Abendroutine). Gilt pro Gerät.'),
    h('div', { class: 'row' }, META_PARTS.map(([id, label]) => {
      const box = h('input', { type: 'checkbox', id: `meta-${id}`, checked: !off.has(id) });
      box.onchange = () => {
        const cur = metaOff();
        box.checked ? cur.delete(id) : cur.add(id);
        localStorage.setItem(META_KEY, JSON.stringify([...cur]));
      };
      return h('label', { class: 'check', for: `meta-${id}` }, box, h('span', {}, label));
    })));
}
const REPEATS = [['', 'Keine'], ['taeglich', 'Täglich'], ['wochentage', 'An Wochentagen'], ['monatlich', 'Monatlich'], ['nach', 'X Tage nach Erledigen']];

// ---------- Datum ----------
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s, n) => {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
// Der Tag wechselt in der ganzen App um 5 Uhr morgens (0:30 Uhr gehört noch zum Vortag).
// Gleicher Wert wie DAY_START_HOUR in DayData.java (Widgets, Abend-Erinnerung).
export const DAY_START_HOUR = 5;
/** Tag der App, zu dem ein Zeitpunkt gehört. */
export const logicalDay = (at = Date.now()) => {
  const d = new Date(at);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  return isoDay(d);
};
export const logicalToday = () => logicalDay();
/** Nach Mitternacht, aber vor dem Tageswechsel: „heute“ und „morgen“ wären missverständlich. */
export const isNight = () => !!demoNight() || new Date().getHours() < DAY_START_HOUR;
export const weekday = (s, style = 'long') => parseDay(s).toLocaleDateString('de-DE', { weekday: style }).replace('.', '');
const nowLocal = () => {
  const d = new Date();
  return `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const wdIndex = (s) => (parseDay(s).getDay() + 6) % 7; // Mo = 0
const dayDiff = (a, b) => Math.round((parseDay(b) - parseDay(a)) / DAY);
const monthStep = (s, dom) => {
  const d = parseDay(s);
  const last = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate();
  return isoDay(new Date(d.getFullYear(), d.getMonth() + 1, Math.min(dom, last)));
};

/** Nächste Fälligkeit einer wiederkehrenden Aufgabe, erledigt am Tag `doneDay`. */
export function nextDue(t, doneDay = logicalToday()) {
  const r = t.repeat;
  if (!r?.type) return null;
  if (r.type === 'nach') return addDays(doneDay, Math.max(1, Number(r.n) || 1));
  const start = t.due || doneDay;
  const dom = Number(start.slice(8));
  const step = (s) => {
    if (r.type === 'monatlich') return monthStep(s, dom);
    if (r.type === 'wochentage') {
      const days = r.days?.length ? r.days : [wdIndex(start)];
      let x = s;
      for (let i = 0; i < 7; i++) {
        x = addDays(x, 1);
        if (days.includes(wdIndex(x))) break;
      }
      return x;
    }
    return addDays(s, 1); // täglich
  };
  let d = step(start);
  for (let i = 0; d <= doneDay && i < 2000; i++) d = step(d);
  return d;
}

/** „heute“, „morgen“, „Mi“, „12. Jan.“ … names: Wochentag statt gestern/heute/morgen (nachts immer). */
export function fmtDue(s, names = isNight()) {
  if (!s) return '';
  const diff = dayDiff(logicalToday(), s);
  if (names && Math.abs(diff) <= 1) return weekday(s, 'short');
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  if (diff === -1) return 'gestern';
  if (diff > 1 && diff < 7) return weekday(s, 'short');
  const sameYear = s.slice(0, 4) === logicalToday().slice(0, 4);
  return parseDay(s).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}
// Vorgenommen für: heute/morgen lila, verpasst grau-kursiv (keine Frist, nur ein Vorhaben).
const dueClass = (s) => {
  if (!s) return '';
  const diff = dayDiff(logicalToday(), s);
  return diff < 0 ? 'missed' : diff <= 1 ? 'soon' : '';
};
// Deadline: überschritten rot, in den nächsten Tagen (Einstellung „Deadline naht“) lila.
export const deadlineClass = (s) => {
  if (!s) return '';
  const diff = dayDiff(logicalToday(), s);
  return diff < 0 ? 'overdue' : diff <= deadlineDays() ? 'soon' : '';
};
/** Kurztext der Deadline: „⚑ Fr“, „⚑ 3 Tage drüber“ … */
export const fmtDeadline = (s, names = isNight()) => {
  const diff = dayDiff(logicalToday(), s);
  return '⚑ ' + (diff < -1 ? `${-diff} Tage drüber` : fmtDue(s, names));
};

// ---------- Daten ----------
export function newTask(over = {}) {
  const now = Date.now();
  return {
    title: '', note: '', list: '', horizon: 'aktiv', prio: PRIO_DEFAULT,
    due: '', dueTime: '', remind: '', remindSeen: false, repeat: null, // due = „Vorgenommen für“
    deadline: '', // Frist (nur Datum, ohne Erinnerung)
    remindBefore: null, // Zahl x: Erinnerung x Tage vor der Fälligkeit um REMIND_HOUR (wandert mit der Fälligkeit)
    steps: [], stepsHidden: false, done: false, doneAt: null, doneLog: [],
    order: -now, // neue Aufgaben oben
    createdAt: now, touchedAt: now,
    planned: '', // Auswahl „für heute/morgen“ (Etappe ④)
    ...over,
    prio: prioLevel({ prio: over.prio }),
  };
}
const norm = (id, d) => ({ ...newTask(), ...d, prio: prioLevel(d), id, steps: (d.steps || []).map((s) => ({ ...s })), doneLog: [...(d.doneLog || [])], repeat: d.repeat ? { ...d.repeat } : null });
const clone = (t) => JSON.parse(JSON.stringify(t));
export const dataOf = ({ id, ...d }) => d;

export async function loadTasks() {
  return (await store.list(COLL)).map((r) => norm(r.id, r.data));
}

/** Listen: Startlisten aus config.js, solange es keinen Eintrag mit ihrer ID gibt (auch keinen gelöschten). */
export async function loadLists() {
  const all = await store.dump(LIST_COLL);
  const ids = new Set(all.map((r) => r.id));
  const out = TODO_LISTS.map((l, i) => ({ id: l.id, name: l.name, order: i })).filter((l) => !ids.has(l.id));
  all.forEach((r) => !r.deleted && out.push({ order: 0, ...r.data, id: r.id }));
  return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

// Beispieldaten: alles nur im Speicher der Seite, nie gespeichert oder abgeglichen.
// Ein- und ausgeschaltet in den Einstellungen; Heute und To-dos teilen dieselben Aufgaben.
export const todoDemo = () => demoState('todos', demoData); // { tasks, lists } oder null
const db = {
  put: (coll, data, id) => (todoDemo() ? Promise.resolve(id || 'demo-' + Math.random().toString(36).slice(2)) : store.put(coll, data, id)),
  remove: (coll, id) => (todoDemo() ? Promise.resolve() : store.remove(coll, id)),
};

/** Erinnerung aus „x Tage vorher“ neu berechnen (nach Änderung von Datum, Uhrzeit oder x).
 *  Uhrzeit: die von „Vorgenommen für“, sonst REMIND_HOUR. */
export function syncRemind(t) {
  if (t.remindBefore == null) return;
  if (!t.due) {
    t.remindBefore = null;
    t.remind = '';
    return;
  }
  const r = `${addDays(t.due, -t.remindBefore)}T${t.dueTime || REMIND_HOUR}`;
  if (r !== t.remind) {
    t.remind = r;
    t.remindSeen = false;
  }
}

const saveTask = (t, touch = true) => {
  if (touch) t.touchedAt = Date.now();
  return db.put(COLL, dataOf(t), t.id);
};

/** Aktive Aufgabe ist lange unberührt (ohne Wiederholung, nicht in Zukunft fällig). */
export const isStale = (t) =>
  t.horizon === 'aktiv' && !t.done && !t.repeat?.type && !(t.due && t.due >= logicalToday()) && !(t.deadline && t.deadline >= logicalToday()) && Date.now() - t.touchedAt > STALE_DAYS * DAY;

/** Erinnerungen, die jetzt fällig und noch nicht bestätigt sind. */
export const dueReminders = (tasks) =>
  tasks.filter((t) => t.horizon === 'aktiv' && !t.done && t.remind && !t.remindSeen && t.remind <= nowLocal())
    .sort((a, b) => a.remind.localeCompare(b.remind));

/** Bei Sortierung nach Datum: Feld, ohne das eine Aufgabe unten abgetrennt steht. */
const SORT_FIELD = { faellig: ['due', 'Ohne Datum'], deadline: ['deadline', 'Ohne Deadline'] };

// Sortierung: erste Stufe `sort`, zweite Stufe `then` (einstellbar), danach die übrigen, zuletzt von Hand.
// 'faellig' (alter Name, bleibt für gespeicherte Auswahl) = nach „Vorgenommen für“.
const SORT_THEN_KEY = 'dt_todoSortThen';
const SORT_KEYS = ['faellig', 'deadline', 'prio'];
const THEN_DEFAULT = { faellig: 'prio', deadline: 'prio', prio: 'faellig' };
const validThen = (sort, then) => (SORT_KEYS.includes(then) && then !== sort ? then : THEN_DEFAULT[sort]);
export function compare(sort, then = THEN_DEFAULT[sort]) {
  const byOrder = (a, b) => a.order - b.order;
  const by = {
    deadline: (a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'),
    faellig: (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.dueTime || '99').localeCompare(b.dueTime || '99'),
    prio: (a, b) => prioLevel(b) - prioLevel(a),
  };
  if (!by[sort]) return byOrder;
  then = validThen(sort, then);
  const chain = [sort, then, ...SORT_KEYS.filter((k) => k !== sort && k !== then)].map((k) => by[k]);
  return (a, b) => chain.reduce((r, f) => r || f(a, b), 0) || byOrder(a, b);
}

/** Abhaken (doing = true) oder wieder öffnen. Wiederholungen springen weiter. Gibt den Hinweistext zurück. */
export function applyDone(t, doing) {
  if (doing && t.repeat?.type) {
    const d = logicalToday();
    const nd = nextDue(t, d);
    if (t.remind && t.remindBefore == null) {
      const shift = t.due ? dayDiff(t.due, nd) : dayDiff(t.remind.slice(0, 10), nd);
      t.remind = addDays(t.remind.slice(0, 10), shift) + t.remind.slice(10);
    }
    t.doneLog.push(d);
    t.due = nd;
    t.remindSeen = false;
    syncRemind(t);
    t.steps.forEach((s) => (s.done = false));
    return `Erledigt. Nächstes Mal: ${fmtDue(nd)}`;
  }
  t.done = doing;
  t.doneAt = doing ? Date.now() : null;
  return doing ? 'Erledigt' : 'Wieder offen';
}

/**
 * Vorschlag für die Auswahl „für Tag D“ (Abendroutine bzw. Heute):
 * übrig (geplant, nicht erledigt) → für D vorgenommen → vorgenommen, aber verpasst → Rest.
 * Daneben „Deadline naht“: alle offenen Aufgaben mit Deadline bis D + deadlineDays() (auch
 * überschrittene), auch wenn sie schon in einer anderen Gruppe stehen oder ausgewählt sind;
 * dort gibt es den Knopf ↑ für die Priorität.
 * Einkauf und eigene Listen stehen nur mit Datum oder Deadline dabei (showsElsewhere).
 * Gibt [[Titel, Aufgaben, Art], …] ohne leere Gruppen zurück (Art 'deadline' oder 'rest' oder '').
 */
export function suggestFor(tasks, D, names = D > logicalToday() || isNight()) { // names: Wochentage statt heute/morgen (Abendplanung, nachts)
  const active = tasks.filter((t) => !t.done && t.horizon === 'aktiv');
  const open = active.filter((t) => t.planned !== D);
  const rank = (t) => -prioLevel(t);
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || rank(a) - rank(b) || a.order - b.order;
  const groups = [
    [`Übrig von ${names ? weekday(addDays(D, -1)) : 'gestern'}`, (t) => t.planned && t.planned < D],
    [`Für ${names ? weekday(D) : 'heute'} vorgenommen`, (t) => t.due === D],
    ['Vorgenommen, aber verpasst', (t) => t.due && t.due < D],
  ];
  const used = new Set();
  const out = groups.map(([title, test]) => {
    const list = open.filter((t) => !used.has(t.id) && test(t)).sort(byDue);
    list.forEach((t) => used.add(t.id));
    return [title, list, ''];
  });
  const until = addDays(D, deadlineDays());
  out.push(['Deadline naht', active.filter((t) => t.deadline && t.deadline <= until)
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || rank(a) - rank(b) || a.order - b.order), 'deadline']);
  out.push(['Rest', open.filter((t) => !used.has(t.id) && showsElsewhere(t))
    .sort((a, b) => rank(a) - rank(b) || (a.deadline || '9999').localeCompare(b.deadline || '9999') || byDue(a, b)), 'rest']);
  return out.filter(([, list]) => list.length);
}

/** Für Tag D geplante Aufgaben (offene und an D erledigte). */
export const plannedFor = (tasks, D) =>
  tasks.filter((t) => t.planned === D && (!t.done || logicalDay(t.doneAt || 0) === D || t.doneLog.includes(D)));
export const doneOn = (t, D) => (t.done && logicalDay(t.doneAt || 0) === D) || t.doneLog.includes(D);

// ---------- Stift-Häkchen ----------
/** Kreis wie von Hand gezogen, bei erledigt mit lila Häkchen. Fester Zufall pro Aufgabe. */
export function checkSvg(seed, on, animate = false) {
  const rnd = seeded(seed);
  const r = (a, b) => a + rnd() * (b - a);
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const svg = mk('svg', { viewBox: '0 0 24 24', class: 'tick-svg', 'aria-hidden': 'true' });
  // Kreis: leicht unrund, Anfang und Ende überlappen ein Stück
  const a0 = r(0, Math.PI * 2);
  const pts = [];
  for (let i = 0; i <= 26; i++) {
    const a = a0 + (i / 24) * Math.PI * 2;
    const rad = 8.6 + r(-0.35, 0.35) + (i > 22 ? 0.4 : 0);
    pts.push(`${(12 + Math.cos(a) * rad).toFixed(2)} ${(12 + Math.sin(a) * rad).toFixed(2)}`);
  }
  svg.append(mk('path', { class: 'ring', d: 'M' + pts.join(' L') }));
  if (on) {
    const j = () => r(-0.6, 0.6);
    const d = `M${6 + j()} ${12.5 + j()} Q${8.6 + j()} ${14.6 + j()} ${10.2 + j()} ${17.6 + j()} Q${13.5 + j()} ${10 + j()} ${21.5 + j()} ${2.5 + j()}`;
    svg.append(mk('path', { class: 'tick' + (animate ? ' draw' : ''), d, pathLength: '1' }));
  }
  return svg;
}

// ---------- Neue Aufgabe mit Angaben (To-dos und todoPicker in js/plan.js) ----------
/** Entwurf einer neuen Aufgabe; gespeichert wird erst mit ＋. */
export const blankDraft = () => ({ title: '', due: '', deadline: '', prio: PRIO_DEFAULT, remindBefore: null, list: '' });
export const draftToggleText = (open) => `${open ? '▾' : '▸'} Deadline, Vorgenommen für, Priorität …`;

/** Felder zum Entwurf `draft` (wird direkt geändert). list = false: ohne Listenwahl (Einkauf, eigene Listen). */
export function draftFields(draft, lists, { list = true, defaultList = firstList(lists), onList } = {}) {
  const field = (label, el) => h('div', { class: 'field' }, h('label', { for: el.id }, label), h('div', { class: 'frow' }, el));
  const select = (id, opts, cur, set) => {
    const el = h('select', { id }, opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(cur) }, l)));
    el.onchange = () => set(el.value);
    return el;
  };
  const date = (id, key, after) => {
    const el = h('input', { type: 'date', id, value: draft[key] });
    el.onchange = () => {
      draft[key] = el.value;
      after?.();
    };
    return el;
  };
  const remind = select('new-remind', [['', 'Keine'], ...REMIND_BEFORE.map(([v, l]) => [v, v === '0' ? l : v === '1' ? '1 Tag vorher' : `${l} Tage vorher`])], draft.remindBefore ?? '', (v) => (draft.remindBefore = v === '' ? null : Number(v)));
  const remindState = () => {
    remind.disabled = !draft.due;
    remind.title = draft.due ? '' : 'Erst „Vorgenommen für“ wählen';
    if (!draft.due) ((draft.remindBefore = null), (remind.value = ''));
  };
  remindState();
  return h('div', { class: 'fgrid draft-fields', id: 'draft-fields' },
    field('Deadline', date('new-deadline', 'deadline')),
    field('Vorgenommen für', date('new-due', 'due', remindState)),
    field('Erinnerung', remind),
    field('Priorität', select('new-prio', [...PRIO_LEVELS].reverse().map(([v, l]) => [v, `${v} – ${l}`]), draft.prio, (v) => (draft.prio = Number(v)))),
    list && sortOn() ? field('Liste', select('new-task-list', lists.map((l) => [l.id, l.name]), draft.list || defaultList, (v) => {
      draft.list = v;
      onList?.();
    })) : null);
}

// ---------- Hinweisleiste für Erinnerungen (oben in der App) ----------
let barEl = null;
async function refreshBar() {
  const bar = barEl;
  if (!bar) return;
  const due = dueReminders(await loadTasks());
  if (!bar.isConnected) return;
  bar.hidden = !due.length;
  bar.replaceChildren(...due.slice(0, 3).map((t) =>
    h('div', { class: 'remind-item' },
      h('span', { class: 'remind-ico', 'aria-hidden': 'true' }, '⏰'),
      h('a', { href: `#todos/aktiv/alle/${t.id}`, class: 'remind-title' }, t.title || '(ohne Titel)'),
      h('span', { class: 'muted small' }, t.due ? `vorgenommen ${fmtDue(t.due)}` : ''),
      h('button', {
        class: 'btn small', type: 'button',
        onclick: async () => {
          t.remindSeen = true;
          await store.put(COLL, dataOf(t), t.id); // echte Aufgabe, auch während Beispieldaten
        },
      }, 'OK'))),
    due.length > 3 ? h('div', { class: 'muted small' }, `+ ${due.length - 3} weitere`) : '');
}
setInterval(refreshBar, 30000);
onChange((coll) => coll === COLL && refreshBar());

export function reminderBar() {
  barEl = h('div', { class: 'remind-bar', id: 'remind-bar', hidden: true, role: 'status' });
  refreshBar();
  return barEl;
}

// ---------- Seite ----------
let toastTimer = null;

export function todosView(args = []) {
  const tab = TABS.some(([id]) => id === args[0]) || isApartList(args[0]) ? args[0] : 'aktiv';
  const apart = isApartList(tab); // Einkauf oder eigene Liste
  const sorting = sortOn(); // Einteilung in Listen an (Einstellung)
  const listSel = apart ? tab : sorting && args[1] && !isApartList(args[1]) ? args[1] : 'alle';
  // „!<id>“ (z. B. aus einer Benachrichtigung): Aufgabe nur zeigen und kurz aufblinken lassen.
  let flashId = args[2]?.startsWith('!') ? args[2].slice(1) : null;
  let openId = flashId ? null : args[2] || null;
  let sort = localStorage.getItem(SORT_KEY) || 'hand';
  let sortThen = localStorage.getItem(SORT_THEN_KEY) || ''; // leer = Standard je nach erster Stufe
  let tasks = [];
  let lists = [];
  let review = null;
  let editLists = false;
  const timers = new Map(); // verzögertes Speichern beim Tippen
  let commitOpen = null; // übernimmt offene Eingaben (z. B. getippten, nicht bestätigten Teilschritt)
  // Reihenfolge beim Öffnen des Bearbeitens (IDs). Solange bearbeitet wird, springt nichts
  // (z. B. beim Ändern der Priorität); neu sortiert wird erst nach dem Schließen.
  let frozen = null;
  let frozenLow = null; // IDs unten („Ohne Datum“/„Ohne Deadline“), fest solange bearbeitet wird
  let draft = blankDraft(); // neue Aufgabe, bleibt beim Neuzeichnen stehen
  let showTime = false; // „+ Uhrzeit“ gedrückt (offene Aufgabe)

  const root = h('section', { class: 'todos', id: 'todos' });
  const body = h('div', {}, h('p', { class: 'muted' }, 'Lade …'));
  const toast = h('div', { class: 'toast', id: 'toast', hidden: true, role: 'status' });
  root.append(
    h('div', { class: 'thead' }, h('h2', {}, 'To-dos')),
    body, toast);

  const href = (t = tab, l = listSel) => (isApartList(t) ? `#todos/${t}` : `#todos/${t}/${isApartList(l) ? 'alle' : l}`);
  const listName = (id) => lists.find((l) => l.id === id)?.name || '–';
  const defaultList = () => (apart || lists.some((l) => l.id === listSel) ? listSel : firstList(lists));

  const saveLater = (t) => {
    clearTimeout(timers.get(t.id));
    timers.set(t.id, setTimeout(() => {
      timers.delete(t.id);
      saveTask(t);
    }, 400));
  };
  const flush = () => {
    commitOpen?.();
    for (const [id, tm] of timers) {
      clearTimeout(tm);
      const t = tasks.find((x) => x.id === id);
      if (t) saveTask(t);
    }
    timers.clear();
  };
  // Bearbeiten schließen: alles speichern (auch nicht bestätigte Eingaben), Liste neu zeichnen.
  const closeEditor = () => {
    flush();
    commitOpen = null;
    openId = null;
    frozen = null;
    showTime = false;
    draw();
  };
  // Klick daneben (grauer Rand, leere Fläche) schließt das Bearbeiten. Knöpfe, Felder und
  // Links behalten ihre eigene Wirkung; ein Klick auf eine andere Aufgabe schließt schon selbst.
  const outside = (e) => {
    if (!root.isConnected) return document.removeEventListener('click', outside);
    if (!openId || !e.target.isConnected) return;
    if (e.target.closest('li.todo.open, button, a, input, select, textarea, label, .toast, dialog, [role="dialog"]')) return;
    closeEditor();
  };
  document.addEventListener('click', outside);
  window.addEventListener('hashchange', flush, { once: true });
  window.addEventListener('pagehide', flush, { once: true });

  async function load() {
    if (todoDemo()) {
      await null; // erst zeichnen, wenn die Seite eingehängt ist
      ({ tasks, lists } = todoDemo());
      review = null;
    } else [tasks, lists, review] = await Promise.all([loadTasks(), loadLists(), store.get(META_COLL, 'review')]);
    await loadListConf();
    if (!root.isConnected) return;
    // Eigene Liste auf einem anderen Gerät gelöscht, oder Einteilung dort umgeschaltet
    if (apart && !isApartList(tab)) return void (location.hash = '#todos');
    if (sorting !== sortOn()) return void window.dispatchEvent(new HashChangeEvent('hashchange'));
    lists = withApart(lists);
    // Verweise von Heute, Widget und Erinnerungen zeigen auf „Aktiv“: Einträge getrennter Listen dort öffnen
    const linked = args[2] && tasks.find((t) => t.id === args[2].replace('!', ''));
    if (linked && !apart && isApart(linked) && (openId || flashId)) return void location.replace(`#todos/${linked.list}/alle/${args[2]}`);
    draw();
  }


  function showToast(text, undo) {
    clearTimeout(toastTimer);
    toast.hidden = false;
    toast.replaceChildren(h('span', {}, text),
      undo ? h('button', { class: 'link', type: 'button', id: 'undo', onclick: async () => {
        toast.hidden = true;
        await undo();
      } }, 'Rückgängig') : '');
    toastTimer = setTimeout(() => (toast.hidden = true), 5000);
  }

  // --- Abhaken ---
  async function toggle(t, li) {
    if (openId === t.id) {
      flush();
      commitOpen = null;
      openId = null;
    }
    const before = clone(t);
    const doing = !t.done;
    if (doing) {
      li?.classList.add('leaving');
      li?.querySelector('.tcheck')?.replaceChildren(checkSvg(t.id, true, true));
      await new Promise((r) => setTimeout(r, 550));
    }
    const text = applyDone(t, doing);
    await saveTask(t);
    draw();
    showToast(text, async () => {
      Object.assign(t, before);
      await saveTask(t);
      draw();
    });
  }

  // --- Zeichnen ---
  function draw() {
    if (!root.isConnected) return;
    const focusId = document.activeElement?.id;
    const tabs = h('div', { class: 'ttabs' },
      h('div', { class: 'tseg', role: 'tablist' },
        TABS.map(([id, label]) => {
          const n = tasks.filter((t) => !isApart(t) && (id === 'erledigt' ? t.done : !t.done && t.horizon === id) && (apart || listSel === 'alle' || t.list === listSel)).length;
          return h('a', { href: href(id), class: id === tab ? 'on' : '', id: `tab-${id}` }, label, id !== 'erledigt' && n ? h('span', { class: 'cnt' }, String(n)) : null);
        })),
      apartLists().map((l) => {
        const n = tasks.filter((t) => t.list === l.id && !t.done).length;
        return h('a', { href: href(l.id), class: 'tshop' + (l.id === tab ? ' on' : ''), id: `tab-${l.id}`, title: l.name },
          h('span', { 'aria-hidden': 'true' }, l.icon), h('span', { class: 'tshop-n' }, l.name, l.id === SHOP_LIST ? h('span', { class: 'tshop-x' }, 'sliste') : null), n ? h('span', { class: 'cnt' }, String(n)) : null);
      }));
    const chips = apart || !sorting ? null : h('div', { class: 'chips' },
      h('a', { href: href(tab, 'alle'), class: 'chip' + (listSel === 'alle' ? ' on' : '') }, 'Alle'),
      lists.filter((l) => !isApartList(l.id)).map((l) => h('a', { href: href(tab, l.id), class: 'chip' + (listSel === l.id ? ' on' : ''), 'data-list': l.id }, l.name)),
      h('button', { class: 'chip ghost', type: 'button', id: 'edit-lists', title: 'Listen bearbeiten', onclick: () => ((editLists = !editLists), draw()) }, editLists ? 'Fertig' : '✎ Listen'));

    const parts = [tabs];
    if (chips) parts.push(chips);
    else parts.push(h('div', { class: 'chips-gap' }));
    if (editLists && chips) parts.push(listEditor());
    const rb = apart ? null : reviewBanner();
    if (rb) parts.push(rb);
    if (tab !== 'erledigt') parts.push(addForm());
    if (tab === 'aktiv') parts.push(sortBar());

    // Die geöffnete Aufgabe bleibt sichtbar, auch wenn Liste oder Horizont gerade geändert wurden.
    const keep = (t) => openId && t.id === openId;
    let shown = tasks.filter((t) => keep(t) || (apart ? t.list === tab : !isApart(t) && (listSel === 'alle' || t.list === listSel)));
    if (apart) shown = shown.filter((t) => keep(t) || !t.done).sort(compare('hand'));
    else if (tab === 'erledigt') shown = shown.filter((t) => keep(t) || t.done).sort((a, b) => b.doneAt - a.doneAt);
    else shown = shown.filter((t) => keep(t) || (!t.done && t.horizon === tab)).sort(compare(tab === 'aktiv' ? sort : 'hand', sortThen));
    if (openId && frozen) {
      const pos = new Map(frozen.map((id, i) => [id, i]));
      shown.sort((a, b) => (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1));
    }
    frozen = openId ? shown.map((t) => t.id) : null;
    // Nach Datum sortiert: Aufgaben ohne dieses Datum unten, mit kleinem Abstand und Überschrift.
    // Während eine Aufgabe offen ist, bleibt die Aufteilung vom Öffnen (nichts springt).
    const split = tab === 'aktiv' && SORT_FIELD[sort];
    if (split && !(openId && frozenLow)) frozenLow = new Set(shown.filter((t) => !t[split[0]]).map((t) => t.id));
    const low = split ? shown.filter((t) => frozenLow.has(t.id)) : [];
    const top = split ? shown.filter((t) => !frozenLow.has(t.id)) : shown;
    if (!openId) frozenLow = null;
    const drag = tab !== 'erledigt' && (tab !== 'aktiv' || sort === 'hand');
    const ul = h('ul', { class: 'tlist', id: 'tlist' }, top.map((t) => item(t, drag)));
    if (top.length && low.length) parts.push(ul, h('h3', { class: 'tlist-sep muted small', id: 'tlist-sep' }, split[1]), h('ul', { class: 'tlist', id: 'tlist-low' }, low.map((t) => item(t, drag))));
    else if (low.length) parts.push(h('ul', { class: 'tlist', id: 'tlist-low' }, low.map((t) => item(t, drag))));
    else parts.push(shown.length ? ul : h('p', { class: 'muted empty' }, { aktiv: 'Keine offenen Aufgaben.', irgendwann: 'Noch nichts für irgendwann.', erledigt: 'Noch nichts erledigt.', einkauf: 'Einkaufsliste ist leer.' }[tab] || 'Die Liste ist leer.'));
    if (apart) {
      // Abgehaktes noch eine Weile zeigen: zum Wiederholen einfach wieder öffnen.
      const since = Date.now() - SHOP_KEEP_DAYS * DAY;
      const bought = tasks.filter((t) => t.list === tab && t.done && !keep(t) && (t.doneAt || 0) > since).sort((a, b) => b.doneAt - a.doneAt).slice(0, 30);
      if (bought.length) parts.push(h('h3', { class: 'shop-done-h muted small' }, tab === SHOP_LIST ? 'Zuletzt gekauft' : 'Zuletzt erledigt'), h('ul', { class: 'tlist shop-done', id: 'shop-done' }, bought.map((t) => item(t, false))));
    }
    body.replaceChildren(...parts);
    if (focusId) document.getElementById(focusId)?.focus();
    if (flashId && tasks.length) flash();
  }

  function flash() {
    const id = flashId;
    flashId = null;
    history.replaceState(null, '', href()); // neu laden blinkt nicht noch einmal
    const li = body.querySelector(`li.todo[data-id="${CSS.escape(id)}"]`);
    if (!li) return;
    li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    li.classList.add('flash');
    setTimeout(() => li.classList.remove('flash'), 4000);
  }

  function sortBar() {
    const sel = h('select', { id: 'sort', 'aria-label': 'Sortieren' },
      [['hand', 'Von Hand'], ['faellig', 'Nach Vorgenommen für'], ['deadline', 'Nach Deadline'], ['prio', 'Nach Priorität']].map(([v, l]) => h('option', { value: v, selected: v === sort }, l)));
    sel.onchange = () => {
      sort = sel.value;
      localStorage.setItem(SORT_KEY, sort);
      draw();
    };
    // Zweite Stufe: nur wenn nach Datum oder Priorität sortiert wird
    const labels = { faellig: 'Vorgenommen für', deadline: 'Deadline', prio: 'Priorität' };
    const then = SORT_KEYS.includes(sort) ? validThen(sort, sortThen) : null;
    const sel2 = then && h('select', { id: 'sort-then', 'aria-label': 'Danach sortieren' },
      SORT_KEYS.filter((k) => k !== sort).map((k) => h('option', { value: k, selected: k === then }, labels[k])));
    if (sel2) sel2.onchange = () => {
      sortThen = sel2.value;
      localStorage.setItem(SORT_THEN_KEY, sortThen);
      draw();
    };
    return h('div', { class: 'sortbar' }, h('span', { class: 'muted small' }, 'Sortieren:'), sel,
      sel2 ? h('span', { class: 'muted small' }, 'dann:') : null, sel2);
  }

  function addForm() {
    if (draft.list && !lists.some((l) => l.id === draft.list)) draft.list = ''; // Liste inzwischen gelöscht
    const target = () => draft.list || defaultList();
    const inp = h('input', { type: 'text', id: 'new-task', autocomplete: 'off', value: draft.title });
    const hint = () => (inp.placeholder = tab === SHOP_LIST ? 'Auf die Einkaufsliste …' : apart ? `Neu in ${listName(tab)} …` : `Neue Aufgabe${tab === 'irgendwann' ? ' für irgendwann' : ''}${sorting ? ` in ${listName(target())}` : ''} …`);
    hint();
    inp.oninput = () => (draft.title = inp.value);
    const form = h('form', {
      class: 'addform',
      onsubmit: async (e) => {
        e.preventDefault();
        const title = inp.value.trim();
        if (!title || !lists.length) return;
        const t = { id: '', ...newTask({ ...draft, title, list: target(), horizon: apart ? 'aktiv' : tab }) };
        draft = { ...blankDraft(), list: draft.list }; // Liste bleibt für die nächste Aufgabe
        syncRemind(t);
        const minOrder = Math.min(0, ...tasks.map((x) => x.order));
        t.order = Math.min(t.order, minOrder - 1);
        t.id = await db.put(COLL, dataOf(t));
        tasks.push(t);
        draw();
        document.getElementById('new-task')?.focus();
        // In eine andere Liste gelegt: hier nicht zu sehen, deshalb kurz Bescheid geben
        if (!apart && (isApart(t) || (listSel !== 'alle' && t.list !== listSel))) showToast(`In „${listName(t.list)}“ gespeichert`);
      },
    }, inp, h('button', { class: 'btn primary', type: 'submit' }, '＋'));
    if (tab === 'irgendwann') return form; // dort gibt es weder Datum noch Priorität
    // Klappt nur um, ohne neu zu zeichnen, damit halb Getipptes in einer offenen Aufgabe stehen bleibt.
    const more = h('button', { type: 'button', class: 'link small draft-more', id: 'new-task-more' });
    const show = (open) => {
      form.querySelector('#draft-fields')?.remove();
      if (open) form.append(draftFields(draft, lists, { list: !apart, defaultList: defaultList(), onList: hint }));
      more.setAttribute('aria-expanded', String(open));
      more.textContent = draftToggleText(open);
    };
    more.onclick = () => {
      const open = more.getAttribute('aria-expanded') !== 'true';
      localStorage.setItem(DRAFT_OPEN_KEY, open ? '1' : '');
      show(open);
    };
    form.append(more);
    show(localStorage.getItem(DRAFT_OPEN_KEY) === '1');
    return form;
  }

  function reviewBanner() {
    const later = tasks.filter((t) => !t.done && t.horizon === 'irgendwann' && !isApart(t));
    if (!later.length) return null;
    const since = review?.at || Math.min(...later.map((t) => t.createdAt));
    if (Date.now() - since < REVIEW_DAYS * DAY) return null;
    const done = h('button', { class: 'btn small', type: 'button', id: 'review-done', onclick: async () => {
      review = { at: Date.now() };
      await db.put(META_COLL, review, 'review');
      draw();
    } }, 'Durchgesehen');
    return h('div', { class: 'banner', id: 'review-banner' },
      h('span', {}, `Monatliche Durchsicht: ${later.length} Aufgabe${later.length > 1 ? 'n' : ''} für irgendwann. Noch aktuell? Etwas davon jetzt angehen?`),
      h('div', { class: 'row' }, tab === 'irgendwann' ? null : h('a', { class: 'btn small', href: href('irgendwann', 'alle') }, 'Ansehen'), done));
  }

  function listEditor() {
    const box = h('div', { class: 'card listedit', id: 'list-editor' });
    const save = (l) => db.put(LIST_COLL, { name: l.name, order: l.order }, l.id);
    const own = lists.filter((l) => !isApartList(l.id)); // Einkauf und eigene Listen haben einen festen Platz (eigener Knopf)
    own.forEach((l, i) => {
      const name = h('input', { type: 'text', value: l.name, 'aria-label': 'Name der Liste' });
      name.onchange = async () => {
        if (!name.value.trim()) return (name.value = l.name);
        l.name = name.value.trim();
        await save(l);
        draw();
      };
      const move = (dir) => async () => {
        const other = own[i + dir];
        if (!other) return;
        own.forEach((x, k) => (x.order = k));
        [l.order, other.order] = [other.order, l.order];
        await Promise.all([save(l), save(other)]);
        lists.sort((a, b) => a.order - b.order);
        draw();
      };
      const n = tasks.filter((t) => t.list === l.id).length;
      const del = h('button', { class: 'btn small danger', type: 'button', disabled: own.length < 2 });
      del.textContent = 'Löschen';
      del.onclick = async () => {
        if (!del.dataset.sure) {
          del.dataset.sure = '1';
          del.textContent = n ? `Wirklich? ${n} Aufgabe${n > 1 ? 'n' : ''} weg` : 'Wirklich?';
          return;
        }
        await db.remove(LIST_COLL, l.id);
        for (const t of tasks.filter((x) => x.list === l.id)) await db.remove(COLL, t.id);
        tasks = tasks.filter((x) => x.list !== l.id);
        lists = lists.filter((x) => x.id !== l.id);
        if (listSel === l.id) location.hash = href(tab, 'alle');
        else draw();
      };
      box.append(h('div', { class: 'lrow' }, name,
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Nach oben', disabled: i === 0, onclick: move(-1) }, '↑'),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Nach unten', disabled: i === own.length - 1, onclick: move(1) }, '↓'),
        del));
    });
    const add = h('input', { type: 'text', id: 'new-list', placeholder: 'Neue Liste …' });
    box.append(h('form', {
      class: 'lrow',
      onsubmit: async (e) => {
        e.preventDefault();
        const name = add.value.trim();
        if (!name) return;
        const l = { name, order: Math.max(-1, ...own.map((x) => x.order)) + 1 };
        l.id = await db.put(LIST_COLL, l);
        lists.push(l);
        todoDemo()?.lists.push(l);
        draw();
      },
    }, add, h('button', { class: 'btn small', type: 'submit' }, 'Hinzufügen')));
    return box;
  }

  function metaLine(t) {
    const bits = [];
    if (sorting && listSel === 'alle') bits.push(h('span', { class: 'm-list' }, listName(t.list)));
    if (t.horizon === 'aktiv' && !t.done) {
      if (metaShown('prio')) {
        const pm = prioMark(prioLevel(t));
        if (pm) bits.push(pm);
      }
      if (t.deadline && metaShown('deadline')) bits.push(h('span', { class: `m-deadline ${deadlineClass(t.deadline)}`, title: 'Deadline' }, fmtDeadline(t.deadline)));
      if (t.due && metaShown('due')) bits.push(h('span', { class: `m-due ${dueClass(t.due)}`, title: 'Vorgenommen für' }, '📅 ' + fmtDue(t.due) + (t.dueTime ? ` ${t.dueTime}` : '')));
      if (t.repeat?.type) bits.push(h('span', { title: 'Wiederholt sich' }, '↻'));
      if (t.remind && metaShown('remind')) bits.push(h('span', { title: 'Erinnerung' }, `⏰ ${fmtDue(t.remind.slice(0, 10))} ${t.remind.slice(11)}`));
    }
    if (t.done && t.doneAt) bits.push(h('span', {}, 'erledigt ' + fmtDue(logicalDay(t.doneAt))));
    if (t.steps.length) bits.push(h('span', {}, `☑ ${t.steps.filter((s) => s.done).length}/${t.steps.length}`));
    if (t.note.trim()) bits.push(h('span', { title: 'Notiz' }, '≡'));
    return bits.length ? h('div', { class: 'tmeta' }, bits) : null;
  }

  // Offene Teilschritte eingerückt unter dem Titel (pro Aufgabe abschaltbar).
  // Abgehakte verblassen in 1 s und verschwinden aus der Liste (im Bearbeiten bleiben sie sichtbar).
  function miniSteps(t) {
    if (!t.steps.length || t.stepsHidden) return null;
    const open = t.steps.map((s, i) => [s, i]).filter(([s]) => !s.done);
    if (!open.length) return null;
    return h('ul', { class: 'tsteps' }, open.map(([s, i]) => {
      const li = h('li', {});
      const btn = h('button', { class: 'tcheck micro', type: 'button', 'aria-label': 'Teilschritt erledigt', 'aria-pressed': 'false',
        onclick: async (e) => {
          e.stopPropagation();
          if (openId) return closeEditor();
          if (li.classList.contains('leaving')) return;
          li.classList.add('leaving');
          btn.replaceChildren(checkSvg(t.id + i, true, true));
          s.done = true;
          await saveTask(t);
          await new Promise((r) => setTimeout(r, STEP_FADE_MS));
          draw();
          showToast('Teilschritt erledigt', async () => {
            s.done = false;
            await saveTask(t);
            draw();
          });
        } }, checkSvg(t.id + i, false));
      li.append(btn, h('span', {}, s.text));
      return li;
    }));
  }

  function item(t, draggable) {
    const li = h('li', { class: `todo ${prioClass(t)}${t.done ? ' done' : ''}${openId === t.id ? ' open' : ''}`, 'data-id': t.id });
    const check = h('button', {
      class: 'tcheck' + (t.done ? ' on' : ''), type: 'button',
      'aria-label': t.done ? 'Wieder öffnen' : 'Erledigt', 'aria-pressed': String(!!t.done),
      onclick: () => toggle(t, li),
    }, checkSvg(t.id, t.done));
    // Ist eine andere Aufgabe offen, schließt der Klick nur diese (gespeichert), ohne die neue zu öffnen.
    const main = h('div', { class: 'tmain', onclick: () => {
      if (openId) return closeEditor();
      openId = t.id;
      showTime = false;
      draw();
    } },
      h('div', { class: 'ttitle' }, t.title || '(ohne Titel)'), metaLine(t), openId === t.id ? null : miniSteps(t));
    const row = h('div', { class: 'trow' }, draggable ? dragHandle(li, t) : null, check, main);
    li.append(row);
    if (tab === 'aktiv' && isStale(t)) {
      li.append(h('div', { class: 'stale' },
        h('span', {}, `Seit über ${STALE_DAYS} Tagen unberührt. Nach Irgendwann?`),
        h('button', { class: 'btn small', type: 'button', onclick: async () => {
          t.horizon = 'irgendwann';
          await saveTask(t);
          draw();
        } }, 'Nach Irgendwann'),
        h('button', { class: 'btn small', type: 'button', onclick: async () => {
          await saveTask(t);
          draw();
        } }, 'Bleibt aktiv')));
    }
    if (openId === t.id) li.append(editor(t));
    return li;
  }

  // Ziehen zum Sortieren (Maus und Finger)
  function dragHandle(li, t) {
    const handle = h('span', { class: 'drag', title: 'Ziehen zum Sortieren', 'aria-hidden': 'true' }, '⋮⋮');
    handle.onpointerdown = (e) => {
      e.preventDefault();
      const ul = li.parentElement;
      li.classList.add('dragging');
      const onMove = (ev) => {
        const items = [...ul.children].filter((x) => x !== li);
        const next = items.find((x) => {
          const r = x.getBoundingClientRect();
          return ev.clientY < r.top + r.height / 2;
        });
        if (next !== li.nextElementSibling) ul.insertBefore(li, next || null);
      };
      const onUp = async () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        li.classList.remove('dragging');
        const prev = tasks.find((x) => x.id === li.previousElementSibling?.dataset.id);
        const next = tasks.find((x) => x.id === li.nextElementSibling?.dataset.id);
        const order = prev && next ? (prev.order + next.order) / 2 : prev ? prev.order + 1000 : next ? next.order - 1000 : t.order;
        if (order !== t.order) {
          t.order = order;
          await saveTask(t);
        }
        draw();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };
    return handle;
  }

  function seg(opts, value, onPick, id, titles = []) {
    return h('div', { class: 'tseg small', id }, opts.map(([v, l], i) =>
      h('button', { type: 'button', class: v === value ? 'on' : '', title: titles[i] || null, 'aria-label': titles[i] || null, onclick: () => onPick(v) }, l)));
  }

  // Abgehakte Teilschritte im Bearbeiten: Zeile „▸ 2 abgehakt“ zum Auf- und Zuklappen.
  // Klappt nur um, ohne neu zu zeichnen, damit halb Getipptes stehen bleibt.
  function doneGroup(items) {
    const list = h('ul', { class: 'steps', id: 'ed-steps-done' }, items);
    const btn = h('button', { class: 'steps-toggle', type: 'button', id: 'ed-steps-toggle', 'aria-controls': 'ed-steps-done' });
    const show = (open) => {
      list.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = `${open ? '▾' : '▸'} ${items.length} abgehakt`;
    };
    btn.onclick = () => {
      const open = list.hidden;
      localStorage.setItem(STEPS_DONE_KEY, open ? '1' : '');
      show(open);
    };
    show(localStorage.getItem(STEPS_DONE_KEY) === '1');
    return h('div', { class: 'steps-done' }, btn, list);
  }

  function editor(t) {
    const set = async (fn) => {
      fn();
      await saveTask(t);
      draw();
    };
    const field = (label, ...els) => h('div', { class: 'field' }, h('label', {}, label), h('div', { class: 'frow' }, ...els));
    const clearBtn = (fn) => h('button', { class: 'btn small', type: 'button', 'aria-label': 'Leeren', onclick: () => set(fn) }, '×');

    const title = h('input', { type: 'text', id: 'ed-title', value: t.title, 'aria-label': 'Titel' });
    title.oninput = () => {
      t.title = title.value;
      saveLater(t);
    };
    title.onchange = () => draw();

    const listSelEl = h('select', { id: 'ed-list' }, lists.map((l) => h('option', { value: l.id, selected: l.id === t.list }, l.name)));
    listSelEl.onchange = () => set(() => (t.list = listSelEl.value));

    const parts = [
      title,
      h('div', { class: 'fgrid' },
        sorting ? field('Liste', listSelEl) : null,
        field('Horizont', seg([['aktiv', 'Aktiv'], ['irgendwann', 'Irgendwann']], t.horizon, (v) => set(() => (t.horizon = v)), 'ed-horizon'))),
    ];

    if (t.horizon === 'aktiv') {
      // Fällig: standardmäßig nur ein Tag (ganztägig), Uhrzeit nur auf Wunsch.
      const due = h('input', { type: 'date', id: 'ed-due', value: t.due });
      due.onchange = () => set(() => {
        t.due = due.value;
        if (!t.due) t.dueTime = '';
        syncRemind(t);
      });
      const dueTime = h('input', { type: 'time', id: 'ed-due-time', value: t.dueTime });
      dueTime.onchange = () => set(() => {
        t.dueTime = dueTime.value;
        syncRemind(t);
      });
      const timeBits = !t.due ? [] : t.dueTime || showTime
        ? [dueTime, h('button', { class: 'btn small', type: 'button', id: 'ed-due-time-clear', 'aria-label': 'Uhrzeit entfernen', title: 'Uhrzeit entfernen',
          onclick: () => set(() => ((t.dueTime = ''), (showTime = false), syncRemind(t))) }, '× Uhrzeit')]
        : [h('button', { class: 'btn small', type: 'button', id: 'ed-due-time-add', onclick: () => {
          showTime = true;
          draw();
          document.getElementById('ed-due-time')?.focus();
        } }, '+ Uhrzeit')];

      // Erinnerung: am Tag oder x Tage vor „Vorgenommen für“, um dessen Uhrzeit bzw. 10 Uhr.
      // Ein eigener Zeitpunkt (aus älteren Versionen) bleibt sichtbar, bis man ihn ändert.
      const legacy = t.remind && t.remindBefore == null;
      const remind = h('input', { type: 'datetime-local', id: 'ed-remind', value: t.remind });
      remind.onchange = () => set(() => {
        t.remind = remind.value;
        t.remindSeen = false;
      });
      const mode = t.remindBefore != null ? String(t.remindBefore) : legacy ? 'eigene' : '';
      const remindBits = !t.due
        ? legacy ? [remind, clearBtn(() => (t.remind = ''))] : [h('span', { class: 'muted small', id: 'ed-remind-info' }, 'erst „Vorgenommen für“ wählen')]
        : [seg([['', 'Keine'], ...REMIND_BEFORE, ...(legacy ? [['eigene', 'eigene']] : [])], mode, (v) => set(() => {
            if (v === '') ((t.remindBefore = null), (t.remind = ''));
            else if (v !== 'eigene') {
              t.remindBefore = Number(v);
              syncRemind(t);
            }
          }), 'ed-remind-before'),
          mode === 'eigene' ? remind : mode !== '' ? h('span', { class: 'muted small', id: 'ed-remind-info' },
            `${t.remindBefore === 0 ? 'am Tag' : t.remindBefore === 1 ? '1 Tag vorher' : `${t.remindBefore} Tage vorher`}: ⏰ ${fmtDue(t.remind.slice(0, 10))} ${t.remind.slice(11)}`) : null];

      // Deadline: nur ein Datum, ohne Erinnerung (die Abendroutine zeigt nahende Deadlines).
      const dl = h('input', { type: 'date', id: 'ed-deadline', value: t.deadline });
      dl.onchange = () => set(() => (t.deadline = dl.value));

      const rep = h('select', { id: 'ed-repeat' }, REPEATS.map(([v, l]) => h('option', { value: v, selected: v === (t.repeat?.type || '') }, l)));
      rep.onchange = () => set(() => {
        const type = rep.value;
        t.repeat = !type ? null : type === 'wochentage' ? { type, days: [wdIndex(t.due || logicalToday())] } : type === 'nach' ? { type, n: 7 } : { type };
      });
      const repExtra = [];
      if (t.repeat?.type === 'wochentage') {
        repExtra.push(h('div', { class: 'wdays', id: 'ed-wdays' }, WD.map((d, i) =>
          h('button', { type: 'button', class: t.repeat.days.includes(i) ? 'on' : '', onclick: () => set(() => {
            const days = new Set(t.repeat.days);
            days.has(i) ? days.delete(i) : days.add(i);
            if (days.size) t.repeat.days = [...days].sort();
          }) }, d))));
      }
      if (t.repeat?.type === 'nach') {
        const n = h('input', { type: 'number', id: 'ed-repeat-n', min: 1, max: 365, value: t.repeat.n, class: 'num' });
        n.onchange = () => set(() => (t.repeat.n = Math.max(1, Math.min(365, Number(n.value) || 1))));
        repExtra.push(h('span', { class: 'frow' }, n, h('span', { class: 'muted small' }, 'Tage nach Erledigen')));
      }
      parts.push(
        h('div', { class: 'fgrid' },
          field('Priorität', seg(PRIO_LEVELS.map(([v]) => [v, prioMark(v, true)]), prioLevel(t), (v) => set(() => (t.prio = v)), 'ed-prio',
            PRIO_LEVELS.map(([v, label]) => `${v} – ${label}`))),
          field('Vorgenommen für', due, ...timeBits, t.due ? clearBtn(() => ((t.due = ''), (t.dueTime = ''), syncRemind(t))) : null),
          field('Erinnerung', ...remindBits),
          field('Wiederholung', rep, ...repExtra),
          field('Deadline', dl, t.deadline ? clearBtn(() => (t.deadline = '')) : null,
            t.deadline ? h('span', { class: `m-deadline small ${deadlineClass(t.deadline)}`, id: 'ed-deadline-info' }, fmtDeadline(t.deadline)) : null)),
        t.remind ? h('p', { class: 'muted small' }, 'Erinnerung als Hinweis oben in der App; in der Handy-App zusätzlich als Benachrichtigung.') : null
      );
    }

    // Teilschritte: offene oben, abgehakte darunter in einer einklappbaren Gruppe.
    const stepRow = ([s, i]) => {
      const txt = h('input', { type: 'text', value: s.text, 'aria-label': 'Teilschritt' });
      txt.oninput = () => {
        s.text = txt.value;
        saveLater(t);
      };
      return h('li', { class: s.done ? 'done' : '' },
        h('button', { class: 'tcheck mini' + (s.done ? ' on' : ''), type: 'button', 'aria-label': 'Teilschritt erledigt', 'aria-pressed': String(!!s.done),
          onclick: () => set(() => (s.done = !s.done)) }, checkSvg(t.id + i, s.done)),
        txt,
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Teilschritt löschen', onclick: () => set(() => t.steps.splice(i, 1)) }, '×'));
    };
    const rows = t.steps.map((s, i) => [s, i]);
    const doneRows = rows.filter(([s]) => s.done);
    const steps = h('ul', { class: 'steps', id: 'ed-steps' }, rows.filter(([s]) => !s.done).map(stepRow));
    const doneSteps = doneRows.length ? doneGroup(doneRows.map(stepRow)) : null;
    const newStep = h('input', { type: 'text', id: 'ed-new-step', placeholder: 'Teilschritt hinzufügen …', enterkeyhint: 'done' });
    const stepForm = h('form', { class: 'frow', onsubmit: async (e) => {
      e.preventDefault();
      if (!newStep.value.trim()) return;
      await set(() => t.steps.push({ text: newStep.value.trim(), done: false }));
      document.getElementById('ed-new-step')?.focus();
    } }, newStep);

    const note = h('textarea', { id: 'ed-note', placeholder: 'Notiz …' });
    note.value = t.note;
    note.oninput = () => {
      t.note = note.value;
      saveLater(t);
    };
    // Beim Schließen (oder Wechsel) übernehmen, was noch in den Feldern steht – ohne Enter.
    commitOpen = () => {
      if (!note.isConnected) return;
      let changed = false;
      if (note.value !== t.note) ((t.note = note.value), (changed = true));
      if (title.value !== t.title) ((t.title = title.value), (changed = true));
      const txt = newStep.value.trim();
      if (txt) {
        t.steps.push({ text: txt, done: false });
        newStep.value = '';
        changed = true;
      }
      if (changed && !timers.has(t.id)) timers.set(t.id, 0);
    };

    const del = h('button', { class: 'btn small danger', type: 'button', id: 'ed-delete' }, 'Aufgabe löschen');
    del.onclick = async () => {
      if (!del.dataset.sure) {
        del.dataset.sure = '1';
        del.textContent = 'Wirklich löschen?';
        return;
      }
      clearTimeout(timers.get(t.id));
      timers.delete(t.id);
      const before = clone(t);
      await db.remove(COLL, t.id);
      tasks = tasks.filter((x) => x.id !== t.id);
      openId = null;
      draw();
      showToast('Gelöscht', async () => {
        await db.put(COLL, dataOf(before), before.id);
        tasks.push(before);
        draw();
      });
    };

    const info = [`Erstellt ${new Date(t.createdAt).toLocaleDateString('de-DE')}`];
    if (t.doneLog.length) info.push(`${t.doneLog.length}× erledigt, zuletzt ${fmtDue(t.doneLog[t.doneLog.length - 1])}`);
    parts.push(
      h('div', { class: 'field' }, h('label', {}, 'Teilschritte'), steps, stepForm, doneSteps,
        t.steps.length ? h('label', { class: 'check small', for: 'ed-steps-show' },
          h('input', { type: 'checkbox', id: 'ed-steps-show', checked: !t.stepsHidden, onchange: (e) => set(() => (t.stepsHidden = !e.target.checked)) }),
          'Teilschritte in der Liste zeigen') : null),
      h('div', { class: 'field' }, h('label', { for: 'ed-note' }, 'Notiz'), note),
      h('div', { class: 'row' }, del, h('span', { class: 'muted small grow' }, info.join(' · ')),
        h('button', { class: 'btn small', type: 'button', id: 'ed-close', onclick: closeEditor }, 'Schließen')));
    return h('div', { class: 'tedit', id: 'editor', onclick: (e) => e.stopPropagation() }, parts);
  }

  // Neu laden, wenn der Abgleich Daten gebracht hat (nicht während getippt wird).
  const unsub = sync.onSyncState((st) => {
    if (!root.isConnected) return unsub();
    if (st.status === 'ok' && !todoDemo() && !root.contains(document.activeElement) && !timers.size) load();
  });
  load();
  return root;
}

// ---------- Beispieldaten ----------
export function demoData() {
  const t0 = logicalToday();
  const now = Date.now();
  const d = (n) => addDays(t0, n);
  let k = 0;
  const T = (title, list, over = {}) => ({ ...newTask({ title, list, order: k * 1000 }), id: 'demo-' + k++, ...over });
  const steps = (...xs) => xs.map(([text, done]) => ({ text, done: !!done }));
  const lists = TODO_LISTS.map((l, i) => ({ id: l.id, name: l.name, order: i }));
  const tasks = [
    T('Steuererklärung abgeben', 'privat', { prio: 5, due: d(-2), deadline: d(9), steps: steps(['Belege sammeln', 1], ['Elster ausfüllen'], ['Abschicken']), note: 'Frist verlängert bis Ende des Monats.' }),
    T('Geburtstagsgeschenk kaufen', 'privat', { prio: 4, due: d(3), deadline: d(5), remindBefore: 2, remind: d(1) + 'T' + REMIND_HOUR }),
    // heute und morgen, je einmal als Vorgenommen und Deadline (zum Prüfen von „(heute)“/„(morgen)“)
    T('Paket zur Post bringen', 'privat', { due: d(1), deadline: d(1) }),
    T('Bibliotheksbuch verlängern', 'privat', { due: t0, deadline: t0 }),
    T('Zahnarzttermin vereinbaren', 'privat', { due: t0, dueTime: '10:00' }),
    T('Joggen', 'privat', { due: t0, repeat: { type: 'wochentage', days: [0, 2, 4] }, doneLog: [d(-5), d(-3), d(-1)] }),
    T('Bewerbung überarbeiten', 'privat', { prio: 2, due: t0, deadline: d(1) }),
    T('Kfz-Versicherung kündigen', 'privat', { deadline: d(-1) }),
    T('Altes Fotoalbum digitalisieren', 'privat', { createdAt: now - 50 * DAY, touchedAt: now - 40 * DAY }),
    T('Pflanzen gießen', 'haushalt', { due: t0, repeat: { type: 'taeglich' }, doneLog: [d(-2), d(-1)] }),
    T('Bad putzen', 'haushalt', { due: d(2), repeat: { type: 'nach', n: 7 }, steps: steps(['Spiegel'], ['Waschbecken'], ['Boden']) }),
    T('Glühbirne im Flur tauschen', 'haushalt', { due: d(-1) }),
    T('Miete überweisen', 'haushalt', { prio: 5, due: d(4), repeat: { type: 'monatlich' } }),
    T('Wocheneinkauf', 'einkauf', { due: d(1), steps: steps(['Milch', 1], ['Brot'], ['Äpfel'], ['Kaffee']) }),
    T('Winterjacke kaufen', 'einkauf', { prio: 1, due: d(10) }),
    T('Japanisch lernen', 'privat', { horizon: 'irgendwann', createdAt: now - 45 * DAY }),
    T('Keller ausmisten', 'haushalt', { horizon: 'irgendwann' }),
    T('Neues Fahrrad', 'einkauf', { horizon: 'irgendwann', note: 'Gravelbike, max. 1.000 €' }),
    T('Reifen wechseln', 'privat', { done: true, doneAt: now - DAY }),
    T('Rechnung bezahlen', 'haushalt', { done: true, doneAt: now - 2 * 3600e3 }),
    T('Bücher zurückgeben', 'privat', { done: true, doneAt: now - 3 * DAY }),
  ];
  return { tasks, lists };
}
