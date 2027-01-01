// Tracker: Tagesseite (Gewohnheiten, Zeiten, Stimmung, Text, Momentstimmungen)
// und Monatsseite (Tabelle, Punktebalken, Stimmungskurve, Zusammenfassung).
// Stimmung und Energie: je 1,0–5,0 pro Tag.
// Tagestitel (Feld `text`, kurz) und optionale Beschreibung (`desc`).
// Ein verschlüsselter Eintrag pro Tag im Bereich „tag“, ID = Datum (JJJJ-MM-TT).

import { h } from './ui.js';
import { store } from './store.js';
import { logicalToday as today } from './todos.js'; // Tageswechsel um 5 Uhr
import * as sync from './sync.js';
import { habitsFor, MAX_POINTS, MONTH_NAMES } from './config.js';
import { hatch, seeded } from './pen.js';
import { paperTheme } from './theme.js';
import { trackerPhotos } from './fotos.js';
import { demoOn } from './demo.js';
import { demoTags } from './plan.js';
import { loadMini, miniShare, miniDot } from './mini.js';
import { monthQuota, miniMonth } from './minimonat.js';
import { monthIndex, gapAround, gapPage, gapTitle, yearStrip, oldMonth, oldDay, importBadge } from './altansicht.js';
import { DEMO_RANGE } from './altmood.js';

export const COLL = 'tag';
export const RATING_COLL = 'bewertung'; // Wochen-/Monatsbewertung, ID „W-2026-50“ bzw. „M-2026-12“
const MAX = Math.max(1, MAX_POINTS);
const SVG = 'http://www.w3.org/2000/svg';

