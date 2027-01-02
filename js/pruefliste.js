// Testprotokoll der Anmeldung (Einstellungen → Sync), Vorbild Fokus-Tube: Jede Situation hakt sich im Alltag
// selbst ab. Nur auf diesem Gerät, ohne Inhalte.
// Ergebnis: gut = ohne Klick abgeglichen, klick = erst nach einem Klick zum Anmelden, schlecht = nicht in FRIST_MS.
// Die Ursache eines Fehlschlags steht im Protokoll (synclog.js), dessen Ereignisse hier mitgelesen werden.

import * as sync from './sync.js';
import * as gcal from './gcal.js';
import { overall, onOverall, signInInfo } from './autosync.js';
import { autoOn, AUTO_EVENT } from './auto.js';
import { entries, clearLog, LOG_EVENT } from './synclog.js';
import { isApp } from './native.js';
import { APP_VERSION } from './config.js';
import { shortTime } from './ui.js';

const KEY = 'dt_syncCheck'; // { situation: { gut, klick, schlecht, t, kind, sec, text, badAt, badText } }
const ALIVE_KEY = 'dt_syncAlive'; // wann Tagwerk zuletzt offen war (erkennt Neustarts)
export const CHECK_EVENT = 'dt-pruefliste';

const FRIST_MS = 60e3; // so lange darf es höchstens dauern
const TICK_MS = 20e3;
const OPEN_MS = 60 * 60e3; // „über 1 Stunde offen“
const LONG_MS = 8 * 60 * 60e3;
const CAL_FRESH_MS = 5 * 60e3; // so alt dürfen Termine sein (Takt in autosync.js)

const SITUATIONS = [
  ['neu', 'Browser oder App neu geöffnet', 'verbindet sich ohne Klick'],
  ['zurueck', 'Zurück zum Tab oder zur App', 'Abgleich in wenigen Sekunden'],
  ['offen', 'Tab über 1 Stunde offen', 'Anmeldung erneuert sich, Abgleich läuft weiter'],
  ['tag', 'Nach über 8 Stunden geöffnet', 'verbindet sich ohne Klick'],
  ['internet', 'Internet war weg', 'holt alles nach'],
  ['geraet', 'Änderung auf anderem Gerät', 'kommt ohne Klick an'],
];

const read = (key, empty) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? empty;
  } catch {
    return empty;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Speicher voll: nur die Anzeige geht verloren */
  }
};

const pending = new Map(); // Situation → { begin, clicked }
let visibleSince = Date.now();
let hiddenSince = 0;
let openChecked = false; // „über 1 Stunde offen“ nur einmal pro Mal Draufschauen
let wasOffline = false;

async function start(name, begin = Date.now()) {
  if (!autoOn() || pending.has(name)) return;
  if (!(await sync.isConnected()) && !(gcal.isOn() && !isApp())) return;
  const p = { begin, clicked: false };
  pending.set(name, p);
  setTimeout(() => {
    if (pending.get(name) === p) record(name, 'schlecht', null, reason(begin));
  }, FRIST_MS);
  check();
}

/** Ist seit Beginn wirklich alles abgeglichen? */
function check(o = overall()) {
  if (o.status !== 'ok') return;
  for (const [name, p] of [...pending]) {
    if (o.drive && !(o.drive.last >= p.begin)) continue;
    if (o.cal && !(o.cal.last >= p.begin - CAL_FRESH_MS)) continue;
    record(name, p.clicked ? 'klick' : 'gut', Math.round((Date.now() - p.begin) / 1000));
  }
}

function reason(begin) {
  if (!navigator.onLine) return 'kein Internet';
  const s = signInInfo();
  if (s.pausedUntil) return 'Google-Fenster geschlossen, Pause';
  if (!s.until) return isApp() ? 'Anmeldung ließ sich nicht erneuern' : 'Anmeldung abgelaufen, wartet auf einen Klick';
  return entries().findLast((e) => !e.ok && e.t >= begin)?.text || 'keine Antwort';
}

function record(name, kind, sec, text = '') {
  pending.delete(name);
  const all = read(KEY, {});
  const s = all[name] || { gut: 0, klick: 0, schlecht: 0 };
  const t = Date.now();
  s[kind]++;
  Object.assign(s, { t, kind, sec, text });
  if (kind === 'schlecht') Object.assign(s, { badAt: t, badText: text });
  all[name] = s;
  write(KEY, all);
  window.dispatchEvent(new Event(CHECK_EVENT));
}

const alive = () => write(ALIVE_KEY, Date.now());

function checkLong(begin) {
  const last = overall().last;
  if (last && begin - last > LONG_MS) start('tag', begin);
}

