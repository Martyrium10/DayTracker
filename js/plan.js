// Gemeinsame Bausteine für Heute, Abendroutine und Kalender:
// Datenzugriff (mit Beispieldaten-Schalter), Zeitleiste, Ziele, Zeitblöcke, To-do-Auswahl.
// Bereich „plan“, ID = Datum: { goals: [{ id, text, done }], blocks: [{ id, title, from, to }], closedAt }.
// closedAt = Zeitpunkt, an dem die Abendroutine diesen Tag abgeschlossen hat.

import { h } from './ui.js';
import { store } from './store.js';
import { COLL as DAY_COLL, normalize } from './tracker.js';
import { COLL as TODO_COLL, loadTasks, loadLists, newTask, dataOf, checkSvg, suggestFor, fmtDue, fmtDeadline, deadlineClass, prioUp, metaShown, todoDemo, addDays, logicalToday, isNight, weekday, DAY_START_HOUR, dayHint, prioLevel, prioMark } from './todos.js';
import * as gcal from './gcal.js';
import { habitsFor } from './config.js';
import { sortOn, withApart, firstList } from './listen.js';
import { demoOn, demoState } from './demo.js';

import { PRIO_LEVELS, PRIO_DEFAULT, REMIND_BEFORE, syncRemind } from './todos.js';

export const PLAN_COLL = 'plan';
export const MAX_GOALS = 3;
export { logicalToday, addDays, isNight, weekday, DAY_START_HOUR };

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
// Beispieldaten (Schalter in den Einstellungen): { tag, plan, tasks, lists } nur im Speicher der Seite.
const D = () => demoState('plan', makeDemo);
export const isDemo = () => demoOn();
export const demoTags = () => D()?.tag || null;

export const emptyPlan = () => ({ goals: [], blocks: [], closedAt: null });
export async function getPlan(day) {
  const p = D() ? D().plan[day] : await store.get(PLAN_COLL, day);
  return { ...emptyPlan(), ...clone(p || {}) };
}
export async function savePlan(day, p) {
  if (D()) D().plan[day] = clone(p);
  else await store.put(PLAN_COLL, clone(p), day);
}
export async function getDay(day) {
  return normalize(D() ? D().tag[day] : await store.get(DAY_COLL, day));
}
/** Tracker-Eintrag eines Tages ändern, ohne andere Felder anzufassen. */
export async function updateDay(day, fn) {
  const d = await getDay(day);
  fn(d);
  if (D()) D().tag[day] = clone(d);
  else await store.put(DAY_COLL, d, day);
}
export async function getTasks() {
  return D() ? D().tasks : loadTasks();
}
export async function saveTask(t) {
  t.touchedAt = Date.now();
  if (D()) return;
  await store.put(TODO_COLL, dataOf(t), t.id);
}
export const getLists = async () => withApart(D() ? D().lists : await loadLists());
/** Neue Aufgabe für Tag `planned`; over = weitere Felder (Liste, Priorität, Vorgenommen für, Erinnerung, Deadline). */
export async function addTask(title, planned, over = {}) {
  const t = { id: '', ...newTask({ title, planned, ...over, list: over.list || firstList(await getLists()) }) };
  syncRemind(t);
  if (D()) {
    t.id = 'demo-n' + uid();
    D().tasks.push(t);
  } else t.id = await store.put(TODO_COLL, dataOf(t));
  return t;
}

