// Gemeinsame Bausteine für Heute, Abendroutine und Kalender:
// Datenzugriff (mit Beispieldaten-Schalter), Zeitleiste, Ziele, Zeitblöcke, To-do-Auswahl.
// Bereich „plan“, ID = Datum: { goals: [{ id, text, done }], blocks: [{ id, title, from, to }], closedAt }.
// closedAt = Zeitpunkt, an dem die Abendroutine diesen Tag abgeschlossen hat.

import { h } from './ui.js';
import { store } from './store.js';
import { COLL as DAY_COLL, normalize } from './tracker.js';
import { COLL as TODO_COLL, loadTasks, loadLists, newTask, dataOf, checkSvg, suggestFor, fmtDue, demoData as todoDemo, addDays, logicalToday } from './todos.js';
import * as gcal from './gcal.js';
import { HABITS } from './config.js';

export const PLAN_COLL = 'plan';
export const MAX_GOALS = 3;
export { logicalToday, addDays };

const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const validDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && isoDay(parseDay(s)) === s;
export const fmtClock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const longDate = (day) => parseDay(day).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------- Daten (echt oder Beispieldaten) ----------
let demo = null; // { tag, plan, tasks, lists } – nur im Speicher der Seite, nie gespeichert oder abgeglichen
export const isDemo = () => !!demo;
export const demoTags = () => demo?.tag || null;
export function setDemo(on) {
  demo = on ? makeDemo() : null;
}

export const emptyPlan = () => ({ goals: [], blocks: [], closedAt: null });
export async function getPlan(day) {
  const p = demo ? demo.plan[day] : await store.get(PLAN_COLL, day);
  return { ...emptyPlan(), ...clone(p || {}) };
}
export async function savePlan(day, p) {
  if (demo) demo.plan[day] = clone(p);
  else await store.put(PLAN_COLL, clone(p), day);
}
export async function getDay(day) {
  return normalize(demo ? demo.tag[day] : await store.get(DAY_COLL, day));
}
/** Tracker-Eintrag eines Tages ändern, ohne andere Felder anzufassen. */
export async function updateDay(day, fn) {
  const d = await getDay(day);
  fn(d);
  if (demo) demo.tag[day] = clone(d);
  else await store.put(DAY_COLL, d, day);
}
export async function getTasks() {
  return demo ? demo.tasks : loadTasks();
}
export async function saveTask(t) {
  t.touchedAt = Date.now();
  if (demo) return;
  await store.put(TODO_COLL, dataOf(t), t.id);
}
export async function addTask(title, planned) {
  const lists = demo ? demo.lists : await loadLists();
  const t = { id: '', ...newTask({ title, list: lists[0]?.id || '', planned }) };
  if (demo) {
    t.id = 'demo-n' + uid();
    demo.tasks.push(t);
  } else t.id = await store.put(TODO_COLL, dataOf(t));
  return t;
}

/** Termine von `from` bis `to` (exkl.). Ergebnis { events, status, error }. */
export async function loadEvents(from, to) {
  if (demo) return { events: demoEvents(from, to), status: 'ok' };
  const status = gcal.status();
  if (status !== 'ok') return { events: [], status };
  try {
    return { events: await gcal.events(from, to), status };
  } catch (e) {
    return { events: [], status: e instanceof gcal.CalAuthError ? 'auth' : 'error', error: e.message };
  }
}

// ---------- Zeitleiste ----------
export const TL_START = 7;
export const TL_END = 24;
const PX = 44; // Höhe einer Stunde

const minOf = (t) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
/** Blockende „00:00“ = Mitternacht (24:00). */
const endMin = (t) => (t === '00:00' ? 1440 : minOf(t));

/** Nebeneinander legen, was sich überschneidet (Spalten pro Gruppe). */
function layout(items) {
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  let group = [], groupEnd = -1;
  const flush = () => {
    const cols = [];
    group.forEach((it) => {
      let c = cols.findIndex((end) => end <= it.s);
      if (c < 0) c = cols.push(0) - 1;
      cols[c] = it.e;
      it.col = c;
    });
    group.forEach((it) => (it.cols = cols.length));
    group = [];
  };
  for (const it of items) {
    if (it.s >= groupEnd) flush();
    group.push(it);
    groupEnd = Math.max(groupEnd, it.e);
  }
  flush();
  return items;
}

/**
 * Senkrechte Zeitleiste 7–24 Uhr. Termine blau, eigene Blöcke lila, ganztägige oben, rote Linie „jetzt“.
 * onBlock(block) beim Antippen eines Blocks.
 */
