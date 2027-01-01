// Routinen (Zahnseide, 3 Min. Zähne putzen …): getrennt von den großen im Tracker, ohne Punkte.
// Bereich „mini“: ein Eintrag pro Routine { name, part (Kategorie), days [0–6, 0 = Mo], remind 'HH:MM' | '', timer Minuten,
// goals [{ from, goal }] (Wochenziel ab Datum: 0 = jeden Tag, 1–6 = so oft pro Woche; fehlt = jeden Tag),
// rdays (Erinnerungstage bei Wochenziel), since, until (erster Tag, an dem sie nicht mehr gilt), kept (Frage „sitzt“ abgelehnt), createdAt }.
// Bereich „minitag“, ID = Datum: { done [IDs], due [IDs] }. due = was täglich an dem Tag dran war, damit spätere
// Änderungen (andere Wochentage) alte Tage nicht verfälschen.
// Bereich „minigruppe“: selbst angelegte Kategorien { name, order, gone }; part = ID der Kategorie. Die Startkategorien
// (GROUPS) gelten, bis ein Eintrag mit ihrer ID gespeichert ist.
// Erinnerungen am Handy: Java-Baustein MiniReminder. Adressen: #mini, #mini/neu, #mini/kategorien, #mini/<id>;
// Monat: #tracker/klein/<JJJJ-MM> (minimonat.js).

import { h } from './ui.js';
import { store, onChange } from './store.js';
import { demoState } from './demo.js';
import { randomId } from './crypto.js';
import { checkSvg, logicalToday, addDays, DAY_START_HOUR } from './todos.js';
import { hatch } from './pen.js';
import { isApp, plugin } from './native.js';

export const MINI_COLL = 'mini';
export const MINI_DAY_COLL = 'minitag';
export const MINI_GROUP_COLL = 'minigruppe';
// Startkategorien: ID, Name, vorgeschlagene Uhrzeit für die Erinnerung
const GROUPS = [['morgens', 'Morgens', '08:00'], ['zwischen', 'Zwischendurch', '14:00'], ['abends', 'Abends', '22:00']];
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const TIMERS = [0, 1, 2, 3, 5, 10];
const QUOTA_DAYS = 30;
const QUOTA_WEEKS = 4; // Quote der Wochenziele: so viele abgeschlossene Wochen
const WEEK_GOALS = [1, 2, 3, 4, 5, 6];
const SETTLED = 0.9; // ab dieser Quote (über volle 30 Tage) fragt die App, ob die Erinnerung weg kann
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
// Alle Routinen starten an diesem Tag, auch früher angelegte. Haken von davor bleiben gespeichert, werden aber nicht gezeigt.
const MINI_START = '2027-01-01';
// Von Anfang an dabei, bis man es in der App ändert oder löscht (dann gilt der gespeicherte Eintrag mit dieser ID).
// Lesen war bis Dezember 2026 eine Spalte im Tracker.
const PRESETS = [['lesen', { name: 'Lesen', part: 'abends', since: MINI_START }]];
const clone = (x) => JSON.parse(JSON.stringify(x));

const weekday = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
};

const mondayOf = (day) => addDays(day, -weekday(day));

// ---------- Daten ----------
const DEMO_DAYS = 400; // Beispieldaten reichen so weit zurück; in den Monatsansichten auch so weit voraus
/** Beispielhaken eines Tages: jede Gewohnheit wird jeden x-ten Tag ausgelassen. */
function demoTicks(habits, day, only) {
  const skip = { 'demo-zahn1': 7, 'demo-wasser': 23, 'demo-dehnen': 4, 'demo-seide': 2, 'demo-zahn2': 5, 'demo-lesen': 3 };
  const n = Math.round(Date.parse(day) / 864e5);
  const due = dueOn(habits, null, day);
  // Wochenziele: an festen Wochentagen, jede zweite (Laufen) bzw. vierte Woche (Anrufen) fehlt etwas
  const week = Math.floor((n + 3) / 7);
  const on = { 'demo-laufen': week % 2 ? [0, 2, 5] : [1, 4], 'demo-anruf': week % 4 ? [6] : [] };
  const weekly = only ? [] : weeklyOn(habits, day).filter((x) => on[x.id]?.includes(weekday(day)));
  return { due: due.map((x) => x.id), done: [...due.filter(only || ((x) => n % skip[x.id] !== 0)), ...weekly].map((x) => x.id) };
}
const demo = () => demoState('mini', () => {
  const today = logicalToday();
  const def = (id, name, part, remind, over = {}) => norm(id, { name, part, remind, since: addDays(today, -DEMO_DAYS), ...over });
  const habits = [
    def('demo-zahn1', '3 Min. Zähne putzen', 'morgens', '08:00', { timer: 3 }),
    def('demo-wasser', 'Glas Wasser trinken', 'morgens', '08:00'),
    def('demo-dehnen', 'Kurz dehnen', 'zwischen', '14:00', { days: [1, 3, 5] }),
    def('demo-seide', 'Zahnseide', 'abends', '22:15'),
    def('demo-zahn2', '3 Min. Zähne putzen', 'abends', '22:15', { timer: 3 }),
    def('demo-lesen', 'Lesen', 'abends', ''),
    def('demo-laufen', 'Laufen', 'abends', '18:00', { goals: [{ from: '', goal: 3 }], rdays: [0, 2, 4, 6] }),
    def('demo-anruf', 'Freunde anrufen', 'abends', '', { goals: [{ from: '', goal: 1 }] }),
  ];
  const days = {};
  for (let i = 0; i <= DEMO_DAYS; i++) {
    const day = addDays(today, -i);
    days[day] = demoTicks(habits, day, i ? null : (x) => x.part === 'morgens');
  }
  return { habits, days, groups: startGroups() };
});
const startGroups = () => GROUPS.map(([id, name], i) => ({ id, name, order: i }));