// ---------- Datum ----------
const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s, n) => {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const validDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && isoDay(parseDay(s)) === s;
const validMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s || '');
const nowTime = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** ISO-Kalenderwoche (Woche beginnt Montag): „2026-50“. */
export function isoWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Donnerstag dieser Woche
  const jan4 = new Date(d.getFullYear(), 0, 4);
  const week = 1 + Math.round(((d - jan4) / 864e5 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  return `${d.getFullYear()}-${pad(week)}`;
}

// ---------- Daten ----------
const STATES = ['', 'voll', 'halb']; // Reihenfolge beim Antippen: leer → voll → halb → leer

export function emptyDay() {
  return { habits: {}, wake: '', sleep: '', mood: null, energy: null, sleepQ: '', text: '', desc: '', moments: [], emoments: [] };
}
export const normalize = (d) => {
  const n = { ...emptyDay(), ...(d || {}), habits: { ...(d?.habits || {}) }, moments: [...(d?.moments || [])], emoments: [...(d?.emoments || [])] };
  // Ältere Einträge: mehrzeiliger Tagestext → erste Zeile Titel, Rest Beschreibung.
  if (n.text.includes('\n') && !n.desc) {
    const [first, ...rest] = n.text.split('\n');
    n.text = first.trim();
    n.desc = rest.join('\n').trim();
  }
  return n;
};

/** Punkte eines Tages; dayId bestimmt, welche Gewohnheiten zählen. */
export function points(day, dayId) {
  const sum = habitsFor(dayId).reduce((s, hb) => s + ({ voll: 1, halb: 0.5 }[day?.habits?.[hb.id]] || 0), 0);
  return Math.min(MAX, sum);
}
export const hasContent = (d) =>
  !!d && (Object.values(d.habits || {}).some(Boolean) || d.wake || d.sleep || d.sleepQ || d.mood != null || d.energy != null || d.text?.trim() || d.desc?.trim() || d.moments?.length || d.emoments?.length);

export const fmt1 = (n) => n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtPts = (n) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
/** Momentwerte: Stimmung (Feld `moments`) und Energie (Feld `emoments`), je [{id, t, v, why}]. */
export const MOMENT_KINDS = {
  mood: { field: 'moments', id: 'moment', pre: 'mom', one: 'Momentstimmung', many: 'Momentstimmungen', what: 'Stimmung' },
  energy: { field: 'emoments', id: 'emoment', pre: 'emom', one: 'Momentenergie', many: 'Momentenergie', what: 'Energie' },
};
const clampMood = (v) => Math.round(Math.min(5, Math.max(1, v)) * 10) / 10;

/** Schlafdauer eines Tages: Schlafenszeit des Vortags bis Aufstehzeit dieses Tages (über Mitternacht). */
export function sleepMinutes(prevSleep, wake) {
  if (!prevSleep || !wake) return null;
  const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let diff = min(wake) - min(prevSleep);
  if (diff <= 0) diff += 24 * 60;
  return diff;
}
export const fmtDuration = (m) => (m == null ? '' : `${Math.floor(m / 60)}:${pad(m % 60)} h`);

// ---------- Darstellung ----------
export function modeSwitch(mode, day, month) {
  return h('div', { class: 'seg' },
    h('a', { href: `#tracker/tag/${day}`, class: mode === 'tag' ? 'on' : '' }, 'Tag'),
    h('a', { href: `#tracker/monat/${month}`, class: mode === 'monat' ? 'on' : '' }, 'Monat'));
}

/** Umschalter im Monat: große Gewohnheiten ↔ Routinen (eigener Monatstracker, js/minimonat.js). */
export function kindSwitch(kind, month) {
  return h('div', { class: 'seg', id: 'kind-switch' },
    h('a', { href: `#tracker/monat/${month}`, class: kind === 'gross' ? 'on' : '' }, MONTH_NAMES.gross),
    h('a', { href: `#tracker/klein/${month}`, class: kind === 'klein' ? 'on' : '' }, MONTH_NAMES.klein));
}

/** Kästchen; voll/halb mit Stift-Schraffur. seed = Datum + Gewohnheit (gleiche Striche bei jedem Zeichnen). */
export function box(state, seed = '', small = false) {
  const el = h('span', { class: `box ${state || 'leer'}`, 'aria-hidden': 'true' });
  if (state === 'voll' || state === 'halb') el.append(hatch({ seed: seed + state, half: state === 'halb', width: small ? 1 : 1.5 }));
  return el;
}

function pointsBar(p, cls = '', seed = 'p') {
  const bar = h('span', { class: `pbar ${cls}`, title: `${fmtPts(p)} von ${MAX} Punkten` });
  const width = cls.includes('big') ? 1.5 : 1.1;
  for (let i = 0; i < MAX; i++) {
    const fill = Math.max(0, Math.min(1, p - i));
    const cell = h('span', { class: 'seg-cell' + (fill >= 1 ? ' full' : fill > 0 ? ' half' : '') });
    if (fill > 0) {
      // halber Punkt: linke Hälfte ausgemalt
      const area = fill >= 1 ? cell : cell.appendChild(h('span', { class: 'half-area' }));
      area.append(hatch({ seed: `${seed}-${i}`, aspect: fill >= 1 ? 1 : 0.5, width }));
    }
    bar.append(cell);
  }
  return bar;
}

/** Aktualisiert die Ansicht, wenn der Abgleich neue Daten gebracht hat. */
function onSynced(el, fn) {
  const unsub = sync.onSyncState((st) => {
    if (!el.isConnected) return unsub();
    if (st.status === 'ok') fn();
  });
}

// ---------- Einstieg ----------
export function trackerView(args = []) {
  const [mode, param] = args;
  if (mode === 'klein') return miniMonth(param);
  if (mode !== 'tag') { // Reiter öffnet mit dem aktuellen Monat
    const ym = validMonth(param) ? param : today().slice(0, 7);
    return monthPage(ym);
  }
  return dayPage(mode === 'tag' && validDay(param) ? param : today(), { demo: demoTags() });
}

// ---------- Tagesseite ----------
let lastSave = Promise.resolve(); // letzte Speicherung (auch vom vorher offenen Tag)

/**
 * Tagesseite. opts.embed: ohne Kopf/Navigation, nur Tag abschließen (Abendroutine).
 * opts.demo: { [datum]: tag } im Speicher der Seite statt des echten Speichers.
 */
export function dayPage(dayId, opts = {}) {
  const { embed = false, demo: demoStore = null } = opts;
  const paper = h('section', { class: 'paper' + (embed ? ' embed' : ''), id: embed ? 'day-close' : 'tracker' });
  const isToday = dayId === today();
  const title = parseDay(dayId).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  paperTheme(paper); // Hell/Dunkel gilt für die ganze App (Schalter oben)
  if (!embed) paper.append(
    h('div', { class: 'ptools' }, modeSwitch('tag', dayId, dayId.slice(0, 7))),
    h('div', { class: 'pnav' },
      h('a', { class: 'pbtn', href: `#tracker/tag/${addDays(dayId, -1)}`, 'aria-label': 'Vorheriger Tag', id: 'prev-day' }, '‹'),
      h('h2', { class: 'hand ptitle' }, title),
      h('a', { class: 'pbtn', href: `#tracker/tag/${addDays(dayId, 1)}`, 'aria-label': 'Nächster Tag', id: 'next-day' }, '›'),
      isToday ? null : h('a', { class: 'pbtn', href: '#tracker/tag/' + today() }, 'Heute'))
  );
  const body = h('div', { class: 'pbody' }, h('p', { class: 'pmuted' }, 'Lade …'));
  paper.append(body);

  let data = emptyDay();
  let savedJSON = JSON.stringify(data);
  let saving = Promise.resolve();
  let textTimer = null;

  const save = () => {
    clearTimeout(textTimer);
    const snapshot = normalize(data);
    const json = JSON.stringify(snapshot);
    if (json === savedJSON) return saving;
    savedJSON = json;
    saving = saving.then(() => (demoStore ? (demoStore[dayId] = snapshot) : store.put(COLL, snapshot, dayId))).catch((e) => console.error(e));
    lastSave = saving;
    return saving;
  };
  // Beim Verlassen der Seite nichts verlieren.
  window.addEventListener('hashchange', save, { once: true });
  window.addEventListener('pagehide', save, { once: true });

  // --- Bausteine ---
  const ptsText = h('span', { class: 'hand pts-num', id: 'points' });
  const ptsBarWrap = h('span', {});
  const updatePoints = () => {
    const p = points(data, dayId);
    ptsText.textContent = `${fmtPts(p)} / ${MAX}`;
    ptsBarWrap.replaceChildren(pointsBar(p, 'big', dayId));
  };

  const habitBtn = (hb) => {
    const btn = h('button', { type: 'button', class: 'habit', 'data-habit': hb.id, title: hb.hint });
    const draw = () => {
      const st = data.habits[hb.id] || '';
      btn.replaceChildren(box(st, dayId + hb.id), h('span', { class: 'hlabel' }, hb.label));
      btn.setAttribute('aria-label', `${hb.label}: ${st || 'leer'}`);
      btn.dataset.state = st || 'leer';
    };
    btn.onclick = () => {
      const st = data.habits[hb.id] || '';
      const next = STATES[(STATES.indexOf(st) + 1) % STATES.length];
      if (next) data.habits[hb.id] = next;
      else delete data.habits[hb.id];
      draw();
      updatePoints();
      save();
    };
    draw();
    return btn;
  };

  let prevSleep = ''; // Schlafenszeit vom Vortag (für die Schlafdauer)
  const durText = h('span', { class: 'hand dur', id: 'sleep-duration' });
  const updateDuration = () => (durText.textContent = fmtDuration(sleepMinutes(prevSleep, data.wake)) || '–');
  // Schlafqualität: gut / mittel / schlecht, nochmal antippen hebt auf
  const sleepQPicker = () => {
    const wrap = h('span', { class: 'rating row sleepq', id: 'sleep-quality', role: 'group', 'aria-label': 'Schlafqualität' });
    const draw = () =>
      wrap.replaceChildren(
        ...SLEEP_Q.map(([v, face_, text]) =>
          h('button', {
              type: 'button', class: `smiley${data.sleepQ === v ? ' on' : ''}`, title: text, 'aria-label': text,
              'aria-pressed': data.sleepQ === v ? 'true' : 'false', 'data-v': v,
              onclick: () => {
                data.sleepQ = data.sleepQ === v ? '' : v;
                draw();
                save();
              },
            },
            face(face_)))
      );
    draw();
    return wrap;
  };
  const timeField = (key, id, label, hint) => {
    const input = h('input', { type: 'time', id, value: data[key] || '' });
    input.onchange = () => {
      data[key] = input.value;
      updateDuration();
      save();
    };
    return h('div', { class: 'ptime' },
      h('label', { for: id }, h('span', { class: 'arrow' }, label.slice(0, 1)), label.slice(1)),
      input,
      hint ? h('div', { class: 'pmuted small' }, hint) : null);
  };

  /** Skala 1,0–5,0 mit Regler und Zahl (Tagesstimmung, Energie). */
  const scaleBlock = (key, title) => {
    const range = h('input', { type: 'range', min: '1', max: '5', step: '0.1', id: `${key}-range`, 'aria-label': title });
    const num = h('input', { type: 'text', inputmode: 'decimal', id: `${key}-num`, 'aria-label': `${title} als Zahl`, class: 'num' });
    const clear = h('button', { type: 'button', class: 'pbtn small', id: `${key}-clear` }, 'leeren');
    const draw = () => {
      const set = data[key] != null;
      range.value = set ? data[key] : 1; // ohne Eintrag: blass auf dem niedrigsten Wert
      range.classList.toggle('unset', !set);
      num.value = set ? fmt1(data[key]) : '';
      num.placeholder = '–';
      clear.hidden = !set;
    };
    const setMood = (v) => {
      data[key] = Number.isFinite(v) ? clampMood(v) : null;
      draw();
      save();
    };
    range.oninput = () => setMood(parseFloat(range.value));
    num.onchange = () => setMood(num.value === '' ? NaN : parseFloat(num.value.replace(',', '.')));
    clear.onclick = () => setMood(NaN);
    draw();
    return h('div', { class: `pblock scale scale-${key}` },
      h('h3', { class: 'hand' }, title),
      h('div', { class: 'mood-row' }, h('span', { class: 'pmuted' }, '1'), h('span', { class: 'range-wrap' }, range), h('span', { class: 'pmuted' }, '5'), num, clear));
  };

  const textBlock = () => {
    const bind = (el, key) => {
      el.oninput = () => {
        data[key] = el.value;
        clearTimeout(textTimer);
        textTimer = setTimeout(save, 600);
      };
      el.onblur = save;
      return el;
    };
    const title = bind(h('input', { type: 'text', id: 'day-title', class: 'day-title', placeholder: 'Der Tag in wenigen Worten', value: data.text, maxlength: '120' }), 'text');
    const desc = bind(h('textarea', { id: 'day-desc', placeholder: 'Beschreibung (optional)', value: data.desc }), 'desc');
    return h('div', { class: 'pblock' },
      h('h3', { class: 'hand' }, 'Tagestitel'), title,
      h('label', { for: 'day-desc', class: 'plabel' }, 'Beschreibung'), desc);
  };

  const momentsBlock = (kind) => {
    const K = MOMENT_KINDS[kind];
    const list = h('ul', { class: `moments k-${kind}`, id: kind === 'mood' ? 'moments' : 'emoments' });
    const draw = () => {
      const items = [...data[K.field]].sort((a, b) => (a.t || '').localeCompare(b.t || ''));
      list.replaceChildren(
        ...items.map((m) =>
          h('li', {},
            h('span', { class: 'mt' }, m.t || '–'),
            h('span', { class: 'mv hand' }, fmt1(m.v)),
            h('span', { class: 'mw' }, m.why || ''),
            h('button', {
              type: 'button', class: 'pbtn small', 'aria-label': `${K.one} löschen`,
              onclick: () => {
                data[K.field] = data[K.field].filter((x) => x.id !== m.id);
                draw();
                save();
              },
            }, '✕')))
      );
      if (!items.length) list.append(h('li', { class: 'pmuted small' }, `Noch keine ${K.one}.`));
    };
    const t = h('input', { type: 'time', id: `${K.id}-time`, value: nowTime(), 'aria-label': 'Uhrzeit' });
    const v = h('input', { type: 'text', inputmode: 'decimal', id: `${K.id}-val`, placeholder: '3,5', class: 'num', 'aria-label': 'Wert 1 bis 5' });
    const why = h('input', { type: 'text', id: `${K.id}-why`, placeholder: 'Grund', 'aria-label': 'Grund' });
    const err = h('div', { class: 'msg error' });
    const form = h('form', {
        class: 'moment-form',
        onsubmit: (e) => {
          e.preventDefault();
          const val = parseFloat(String(v.value).replace(',', '.'));
          if (!Number.isFinite(val) || val < 1 || val > 5) {
            err.textContent = 'Wert zwischen 1,0 und 5,0 eingeben.';
            return;
          }
          err.textContent = '';
          data[K.field].push({ id: Math.random().toString(36).slice(2, 10), t: t.value, v: clampMood(val), why: why.value.trim() });
          v.value = why.value = '';
          t.value = nowTime();
          draw();
          save();
        },
      },
      t, v, why, h('button', { class: 'pbtn', type: 'submit', id: `${K.id}-add` }, '+ Eintragen'));
    draw();
    return h('div', { class: 'pblock' },
      h('h3', { class: 'hand' }, K.many),
      list, form, err);
  };

  const fill = () => {
    if (embed) {
      body.replaceChildren(
        h('div', { class: 'pblock' },
          h('h3', { class: 'hand' }, 'Gewohnheiten'),
          h('div', { class: 'habits', id: 'habits' }, habitsFor(dayId).map(habitBtn)),
          h('div', { class: 'pts-row' }, ptsBarWrap, ptsText)),
        scaleBlock('mood', 'Tagesstimmung'),
        scaleBlock('energy', 'Energie'),
        textBlock());
      updatePoints();
      return;
    }
    body.replaceChildren(
      h('div', { class: 'pblock' },
        h('h3', { class: 'hand' }, 'Gewohnheiten'),
        h('div', { class: 'habits', id: 'habits' }, habitsFor(dayId).map(habitBtn)),
        h('div', { class: 'pts-row' }, ptsBarWrap, ptsText)),
      h('div', { class: 'pblock times' },
        timeField('wake', 'wake-time', '↑ Aufstehzeit'),
        timeField('sleep', 'sleep-time', '↓ Schlafenszeit'),
        h('div', { class: 'ptime' },
          h('label', { title: 'Schlafenszeit vom Vortag bis Aufstehzeit heute' }, h('span', { class: 'arrow' }, '☾'), 'Schlafdauer'),
          durText),
        h('div', { class: 'ptime' },
          h('label', {}, h('span', { class: 'arrow' }, '☾'), 'Schlafqualität'),
          sleepQPicker())),
      scaleBlock('mood', 'Tagesstimmung'),
      scaleBlock('energy', 'Energie'),
      textBlock(),
      momentsBlock('mood'),
      momentsBlock('energy'),
      demoStore ? null : trackerPhotos(dayId)
    );
    updatePoints();
    updateDuration();
  };

  const load = async () => {
    await lastSave; // erst fertig speichern, was der vorige Tag noch offen hatte
    const get = (id) => (demoStore ? demoStore[id] || null : store.get(COLL, id));
    const rec = await get(dayId);
    data = normalize(rec);
    prevSleep = (await get(addDays(dayId, -1)))?.sleep || '';
    savedJSON = JSON.stringify(data);
    const old = embed ? null : await oldDay(dayId); // Einträge aus der alten Mood-App
    if (old && !hasContent(data)) {
      body.replaceChildren(old);
      if (!demoStore) body.append(trackerPhotos(dayId));
      return;
    }
    fill();
    if (old) body.append(old);
  };
  load();

  // Neue Daten vom anderen Gerät übernehmen, solange hier nichts offen ist.
  onSynced(paper, async () => {
    if (demoStore) return;
    const rec = normalize(await store.get(COLL, dayId));
    const json = JSON.stringify(rec);
    const editing = paper.contains(document.activeElement) && document.activeElement.matches('input, textarea');
    if (json !== savedJSON && JSON.stringify(normalize(data)) === savedJSON && !editing) {
      data = rec;
      savedJSON = json;
      fill();
    }
  });

  return paper;
}

// ---------- Monatsseite ----------
function monthPage(ym) {
  const paper = h('section', { class: 'paper', id: 'tracker' });
  paperTheme(paper);
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysIn = new Date(y, m, 0).getDate();
  const monthName = first.toLocaleDateString('de-DE', { month: 'long' });
  const t = today();
  const dayLink = t.startsWith(ym) ? t : `${ym}-01`;

  paper.append(
    h('div', { class: 'ptools' }, modeSwitch('monat', dayLink, ym), kindSwitch('gross', ym)),
    h('div', { class: 'pnav' },
      h('a', { class: 'pbtn', href: `#tracker/monat/${addMonths(ym, -1)}`, 'aria-label': 'Vorheriger Monat', id: 'prev-month' }, '‹'),
      h('h2', { class: 'hand ptitle month-title' }, h('span', { class: 'accent' }, monthName.toUpperCase()), ' ', h('span', {}, String(y).slice(2))),
      h('a', { class: 'pbtn', href: `#tracker/monat/${addMonths(ym, 1)}`, 'aria-label': 'Nächster Monat', id: 'next-month' }, '›'),
      ym === today().slice(0, 7) ? null : h('a', { class: 'pbtn', href: '#tracker/monat/' + today().slice(0, 7), id: 'this-month' }, 'Dieser Monat'))
  );
  const body = h('div', { class: 'pbody' }, h('p', { class: 'pmuted' }, 'Lade …'));
  paper.append(body, h('p', { class: 'pmuted small rotate-hint' }, 'Tipp: Handy quer halten oder die Tabelle seitlich wischen.'));

  const strip = h('div', { id: 'year-strip-slot' });
  paper.querySelector('.ptools').after(strip);
  let gapped = false;

  const load = async () => {
    const demo = demoOn(); // Beispieldaten (Schalter in den Einstellungen)
    let byDay, ratings;
    let own = {}; // alle eigenen Tage mit Inhalt, für Jahresleiste und Pausen
    if (demo) {
      // Beispiel für alte Daten: Januar bis Juli 2026 importiert, dann Pause bis November
      const noOwn = (id) => id >= DEMO_RANGE[0] && id < '2026-12';
      for (let i = 1; i <= 12; i++) {
        const id = `${y}-${pad(i)}`;
        if (!noOwn(id)) own[`${id}-15`] = demoMonth(id, 28).byDay[`${id}-15`];
      }
      ({ byDay, ratings } = noOwn(ym) ? { byDay: {}, ratings: {} } : demoMonth(ym, daysIn));
      // Mit den Beispieldaten von Heute und Tagesseite abgleichen: dort Geänderte gewinnen,
      // Monatsdaten bis heute dorthin übernehmen, damit ein angeklickter Tag dasselbe zeigt.
      const tags = demoTags();
      for (const id of Object.keys(byDay)) {
        if (tags[id]) byDay[id] = normalize(tags[id]);
        else if (id <= t) tags[id] = JSON.parse(JSON.stringify(byDay[id]));
      }
    }
    else {
      const before = addDays(`${ym}-01`, -1); // letzter Tag des Vormonats, für die Schlafdauer am 1.
      const all = await store.list(COLL);
      own = Object.fromEntries(all.filter((r) => hasContent(r.data)).map((r) => [r.id, normalize(r.data)]));
      const recs = all.filter((r) => r.id.startsWith(ym + '-') || r.id === before);
      byDay = Object.fromEntries(recs.map((r) => [r.id, normalize(r.data)]));
      ratings = Object.fromEntries((await store.list(RATING_COLL)).map((r) => [r.id, r.data?.v || '']));
    }
    const index = await monthIndex(own);
    if (demo && y === 2026) index['2026-12'] ||= { old: false, mood: null };
    strip.replaceChildren(yearStrip(index, ym));
    const gap = ym < today().slice(0, 7) ? gapAround(index, ym) : null;
    if (gap) {
      const [name, yy] = gapTitle(gap);
      paper.querySelector('.month-title').replaceChildren(h('span', { class: 'accent' }, name), ' ', h('span', {}, yy));
      paper.querySelector('.month-title').classList.add('gap-head');
      paper.querySelector('#prev-month').setAttribute('href', `#tracker/monat/${gap.before}`);
      paper.querySelector('#next-month').setAttribute('href', `#tracker/monat/${gap.after}`);
      paper.querySelector('.rotate-hint').hidden = true;
      paper.querySelector('#kind-switch').hidden = true;
      gapped = true;
      body.replaceChildren(gapPage(gap));
      return;
    }
    if (gapped) return window.dispatchEvent(new Event('hashchange')); // Abgleich hat die Lücke gefüllt: Seite neu aufbauen
    if (index[ym]?.old) {
      paper.querySelector('#kind-switch').hidden = true;
      paper.querySelector('.imp-badge') || paper.querySelector('.pnav').after(h('p', { class: 'imp-line' }, importBadge()));
      const mine = Object.fromEntries(Object.entries(own).filter(([id]) => id.startsWith(ym + '-')));
      body.replaceChildren(...(await oldMonth(ym, daysIn, mine, ratings[`M-${ym}`])));
      return;
    }
    const habits = habitsFor(ym);
    // Routinen: eine Spalte für alle zusammen, nur wenn es im Monat welche gibt. Antippen → eigener Monatstracker
    const minis = await loadMini({ month: true });
    const dayIds = Array.from({ length: daysIn }, (_, i) => `${ym}-${pad(i + 1)}`);
    const shares = dayIds.map((id) => miniShare(minis, id));
    const openMini = (e) => {
      e.stopPropagation(); // nicht zusätzlich die Tagesseite öffnen
      location.hash = `#tracker/klein/${ym}`;
    };
    const hasMini = shares.some(Boolean);
    const rows = [];
    for (let d = 1; d <= daysIn; d++) {
      const id = `${ym}-${pad(d)}`;
      const data = byDay[id];
      const date = new Date(y, m - 1, d);
      const wd = date.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2);
      const p = data ? points(data, id) : 0;
      const open = () => (location.hash = `#tracker/tag/${id}`);
      rows.push(
        h('tr', {
            class: [id === t ? 'today' : '', id > t && !demo ? 'future' : '', date.getDay() === 0 ? 'sunday' : ''].join(' ').trim(),
            tabindex: '0', 'data-day': id, onclick: open,
            onkeydown: (e) => (e.key === 'Enter' ? open() : null),
          },
          h('td', { class: 'dnum' }, h('span', {}, String(d)), h('span', { class: 'wd' }, wd)),
          h('td', { class: 'dtext' }, data?.text?.trim().split('\n')[0] || ''),
          habits.map((hb) => h('td', { class: 'hcell' }, box(data?.habits?.[hb.id] || '', id + hb.id, true))),
          hasMini ? h('td', { class: 'hcell mcell', onclick: openMini }, shares[d - 1] ? miniDot(shares[d - 1], id) : '') : null,
          h('td', { class: 'tcell' }, data?.wake || ''),
          h('td', { class: 'tcell' }, data?.sleep || ''),
          h('td', { class: 'tcell dcell' }, fmtDuration(sleepMinutes(byDay[addDays(id, -1)]?.sleep, data?.wake)).replace(' h', '')),
          h('td', { class: 'qualcell', title: data?.sleepQ ? `Schlafqualität: ${data.sleepQ}` : '' },
            data?.sleepQ ? smileyQ(data.sleepQ) : ''),
          h('td', { class: 'ecell', title: data?.mood != null ? `Stimmung ${fmt1(data.mood)}` : '' }, data?.mood != null ? meter(data.mood, 'small mood') : ''),
          h('td', { class: 'ecell', title: data?.energy != null ? `Energie ${fmt1(data.energy)}` : '' }, data?.energy != null ? meter(data.energy, 'small energy') : ''),
          h('td', { class: 'barcell' }, pointsBar(p, '', id)),
          h('td', { class: 'pnum hand' }, data && hasContent(data) ? fmtPts(p) : ''),
          weekCell(date, d, daysIn, ratings))
      );
    }
    const miniFoot = monthQuota(ym, minis, dayIds, MONTH_NAMES.klein);
    miniFoot.classList.add('mcell');
    miniFoot.onclick = openMini;
    const table = h('table', { class: 'month', id: 'month-table' },
      h('thead', {},
        h('tr', {},
          h('th', {}, ''),
          h('th', { class: 'dtext' }, ''),
          habits.map((hb) => h('th', { class: 'vhead', title: hb.hint ? `${hb.label}: ${hb.hint}` : hb.label }, h('span', {}, hb.label))),
          hasMini ? h('th', { class: 'vhead mcell', title: 'Routinen (zählen nicht zu den Punkten)', onclick: openMini }, h('span', {}, h('a', { href: `#tracker/klein/${ym}` }, MONTH_NAMES.klein))) : null,
          h('th', { class: 'arrowhead', title: 'Aufstehzeit' }, '↑'),
          h('th', { class: 'arrowhead', title: 'Schlafenszeit' }, '↓'),
          h('th', { class: 'arrowhead', title: 'Schlafdauer (Stunden:Minuten)' }, '☾'),
          h('th', { class: 'vhead', title: 'Schlafqualität' }, h('span', {}, 'Schlaf')),
          h('th', { class: 'vhead mood-c', title: 'Tagesstimmung' }, h('span', {}, 'Stimmung')),
          h('th', { class: 'vhead energy-c', title: 'Energie' }, h('span', {}, 'Energie')),
          h('th', { class: 'hand phead', colspan: '2' }, 'Punkte'),
          h('th', { class: 'vhead', title: 'Wochenbewertung' }, h('span', {}, 'Woche')))),
      h('tbody', {}, rows),
      habitQuota(ym, byDay, hasMini ? miniFoot : null));

    // Zusammenfassung
    const filled = Object.entries(byDay).filter(([k, d]) => k.startsWith(ym + '-') && hasContent(d));
    const moods = Array.from({ length: daysIn }, (_, i) => byDay[`${ym}-${pad(i + 1)}`]?.mood ?? null);
    const energies = Array.from({ length: daysIn }, (_, i) => byDay[`${ym}-${pad(i + 1)}`]?.energy ?? null);
    const avg = (arr) => {
      const v = arr.filter((x) => x != null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const avgMood = avg(moods);
    const avgEnergy = avg(energies);
    const avgPts = filled.length ? filled.reduce((a, [id, d]) => a + points(d, id), 0) / filled.length : null;

    body.replaceChildren(
      h('div', { class: 'table-wrap' }, table),
      h('div', { class: 'month-bottom' },
        curveBlock(moods, energies, Array.from({ length: daysIn }, (_, i) => byDay[`${ym}-${pad(i + 1)}`]?.sleepQ || ''),
          Array.from({ length: daysIn }, (_, i) => {
            const id = `${ym}-${pad(i + 1)}`;
            return sleepMinutes(byDay[addDays(id, -1)]?.sleep, byDay[id]?.wake);
          })),
        h('div', { class: 'pblock summary', id: 'summary' },
          h('h3', { class: 'hand' }, 'Zusammenfassung'),
          h('div', { class: 'sum-row' },
            h('span', { class: 'sum-label' }, 'Ø Stimmung'),
            h('span', { class: 'hand sum-val mood-c', id: 'avg-mood' }, avgMood == null ? '–' : fmt1(avgMood)),
            meter(avgMood, 'mood')),
          h('div', { class: 'sum-row' },
            h('span', { class: 'sum-label' }, 'Ø Energie'),
            h('span', { class: 'hand sum-val energy-c', id: 'avg-energy' }, avgEnergy == null ? '–' : fmt1(avgEnergy)),
            meter(avgEnergy, 'energy')),
          h('div', { class: 'sum-row' },
            h('span', { class: 'sum-label' }, 'Ø Punkte'),
            h('span', { class: 'hand sum-val', id: 'avg-points' }, avgPts == null ? '–' : fmt1(avgPts)),
            pointsBar(avgPts ?? 0, 'sum', 'sum' + ym)),
          h('div', { class: 'month-rating' },
            h('span', { class: 'sum-label' }, 'Monat'),
            ratingPicker(`M-${ym}`, ratings[`M-${ym}`], 'row', `Bewertung ${monthName} ${y}`)),
          h('p', { class: 'pmuted small' }, `${filled.length} von ${daysIn} Tagen eingetragen.`)))
    );
  };
  load();
  onSynced(paper, load);
  return paper;
}

/** Zelle unter der Monatstabelle: stehende Leiste, Prozent und darunter nochmal der Name. share 0–1, null = noch nichts. */
export function quotaCell(ym, id, label, share, title) {
  const pct = Math.round((share || 0) * 100);
  const bar = h('span', { class: 'qbar', title: share == null ? label : `${label}: ${pct} % ${title}` });
  const fill = h('span', { class: 'qfill' });
  fill.style.height = `${pct}%`;
  if (pct > 0) fill.append(hatch({ seed: `q${ym}${id}`, aspect: 10 / (44 * (pct / 100)), width: 1.1, density: 0.8, vertical: true }));
  bar.append(fill);
  return h('td', { class: 'qcell', 'data-habit': id }, bar, h('span', { class: 'qnum' }, share == null ? '–' : String(pct)), h('span', { class: 'qname' }, label));
}

/** Fußzeile: pro Gewohnheit Anteil im Monat (voll 1, halb 0,5) bezogen auf die eingetragenen Tage; miniCell = Zelle der Routinen. */
function habitQuota(ym, byDay, miniCell) {
  const days = Object.entries(byDay).filter(([k, d]) => k.startsWith(ym + '-') && hasContent(d)).map(([, d]) => d);
  const cells = habitsFor(ym).map((hb) => {
    const sum = days.reduce((a, d) => a + ({ voll: 1, halb: 0.5 }[d.habits?.[hb.id]] || 0), 0);
    return quotaCell(ym, hb.id, hb.label, days.length ? sum / days.length : null, 'der eingetragenen Tage');
  });
  if (miniCell) cells.push(miniCell);
  return h('tfoot', {},
    h('tr', {},
      h('td', { class: 'qlabel', colspan: '2', title: days.length ? `Anteil an ${days.length} eingetragenen Tagen` : '' }),
      cells,
      h('td', { colspan: '9' })));
}

// ---------- Beispieldaten (nur Ansicht, nie gespeichert) ----------

const DEMO_TITLES = [
  'Ruhiger Tag', 'Viel geschafft', 'Mit Freunden gekocht', 'Langer Spaziergang', 'Müde, aber okay',
  'Sport am Morgen', 'Regen und Buch', 'Kreativer Abend', 'Stressiger Arbeitstag', 'Ausgeschlafen',
  'Kino', 'Neues Rezept ausprobiert', 'Faulenzen', 'Familie besucht', 'Lange gelesen', 'Erkältet',
];

/** Zufällige, aber feste Beispieldaten für einen Monat (gleicher Monat = gleiche Daten). */
function demoMonth(ym, daysIn) {
  const rnd = seeded('demo' + ym);
  const r = (a, b) => a + rnd() * (b - a);
  const time = (from, span) => {
    const m = Math.round((from + rnd() * span) / 5) * 5;
    return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  };
  const byDay = {};
  const ratings = {};
  let mood = r(2.5, 4), energy = r(2.5, 4);
  for (let d = 1; d <= daysIn; d++) {
    const id = `${ym}-${pad(d)}`;
    mood = Math.min(5, Math.max(1, mood + (3.4 - mood) * 0.3 + r(-0.9, 0.9))); // schwankt um 3,4
    energy = Math.min(5, Math.max(1, energy * 0.5 + mood * 0.5 + r(-0.9, 0.9)));
    const habits = {};
    for (const hb of habitsFor(ym)) {
      const x = rnd();
      if (x < 0.5) habits[hb.id] = 'voll';
      else if (x < 0.65) habits[hb.id] = 'halb';
    }
    byDay[id] = normalize({
      habits,
      wake: time(6 * 60, 150),
      sleep: time(22 * 60, 165),
      sleepQ: ['gut', 'gut', 'mittel', 'mittel', 'schlecht'][Math.floor(rnd() * 5)],
      mood: Math.round(mood * 10) / 10,
      energy: Math.round(energy * 10) / 10,
      text: DEMO_TITLES[Math.floor(rnd() * DEMO_TITLES.length)],
    });
    const date = parseDay(id);
    if (date.getDay() === 1 || d === 1) ratings[`W-${isoWeek(date)}`] = ['schlecht', 'neutral', 'gut'][Math.floor(rnd() * 3)];
  }
  ratings[`M-${ym}`] = 'gut';
  // Schlafenszeit am letzten Abend des Vormonats, damit der 1. eine Schlafdauer hat
  byDay[addDays(`${ym}-01`, -1)] = normalize({ sleep: time(22 * 60, 165) });
  return { byDay, ratings };
}

// Schlafqualität: Wert, Gesicht, Text
const SLEEP_Q = [
  ['schlecht', 'schlecht', 'Schlecht geschlafen'],
  ['mittel', 'neutral', 'Mittel geschlafen'],
  ['gut', 'gut', 'Gut geschlafen'],
];

/** Kleines Gesicht für die Schlafqualität in der Monatstabelle. */
export const smileyQ = (q) => h('span', { class: `smiley mini ${q}` }, face(SLEEP_Q.find((x) => x[0] === q)[1]));

// ---------- Wochen- und Monatsbewertung (von Hand, nicht berechnet) ----------
const RATINGS = [
  ['schlecht', 'Unzufrieden'],
  ['neutral', 'Geht so'],
  ['gut', 'Zufrieden'],
];

/** Zelle mit Wochenbewertung: steht in der ersten Zeile jeder Woche und reicht über alle Tage der Woche im Monat. */
function weekCell(date, d, daysIn, ratings) {
  const dow = (date.getDay() + 6) % 7; // 0 = Montag
  if (d !== 1 && dow !== 0) return null;
  const span = Math.min(7 - dow, daysIn - d + 1);
  const key = `W-${isoWeek(date)}`;
  return h('td', { class: 'wcell', rowspan: String(span), onclick: (e) => e.stopPropagation() },
    ratingPicker(key, ratings[key], span >= 3 ? 'col' : 'row', `Bewertung KW ${Number(key.slice(-2))}`));
}

/** Drei Smileys; einer kann markiert werden, erneutes Antippen hebt die Markierung auf. */
export function ratingPicker(key, value, dir, label) {
  const wrap = h('span', { class: `rating ${dir}`, role: 'group', 'aria-label': label, 'data-rating': key });
  let current = value || '';
  const draw = () =>
    wrap.replaceChildren(
      ...RATINGS.map(([v, text]) =>
        h('button', {
            type: 'button', class: `smiley ${v}${current === v ? ' on' : ''}`, title: text,
            'aria-label': text, 'aria-pressed': current === v ? 'true' : 'false', 'data-v': v,
            onclick: async (e) => {
              e.stopPropagation();
              current = current === v ? '' : v;
              draw();
              if (demoOn()) return; // Beispieldaten: nichts speichern
              if (current) await store.put(RATING_COLL, { v: current }, key);
              else await store.remove(RATING_COLL, key);
            },
          },
          face(v)))
    );
  draw();
  return wrap;
}

function face(kind) {
  const el = (tag, attrs) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const svg = el('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  const mouth = { schlecht: 'M7.5 17 Q12 12.5 16.5 17', neutral: 'M8 15.5 L16 15.5', gut: 'M7.5 14 Q12 18.5 16.5 14' }[kind];
  svg.append(
    el('circle', { cx: 12, cy: 12, r: 10, class: 'f' }),
    el('circle', { cx: 8.7, cy: 9.5, r: 1.3, class: 'e' }),
    el('circle', { cx: 15.3, cy: 9.5, r: 1.3, class: 'e' }),
    el('path', { d: mouth, class: 'm' })
  );
  return svg;
}

/** Leiste für Werte 1–5 (Stimmung rot, Energie grün wie eine Batterie). */
export function meter(v, cls = '') {
  const wrap = h('span', { class: `mood-meter ${cls}`, title: v == null ? '' : `${fmt1(v)} von 5` });
  const fill = h('span', { class: 'mood-fill' });
  const share = v == null ? 0 : v / 5; // 1 = sehr niedrig, nicht leer
  fill.style.width = `${share * 100}%`;
  const small = cls.includes('small');
  if (share > 0) fill.append(hatch({ seed: `${cls}${v}`, aspect: share * (small ? 3.6 : 10), width: small ? 0.9 : 1.2 }));
  wrap.append(fill);
  return wrap;
}

/** Kurve als SVG: x = Tag, y = 1–5. Stimmung rot, Energie grün, beide durchgezogen.
 *  Lücken (kein Eintrag) unterbrechen die Linie. */
// Schlafdauer → Höhe des Schlafbands (Achse 0–5). Nicht linear: kurz ↔ normal ↔ lang
// sollen gut unterscheidbar sein; 5,5 h = flach, 8–9,5 h = mittel, 11 h = bis zur 1.
const SLEEP_STEPS = [[0, 0.12], [5.5, 0.2], [7, 0.38], [8, 0.56], [9.5, 0.78], [11, 1], [24, 1]];
export function sleepBand(min) {
  if (min == null) return 0.5; // keine Dauer bekannt: mittlere Höhe wie bisher
  const hrs = min / 60;
  for (let i = 1; i < SLEEP_STEPS.length; i++) {
    const [h1, v1] = SLEEP_STEPS[i];
    if (hrs <= h1) {
      const [h0, v0] = SLEEP_STEPS[i - 1];
      return v0 + ((hrs - h0) / (h1 - h0)) * (v1 - v0);
    }
  }
  return 1;
}

/** levels: Namen der 5 Stufen an der Achse statt Zahlen (importierte Monate), z. B. { 4: 'Gut' }. */
function moodCurve(moods, energies, sleepQ = [], sleepMin = [], trend = 0, levels = null) {
  const n = moods.length;
  // Mit Stufennamen höher, am Handy mit größerer Schrift (das Bild wird dort stark verkleinert)
  const narrow = levels && matchMedia('(max-width: 640px)').matches;
  const left = narrow ? 112 : levels ? 72 : 24;
  const H = narrow ? 330 : levels ? 190 : 128;
  const W = left + 6 + n * 20, top = 10, bottom = H - (narrow ? 32 : 20);
  const x = (i) => left + i * 20 + 10;
  const yv = (v) => bottom - (v / 5) * (bottom - top); // Achse 0–5, Werte 1–5, Band für Schlaf 0–0,5
  const el = (tag, attrs, text) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'curve' + (levels ? ' levels' : ''), id: 'mood-curve', role: 'img', 'aria-label': 'Stimmung, Energie und Schlafqualität' });
  for (let v = 1; v <= 5; v++) {
    svg.append(el('line', { x1: left, x2: W - 4, y1: yv(v), y2: yv(v), class: 'gl' }));
    svg.append(el('text', { x: 6, y: yv(v) + 4, class: 'ax' }, axisName(levels?.[v]) || String(v)));
  }
  // Schlaf: Farbband über der x-Achse, Farbe = Qualität, Höhe = Schlafdauer (ein Abschnitt pro Tag)
  const gSleep = el('g', { class: 'g-sleep' });
  for (let i = 0; i < n; i++) {
    const q = sleepQ[i], m = sleepMin[i];
    if (!q && m == null) continue;
    const v = sleepBand(m);
    gSleep.append(el('rect', { x: x(i) - 9, y: yv(v), width: 18, rx: 1.5, height: yv(0) - yv(v),
      class: `sq-band ${q || 'none'}${m == null ? ' nodur' : ''}`, 'data-day': String(i + 1) }));
  }
  svg.append(gSleep);
  svg.append(el('line', { x1: left, x2: W - 4, y1: yv(0), y2: yv(0), class: 'axis' }));
  for (let i = 0; i < n; i++) if ((i + 1) % 5 === 0 || i === 0) svg.append(el('text', { x: x(i), y: H - 4, class: 'ax', 'text-anchor': 'middle' }, String(i + 1)));
  const series = (vals, lineCls, ptCls, group) => {
    const g = el('g', { class: group });
    let seg = [];
    const flush = () => {
      if (seg.length > 1) g.append(el('polyline', { points: seg.join(' '), class: lineCls }));
      seg = [];
    };
    vals.forEach((v, i) => {
      if (v == null) return flush();
      seg.push(`${x(i)},${yv(v)}`);
    });
    flush();
    vals.forEach((v, i) => {
      if (v != null) g.append(el('circle', { cx: x(i), cy: yv(v), r: 3.2, class: ptCls }));
    });
    svg.append(g);
  };
  if (!trend) {
    series(energies, 'ln-e', 'pt-e', 'g-energy');
    series(moods, 'ln', 'pt', 'g-mood');
    return svg;
  }
  // Trend: echte Punkte blass, darüber die geglättete Kurve als weiche Linie.
  const trendLine = (vals, lineCls, ptCls, group) => {
    const g = el('g', { class: group + ' is-trend' });
    vals.forEach((v, i) => {
      if (v != null) g.append(el('circle', { cx: x(i), cy: yv(v), r: 2.6, class: ptCls + ' faint' }));
    });
    const sm = smooth(vals, trend);
    const pts = sm.map((v, i) => (v == null ? null : [x(i), yv(v)])).filter(Boolean);
    if (pts.length > 1) g.append(el('path', { d: smoothPath(pts), class: lineCls + ' trend' }));
    svg.append(g);
  };
  trendLine(energies, 'ln-e', 'pt-e', 'g-energy');
  trendLine(moods, 'ln', 'pt', 'g-mood');
  return svg;
}

// ---------- Trendkurve (Glättung) ----------
export const SMOOTH_KEY = 'dt_smooth'; // Stärke 1–5 (Einstellungen, pro Gerät)
const CURVE_MODE_KEY = 'dt_curveMode'; // 'echt' | 'trend' (Umschalter am Graphen)
// Stufe 1–5 → Breite der Glättung in Tagen (Sigma). Bewusst mild: Stufe 1 folgt den Tagen fast.
const SMOOTH_SIGMA = [0, 0.35, 0.5, 0.7, 0.95, 1.3];
export const getSmooth = () => {
  const n = Number(localStorage.getItem(SMOOTH_KEY));
  return n >= 1 && n <= 5 ? Math.round(n) : 2;
};

/** Gauß-Glättung über die Tage: Stärke = Breite in Tagen. Fehlende Tage zählen nicht mit,
 *  werden aber zwischen zwei eingetragenen Tagen überbrückt. Außerhalb des ersten und letzten
 *  Eintrags bleibt die Kurve leer. */
export function smooth(vals, strength) {
  const idx = vals.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  if (!idx.length) return vals.map(() => null);
  const [lo, hi] = [idx[0], idx[idx.length - 1]];
  const sigma = SMOOTH_SIGMA[strength] || strength;
  const reach = Math.ceil(sigma * 3);
  return vals.map((_, i) => {
    if (i < lo || i > hi) return null;
    let sw = 0, sv = 0;
    for (let j = Math.max(0, i - reach); j <= Math.min(vals.length - 1, i + reach); j++) {
      if (vals[j] == null) continue;
      const w = Math.exp(-((i - j) ** 2) / (2 * sigma * sigma));
      sw += w;
      sv += w * vals[j];
    }
    return sw ? sv / sw : null;
  });
}

/** Weiche Linie durch die Punkte (Catmull-Rom als kubische Bézier-Kurven). */
function smoothPath(pts) {
  let d = `M${pts[0][0]},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(2)},${c1[1].toFixed(2)} ${c2[0].toFixed(2)},${c2[1].toFixed(2)} ${p2[0]},${p2[1].toFixed(2)}`;
  }
  return d;
}