export function timeline(day, events, blocks, { onBlock, compact = false } = {}) {
  const dayStart = parseDay(day);
  const dayEnd = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1);
  const lo = TL_START * 60, hi = TL_END * 60;
  const allDay = [], early = [], items = [];
  for (const ev of gcal.onDay(events, day)) {
    if (ev.allDay) {
      allDay.push(ev);
      continue;
    }
    const s = ev.start <= dayStart ? 0 : ev.start.getHours() * 60 + ev.start.getMinutes();
    const e = ev.end >= dayEnd ? 1440 : ev.end.getHours() * 60 + ev.end.getMinutes();
    if (e <= lo && s < lo) early.push(ev);
    else items.push({ kind: 'ev', ev, s: Math.max(lo, s), e: Math.min(hi, Math.max(e, s + 15)), label: `${fmtClock(ev.start)}–${fmtClock(ev.end)}` });
  }
  for (const b of blocks) {
    const s = minOf(b.from), e = endMin(b.to);
    if (s == null) continue;
    items.push({ kind: 'blk', b, s: Math.max(lo, s), e: Math.min(hi, Math.max(e ?? s + 60, s + 15)), label: `${b.from}–${b.to || '?'}` });
  }
  const px = compact ? 34 : PX;
  const y = (m) => ((m - lo) / 60) * px;
  const grid = h('div', { class: 'tl-grid', style: `height:${y(hi)}px` });
  for (let hr = TL_START; hr <= TL_END; hr++) {
    grid.append(h('div', { class: 'tl-hour', style: `top:${y(hr * 60)}px` }, h('span', {}, hr === 24 ? '0' : String(hr))));
  }
  for (const it of layout(items)) {
    const w = 100 / it.cols;
    const short = y(it.e) - y(it.s) < 36 ? ' short' : ''; // wenig Platz: Zeit und Titel in einer Zeile
    const style = `top:${y(it.s)}px;height:${Math.max(18, y(it.e) - y(it.s) - 2)}px;left:calc(${it.col * w}% + 2px);width:calc(${w}% - 4px)`;
    if (it.kind === 'ev') {
      grid.append(h('div', { class: 'tl-item ev' + short, style, title: `${it.label} ${it.ev.title}${it.ev.location ? ' · ' + it.ev.location : ''}` },
        h('span', { class: 'tl-t' }, it.label), h('span', { class: 'tl-n' }, it.ev.title)));
    } else {
      grid.append(h('button', { type: 'button', class: 'tl-item blk' + short + (it.b.habit ? ' habit' : ''), style, 'data-block': it.b.id, onclick: () => onBlock?.(it.b) },
        h('span', { class: 'tl-t' }, it.label), h('span', { class: 'tl-n' }, it.b.title || '(Block)')));
    }
  }
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (day === isoDay(now) && nowMin >= lo && nowMin <= hi) grid.append(h('div', { class: 'tl-now', style: `top:${y(nowMin)}px`, id: 'tl-now' }));
  const top = [...allDay.map((ev) => h('div', { class: 'tl-allday' }, ev.title)),
    ...early.map((ev) => h('div', { class: 'tl-allday' }, `${fmtClock(ev.start)} ${ev.title}`))];
  return h('div', { class: 'timeline' + (compact ? ' compact' : ''), id: 'timeline' }, top.length ? h('div', { class: 'tl-top' }, top) : null, grid);
}

// ---------- Ziele ----------
/** 1–3 Hauptziele zum Abhaken. save() nach jeder Änderung. */
export function goalsEditor(plan, save, idPrefix = 'goal') {
  const wrap = h('div', { class: 'goals', id: idPrefix + 's' });
  let timer = null;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  const draw = () => {
    const rows = plan.goals.map((g, i) => {
      const inp = h('input', { type: 'text', value: g.text, 'aria-label': `Ziel ${i + 1}`, maxlength: '120', class: g.done ? 'done' : '' });
      inp.oninput = () => {
        g.text = inp.value;
        later();
      };
      inp.onblur = () => {
        if (!g.text.trim()) {
          plan.goals.splice(plan.goals.indexOf(g), 1);
          draw();
        }
        save();
      };
      return h('div', { class: 'goal' + (g.done ? ' done' : '') },
        h('button', { type: 'button', class: 'tcheck' + (g.done ? ' on' : ''), 'aria-label': 'Ziel erreicht', 'aria-pressed': String(!!g.done),
          onclick: () => {
            g.done = !g.done;
            draw();
            save();
          } }, checkSvg('g' + g.id, g.done, g.done)),
        inp,
        h('button', { type: 'button', class: 'btn small x', 'aria-label': 'Ziel löschen', onclick: () => {
          plan.goals.splice(i, 1);
          draw();
          save();
        } }, '×'));
    });
    if (plan.goals.length < MAX_GOALS) {
      const add = h('input', { type: 'text', id: idPrefix + '-new', placeholder: plan.goals.length ? 'Noch ein Ziel …' : 'Was ist heute wichtig?', maxlength: '120' });
      rows.push(h('form', { class: 'goal add', onsubmit: (e) => {
        e.preventDefault();
        if (!add.value.trim()) return;
        plan.goals.push({ id: uid(), text: add.value.trim(), done: false });
        draw();
        save();
        document.getElementById(idPrefix + '-new')?.focus();
      } }, h('span', { class: 'goal-num hand' }, String(plan.goals.length + 1)), add));
    }
    wrap.replaceChildren(...rows);
  };
  draw();
  return wrap;
}

