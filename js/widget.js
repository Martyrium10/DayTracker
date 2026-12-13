// Handy-Widgets („Heute“, „To-dos“) und Dauerbenachrichtigung „Tagesübersicht“.
// Die Daten liegen verschlüsselt; Android kann sie nicht lesen. Deshalb übergibt die App
// dem eigenen Android-Baustein „DayWidget“ eine Kurzfassung (nur Titel und Zeiten von heute
// und morgen). Sie bleibt im privaten App-Speicher des Handys, geht nie ins Netz.
// Abhaken im Widget merkt sich Android; die App übernimmt es beim nächsten Öffnen.

import { store, onChange } from './store.js';
import { isApp, plugin } from './native.js';
import { loadTasks, applyDone, plannedFor, doneOn, compare, logicalToday, addDays } from './todos.js';
import * as gcal from './gcal.js';
import { COLL as DAY_COLL, normalize } from './tracker.js';
import { getTheme } from './theme.js';

const W = () => plugin('DayWidget');
export const ONGOING_KEY = 'dt_ongoing'; // „0“ = Tagesübersicht aus (Standard an)
export const ongoingOn = () => localStorage.getItem(ONGOING_KEY) !== '0';
export const THEME_KEY = 'dt_widgetTheme'; // app | system | hell | dunkel | you
export const ALPHA_KEY = 'dt_widgetAlpha'; // Deckkraft Hintergrund 0–100
export const WIDGET_THEMES = [['app', 'Wie die App'], ['system', 'Wie das Handy'], ['hell', 'Hell'], ['dunkel', 'Dunkel'], ['you', 'Material You (Farben vom Hintergrundbild)']];
export const widgetTheme = () => localStorage.getItem(THEME_KEY) || 'app';
export const widgetAlpha = () => {
  const v = Number(localStorage.getItem(ALPHA_KEY));
  return localStorage.getItem(ALPHA_KEY) == null || !Number.isFinite(v) ? 100 : Math.min(100, Math.max(0, Math.round(v)));
};
export async function setWidgetLook({ theme, alpha }) {
  if (theme) localStorage.setItem(THEME_KEY, theme);
  if (alpha != null) localStorage.setItem(ALPHA_KEY, String(alpha));
  await refresh();
}
const MAX_ALL = 150;

const pad = (n) => String(n).padStart(2, '0');
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Kurzfassung eines Tages: Ziele, Zeitblöcke, Termine, für den Tag gewählte To-dos. */
const lastOf = (list) => {
  const m = [...(list || [])].sort((a, b) => (a.t || '').localeCompare(b.t || '')).at(-1);
  return m ? { v: m.v, t: m.t } : null;
};

export function dayPart(day, plan, tasks, events = [], tag = null) {
  const p = plan || {};
  const blocks = (p.blocks || []).filter((b) => /^\d\d:\d\d$/.test(b.from || '') && /^\d\d:\d\d$/.test(b.to || ''))
    .map((b) => ({ title: b.title || '(ohne Titel)', from: b.from, to: b.to }))
    .sort((a, b) => toMin(a.from) - toMin(b.from));
  const todos = plannedFor(tasks, day)
    .map((t) => ({ id: t.id, title: t.title || '(ohne Titel)', done: doneOn(t, day), prio: t.prio, due: t.due || '' }))
    .sort((a, b) => Number(a.done) - Number(b.done));
  return {
    day,
    goals: (p.goals || []).filter((g) => (g.text || '').trim()).map((g) => ({ id: g.id, title: g.text, done: !!g.done })),
    blocks,
    events: events.map((e) => ({ title: e.title, allDay: !!e.allDay, from: e.allDay ? '' : clock(e.start), to: e.allDay ? '' : clock(e.end), endMs: +e.end })),
    todos,
    mood: lastOf(tag?.moments), // letzte Momentstimmung des Tages
    energy: lastOf(tag?.emoments), // letzte Momentenergie
  };
}

/** Ganze Kurzfassung (ohne Plugin, damit testbar). */
export function snapshot({ tasks, plans, events = {}, tags = {}, today, sort = 'hand', now = Date.now() }) {
  const tomorrow = addDays(today, 1);
  const all = tasks.filter((t) => t.horizon === 'aktiv' && !t.done).sort(compare(sort)).slice(0, MAX_ALL)
    .map((t) => ({ id: t.id, title: t.title || '(ohne Titel)', prio: t.prio, due: t.due || '', dueTime: t.dueTime || '', repeat: !!t.repeat?.type, planned: t.planned === today }));
  return {
    v: 1,
    at: now,
    days: [dayPart(today, plans[today], tasks, events[today], tags[today]), dayPart(tomorrow, plans[tomorrow], tasks, events[tomorrow], tags[tomorrow])],
    all,
  };
}