const norm = (id, d) => ({
  id, name: d.name || '(ohne Namen)', part: d.part || '',
  days: d.days?.length ? d.days : ALL_DAYS, goals: d.goals || [], rdays: d.rdays?.length ? d.rdays : ALL_DAYS, remind: d.remind || '', timer: d.timer || 0,
  since: d.since || '', until: d.until || '', kept: !!d.kept, createdAt: d.createdAt || 0,
});

/** Kategorien in ihrer Reihenfolge: [{ id, name, order }]. */
const loadGroups = async () => (demo() ? demo().groups : realGroups());
async function realGroups() {
  const saved = new Map((await store.list(MINI_GROUP_COLL)).map((r) => [r.id, r.data]));
  const all = [...startGroups().filter((g) => !saved.has(g.id)), ...[...saved].filter(([, d]) => !d.gone).map(([id, d]) => ({ id, name: d.name, order: d.order }))];
  // Auf zwei Geräten gleichzeitig alles gelöscht: lieber eine Kategorie zu viel als keine
  return all.length ? all.sort((a, b) => a.order - b.order) : startGroups().slice(0, 1);
}
/** Liste speichern: neue Reihenfolge und Namen; gone = gelöschte ID. */
async function saveGroups(list, gone = '') {
  if (demo()) demo().groups = list.map((g, i) => ({ ...g, order: i }));
  else {
    await store.putMany(MINI_GROUP_COLL, [...list.map((g, i) => ({ id: g.id, data: { name: g.name, order: i } })), ...(gone ? [{ id: gone, data: { gone: true } }] : [])]);
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Reihenfolge: Kategorie, dann Uhrzeit der Erinnerung (ohne zuletzt), dann Anlegen. Nach Mitternacht zählt zum Abend.
 * Fehlt die Kategorie (gelöscht), gilt die erste. */
const timeKey = (x) => (x.remind ? (Number(x.remind.slice(0, 2)) < DAY_START_HOUR ? 'x' : '') + x.remind : 'z');
function sorted(list, groups) {
  const pos = new Map(groups.map((g, i) => [g.id, i]));
  return list.map((x) => (pos.has(x.part) ? x : { ...x, part: groups[0].id }))
    .sort((a, b) => pos.get(a.part) - pos.get(b.part) || timeKey(a).localeCompare(timeKey(b)) || a.createdAt - b.createdAt);
}

/** Gespeicherte Gewohnheiten und die mitgelieferten, die noch nicht geändert wurden. */
async function realHabits() {
  const recs = await store.list(MINI_COLL);
  const known = new Set(recs.map((r) => r.id));
  return [...recs.map((r) => norm(r.id, r.data)), ...PRESETS.filter(([id]) => !known.has(id)).map(([id, d]) => norm(id, d))]
    .map((x) => (x.since < MINI_START ? { ...x, since: MINI_START } : x));
}

/** Alle Gewohnheiten (auch beendete, für alte Tage) und Haken: { habits, groups, days: { [datum]: { done, due } } }.
 * month: für Monatsansichten; Beispieldaten füllen dort wie im großen Tracker auch die kommenden Tage. */
export async function loadMini({ month = false } = {}) {
  const groups = await loadGroups();
  if (demo()) return { habits: sorted(demo().habits, groups), groups, days: month ? demoAhead() : demo().days, demo: true };
  const [habits, ticks] = await Promise.all([realHabits(), store.list(MINI_DAY_COLL)]);
  return { habits: sorted(habits, groups), groups, days: Object.fromEntries(ticks.filter((r) => r.id >= MINI_START).map((r) => [r.id, r.data])) };
}

function demoAhead() {
  const { habits, days } = demo();
  const out = {};
  for (let i = 1; i <= DEMO_DAYS; i++) {
    const day = addDays(logicalToday(), i);
    out[day] = demoTicks(habits, day);
  }
  return { ...out, ...days };
}

/** Zählt der Tag schon für die Monatsquote? Heute erst, wenn etwas abgehakt ist. */
export const miniCounts = (data, day) => {
  const today = logicalToday();
  return data.demo || day < today || (day === today && !!miniShare(data, day)?.done);
};

/** Wochenziel an einem Tag: so oft pro Woche, 0 = jeden Tag. */
export const goalAt = (x, day) => x.goals.filter((g) => g.from <= day).at(-1)?.goal || 0;

const runs = (x, day) => x.since <= day && (!x.until || day < x.until);

/** Was ist an dem Tag dran (ohne Wochenziele)? Vergangene Tage mit Haken behalten ihren damaligen Stand. */
export function dueOn(habits, days, day) {
  const past = day < logicalToday() && days?.[day]?.due;
  if (past) return habits.filter((x) => past.includes(x.id) && !goalAt(x, day));
  return habits.filter((x) => runs(x, day) && !goalAt(x, day) && x.days.includes(weekday(day)));
}

/** Routinen mit Wochenziel, die an dem Tag gelten. */
export const weeklyOn = (habits, day) => habits.filter((x) => runs(x, day) && goalAt(x, day));

/** Stand der Woche (Mo–So), in der day liegt: { done, goal, start, closed }. goal 0 = kein Wochenziel.
 * start = angebrochene erste Woche, closed = Woche zählt für die Quote: volle Woche, vorbei oder schon geschafft
 * (all = auch kommende, für Beispieldaten). */
export function weekStat({ days }, x, day, all = false) {
  const monday = mondayOf(day);
  const sunday = addDays(monday, 6);
  const goal = goalAt(x, sunday);
  const done = ALL_DAYS.filter((i) => {
    const d = addDays(monday, i);
    return runs(x, d) && days[d]?.done?.includes(x.id);
  }).length;
  const start = x.since > monday;
  const full = goal > 0 && !start && !!goalAt(x, monday) && runs(x, sunday);
  return { done, goal, start, closed: full && (all || sunday < logicalToday() || done >= goal) };
}

/** Anteil über mehrere Wochen (Stände aus weekStat), höchstens das Ziel; null ohne zählende Woche. */
export function weekShare(stats) {
  const list = stats.filter((s) => s.closed);
  const goal = list.reduce((a, s) => a + s.goal, 0);
  return goal ? list.reduce((a, s) => a + Math.min(s.done, s.goal), 0) / goal : null;
}
/** Diese Woche (sobald geschafft) und die letzten abgeschlossenen. */
const lastWeeks = (x, days) => Array.from({ length: QUOTA_WEEKS + 1 }, (_, i) => weekStat({ days }, x, addDays(logicalToday(), -7 * i))).filter((s) => s.closed);

/** Geschafft an einem Tag: { done, due } oder null, wenn nichts dran war. */
export function miniShare({ habits, days }, day) {
  const due = dueOn(habits, days, day);
  if (!due.length) return null;
  const done = new Set(days[day]?.done || []);
  return { done: due.filter((x) => done.has(x.id)).length, due: due.length };
}

/** Anteil der letzten 30 Tage. Heute zählt erst, wenn es abgehakt ist. */
function quota(x, days) {
  const today = logicalToday();
  let due = 0, done = 0;
  for (let i = 0; i < QUOTA_DAYS; i++) {
    const day = addDays(today, -i);
    if (!dueOn([x], days, day).length) continue;
    const ok = !!days[day]?.done?.includes(x.id);
    if (!i && !ok) continue;
    due++;
    if (ok) done++;
  }
  return due ? done / due : null;
}

// Nacheinander speichern, damit bei schnellem Abhaken keine Haken verloren gehen.
let queue = Promise.resolve();
const enqueue = (fn) => (queue = queue.catch(() => {}).then(fn));

/** Haken setzen oder entfernen: ids an einem Tag. real = immer in die echten Daten (Haken aus der Benachrichtigung). */
export function tick(day, ids, on, real = false) {
  return enqueue(async () => {
    const d = !real && demo();
    const habits = d ? d.habits : await realHabits();
    const old = (d ? d.days[day] : await store.get(MINI_DAY_COLL, day)) || { done: [] };
    const done = new Set(old.done);
    ids.forEach((id) => (on ? done.add(id) : done.delete(id)));
    const next = { done: [...done], due: dueOn(habits, { [day]: old }, day).map((x) => x.id) };
    if (d) d.days[day] = next;
    else await store.put(MINI_DAY_COLL, next, day);
    window.dispatchEvent(new Event(CHANGED));
  });
}
const CHANGED = 'dt-mini';

async function saveHabit(x) {
  const { id, ...data } = clone(x);
  if (demo()) {
    const list = demo().habits;
    const i = list.findIndex((y) => y.id === id);
    if (i < 0) list.push(clone(x));
    else list[i] = clone(x);
  } else await store.put(MINI_COLL, data, id);
}

/** Löschen: ab heute weg, alte Tage bleiben im Tracker stehen. */
const endHabit = (x) => saveHabit({ ...x, until: logicalToday() });

// ---------- Timer (z. B. 3 Minuten Zähne putzen) ----------
// Läuft weiter, wenn man die Seite wechselt; am Ende wird von selbst abgehakt.
let timer = null; // { id, day, end, iv, lock }
const timerLeft = () => Math.max(0, Math.ceil((timer.end - Date.now()) / 1000));
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function stopTimer() {
  if (!timer) return;
  clearInterval(timer.iv);
  timer.lock?.release?.().catch(() => {});
  timer = null;
}
function startTimer(x, day) {
  stopTimer();
  const t = (timer = { id: x.id, day, end: Date.now() + x.timer * 60000 });
  t.iv = setInterval(() => {
    if (timerLeft() > 0) {
      document.querySelectorAll(`[data-timer="${CSS.escape(t.id)}"]`).forEach((el) => (el.textContent = `■ ${mmss(timerLeft())}`));
      return;
    }
    stopTimer();
    navigator.vibrate?.([300, 150, 300]);
    tick(t.day, [t.id], true);
  }, 250);
  // Bildschirm anlassen, solange der Timer läuft (nicht überall möglich)
  navigator.wakeLock?.request('screen').then((l) => (timer === t ? (t.lock = l) : l.release())).catch(() => {});
}

/** Neu laden bei Änderungen (eigene, Abgleich), solange das Element hängt. */
export function keepFresh(el, load) {
  const run = () => {
    if (el.isConnected) return load();
    window.removeEventListener(CHANGED, run);
    unsub();
  };
  const unsub = onChange((coll, source) => {
    if (source === 'sync' && [MINI_COLL, MINI_DAY_COLL, MINI_GROUP_COLL].includes(coll)) run();
  });
  window.addEventListener(CHANGED, run);
}

// ---------- Karte auf Heute und in der Abendroutine ----------
export function miniCard(day) {
  const card = h('div', { class: 'card c-mini', id: 'mini-card', hidden: true });
  async function load() {
    const data = await loadMini();
    const due = dueOn(data.habits, data.days, day);
    const weekly = weeklyOn(data.habits, day);
    const any = due.length + weekly.length;
    const done = new Set(data.days[day]?.done || []);
    // Vor dem Start, oder angelegt, aber heute nichts dran
    card.hidden = !any && ((!data.demo && day < MINI_START) || data.habits.some((x) => !x.until && x.since <= day));
    const head = h('div', { class: 'card-head' },
      h('h3', { class: 'hand' }, 'Routinen', due.length ? h('span', { class: 'count' }, ` ${due.filter((x) => done.has(x.id)).length}/${due.length}`) : null),
      h('a', { class: 'btn small', href: any ? '#mini' : '#mini/neu', id: 'mini-manage' }, any ? 'Ändern' : '＋ Anlegen'));
    if (!any) {
      card.replaceChildren(head, h('p', { class: 'muted small' }, 'Kleine Dinge wie Zahnseide, mit eigener Erinnerung.'));
      return;
    }
    card.replaceChildren(head, ...data.groups.map(({ id: part, name: label }) => {
      const list = due.filter((x) => x.part === part);
      if (!list.length) return null;
      return h('div', { class: 'mini-part' }, h('div', { class: 'mini-part-h muted small' }, label),
        h('ul', {}, list.map((x) => row(x, done.has(x.id)))));
    }).filter(Boolean), ...(weekly.length ? [h('div', { class: 'mini-part', id: 'mini-weekly' }, h('div', { class: 'mini-part-h muted small' }, 'Diese Woche'),
      h('ul', {}, weekly.map((x) => row(x, done.has(x.id), { ...weekStat(data, x, day), goal: goalAt(x, day) }))))] : []));
  }
  // week = Stand der Woche bei Routinen mit Wochenziel
  function row(x, on, week) {
    const running = timer?.id === x.id && timer.day === day;
    return h('li', { class: 'mini-row' + (week ? ' weekly' : on ? ' done' : ''), 'data-mini': x.id },
      h('button', { type: 'button', class: 'mini-tick', 'aria-pressed': String(on), onclick: () => {
        if (running) stopTimer();
        tick(day, [x.id], !on);
      } }, h('span', { class: 'tcheck mini' + (on ? ' on' : '') }, checkSvg(x.id, on)), h('span', { class: 'mini-name' }, x.name, week ? weekNote(week) : null)),
      x.timer && !on ? h('button', { type: 'button', class: 'chip mini-timer' + (running ? ' on' : ''), 'data-timer': running ? x.id : null, 'aria-label': running ? 'Timer stoppen' : `Timer ${x.timer} Minuten starten`,
        onclick: () => {
          if (running) stopTimer();
          else startTimer(x, day);
          load();
        } }, running ? `■ ${mmss(timerLeft())}` : `▶ ${mmss(x.timer * 60)}`) : null,
      week ? weekBar(week) : null,
      x.remind && !on && !week ? h('span', { class: 'muted small mini-at' }, x.remind) : null);
  }
  keepFresh(card, load);
  load();
  return card;
}

const weekNote = ({ done, goal, start }) => (done >= goal
  ? h('small', { class: 'mini-reached' }, 'Wochenziel geschafft ✓')
  : h('small', { class: 'muted' }, `noch ${goal - done}× bis Sonntag${start ? ' · Startwoche' : ''}`));
const weekBar = ({ done, goal }) => h('span', { class: 'mini-week', title: `Diese Woche ${done} von ${goal}` },
  h('span', { class: 'mini-pips', 'aria-hidden': 'true' }, Array.from({ length: goal }, (_, i) => h('i', { class: i < done ? 'on' : '' }))),
  h('b', {}, `${done}/${goal}`));

// ---------- Monatsseite im Tracker: ein Kreis pro Tag, so weit ausgemalt, wie geschafft ----------
export function miniDot(share, seed) {
  const el = h('span', { class: 'mini-dot' + (share.done ? ' some' : ''), title: `Routinen: ${share.done} von ${share.due}`, 'data-share': `${share.done}/${share.due}` });
  if (share.done) {
    const part = share.done / share.due;
    el.append(h('span', { class: 'mini-dot-fill', style: `height:${Math.round(part * 100)}%` }, hatch({ seed: `mini${seed}`, aspect: 1 / part, width: 1, density: 1.2 })));
  }
  return el;
}

// ---------- Seite unter „Mehr“ ----------
export async function miniSummary() {
  const data = await loadMini();
  const s = miniShare(data, logicalToday());
  if (s) return `Heute ${s.done} von ${s.due}`;
  const weekly = weeklyOn(data.habits, logicalToday()).map((x) => weekStat(data, x, logicalToday()));
  if (weekly.length) return `Wochenziele: ${weekly.filter((w) => w.done >= w.goal).length} von ${weekly.length}`;
  return !data.demo && logicalToday() < MINI_START ? 'Ab 1. Januar' : 'Zahnseide & Co. mit Erinnerung';
}

export function miniView(args = []) {
  const root = h('section', { class: 'minis', id: 'minis' }, h('p', { class: 'muted' }, 'Lade …'));
  (async () => {
    const data = await loadMini();
    if (args[0] === 'kategorien') {
      groupsPage(root, data);
      return;
    }
    const x = data.habits.find((y) => y.id === args[0] && !y.until);
    if (args[0] === 'neu' || x) return root.replaceChildren(form(x, data));
    const load = async () => overview(root, await loadMini());
    overview(root, data);
    keepFresh(root, load);
  })();
  return root;
}

function overview(root, { habits, days, groups }) {
  const today = logicalToday();
  const monday = addDays(today, -weekday(today));
  const active = habits.filter((x) => !x.until);
  const isWeekly = (x) => !!goalAt(x, today);
  const dot = (x, day) => {
    const on = !!days[day]?.done?.includes(x.id);
    if (!on && !dueOn([x], days, day).length) return h('span', { class: 'mw-dot none' });
    return h('span', { class: 'mw-dot' + (on ? ' on' : '') + (day > today ? ' future' : ''), title: on ? 'geschafft' : '' });
  };
  const rowOf = (x) => {
    const q = quota(x, days);
    return h('a', { class: 'mw-row', href: `#mini/${x.id}`, 'data-mini': x.id },
      h('span', { class: 'mw-name' }, x.name, h('small', { class: 'muted' }, (x.since > today ? `ab ${x.since.slice(8)}.${x.since.slice(5, 7)}. · ` : '') + (x.remind ? `Erinnerung ${x.remind}` : 'ohne Erinnerung'))),
      ...ALL_DAYS.map((i) => dot(x, addDays(monday, i))),
      h('span', { class: 'mw-q muted' }, q == null ? '–' : `${Math.round(q * 100)} %`));
  };
  const weekRow = (x) => {
    const w = weekStat({ days }, x, today);
    const q = weekShare(lastWeeks(x, days));
    return h('a', { class: 'mw-row', href: `#mini/${x.id}`, 'data-mini': x.id },
      h('span', { class: 'mw-name' }, x.name, h('small', { class: 'muted' }, `${w.goal}× pro Woche${x.remind ? ` · ${x.remind}` : ''}`)),
      ...ALL_DAYS.map((i) => h('span', days[addDays(monday, i)]?.done?.includes(x.id) ? { class: 'mw-dot on', title: 'geschafft' } : { class: 'mw-dot none' })),
      h('span', { class: 'mw-q' }, h('span', { class: w.done >= w.goal ? 'mini-reached' : '' }, `${w.done}/${w.goal}${w.done >= w.goal ? ' ✓' : ''}`),
        h('small', { class: 'muted', title: `Quote der letzten ${QUOTA_WEEKS} Wochen` }, q == null ? '–' : `${Math.round(q * 100)} %`)));
  };
  const share = (x) => (isWeekly(x) ? weekShare(lastWeeks(x, days)) : quota(x, days));
  // Erst fragen, wenn genug Zeit mit dem jetzigen Ziel vergangen ist
  const longEnough = (x) => (isWeekly(x) ? lastWeeks(x, days).length >= QUOTA_WEEKS
    : [x.since, x.goals.at(-1)?.from || ''].every((d) => d <= addDays(today, -QUOTA_DAYS)));
  const settled = active.find((x) => x.remind && !x.kept && longEnough(x) && share(x) >= SETTLED);
  const answer = async (patch) => {
    await saveHabit({ ...settled, ...patch });
    window.dispatchEvent(new Event(CHANGED));
  };
  root.replaceChildren(...[
    h('a', { class: 'pk-back', href: '#mehr' }, '‹ Mehr'),
    h('div', { class: 'pk-row' }, h('h2', {}, 'Routinen'), h('a', { class: 'btn small', href: '#mini/neu', id: 'mini-new' }, '＋ Neu')),
    h('p', { class: 'mini-links' }, h('a', { class: 'btn small', href: '#tracker/klein', id: 'mini-month-link' }, 'Monatstracker'), ' ',
      h('a', { class: 'btn small', href: '#mini/kategorien', id: 'mini-groups' }, 'Kategorien bearbeiten')),
    h('p', { class: 'muted small' }, 'Zählen nicht zu den Punkten. Antippen zum Ändern; abgehakt wird auf Heute oder in der Abendroutine.'),
    permissionHint(),
    settled ? h('div', { class: 'banner', id: 'mini-settled' }, h('b', {}, settled.name), ` sitzt: ${Math.round(share(settled) * 100)} % in ${isWeekly(settled) ? `${QUOTA_WEEKS} Wochen` : '30 Tagen'}. Erinnerung ausschalten?`,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', id: 'mini-settled-off', onclick: () => answer({ remind: '' }) }, 'Ausschalten'),
        h('button', { type: 'button', class: 'btn small', id: 'mini-settled-keep', onclick: () => answer({ kept: true }) }, 'Behalten'))) : null,
    active.length ? null : h('div', { class: 'card placeholder' }, 'Noch nichts angelegt, z. B. Zahnseide oder 3 Min. Zähne putzen.'),
    active.some(isWeekly) ? h('div', { class: 'card mw-card', id: 'mini-week-card' }, h('h3', {}, 'Wochenziele'),
      h('div', { class: 'mw-row mw-head muted small', 'aria-hidden': 'true' }, h('span', {}), ...WEEKDAYS.map((d) => h('span', {}, d)), h('span', { class: 'mw-q' }, 'Woche')),
      active.filter(isWeekly).map(weekRow)) : null,
    ...groups.map(({ id: part, name: label }) => {
      const list = active.filter((x) => x.part === part && !isWeekly(x));
      return list.length ? h('div', { class: 'card mw-card' }, h('h3', {}, label),
        h('div', { class: 'mw-row mw-head muted small', 'aria-hidden': 'true' }, h('span', {}), ...WEEKDAYS.map((d) => h('span', {}, d)), h('span', { class: 'mw-q' }, '30 T.')),
        list.map(rowOf)) : null;
    }),
  ].filter(Boolean));
}

/** In der App ohne Erlaubnis kommen keine Erinnerungen: darauf hinweisen. Am PC gibt es keine. */
function permissionHint() {
  if (!isApp()) return h('p', { class: 'muted small' }, 'Erinnerungen kommen nur in der App am Handy.');
  const el = h('p', { class: 'banner', hidden: true }, 'Benachrichtigungen sind nicht erlaubt. ', h('a', { href: '#einstellungen/hinweise' }, 'Einstellungen öffnen'));
  plugin('LocalNotifications')?.checkPermissions().then((r) => (el.hidden = r.display === 'granted')).catch(() => {});
  return el;
}

// ---------- Kategorien anlegen, umbenennen, sortieren, löschen ----------
function groupsPage(root, { groups, habits }) {
  let list = groups.map((g) => ({ ...g }));
  const count = (id) => habits.filter((x) => !x.until && x.part === id && !goalAt(x, logicalToday())).length;
  let sure = ''; // Kategorie, deren Löschen bestätigt werden muss
  const draw = () => {
    const move = (i, by) => {
      [list[i], list[i + by]] = [list[i + by], list[i]];
      saveGroups(list);
      draw();
    };
    const rows = list.map((g, i) => {
      const inp = h('input', { type: 'text', value: g.name, maxlength: '40', 'aria-label': 'Name der Kategorie', onchange: () => {
        const name = inp.value.trim();
        if (!name) return (inp.value = g.name);
        g.name = name;
        saveGroups(list);
      } });
      const n = count(g.id);
      return h('li', { class: 'mg-row', 'data-group': g.id }, inp,
        h('button', { type: 'button', class: 'btn small', 'aria-label': `${g.name} nach oben`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        h('button', { type: 'button', class: 'btn small', 'aria-label': `${g.name} nach unten`, disabled: i === list.length - 1, onclick: () => move(i, 1) }, '↓'),
        h('button', { type: 'button', class: 'btn small danger mg-del', 'aria-label': `${g.name} löschen`, disabled: list.length === 1, onclick: async () => {
          if (n && sure !== g.id) {
            sure = g.id;
            draw();
            return;
          }
          const rest = list.filter((y) => y !== g);
          for (const x of habits.filter((y) => y.part === g.id)) {
            x.part = rest[0].id;
            await saveHabit(x);
          }
          list = rest;
          await saveGroups(list, g.id);
          draw();
        } }, sure === g.id ? 'Löschen?' : '×'),
        sure === g.id ? h('p', { class: 'muted small mg-note' }, `${n === 1 ? 'Eine Routine kommt' : `${n} Routinen kommen`} dann nach „${list.find((y) => y !== g).name}“.`) : null);
    });
    const add = h('input', { type: 'text', id: 'mg-new', placeholder: 'Neue Kategorie', maxlength: '40', 'aria-label': 'Neue Kategorie' });
    root.replaceChildren(
      h('a', { class: 'pk-back', href: '#mini' }, '‹ Routinen'),
      h('h2', {}, 'Kategorien'),
      h('div', { class: 'card' }, h('ul', { class: 'mg-list' }, rows),
        h('form', { class: 'mg-add', onsubmit: async (e) => {
          e.preventDefault();
          if (!add.value.trim()) return;
          list.push({ id: randomId(), name: add.value.trim() });
          await saveGroups(list);
          draw();
          document.getElementById('mg-new').focus();
        } }, add, h('button', { type: 'submit', class: 'btn small', id: 'mg-add' }, '＋ Anlegen'))));
  };
  draw();
}

function form(old, { groups, habits }) {
  // Vorschlag für die Uhrzeit: wie die anderen in der Kategorie
  const suggest = (part) => habits.find((y) => !y.until && y.part === part && y.remind)?.remind || GROUPS.find(([id]) => id === part)?.[2] || '20:00';
  const first = groups.at(-1).id;
  const x = old ? clone(old) : norm(randomId(), { name: ' ', part: first, remind: suggest(first), since: logicalToday(), createdAt: Date.now() });
  if (!old) x.name = '';
  let timeTouched = !!old; // eigene Uhrzeit nicht mit dem Vorschlag der Kategorie überschreiben
  const name = h('input', { type: 'text', id: 'mini-name', value: x.name, maxlength: '60', placeholder: 'z. B. Zahnseide' });
  const err = h('div', { class: 'msg error', role: 'status' });
  const time = h('input', { type: 'time', id: 'mini-time', value: x.remind || suggest(x.part), 'aria-label': 'Uhrzeit der Erinnerung', oninput: () => (timeTouched = true) });
  let remindOn = !!x.remind;
  const today = logicalToday();
  const oldGoal = old ? goalAt(old, today) : 0;
  let goal = oldGoal;
  let lastGoal = oldGoal || 3;
  const remind = h('input', { type: 'checkbox', id: 'mini-remind', onchange: () => {
    remindOn = remind.checked;
    time.hidden = !remindOn;
    showParts();
  } });
  remind.checked = remindOn;
  time.hidden = !remindOn;
  // Auswahl aus Knöpfen; isOn/pick arbeiten auf x
  const chips = (id, opts, isOn, pick) => {
    const wrap = h('div', { class: 'chips', id, role: 'group' });
    const draw = () => wrap.replaceChildren(...opts.map(([v, label]) =>
      h('button', { type: 'button', class: 'chip' + (isOn(v) ? ' on' : ''), 'data-v': v, 'aria-pressed': String(isOn(v)), onclick: () => {
        pick(v);
        draw();
      } }, label)));
    draw();
    wrap.redraw = draw;
    return wrap;
  };
  const box = (...c) => h('div', {}, ...c);
  const group = box(h('label', {}, 'Kategorie'),
    chips('mini-part', groups.map((g) => [g.id, g.name]), (v) => x.part === v, (v) => {
      x.part = v;
      if (!timeTouched) time.value = suggest(v);
    }));
  const toggle = (list, v) => (list.includes(v) ? list.filter((d) => d !== v) : [...list, v].sort());
  const dayChips = WEEKDAYS.map((l, i) => [i, l]);
  const daysBox = box(h('label', {}, 'Wochentage'), chips('mini-days', dayChips, (v) => x.days.includes(v), (v) => (x.days = toggle(x.days, v))));
  const times = chips('mini-times', WEEK_GOALS.map((n) => [n, `${n}×`]), (v) => goal === v, (v) => (goal = lastGoal = v));
  const timesBox = box(h('label', {}, 'Wie oft pro Woche?'), times,
    h('p', { class: 'muted small' }, 'An welchen Tagen, ist egal. Die Woche geht von Montag bis Sonntag.'));
  const rdaysBox = box(h('label', {}, 'Erinnern an'), chips('mini-rdays', dayChips, (v) => x.rdays.includes(v), (v) => (x.rdays = toggle(x.rdays, v))),
    h('p', { class: 'muted small' }, 'Ist das Ziel erreicht, ist bis Montag Ruhe.'));
  const goalChips = chips('mini-goal', [[0, 'Jeden Tag'], [1, 'Pro Woche']], (v) => !!goal === !!v, (v) => {
    goal = v ? lastGoal : 0;
    times.redraw();
    showParts();
  });
  function showParts() {
    group.hidden = daysBox.hidden = !!goal;
    timesBox.hidden = !goal;
    rdaysBox.hidden = !goal || !remindOn;
  }
  showParts();
  const back = () => (location.hash = '#mini');
  const del = old && h('button', { type: 'button', class: 'btn danger', id: 'mini-delete', onclick: async () => {
    if (!del.dataset.sure) {
      del.dataset.sure = '1';
      del.textContent = 'Wirklich löschen?';
      return;
    }
    await endHabit(old);
    back();
  } }, 'Löschen');
  return h('form', { id: 'mini-form', onsubmit: async (e) => {
      e.preventDefault();
      x.name = name.value.trim();
      if (!x.name) return (err.textContent = 'Bitte einen Namen eingeben.');
      if (!goal && !x.days.length) return (err.textContent = 'Bitte mindestens einen Wochentag wählen.');
      if (remindOn && !time.value) return (err.textContent = 'Bitte eine Uhrzeit wählen.');
      if (goal && remindOn && !x.rdays.length) return (err.textContent = 'Bitte mindestens einen Tag für die Erinnerung wählen.');
      if (goal !== oldGoal) {
        // Ein Wochenziel gilt ab Montag dieser Woche, zurück auf täglich ab heute. Ältere Wochen behalten ihr Ziel.
        const from = !old ? '' : goal ? mondayOf(today) : today;
        x.goals = [...x.goals.filter((g) => g.from < from), { from, goal }];
        x.kept = false;
      }
      x.remind = remindOn ? time.value : '';
      if (x.remind && !old?.remind) x.kept = false;
      await saveHabit(x);
      back();
    } },
    h('a', { class: 'pk-back', href: '#mini' }, '‹ Routinen'),
    h('h2', {}, old ? 'Ändern' : 'Neue Routine'),
    h('div', { class: 'card' },
      h('label', { for: 'mini-name' }, 'Name'), name,
      h('label', {}, 'Ziel'), goalChips, timesBox, group, daysBox,
      h('label', { class: 'check mini-remind' }, remind, h('span', {}, 'Erinnern um'), time),
      rdaysBox,
      h('label', {}, 'Timer'),
      chips('mini-timer', TIMERS.map((m) => [m, m ? `${m} Min.` : 'ohne']), (v) => x.timer === v, (v) => (x.timer = v)),
      err,
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn primary', id: 'mini-save' }, 'Speichern'), h('a', { class: 'btn', href: '#mini' }, 'Abbrechen'), del)));
}

// ---------- Erinnerungen am Handy ----------
// Der Java-Baustein plant selbst weiter, auch wenn die App lange zu ist. Dort Abgehaktes holt die App beim Öffnen.
const M = () => plugin('MiniReminder');
let syncing = Promise.resolve();
export function syncReminders() {
  if (!isApp() || !M()) return Promise.resolve();
  return (syncing = syncing.then(async () => {
    const { actions = [] } = await M().takeActions();
    for (const a of actions) await tick(a.day, a.ids, true, true);
    // Immer die echten Daten, auch wenn gerade Beispieldaten gezeigt werden
    const today = logicalToday();
    const days = Object.fromEntries((await store.list(MINI_DAY_COLL)).map((r) => [r.id, r.data]));
    const items = sorted(await realHabits(), await realGroups()).filter((x) => x.remind && !x.until).map((x) => {
      const { id, name, remind, since } = x;
      const goal = goalAt(x, today);
      // ticked = Haken dieser Woche: der Baustein hört auf zu erinnern, sobald das Wochenziel erreicht ist
      const ticked = goal ? ALL_DAYS.map((i) => addDays(mondayOf(today), i)).filter((d) => days[d]?.done?.includes(id)) : [];
      return { id, name, time: remind, days: goal ? x.rdays : x.days, since, goal, ticked };
    });
    await M().configure({ items, day: today, done: days[today]?.done || [] });
  }).catch((e) => console.warn('Routinen: Erinnerungen übergeben fehlgeschlagen', e)));
}

/** Beim Start der App (nach dem Entsperren). */
export function initMini() {
  if (!isApp() || !M()) return;
  onChange((coll) => (coll === MINI_COLL || coll === MINI_DAY_COLL) && syncReminders());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && syncReminders());
  M().addListener('actions', syncReminders);
  syncReminders();
}
