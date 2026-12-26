// Schlafzeiten vorschlagen aus der Handynutzung (nur Pixel-App).
// Der Baustein SleepUsage (Java) liefert, wann der Bildschirm an/aus ging und das Handy entsperrt
// wurde. Daraus wird hier die längste nächtliche Pause gesucht: letzte Nutzung davor =
// Schlafenszeit, erste danach = Aufstehzeit. Nichts davon wird gespeichert oder abgeglichen.

import { h } from './ui.js';
import { isApp, plugin } from './native.js';

const KEY = 'dt_sleepSuggest'; // „aus“ = keine Vorschläge (pro Gerät)
const MIN = 60e3;
const HOUR = 60 * MIN;
const MIN_GAP = 3 * HOUR; // kürzere Pausen gelten nicht als Nacht
const SHORT = 2 * MIN; // kürzere Nutzung unterbricht die Nacht nicht …
const EDGE = 60 * MIN; // … verschiebt aber Anfang/Ende, wenn sie so nah am Rand liegt
const JOIN = 5 * MIN; // Nutzungen mit kleinerem Abstand gehören zusammen

// Ereignis-Nummern von Android (UsageEvents.Event)
const ON = 15, OFF = 16, LOCKED = 17, UNLOCKED = 18, SHUTDOWN = 26, STARTUP = 27;

export const suggestOn = () => localStorage.getItem(KEY) !== 'aus';
export const setSuggestOn = (on) => (on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, 'aus'));

const at = (day, hour, dayShift = 0) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + dayShift, hour).getTime();
};
const clock = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Zeiten, in denen das Handy an und entsperrt war: [{ from, to, open }]. */
export function usageTimes(events, now) {
  const out = [];
  // Ohne Sperr-Ereignisse (keine Bildschirmsperre) zählt jeder eingeschaltete Bildschirm.
  let locked = events.some(([, type]) => type === UNLOCKED);
  let on = false;
  let from = null;
  const end = (t) => {
    if (from != null) out.push({ from, to: t });
    from = null;
  };
  for (const [t, type] of [...events].sort((a, b) => a[0] - b[0])) {
    if (type === ON) {
      on = true;
      if (!locked && from == null) from = t;
    } else if (type === UNLOCKED) {
      locked = false;
      if (on && from == null) from = t;
    } else if (type === LOCKED) {
      locked = true;
      end(t);
    } else if (type === OFF || type === SHUTDOWN || type === STARTUP) {
      on = false;
      end(t);
    }
  }
  if (from != null) out.push({ from, to: now, open: true });
  const joined = [];
  for (const u of out) {
    const last = joined.at(-1);
    if (last && u.from - last.to < JOIN) Object.assign(last, { to: Math.max(last.to, u.to), open: u.open });
    else joined.push({ ...u });
  }
  return joined;
}

/** Vorschlag für die Nacht vor `day`: { sleep, wake } als „HH:MM“ („“ = unbekannt) oder null. */
export function nightFrom(events, day, now) {
  const all = usageTimes(events, now);
  const long = all.filter((u) => u.open || u.to - u.from >= SHORT);
  const nightA = at(day, 20, -1);
  const nightB = at(day, 10);
  let best = null;
  long.forEach((next, i) => {
    const prev = long[i - 1];
    const a = prev ? prev.to : at(day, 18, -1);
    const b = next.from;
    // Vor 4 Uhr gehört alles noch zum Vortag (Tageswechsel der App).
    if (b - a < MIN_GAP || b < at(day, 4)) return;
    const score = Math.min(b, nightB) - Math.max(a, nightA);
    if (score > 0 && (!best || score > best.score)) best = { a, b, score, known: !!prev };
  });
  if (!best) return null;
  let { a, b } = best;
  for (const u of all) if (u.from >= a && u.to < b && u.from - a <= EDGE) a = u.to;
  for (const u of [...all].reverse()) if (u.from > a && u.to <= b && b - u.to <= EDGE) b = u.from;
  if (b - a < MIN_GAP) return null;
  // Letzte Nutzung schon vor 18 Uhr oder unbekannt: keine Schlafenszeit raten.
  return { sleep: best.known && a >= at(day, 18, -1) ? clock(a) : '', wake: clock(b) };
}

/** Status: „nein“ (Browser oder abgeschaltet), „erlaubnis“ (Freigabe fehlt), „ok“. */
export async function suggestStatus() {
  const p = plugin('SleepUsage');
  if (!isApp() || !p || !suggestOn()) return 'nein';
  try {
    return (await p.status()).granted ? 'ok' : 'erlaubnis';
  } catch {
    return 'nein';
  }
}

export const openUsageSettings = () => plugin('SleepUsage')?.openSettings().catch(() => {});

export async function suggestNight(day) {
  const status = await suggestStatus();
  if (status !== 'ok') return { status, night: null };
  try {
    const now = Date.now();
    const { events } = await plugin('SleepUsage').events({ from: at(day, 12, -1), to: now });
    return { status, night: nightFrom(events || [], day, now) };
  } catch {
    return { status, night: null };
  }
}

/** Karte in den Einstellungen (nur App). */
export function sleepSuggestCard() {
  const box = h('input', { type: 'checkbox', id: 'sleep-suggest', checked: suggestOn() });
  const line = h('div', { id: 'sleep-access' });
  const fill = async () => {
    const st = await suggestStatus();
    line.replaceChildren(...(st === 'erlaubnis'
      ? [h('p', { class: 'small muted' }, 'Es fehlt noch der „Nutzungsdatenzugriff“: Tagwerk auswählen und einschalten. Ist der Schalter grau: App-Info von Tagwerk → ⋮ → „Eingeschränkte Einstellungen zulassen“.'),
        h('button', { class: 'btn', type: 'button', id: 'sleep-allow', onclick: openUsageSettings }, 'Zugriff erlauben')]
      : st === 'ok' ? [h('p', { class: 'small muted' }, '✓ Zugriff erlaubt')] : []));
  };
  box.onchange = () => {
    setSuggestOn(box.checked);
    fill();
  };
  const card = h('div', { class: 'card', id: 'sleep-suggest-card' },
    h('h3', {}, 'Schlafzeiten vorschlagen'),
    h('p', { class: 'small muted' }, 'Füllt „Guten Morgen“ mit der letzten Handynutzung am Abend und der ersten am Morgen aus. Gespeichert wird erst mit „Speichern“, die Nutzungsdaten bleiben auf dem Handy.'),
    h('label', { class: 'check', for: 'sleep-suggest' }, box, h('span', {}, 'Aus der Handynutzung vorschlagen')),
    line);
  whenVisible(card, fill);
  fill();
  return card;
}

/** Ruft fn auf, wenn die App wieder sichtbar wird (z. B. zurück aus den Android-Einstellungen). */
export function whenVisible(el, fn) {
  const on = () => {
    if (document.visibilityState !== 'visible') return;
    if (!el.isConnected) return document.removeEventListener('visibilitychange', on);
    fn();
  };
  document.addEventListener('visibilitychange', on);
}