const axisName = (s) => (s && s.length > 10 ? `${s.slice(0, 9)}…` : s);
const CURVE_KEY = 'dt_curveShow';
const CURVE_PARTS = [
  ['mood', 'Stimmung'],
  ['energy', 'Energie'],
  ['sleep', 'Schlaf'],
];

/** Graph mit Schaltern: Stimmung, Energie, Schlafqualität einzeln ein- und ausblenden (Wahl pro Gerät). */
/** energies = null bzw. opts.sleep = false: Werte gibt es nicht, Schalter und Linie entfallen. */
export function curveBlock(moods, energies, sleepQ, sleepMin, opts = {}) {
  const parts = CURVE_PARTS.filter(([k]) => (k !== 'energy' || energies) && (k !== 'sleep' || opts.sleep !== false));
  energies ||= moods.map(() => null);
  let show;
  try {
    show = { mood: true, energy: true, sleep: true, ...JSON.parse(localStorage.getItem(CURVE_KEY) || '{}') };
  } catch {
    show = { mood: true, energy: true, sleep: true };
  }
  let mode = localStorage.getItem(CURVE_MODE_KEY) === 'trend' ? 'trend' : 'echt';
  let svg = null;
  const apply = () => CURVE_PARTS.forEach(([k]) => svg.classList.toggle(`hide-${k}`, !show[k]));
  const build = () => {
    const next = moodCurve(moods, energies, sleepQ, sleepMin, mode === 'trend' ? getSmooth() : 0, opts.levels);
    svg?.replaceWith(next);
    svg = next;
    apply();
  };
  build();
  // Stärke der Glättung direkt unter der Legende, nur im Trend sichtbar (Wahl pro Gerät).
  const range = h('input', { type: 'range', min: 1, max: 5, step: 1, value: getSmooth(), id: 'smooth-range', 'aria-label': 'Stärke der Glättung' });
  range.oninput = () => {
    localStorage.setItem(SMOOTH_KEY, range.value);
    build();
  };
  const smoothRow = h('div', { class: 'small smooth-row', id: 'smooth-row', hidden: mode !== 'trend' },
    h('span', { class: 'pmuted' }, 'Glättung: leicht'), range, h('span', { class: 'pmuted' }, 'stark'));
  const modeBtns = h('div', { class: 'tseg curve-mode', id: 'curve-mode', role: 'group', 'aria-label': 'Echte Daten oder Trend' },
    [['echt', 'Echt'], ['trend', 'Trend']].map(([v, label]) => {
      const b = h('button', { type: 'button', 'data-mode': v, class: mode === v ? 'on' : '', 'aria-pressed': String(mode === v),
        title: v === 'trend' ? 'Geglättete Kurve (Stärke unter Einstellungen)' : 'Echte Tageswerte' }, label);
      b.onclick = () => {
        mode = v;
        localStorage.setItem(CURVE_MODE_KEY, v);
        modeBtns.querySelectorAll('button').forEach((x) => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        smoothRow.hidden = v !== 'trend';
        build();
      };
      return b;
    }));
  const toggles = h('div', { class: 'curve-toggles', role: 'group', 'aria-label': 'Im Graphen zeigen' },
    parts.map(([k, label]) => {
      const btn = h('button', { type: 'button', class: `ctoggle c-${k}`, 'data-part': k }, h('span', { class: 'swatch' }), label);
      const draw = () => {
        btn.classList.toggle('on', show[k]);
        btn.setAttribute('aria-pressed', show[k] ? 'true' : 'false');
      };
      btn.onclick = () => {
        show[k] = !show[k];
        localStorage.setItem(CURVE_KEY, JSON.stringify(show));
        draw();
        apply();
      };
      draw();
      return btn;
    }));
  return h('div', { class: 'pblock curve-block' },
    h('div', { class: 'curve-head' }, h('h3', { class: 'hand' }, 'Verlauf'), modeBtns),
    toggles,
    svg,
    opts.sleep === false ? null : h('div', { class: 'legend small sleep-legend' }, 'Schlaf: ',
      h('i', { class: 'sq gut' }), 'gut ', h('i', { class: 'sq mittel' }), 'mittel ', h('i', { class: 'sq schlecht' }), 'schlecht'),
    smoothRow);
}
