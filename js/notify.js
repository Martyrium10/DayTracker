// Benachrichtigungen der Handy-App (lokal geplant, kein Server): To-do-Erinnerungen und
// Abendroutine. Im Browser tut dieses Modul nichts. Geplant wird bei jedem Öffnen und nach
// jeder Änderung an To-dos oder Plänen (auch durch den Abgleich) neu: alte weg, neue rein.

import { store, onChange } from './store.js';
import { isApp, plugin } from './native.js';
import { eveningTime } from './heute.js';

const LN = () => plugin('LocalNotifications');
const TODO_BASE = 100000; // IDs ab hier: To-dos (aus der Aufgaben-ID berechnet)
const EVENING_BASE = 1000; // 1000–1006: Abendroutine der nächsten 7 Tage
const TEST_ID = 999;
const MAX_TODOS = 60;
const DAY_START_HOUR = 4;
const STYLE = { smallIcon: 'ic_stat_daytracker', iconColor: '#A37BF5' };

const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Aufgaben-ID → feste Zahl (gleiche Aufgabe = gleiche Benachrichtigung). */
export function todoNotifId(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TODO_BASE + (h % 1000000);
}

/** Welche Benachrichtigungen gelten jetzt? (ohne Plugin, damit testbar) */
export function plan({ tasks, eveningTime: time, closedDays, now = new Date() }) {
  const out = [];
  const nowMs = now.getTime();
  const open = tasks
    .filter((t) => t.horizon === 'aktiv' && !t.done && t.remind && new Date(t.remind).getTime() > nowMs)
    .sort((a, b) => a.remind.localeCompare(b.remind))
    .slice(0, MAX_TODOS);
  for (const t of open) {
    out.push({
      id: todoNotifId(t.id),
      title: t.title || '(ohne Titel)',
      body: 'Erinnerung',
      channelId: 'erinnerungen',
      schedule: { at: new Date(t.remind), allowWhileIdle: true },
      extra: { hash: `#todos/aktiv/alle/!${t.id}` }, // Reiter öffnen, Aufgabe aufblinken
      ...STYLE,
    });
  }
  if (/^\d\d:\d\d$/.test(time || '')) {
    const [hh, mm] = time.split(':').map(Number);
    for (let i = 0; i < 7; i++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm);
      if (at.getTime() <= nowMs) continue;
      const day = isoDay(new Date(at.getTime() - DAY_START_HOUR * 3600e3)); // Tag, den die Routine abschließt
      if (closedDays.has(day)) continue;
      out.push({
        id: EVENING_BASE + i,
        title: 'Abendroutine',
        body: 'Zeit, den Tag abzuschließen und morgen zu planen.',
        channelId: 'abend',
        schedule: { at, allowWhileIdle: true },
        extra: { hash: '#heute/abend/1' },
        ...STYLE,
      });
    }
  }
  return out;
}

let channelsReady = null;
function channels() {
  if (!channelsReady) {
    channelsReady = Promise.all([
      LN().createChannel({ id: 'erinnerungen', name: 'To-do-Erinnerungen', importance: 4, visibility: 0 }),
      LN().createChannel({ id: 'abend', name: 'Abendroutine', importance: 4, visibility: 0 }),
    ]).catch(() => (channelsReady = null));
  }
  return channelsReady;
}

export async function permission() {
  if (!LN()) return 'none';
  return (await LN().checkPermissions()).display;
}

export async function requestPermission() {
  const r = await LN().requestPermissions();
  if (r.display === 'granted') await reschedule();
  return r.display;
}

export async function exactAllowed() {
  try {
    return (await LN().checkExactNotificationSetting()).exact_alarm === 'granted';
  } catch {
    return true;
  }
}
export const openExactSetting = () => LN().changeExactNotificationSetting().finally(reschedule);

let running = null;
let again = false;
/** Alles neu planen. Läuft nie doppelt gleichzeitig. */
export async function reschedule() {
  if (!LN()) return;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      if ((await permission()) !== 'granted') return;
      await channels();
      const tasks = (await store.list('todo')).map((r) => ({ ...r.data, id: r.id }));
      const plans = await store.list('plan');
      const closedDays = new Set(plans.filter((r) => r.data?.closedAt).map((r) => r.id));
      const next = plan({ tasks, eveningTime: eveningTime(), closedDays });
      const pending = (await LN().getPending()).notifications || [];
      const old = pending.filter((n) => n.id !== TEST_ID);
      if (old.length) await LN().cancel({ notifications: old.map((n) => ({ id: n.id })) });
      if (next.length) await LN().schedule({ notifications: next });
    } catch (e) {
      console.warn('Benachrichtigungen planen fehlgeschlagen', e);
    }
  })();
  try {
    await running;
  } finally {
    running = null;
    if (again) {
      again = false;
      reschedule();
    }
  }
}

/** Probe in 5 Sekunden (Einstellungen). */
export async function test() {
  await channels();
  await LN().schedule({ notifications: [{
    id: TEST_ID, title: 'DayTracker', body: 'So sehen Benachrichtigungen aus.', channelId: 'erinnerungen',
    schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, extra: { hash: '#einstellungen' }, ...STYLE,
  }] });
}

let timer = null;
const soon = () => {
  clearTimeout(timer);
  timer = setTimeout(reschedule, 1500);
};

/** Beim Start der App (nach dem Entsperren) einmal aufrufen. */
export async function initNotify() {
  if (!isApp() || !LN()) return;
  onChange((coll) => {
    if (coll === 'todo' || coll === 'plan') soon();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soon();
  });
  // Beim ersten Start einmal fragen; danach nur noch über die Einstellungen.
  if ((await permission()) === 'prompt' && !localStorage.getItem('dt_notifyAsked')) {
    localStorage.setItem('dt_notifyAsked', '1');
    await LN().requestPermissions().catch(() => {});
  }
  reschedule();
}

/** Antippen einer Benachrichtigung öffnet die passende Seite. Früh registrieren. */
export function listenTaps() {
  if (!isApp() || !LN()) return;
  LN().addListener('localNotificationActionPerformed', (a) => {
    const hash = a?.notification?.extra?.hash;
    if (hash) location.hash = hash;
  });
}