// ---------- Zeitblöcke ----------
const DURATIONS = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1,5 h'], [120, '2 h'], [180, '3 h']];
const MODE_KEY = 'dt_blockMode'; // „dauer“ oder „ende“: zuletzt gewählte Eingabe für das Blockende
const hm = (m) => (m >= 1440 ? '00:00' : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
const plusMin = (t, n) => hm(Math.min(1440, minOf(t) + n));

/** Auswahl „Gewohnheit“: setzt Titel und merkt sich die Gewohnheit (Feld habit). */
function habitSelect(value, onPick, id) {
  const sel = h('select', { class: 'bhabit', id, 'aria-label': 'Gewohnheit als Block' },
    h('option', { value: '' }, 'Gewohnheit …'),
    HABITS.map((hb) => h('option', { value: hb.id, selected: hb.id === value }, hb.label)));
  sel.onchange = () => onPick(HABITS.find((hb) => hb.id === sel.value) || null);
  return sel;
}

/**
 * Liste der eigenen Blöcke mit Bearbeiten/Löschen und Formular zum Hinzufügen.
 * Titel frei oder per Auswahl eine Gewohnheit; Ende als Uhrzeit oder als Dauer.
 */
export function blocksEditor(plan, save, { openId = null, onChange } = {}) {
  const wrap = h('div', { class: 'blocks', id: 'blocks' });
  let mode = localStorage.getItem(MODE_KEY) === 'ende' ? 'ende' : 'dauer';
  const changed = () => {
    plan.blocks.sort((a, b) => (a.from || '').localeCompare(b.from || ''));
    save();
    onChange?.();
  };
  const draw = () => {
    const rows = plan.blocks.map((b) => {
      const title = h('input', { type: 'text', value: b.title, 'aria-label': 'Block', maxlength: '80' });
      const from = h('input', { type: 'time', value: b.from, 'aria-label': 'von' });
      const to = h('input', { type: 'time', value: b.to, 'aria-label': 'bis' });
      title.onchange = () => {
        b.title = title.value.trim();
        if (b.habit && b.title !== HABITS.find((x) => x.id === b.habit)?.label) delete b.habit;
        changed();
      };
      from.onchange = () => {
        // Dauer bleibt gleich, wenn der Start verschoben wird
        const dur = b.from && b.to ? endMin(b.to) - minOf(b.from) : 60;
        b.from = from.value;
        if (b.from && dur > 0) b.to = plusMin(b.from, dur);
        draw();
        changed();
      };
      to.onchange = () => ((b.to = to.value), changed());
      const hsel = habitSelect(b.habit || '', (hb) => {
        if (hb) [b.habit, b.title] = [hb.id, hb.label];
        else delete b.habit;
        draw();
        changed();
      });
      const dur = b.from && b.to ? endMin(b.to) - minOf(b.from) : 0;
      return h('div', { class: 'brow' + (b.id === openId ? ' focus' : '') + (b.habit ? ' habit-blk' : ''), 'data-block': b.id },
        h('div', { class: 'brow-line' }, from, h('span', { class: 'muted' }, '–'), to,
          dur > 0 ? h('span', { class: 'bdur muted small' }, fmtDur(dur)) : null,
          h('button', { type: 'button', class: 'btn small x', 'aria-label': 'Block löschen', onclick: () => {
            plan.blocks = plan.blocks.filter((x) => x !== b);
            draw();
            changed();
          } }, '×')),
        h('div', { class: 'brow-line' }, hsel, title));
    });

    // Neuer Block
    let habit = null;
    const title = h('input', { type: 'text', id: 'block-title', placeholder: 'Neuer Block, z. B. Termin vorbereiten', maxlength: '80' });
    const hsel = habitSelect('', (hb) => {
      habit = hb;
      if (hb) title.value = hb.label;
    }, 'block-habit');
    title.oninput = () => {
      if (habit && title.value !== habit.label) {
        habit = null;
        hsel.value = '';
      }
    };
    const from = h('input', { type: 'time', id: 'block-from', 'aria-label': 'von' });
    const to = h('input', { type: 'time', id: 'block-to', 'aria-label': 'bis' });
    const dur = h('select', { id: 'block-dur', 'aria-label': 'Dauer' }, DURATIONS.map(([m, l]) => h('option', { value: m, selected: m === 60 }, l)));
    const modeSeg = h('div', { class: 'tseg small bmode', id: 'block-mode' },
      [['dauer', 'Dauer'], ['ende', 'bis']].map(([v, l]) => h('button', { type: 'button', class: v === mode ? 'on' : '', 'data-mode': v, onclick: () => {
        mode = v;
        localStorage.setItem(MODE_KEY, v);
        draw();
        document.getElementById(v === 'dauer' ? 'block-dur' : 'block-to')?.focus();
      } }, l)));
    const err = h('span', { class: 'msg error small' });
    rows.push(h('form', { class: 'brow add', onsubmit: (e) => {
      e.preventDefault();
      if (!from.value || !title.value.trim()) return (err.textContent = 'Startzeit und Titel oder Gewohnheit angeben.');
      const end = mode === 'dauer' ? plusMin(from.value, Number(dur.value)) : to.value || plusMin(from.value, 60);
      const b = { id: uid(), title: title.value.trim(), from: from.value, to: end };
      if (habit) b.habit = habit.id;
      plan.blocks.push(b);
      draw();
      changed();
    } },
    h('div', { class: 'brow-line' }, from, modeSeg, mode === 'dauer' ? dur : to),
    h('div', { class: 'brow-line' }, hsel, title, h('button', { type: 'submit', class: 'btn small', id: 'block-add' }, '＋')),
    err));
    wrap.replaceChildren(...rows);
  };
  draw();
  return wrap;
}
const fmtDur = (m) => (m < 60 ? `${m} min` : `${(m / 60).toLocaleString('de-DE', { maximumFractionDigits: 2 })} h`);

// ---------- To-do-Auswahl ----------
/**
 * Aufgaben für Tag D auswählen: oben die gewählten, darunter der Vorschlag in Gruppen.
 * Antippen wählt aus bzw. ab (Feld `planned`).
 */
export function todoPicker(D, tasks, { onChange } = {}) {
  const wrap = h('div', { class: 'picker', id: 'picker' });
  let showRest = false;
  const toggle = async (t) => {
    t.planned = t.planned === D ? '' : D;
    await saveTask(t);
    draw();
    onChange?.();
  };
  const row = (t) => {
    const on = t.planned === D;
    const meta = [];
    if (t.due) meta.push(h('span', { class: 'm-due' + (t.due < logicalToday() ? ' overdue' : '') }, fmtDue(t.due)));
    if (t.prio === 'hoch') meta.push(h('span', { class: 'm-prio hoch' }, '!! Hoch'));
    if (t.repeat?.type) meta.push(h('span', {}, '↻'));
    return h('li', {},
      h('button', { type: 'button', class: 'pick' + (on ? ' on' : ''), 'data-id': t.id, 'aria-pressed': String(on), onclick: () => toggle(t) },
        h('span', { class: 'tcheck mini' + (on ? ' on' : '') }, checkSvg('p' + t.id, on)),
        h('span', { class: 'ptitle-t' }, t.title || '(ohne Titel)'),
        meta.length ? h('span', { class: 'tmeta' }, meta) : null));
  };
  const draw = () => {
    const chosen = tasks.filter((t) => t.planned === D && !t.done);
    const groups = suggestFor(tasks, D);
    const parts = [h('div', { class: 'pgroup', id: 'picker-chosen' },
      h('div', { class: 'pg-title' }, `Ausgewählt (${chosen.length})`),
      chosen.length ? h('ul', {}, chosen.map(row)) : h('p', { class: 'muted small' }, 'Noch nichts ausgewählt. Tippe unten Aufgaben an.'))];
    for (const [title, list] of groups) {
      const rest = title === 'Rest';
      parts.push(h('div', { class: 'pgroup', 'data-group': title },
        h('div', { class: 'pg-title' }, `${title} (${list.length})`,
          rest ? h('button', { type: 'button', class: 'link small', id: 'picker-rest', onclick: () => ((showRest = !showRest), draw()) }, showRest ? 'ausblenden' : 'anzeigen') : null),
        !rest || showRest ? h('ul', {}, list.map(row)) : null));
    }
    const inp = h('input', { type: 'text', id: 'picker-new', placeholder: 'Neue Aufgabe direkt einplanen …' });
    parts.push(h('form', { class: 'addform', onsubmit: async (e) => {
      e.preventDefault();
      if (!inp.value.trim()) return;
      tasks.push(await addTask(inp.value.trim(), D));
      draw();
      onChange?.();
      document.getElementById('picker-new')?.focus();
    } }, inp, h('button', { class: 'btn primary', type: 'submit' }, '＋')));
    wrap.replaceChildren(...parts);
  };
  draw();
  return wrap;
}

// ---------- Beispieldaten ----------
function makeDemo() {
  const t0 = logicalToday();
  const t1 = addDays(t0, 1);
  const { tasks, lists } = todoDemo();
  const plan = (title) => tasks.find((t) => t.title === title);
  ['Zahnarzttermin vereinbaren', 'Pflanzen gießen', 'Bewerbung überarbeiten', 'Glühbirne im Flur tauschen'].forEach((x) => (plan(x).planned = t0));
  plan('Geburtstagsgeschenk kaufen').planned = t1;
  const zahn = plan('Zahnarzttermin vereinbaren');
  zahn.done = true;
  zahn.doneAt = Date.now() - 3600e3;
  const tag = {
    [addDays(t0, -1)]: { sleep: '23:20', habits: { aufstehen: 'voll', sport: 'voll' }, mood: 3.4, energy: 3 },
    [t0]: { habits: { aufstehen: 'voll', rausgehen: 'halb', kochen: 'voll', lesen: 'voll' }, wake: '06:55', mood: 3.8, energy: 3.2, text: 'Produktiver Tag', moments: [] },
  };
  const planData = {
    [t0]: {
      goals: [{ id: 'g1', text: 'Bewerbung fertig machen', done: true }, { id: 'g2', text: '30 Minuten lesen', done: false }, { id: 'g3', text: 'Vor 23 Uhr ins Bett', done: false }],
      blocks: [{ id: 'b1', title: 'Fokus: Bewerbung', from: '09:00', to: '11:30' }, { id: 'b2', title: 'Sport', from: '18:00', to: '19:00' }, { id: 'b3', title: 'Lesen', from: '21:30', to: '22:15' }],
      closedAt: null,
    },
    [t1]: { goals: [{ id: 'g4', text: 'Geschenk besorgen', done: false }], blocks: [{ id: 'b4', title: 'Einkaufen', from: '17:00', to: '18:00' }], closedAt: null },
  };
  return { tag, plan: planData, tasks, lists };
}

/** Beispieltermine: feste Muster je Wochentag, damit jede Woche gefüllt aussieht. */
export function demoEvents(from, to) {
  const out = [];
  const at = (day, hm) => {
    const d = parseDay(day);
    const [hh, mm] = hm.split(':').map(Number);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm);
  };
  const ev = (day, title, s, e, extra = {}) => out.push({ id: `demo|${day}|${title}`, title, location: '', allDay: false, start: at(day, s), end: at(day, e), cal: 'Beispiel', ...extra });
  const allDay = (day, title) => out.push({ id: `demo|${day}|${title}`, title, location: '', allDay: true, start: parseDay(day), end: parseDay(addDays(day, 1)), cal: 'Beispiel' });
  for (let day = from; day < to; day = addDays(day, 1)) {
    const wd = (parseDay(day).getDay() + 6) % 7;
    if (wd < 5) ev(day, 'Team-Besprechung', '08:00', '08:30');
    if (wd === 0 || wd === 3) ev(day, 'Telefonat Vermieter', '10:00', '10:30');
    if (wd === 1) ev(day, 'Arzttermin', '15:30', '16:15');
    if (wd === 2) ev(day, 'Mittagessen mit Kollegen', '12:30', '13:30');
    if (wd === 3) allDay(day, 'Müllabfuhr');
    if (wd === 4) ev(day, 'Kino', '20:15', '22:30');
    if (wd === 5) ev(day, 'Brunch', '10:30', '12:30');
    if (wd === 6) allDay(day, 'Familienbesuch');
    if (wd === 4 || wd === 6) ev(day, 'Yoga', '18:00', '19:00');
  }
  return out.sort((a, b) => a.start - b.start);
}