/** Termine von `from` bis `to` (exkl.). Ergebnis { events, status, error }. */
export async function loadEvents(from, to) {
  if (D()) return { events: demoEvents(from, to), status: 'ok' };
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
export function timeline(day, events, blocks, { onBlock, compact = false, selected = null } = {}) {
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
    if (s < lo && e != null && e <= lo && e > s) continue; // ganz vor 7 Uhr bzw. nach Mitternacht: außerhalb der Zeitleiste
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
    // wenig Platz: Titel und Zeit in einer Zeile. Großzügig, weil die Handy-Schrift größer eingestellt sein kann
    // (sonst wird bei 1-Stunden-Blöcken der Titel abgeschnitten).
    const short = y(it.e) - y(it.s) < 58 ? ' short' : '';
    const style = `top:${y(it.s)}px;height:${Math.max(18, y(it.e) - y(it.s) - 2)}px;left:calc(${it.col * w}% + 2px);width:calc(${w}% - 4px)`;
    if (it.kind === 'ev') {
      grid.append(h('div', { class: 'tl-item ev' + short, style, title: `${it.label} ${it.ev.title}${it.ev.location ? ' · ' + it.ev.location : ''}` },
        h('span', { class: 'tl-t' }, it.label), h('span', { class: 'tl-n' }, it.ev.title)));
    } else {
      grid.append(h('button', { type: 'button', class: 'tl-item blk' + short + (it.b.habit ? ' habit' : '') + (it.b.id === selected ? ' sel' : ''), style, 'data-block': it.b.id, onclick: () => onBlock?.(it.b) },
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
      const add = h('input', { type: 'text', id: idPrefix + '-new', placeholder: plan.goals.length ? 'Noch ein Ziel …' : idPrefix === 'ngoal' ? 'Was ist wichtig?' : 'Was ist heute wichtig?', maxlength: '120' });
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
const DURATIONS = [15, 30, 45, 60, 90, 120, 180];
const hm = (m) => (m >= 1440 ? '00:00' : `${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
const plusMin = (t, n) => hm(Math.min(1440, Math.max(0, minOf(t) + n)));
const fmtDur = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
const durOf = (b) => (b.from && b.to ? endMin(b.to) - minOf(b.from) : 0);

/**
 * Start – Ende · Dauer in einer Zeile. Ende und Dauer rechnen sich gegenseitig aus;
 * wird der Start verschoben, bleibt der zuletzt geänderte der beiden Werte fest.
 * b: { from, to, last: 'ende' | 'dauer' } wird direkt geändert; onChange nach jeder Änderung.
 */
function timeRow(b, onChange, idp = '') {
  const from = h('input', { type: 'time', value: b.from || '', 'aria-label': 'Start', id: idp && idp + '-from' });
  const to = h('input', { type: 'time', value: b.to || '', 'aria-label': 'Ende', id: idp && idp + '-to' });
  const dur = h('select', { 'aria-label': 'Dauer', class: 'bdur', id: idp && idp + '-dur' });
  const fillDur = () => {
    const d = durOf(b);
    const opts = [...new Set([...DURATIONS, ...(d > 0 ? [d] : [])])].sort((x, y) => x - y);
    dur.replaceChildren(h('option', { value: '', selected: d <= 0 }, 'Dauer'), ...opts.map((m) => h('option', { value: m, selected: m === d }, fmtDur(m))));
  };
  fillDur();
  from.onchange = () => {
    const d = durOf(b) || b.pendingDur || 60;
    const end = b.to;
    b.from = from.value;
    if (!b.from) return onChange();
    if (b.last === 'ende' && end && endMin(end) > minOf(b.from)) b.to = end; // Ende bleibt, Dauer passt sich an
    else b.to = plusMin(b.from, d); // Dauer bleibt, Ende wandert mit
    to.value = b.to;
    fillDur();
    onChange();
  };
  to.onchange = () => {
    b.to = to.value;
    b.last = 'ende';
    fillDur();
    onChange();
  };
  dur.onchange = () => {
    if (!dur.value) return;
    b.last = 'dauer';
    if (!b.from) b.pendingDur = Number(dur.value);
    else {
      b.to = plusMin(b.from, Number(dur.value));
      to.value = b.to;
    }
    fillDur();
    onChange();
  };
  return h('div', { class: 'btime' }, from, h('span', { class: 'muted' }, '–'), to, h('span', { class: 'muted' }, '·'), dur);
}

/**
 * Inhalt als ein Feld: freier Text, rechts ▾ mit den Gewohnheiten.
 * onPick({ title, habit }) bei jeder Änderung (habit = ID, wenn eine Gewohnheit gewählt ist).
 */
function contentCombo({ title = '', habit = '' } = {}, onPick, { habits, id, placeholder = 'Inhalt' } = {}) {
  const inp = h('input', { type: 'text', value: title, maxlength: '80', placeholder, id, 'aria-label': 'Inhalt', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false' });
  const list = h('ul', { class: 'combo-list', role: 'listbox', hidden: true });
  const wrap = h('div', { class: 'combo' + (habit ? ' is-habit' : '') });
  let cur = habit;
  const close = () => {
    list.hidden = true;
    inp.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
  };
  const outside = (e) => !wrap.contains(e.target) && close();
  const pick = (hb) => {
    cur = hb.id;
    inp.value = hb.label;
    wrap.classList.add('is-habit');
    close();
    onPick({ title: hb.label, habit: hb.id });
  };
  const open = () => {
    list.replaceChildren(...habits.map((hb) => h('li', { role: 'option', 'data-habit': hb.id, class: hb.id === cur ? 'on' : '', tabindex: '-1',
      onclick: () => pick(hb), onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), pick(hb));
        if (e.key === 'ArrowDown') (e.preventDefault(), e.target.nextElementSibling?.focus());
        if (e.key === 'ArrowUp') (e.preventDefault(), (e.target.previousElementSibling || inp).focus());
        if (e.key === 'Escape') (close(), inp.focus());
      } }, hb.label)));
    list.hidden = false;
    inp.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
  };
  inp.oninput = () => {
    if (cur && inp.value !== habits.find((x) => x.id === cur)?.label) {
      cur = '';
      wrap.classList.remove('is-habit');
    }
  };
  inp.onchange = () => onPick({ title: inp.value.trim(), habit: cur });
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      open();
      list.firstElementChild?.focus();
    }
    if (e.key === 'Escape') close();
  };
  const arrow = h('button', { type: 'button', class: 'combo-btn', 'aria-label': 'Gewohnheit wählen', tabindex: '-1', id: id && id + '-arrow',
    onclick: () => (list.hidden ? open() : close()) }, '▾');
  wrap.append(inp, arrow, list);
  wrap.input = inp;
  return wrap;
}

/**
 * Zeitblöcke planen: eine feste Eingabezeile oben (Start – Ende · Dauer, Inhalt) und darunter die Zeitleiste.
 * „Speichern“ legt den Block an, die Zeile ist danach wieder leer. Antippen eines Blocks in der Zeitleiste
 * hebt ihn hervor und holt seine Werte in die Zeile (Speichern, Abbrechen, Löschen).
 * state = { open, editId } gehört dem Aufrufer, damit er beim Neuzeichnen erhalten bleibt.
 */
export function blockPlanner(day, events, plan, save, state, { compact = false, collapsible = false, onChange } = {}) {
  const root = h('div', { class: 'planner' });
  if (!collapsible) state.open = true;
  const draw = () => {
    const parts = [];
    if (state.open) parts.push(form());
    parts.push(timeline(day, events, plan.blocks, { compact, selected: state.editId, onBlock: (b) => {
      state.editId = b.id;
      state.open = true;
      draw();
      onChange?.('edit');
      root.querySelector('#block-title')?.focus();
    } }));
    root.replaceChildren(...parts);
  };
  const done = () => {
    state.editId = null;
    draw();
    onChange?.('save');
  };
  function form() {
    const cur = state.editId ? plan.blocks.find((x) => x.id === state.editId) : null;
    if (state.editId && !cur) state.editId = null;
    const nb = cur ? { ...cur, last: 'dauer' } : { from: '', to: '', last: 'dauer', title: '', habit: '' };
    const err = h('span', { class: 'msg error small' });
    const combo = contentCombo(nb, ({ title, habit }) => Object.assign(nb, { title, habit }), { habits: habitsFor(day), id: 'block-title', placeholder: 'Inhalt: Text oder ▾ Gewohnheit' });
    const buttons = [h('button', { type: 'submit', class: 'btn primary small', id: 'block-add' }, 'Speichern')];
    if (cur) {
      buttons.push(
        h('button', { type: 'button', class: 'btn small', id: 'block-cancel', onclick: () => ((state.editId = null), draw(), onChange?.('cancel')) }, 'Abbrechen'),
        h('button', { type: 'button', class: 'btn small danger', id: 'block-delete', onclick: () => {
          plan.blocks = plan.blocks.filter((x) => x.id !== cur.id);
          save();
          done();
        } }, 'Löschen'));
    }
    return h('form', { class: 'bform' + (cur ? ' editing' : ''), id: 'block-form', onsubmit: (e) => {
        e.preventDefault();
        nb.title = combo.input.value.trim();
        if (nb.habit && nb.title !== habitsFor(day).find((x) => x.id === nb.habit)?.label) nb.habit = '';
        if (!nb.from || !nb.title) return (err.textContent = 'Startzeit und Inhalt angeben.');
        const b = { id: cur?.id || uid(), title: nb.title, from: nb.from, to: nb.to || plusMin(nb.from, 60) };
        if (nb.habit) b.habit = nb.habit;
        if (cur) plan.blocks[plan.blocks.indexOf(cur)] = b;
        else plan.blocks.push(b);
        plan.blocks.sort((x, y) => (x.from || '').localeCompare(y.from || ''));
        save();
        done();
      } },
      cur ? h('div', { class: 'bform-title small' }, 'Block bearbeiten') : null,
      timeRow(nb, () => {}, 'block'), combo, h('div', { class: 'bform-btns' }, buttons), err);
  }
  draw();
  return root;
}

// ---------- To-do-Auswahl ----------
/**
 * Aufgaben für Tag D auswählen: oben die gewählten, darunter der Vorschlag in Gruppen.
 * Antippen wählt aus bzw. ab (Feld `planned`). evening = Abendroutine: auf Wunsch „(heute)“/„(morgen)“ hinter dem Wochentag.
 */
export function todoPicker(D, tasks, { onChange, evening = false } = {}) {
  const wrap = h('div', { class: 'picker', id: 'picker' });
  let showRest = false;
  let lists = [];
  let moreOpen = false; // Details der neuen Aufgabe aufgeklappt
  const blank = () => ({ title: '', due: '', deadline: '', prio: PRIO_DEFAULT, remindBefore: null, list: '' });
  let fresh = blank(); // Entwurf der neuen Aufgabe, bleibt beim Neuzeichnen stehen
  const names = evening || D > logicalToday() || isNight(); // Wochentage statt heute/morgen
  const hint = (s) => (evening ? dayHint(s, D) : '');
  const toggle = async (t) => {
    t.planned = t.planned === D ? '' : D;
    await saveTask(t);
    draw();
    onChange?.();
  };
  // In „Deadline naht“ (up = true) gibt es rechts den Knopf ↑: Priorität eine Stufe hoch.
  const row = (t, up = false) => {
    const on = t.planned === D;
    const meta = [];
    if (t.deadline && metaShown('deadline')) meta.push(h('span', { class: `m-deadline ${deadlineClass(t.deadline)}` }, fmtDeadline(t.deadline, names) + hint(t.deadline)));
    if (t.due && metaShown('due')) meta.push(h('span', { class: 'm-due' + (t.due < logicalToday() ? ' missed' : '') }, '📅 ' + fmtDue(t.due, names) + hint(t.due)));
    if (metaShown('prio')) meta.push(...[prioMark(prioLevel(t))].filter(Boolean));
    if (t.repeat?.type) meta.push(h('span', {}, '↻'));
    const top = prioLevel(t) >= 5;
    return h('li', { class: up ? 'has-up' : '' },
      h('button', { type: 'button', class: 'pick' + (on ? ' on' : ''), 'data-id': t.id, 'aria-pressed': String(on), onclick: () => toggle(t) },
        h('span', { class: 'tcheck mini' + (on ? ' on' : '') }, checkSvg('p' + t.id, on)),
        h('span', { class: 'ptitle-t' }, t.title || '(ohne Titel)'),
        meta.length ? h('span', { class: 'tmeta' }, meta) : null),
      up ? h('button', { type: 'button', class: 'btn small prio-up', 'data-id': t.id, disabled: top,
        title: top ? 'Höchste Priorität' : 'Priorität erhöhen', 'aria-label': 'Priorität erhöhen',
        onclick: async () => {
          prioUp(t);
          await saveTask(t);
          draw();
          onChange?.();
        } }, '↑') : null);
  };
  // Angaben zur neuen Aufgabe: dieselben Felder wie unter To-dos, gespeichert erst mit ＋
  const details = () => {
    const field = (label, el) => h('div', { class: 'field' }, h('label', { for: el.id }, label), h('div', { class: 'frow' }, el));
    const select = (id, opts, cur, set) => {
      const el = h('select', { id }, opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(cur) }, l)));
      el.onchange = () => set(el.value);
      return el;
    };
    const date = (id, key, after) => {
      const el = h('input', { type: 'date', id, value: fresh[key] });
      el.onchange = () => {
        fresh[key] = el.value;
        after?.();
      };
      return el;
    };
    const remind = select('new-remind', [['', 'Keine'], ...REMIND_BEFORE.map(([v, l]) => [v, v === '0' ? l : v === '1' ? '1 Tag vorher' : `${l} Tage vorher`])], fresh.remindBefore ?? '', (v) => (fresh.remindBefore = v === '' ? null : Number(v)));
    const remindState = () => {
      remind.disabled = !fresh.due;
      remind.title = fresh.due ? '' : 'Erst „Vorgenommen für“ wählen';
      if (!fresh.due) ((fresh.remindBefore = null), (remind.value = ''));
    };
    remindState();
    return h('div', { class: 'fgrid picker-details', id: 'picker-details' },
      field('Deadline', date('new-deadline', 'deadline')),
      field('Vorgenommen für', date('new-due', 'due', remindState)),
      field('Erinnerung', remind),
      field('Priorität', select('new-prio', [...PRIO_LEVELS].reverse().map(([v, l]) => [v, `${v} – ${l}`]), fresh.prio, (v) => (fresh.prio = Number(v)))),
      sortOn() ? field('Liste', select('new-list', lists.map((l) => [l.id, l.name]), fresh.list || firstList(lists), (v) => (fresh.list = v))) : null);
  };
  const draw = () => {
    const chosen = tasks.filter((t) => t.planned === D && !t.done);
    const groups = suggestFor(tasks, D, names);
    const parts = [h('div', { class: 'pgroup', id: 'picker-chosen' },
      h('div', { class: 'pg-title' }, `Ausgewählt (${chosen.length})`),
      chosen.length ? h('ul', {}, chosen.map((t) => row(t))) : h('p', { class: 'muted small' }, 'Noch nichts ausgewählt. Tippe unten Aufgaben an.'))];
    for (const [title, list, kind] of groups) {
      const rest = kind === 'rest';
      parts.push(h('div', { class: 'pgroup' + (kind ? ` pg-${kind}` : ''), 'data-group': title },
        h('div', { class: 'pg-title' }, `${title} (${list.length})`,
          rest ? h('button', { type: 'button', class: 'link small', id: 'picker-rest', onclick: () => ((showRest = !showRest), draw()) }, showRest ? 'ausblenden' : 'anzeigen') : null),
        kind === 'deadline' ? h('p', { class: 'muted small pg-hint' }, 'Deadline in den nächsten Tagen oder schon drüber. ↑ erhöht die Priorität.') : null,
        !rest || showRest ? h('ul', {}, list.map((t) => row(t, kind === 'deadline'))) : null));
    }
    const inp = h('input', { type: 'text', id: 'picker-new', placeholder: 'Neue Aufgabe direkt einplanen …', value: fresh.title });
    inp.oninput = () => (fresh.title = inp.value);
    parts.push(h('form', { class: 'addform', onsubmit: async (e) => {
      e.preventDefault();
      if (!inp.value.trim()) return;
      const { title, ...over } = fresh;
      fresh = { ...blank(), list: fresh.list }; // Liste bleibt für die nächste Aufgabe
      const t = await addTask(title.trim(), D, over);
      if (!tasks.includes(t)) tasks.push(t); // Beispieldaten: addTask hat sie schon in dieselbe Liste gelegt
      draw();
      onChange?.();
      document.getElementById('picker-new')?.focus();
    } }, inp, h('button', { class: 'btn primary', type: 'submit' }, '＋'),
      h('button', { type: 'button', class: 'link small picker-more', id: 'picker-more', 'aria-expanded': String(moreOpen), onclick: async () => {
        if (!lists.length) lists = await getLists();
        moreOpen = !moreOpen;
        draw();
      } }, `${moreOpen ? '▾' : '▸'} Deadline, Vorgenommen für, Priorität …`),
      moreOpen ? details() : null));
    wrap.replaceChildren(...parts);
  };
  draw();
  return wrap;
}

// ---------- Beispieldaten ----------
// Ein Teil der Beispiel-Zeitblöcke und -Termine liegt um die aktuelle Uhrzeit (heute und morgen),
// damit „jetzt“ und „als Nächstes“ (Heute-Seite, Widgets, Tagesübersicht) immer etwas zeigen.
const nowDayMin = () => {
  const d = new Date();
  const m = d.getHours() * 60 + d.getMinutes();
  return d.getHours() < DAY_START_HOUR ? m + 1440 : m; // 0–5 Uhr gehört noch zum Vortag
};
const hmOf = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const relStart = () => Math.floor(nowDayMin() / 30) * 30 - 30;
function relBlocks(pre) {
  const s0 = relStart();
  return [[0, 90, 'Fokus: Projekt'], [105, 165, 'Spaziergang'], [180, 270, 'Lesen und Abschalten']]
    .filter(([a, b]) => s0 + b <= (24 + DAY_START_HOUR) * 60)
    .map(([a, b, title], i) => ({ id: `${pre}r${i}`, title, from: hmOf(s0 + a), to: hmOf(s0 + b), m: [s0 + a, s0 + b] }));
}
/** Feste Beispielblöcke + Blöcke um jetzt (feste, die sich überschneiden, fallen weg). */
function withRel(fixed, pre) {
  const rel = relBlocks(pre);
  const toM = (t) => {
    const v = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    return v < DAY_START_HOUR * 60 ? v + 1440 : v;
  };
  const free = fixed.filter((b) => !rel.some((r) => toM(b.from) < r.m[1] && toM(b.to) > r.m[0]));
  return [...free, ...rel.map(({ m, ...b }) => b)].sort((a, b) => toM(a.from) - toM(b.from));
}

function makeDemo() {
  const t0 = logicalToday();
  const t1 = addDays(t0, 1);
  const { tasks, lists } = todoDemo(); // dieselben Aufgaben wie unter To-dos
  const plan = (title) => tasks.find((t) => t.title === title);
  ['Zahnarzttermin vereinbaren', 'Pflanzen gießen', 'Bewerbung überarbeiten', 'Glühbirne im Flur tauschen'].forEach((x) => (plan(x).planned = t0));
  plan('Geburtstagsgeschenk kaufen').planned = t1;
  const zahn = plan('Zahnarzttermin vereinbaren');
  zahn.done = true;
  zahn.doneAt = Date.now() - 3600e3;
  const tag = {
    [addDays(t0, -1)]: { habits: { aufstehen: 'voll', sport: 'voll' }, wake: '07:00', sleep: '23:10', sleepQ: 'gut', mood: 3.4, energy: 3, text: 'Sport am Abend' },
    [t0]: { habits: { aufstehen: 'voll', rausgehen: 'halb', kochen: 'voll', essen: 'voll', fokus: 'voll', lesen: 'voll' }, mood: 3.8, energy: 3.2, text: 'Produktiver Tag', moments: [{ id: 'm1', t: '09:40', v: 4.2, why: 'Bewerbung läuft gut' }, { id: 'm2', t: '13:15', v: 2.8, why: 'Müde nach dem Essen' }], emoments: [{ id: 'e1', t: '09:40', v: 3.9, why: 'Ausgeschlafen' }, { id: 'e2', t: '13:15', v: 2.2, why: 'Mittagstief' }] },
  };
  const planData = {
    [t0]: {
      goals: [{ id: 'g1', text: 'Bewerbung fertig machen', done: true }, { id: 'g2', text: '30 Minuten lesen', done: false }, { id: 'g3', text: 'Vor 23 Uhr ins Bett', done: false }],
      blocks: withRel([{ id: 'b1', title: 'Fokus: Bewerbung', from: '09:00', to: '11:30' }, { id: 'b2', title: 'Sport', from: '18:00', to: '19:00' }, { id: 'b3', title: 'Lesen', from: '21:30', to: '22:15' }], 'h'),
      closedAt: null,
    },
    [t1]: { goals: [{ id: 'g4', text: 'Geschenk besorgen', done: false }], blocks: withRel([{ id: 'b4', title: 'Einkaufen', from: '17:00', to: '18:00' }], 'm'), closedAt: null },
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
  const t0 = logicalToday();
  const s0 = relStart();
  const atMin = (day, m) => {
    const d = parseDay(day);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m);
  };
  for (let day = from; day < to; day = addDays(day, 1)) {
    const wd = (parseDay(day).getDay() + 6) % 7;
    // heute und morgen: ein Termin in den nächsten Stunden
    if ((day === t0 || day === addDays(t0, 1)) && s0 + 150 <= (24 + DAY_START_HOUR) * 60) {
      out.push({ id: `demo|${day}|rel`, title: 'Telefonat (Beispiel)', location: '', allDay: false, start: atMin(day, s0 + 120), end: atMin(day, s0 + 150), cal: 'Beispiel' });
    }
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