async function todayEvents(day) {
  if (!gcal.isOn()) return [];
  try {
    return gcal.onDay(await gcal.events(day, addDays(day, 1)), day);
  } catch {
    return [];
  }
}

/** Im Widget Getipptes übernehmen: [{ kind: 'todo'|'goal', id, day, done }] und [{ kind: 'moment', field, id, day, t, v }]. */
export async function applyActions(actions) {
  if (!actions?.length) return 0;
  let n = 0;
  const tasks = await loadTasks();
  const plans = {};
  for (const a of actions) {
    if (a.kind === 'moment') {
      if (!['moments', 'emoments'].includes(a.field) || !a.day) continue;
      const v = Math.min(5, Math.max(1, Number(a.v) || 3));
      const d = normalize(await store.get(DAY_COLL, a.day));
      if (d[a.field].some((m) => m.id === a.id)) continue;
      d[a.field].push({ id: a.id, t: a.t, v, why: '' });
      await store.put(DAY_COLL, d, a.day);
      n++;
    } else if (a.kind === 'goal') {
      const p = plans[a.day] || (plans[a.day] = await store.get('plan', a.day));
      const g = p?.goals?.find((x) => x.id === a.id);
      if (g && !!g.done !== !!a.done) {
        g.done = !!a.done;
        p.dirty = true;
      }
    } else if (a.kind === 'todo') {
      const t = tasks.find((x) => x.id === a.id);
      if (!t) continue;
      const day = a.day || logicalToday();
      const isDone = t.done || doneOn(t, day);
      if (a.done && !isDone) applyDone(t, true);
      else if (!a.done && isDone) {
        if (t.repeat?.type && t.doneLog.includes(day)) t.doneLog = t.doneLog.filter((d) => d !== day);
        else applyDone(t, false);
      } else continue;
      t.touchedAt = Date.now();
      const { id, ...data } = t;
      await store.put('todo', data, id);
      n++;
    }
  }
  for (const [day, p] of Object.entries(plans)) {
    if (!p?.dirty) continue;
    delete p.dirty;
    await store.put('plan', p, day);
    n++;
  }
  return n;
}

let running = null;
let again = false;
/** Abgehaktes aus dem Widget holen, dann Kurzfassung neu übergeben. Läuft nie doppelt. */
export async function refresh() {
  if (!W()) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      const r = await W().takeActions();
      await applyActions(r?.actions || []);
      const today = logicalToday();
      const tomorrow = addDays(today, 1);
      const [tasks, p1, p2, e1, e2, d1] = await Promise.all([
        loadTasks(), store.get('plan', today), store.get('plan', tomorrow), todayEvents(today), todayEvents(tomorrow), store.get(DAY_COLL, today),
      ]);
      const snap = snapshot({
        tasks, plans: { [today]: p1, [tomorrow]: p2 }, events: { [today]: e1, [tomorrow]: e2 }, tags: { [today]: d1 },
        today, sort: localStorage.getItem('dt_todoSort') || 'hand',
      });
      await W().update({ data: JSON.stringify(snap), ongoing: ongoingOn(), theme: widgetTheme(), appTheme: getTheme(), alpha: widgetAlpha() });
    } catch (e) {
      console.warn('Widget aktualisieren fehlgeschlagen', e);
    }
  })();
  try {
    await running;
  } finally {
    running = null;
    if (again) {
      again = false;
      refresh();
    }
  }
}

export async function setOngoing(on) {
  localStorage.setItem(ONGOING_KEY, on ? '1' : '0');
  await refresh();
}

let timer = null;
const soon = () => {
  clearTimeout(timer);
  timer = setTimeout(refresh, 800);
};

/** Beim Start der App (nach dem Entsperren). */
export async function initWidget() {
  if (!isApp() || !W()) return;
  onChange((coll) => {
    if (['todo', 'plan', 'todoliste', DAY_COLL].includes(coll)) soon();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  W().addListener('actions', () => refresh());
  refresh();
}

/** Antippen im Widget oder in der Tagesübersicht öffnet die passende Seite. Früh registrieren. */
export async function listenOpen() {
  if (!isApp() || !W()) return;
  W().addListener('open', (e) => e?.hash && (location.hash = e.hash));
  try {
    const r = await W().takeOpen();
    if (r?.hash) location.hash = r.hash;
  } catch {
    /* älterer App-Stand ohne Baustein */
  }
}