/** Nach sync.initSync aufrufen, damit der letzte Abgleich schon bekannt ist. */
export function initCheck() {
  const begin = Date.now();
  const lastAlive = read(ALIVE_KEY, 0);
  alive();
  onOverall(check);

  if (document.visibilityState === 'visible') {
    if (lastAlive && begin - lastAlive > 30e3) start('neu', begin); // F5 zählt nicht
    sync.isConnected().then(() => checkLong(begin));
  }

  document.addEventListener('visibilitychange', () => {
    alive();
    if (document.visibilityState !== 'visible') {
      hiddenSince = Date.now();
      pending.clear(); // zählt weder als gut noch als schlecht
      return;
    }
    visibleSince = Date.now();
    openChecked = false;
    if (hiddenSince && visibleSince - hiddenSince > FRIST_MS) start('zurueck', visibleSince);
    checkLong(visibleSince);
  });
  window.addEventListener('pagehide', alive);
  window.addEventListener('offline', () => (wasOffline = true));
  window.addEventListener('online', () => {
    if (wasOffline && document.visibilityState === 'visible') start('internet');
    wasOffline = false;
  });
  window.addEventListener(AUTO_EVENT, () => pending.clear());
  setInterval(() => {
    alive();
    // Die App erneuert sich erst beim nächsten Abgleich, dort gibt es diesen Fall nicht.
    if (isApp() || openChecked || document.visibilityState !== 'visible') return;
    const s = signInInfo();
    if (Date.now() - visibleSince > OPEN_MS && s.on && !s.until) {
      openChecked = true;
      start('offen');
    }
  }, TICK_MS);

  // Selbst auf Abgleichen geklickt, obwohl die Anmeldung gilt: sagt nichts über die Automatik aus.
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('#sync-pill, #sync-card .primary') && signInInfo().until) pending.clear();
  }, true);

  window.addEventListener(LOG_EVENT, ({ detail: d }) => {
    if (!d) return;
    if (d.what === 'Anmeldung' && d.ok && d.why.startsWith('Klick')) pending.forEach((p) => (p.clicked = true));
    // Gekoppelt erneuert sich die Anmeldung, bevor der Takt oben den Ablauf bemerkt.
    if (d.what === 'Anmeldung' && d.ok && d.why === 'Kopplung' && autoOn() && !openChecked && !pending.has('offen')
      && document.visibilityState === 'visible' && Date.now() - visibleSince > OPEN_MS) {
      openChecked = true;
      start('offen');
    }
    if (d.remoteAt && autoOn() && !['Klick', 'Verbunden', 'Foto-Import'].includes(d.why)) {
      // Die Dauer sagt nur etwas, wenn Tagwerk die ganze Zeit sichtbar war.
      const sec = visibleSince < d.remoteAt ? Math.max(0, Math.round((Date.now() - d.remoteAt) / 1000)) : null;
      record('geraet', d.why === 'Anmeldung' && clickedLast() ? 'klick' : 'gut', sec);
    }
  });
}

const clickedLast = () => !!entries().findLast((e) => e.what === 'Anmeldung' && e.ok)?.why.startsWith('Klick');

const when = (t) => {
  const today = new Date(t).toDateString() === new Date().toDateString();
  return today ? shortTime(t) : `${shortTime(t)} ${new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
};
const duration = (sec) => (sec == null ? 'beim Öffnen' : sec < 1 ? 'sofort' : sec < 120 ? `nach ${sec} Sek.` : `nach ${Math.round(sec / 60)} Min.`);

/** [{ id, title, goal, kind (gut/klick/schlecht/''), mark, text }] */
export function checks() {
  const all = read(KEY, {});
  return SITUATIONS.filter(([id]) => id !== 'offen' || !isApp()).map(([id, title, goal]) => {
    const s = all[id];
    if (!s) return { id, title, goal, kind: '', mark: '–', text: 'noch nicht vorgekommen' };
    const counts = [s.gut && `${s.gut}× gut`, s.klick && `${s.klick}× mit Klick`, s.schlecht && `${s.schlecht}× nicht`].filter(Boolean).join(', ');
    const now = s.kind === 'schlecht' ? `${when(s.t)}: ${s.text}` : `${when(s.t)}, ${duration(s.sec)}${s.kind === 'klick' ? ', aber erst nach einem Klick' : ''}`;
    const before = s.kind !== 'schlecht' && s.badAt ? ` (zuletzt nicht: ${when(s.badAt)}, ${s.badText})` : '';
    return { id, title, goal, kind: s.kind, mark: { gut: '✓', klick: '~', schlecht: '✗' }[s.kind], text: `${now} · ${counts}${before}` };
  });
}

export function clearChecks() {
  localStorage.removeItem(KEY);
  clearLog();
  window.dispatchEvent(new Event(CHECK_EVENT));
}

/** Text zum Weitergeben: ohne Schlüssel, Konten und Inhalte. */
export function report() {
  const o = overall();
  const s = signInInfo();
  return [
    `Tagwerk v${APP_VERSION} · ${new Date().toLocaleString('de-DE')}`,
    `${isApp() ? 'Handy-App' : 'Browser'}: ${navigator.userAgent}`,
    `Automatik: ${autoOn() ? 'an' : 'aus'} · Stand: ${o.status} · Gekoppelt: ${s.coupled ? 'ja' : 'nein'} · Anmeldung: ${s.until ? `gültig bis ${when(s.until)}` : 'abgelaufen'}`,
    `Zuletzt: Daten ${o.drive?.last ? when(o.drive.last) : '–'} · Google-Kalender ${o.cal?.last ? when(o.cal.last) : '–'}`,
    '',
    ...checks().map((c) => `${c.mark} ${c.title}: ${c.text}`),
    '',
    ...entries().reverse().map((e) => `${e.n > 1 ? `${when(e.since)} bis ` : ''}${when(e.t)} ${e.ok ? '✓' : '✗'} ${e.what} (${e.why}): ${e.text}${e.n > 1 ? ` · ${e.n}×` : ''}`),
  ].join('\n');
}
