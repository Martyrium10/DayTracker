// Anzeige der importierten Mood-Daten im Tracker: alter Monat, alter Tag, Jahresleiste und
// die Pausenseite für leere Monate. Nur lesen; die Daten kommen aus js/altmood.js.

import { h } from './ui.js';
import { loadAlt, groupOf, GROUP_ORDER, UNKNOWN } from './altmood.js';
import { box, meter, smileyQ, curveBlock, quotaCell, ratingPicker, fmt1 } from './tracker.js';
import { hatch } from './pen.js';
import { photosByDay } from './photos.js';
import { thumbPair } from './fotos.js';
import { demoOn } from './demo.js';

const pad = (n) => String(n).padStart(2, '0');
export const MAX_COLS = 12; // mehr Tätigkeiten passen nicht in die Breite; der Rest zählt unter „Weitere“
const monthName = (ym, opt = { month: 'long' }) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1, 1).toLocaleDateString('de-DE', opt);
const avg = (arr) => {
  const v = arr.filter((x) => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export const importBadge = () => h('span', { class: 'imp-badge', title: 'Aus der alten Mood-Tracker-App übernommen' }, 'importiert');

/** Monate mit Einträgen: { 'JJJJ-MM': { old, mood } }. own = eigene Tage { Datum: Tag }.
 *  old: Im Monat liegen mehr importierte als eigene Tage. */
export async function monthIndex(own) {
  const alt = await loadAlt();
  const by = {};
  const add = (id, mood, key) => {
    const m = (by[id.slice(0, 7)] ||= { own: 0, imp: 0, moods: [] });
    m[key]++;
    m.moods.push(mood ?? null);
  };
  for (const [id, d] of Object.entries(own)) add(id, d.mood, 'own');
  for (const [id, d] of Object.entries(alt.days)) if (!own[id]) add(id, d.mood, 'imp');
  return Object.fromEntries(Object.entries(by).map(([ym, m]) => [ym, { old: m.imp > m.own, mood: avg(m.moods) }]));
}

/** Leere Monate rund um ym, wenn davor und danach Einträge stehen: [erster, letzter], sonst null. */
export function gapAround(index, ym) {
  if (index[ym]) return null;
  const all = Object.keys(index).sort();
  const before = all.filter((m) => m < ym).pop();
  const after = all.find((m) => m > ym);
  return before && after ? { before, after, from: step(before, 1), to: step(after, -1) } : null;
}
function step(ym, n) {
  const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** Zwölf Monate zum Springen; leere gestrichelt, importierte lila umrandet. */
export function yearStrip(index, ym) {
  const y = ym.slice(0, 4);
  return h('nav', { class: 'ystrip', id: 'year-strip', 'aria-label': `Monate ${y}` }, Array.from({ length: 12 }, (_, i) => {
    const id = `${y}-${pad(i + 1)}`;
    const m = index[id];
    return h('a', {
        href: `#tracker/monat/${id}`, 'data-month': id, 'aria-current': id === ym ? 'page' : null,
        class: ['ym', id === ym ? 'on' : '', m ? (m.old ? 'old' : '') : 'gap'].join(' ').trim(),
        title: `${monthName(id)} ${y}${m ? (m.mood == null ? '' : ` · Ø Stimmung ${fmt1(m.mood)}`) + (m.old ? ' · importiert' : '') : ' · keine Einträge'}`,
      },
      h('b', {}, monthName(id, { month: 'short' }).replace('.', '').slice(0, 3)),
      m && m.mood != null ? meter(m.mood, 'small mood') : h('span', { class: 'ym-none' }, '–'));
  }));
}

/** Seite für zusammenhängende leere Monate, mit einem Foto pro Monat (falls vorhanden). */
export function gapPage(gap) {
  const months = [];
  for (let m = gap.from; m <= gap.to; m = step(m, 1)) months.push(m);
  const photos = h('div', { class: 'gap-photos', id: 'gap-photos' });
  const text = h('p', { class: 'pmuted' }, months.length > 1 ? `In diesen ${months.length} Monaten gibt es keine Einträge.` : 'In diesem Monat gibt es keine Einträge.');
  if (!demoOn()) photosByDay().then((byDay) => {
    const days = Object.keys(byDay).sort();
    const tiles = months.map((m) => {
      const own = days.filter((d) => d.startsWith(m));
      if (!own.length) return null;
      const day = own[Math.floor(own.length / 2)];
      return h('a', { class: 'gap-photo', href: `#fotos/${m}`, 'data-month': m, title: `${own.length} Tage mit Fotos` }, thumbPair(byDay[day][0]), h('span', {}, monthName(m)));
    }).filter(Boolean);
    if (!tiles.length) return;
    text.append(' Deine Fotos aus der Zeit:');
    photos.replaceChildren(...tiles);
  }).catch(() => {});
  return h('div', { class: 'gap-page', id: 'gap-page' },
    h('p', { class: 'hand accent gap-title' }, 'Hier war Pause'), text, photos,
    h('p', { class: 'small gap-add' }, 'Nachtragen: ', months.map((m) => h('a', { class: 'pbtn small', href: `#tracker/tag/${m}-01` }, monthName(m)))));
}
export function gapTitle(gap) {
  const y = gap.to.slice(2, 4);
  if (gap.from === gap.to) return [monthName(gap.from).toUpperCase(), y];
  const sameYear = gap.from.slice(0, 4) === gap.to.slice(0, 4);
  return [`${monthName(gap.from).toUpperCase()}${sameYear ? '' : ` ${gap.from.slice(2, 4)}`} – ${monthName(gap.to).toUpperCase()}`, y];
}

/** Inhalt der Monatsseite für einen importierten Monat. own = eigene Tage des Monats (gewinnen). */
export async function oldMonth(ym, daysIn, own, rating) {
  const alt = await loadAlt();
  const ids = Array.from({ length: daysIn }, (_, i) => `${ym}-${pad(i + 1)}`);
  const day = (id) => (own[id] ? { own: true, title: own[id].text, cols: {}, entries: [], mood: own[id].mood, energy: own[id].energy, sleepQ: own[id].sleepQ } : alt.days[id]);
  const data = ids.map(day);
  const imported = data.filter((d) => d && !d.own);
  const inMonth = new Set(imported.flatMap((d) => Object.keys(d.cols)));
  const cols = [...inMonth].sort((a, b) => alt.freq[b] - alt.freq[a] || a.localeCompare(b, 'de')).slice(0, MAX_COLS);
  const has = (f) => data.some((d) => d && f(d));
  const show = { auf: has((d) => d.auf), bett: has((d) => d.bett), sq: has((d) => d.sleepQ), rest: inMonth.size > MAX_COLS, energy: has((d) => d.energy != null) };
  const more = (d) => Object.keys(d.cols).filter((c) => !cols.includes(c));
  const head = (label, title = label, cls = '') => h('th', { class: `vhead ${cls}`.trim(), title }, h('span', {}, label));
  const cell = (d, state, seed) => h('td', { class: 'hcell' }, d && !d.own ? box(state || '', seed, true) : '');

  // Aufstehen/Ins Bett ohne Angabe: gar kein Kästchen, weil ein leeres „spät“ heißt
  const rows = ids.map((id, i) => {
    const d = data[i];
    const date = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1, i + 1);
    const open = () => (location.hash = `#tracker/tag/${id}`);
    const rest = d ? more(d) : [];
    return h('tr', { class: date.getDay() === 0 ? 'sunday' : '', tabindex: '0', 'data-day': id, onclick: open, onkeydown: (e) => (e.key === 'Enter' ? open() : null) },
      h('td', { class: 'dnum' }, h('span', {}, String(i + 1)), h('span', { class: 'wd' }, date.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2))),
      h('td', { class: 'dtext' }, d?.title || ''),
      show.auf ? cell(d?.auf ? d : null, d?.auf, id + 'auf') : null,
      show.bett ? cell(d?.bett ? d : null, d?.bett, id + 'bett') : null,
      show.sq ? h('td', { class: 'qualcell' }, d?.sleepQ ? smileyQ(d.sleepQ) : '') : null,
      cols.map((c) => cell(d, d?.cols[c], id + c)),
      show.rest ? h('td', { class: 'tcell', title: rest.join(', ') }, rest.length ? `+${rest.length}` : '') : null,
      h('td', { class: 'ecell', title: d?.mood != null ? `Stimmung ${alt.levels[d.mood] || ''} (${d.mood})` : '' }, d?.mood != null ? meter(d.mood, 'small mood') : ''),
      h('td', { class: 'pnum hand old-num' }, d?.mood != null ? String(d.mood).replace('.', ',') : ''),
      show.energy ? h('td', { class: 'ecell', title: d?.energy != null ? `Energie ${d.energy}` : '' }, d?.energy != null ? meter(d.energy, 'small energy') : '') : null);
  });
  const before = 2 + show.auf + show.bett + show.sq;
  const table = h('table', { class: 'month', id: 'month-table' },
    h('thead', {}, h('tr', {}, h('th', {}), h('th', { class: 'dtext' }),
      show.auf ? head('Aufstehen', 'Aufgestanden: voll = früh, halb = normal, leer = spät') : null,
      show.bett ? head('Ins Bett', 'Ins Bett: voll = früh, halb = normal, leer = spät') : null,
      show.sq ? head('Schlaf', 'Schlafqualität') : null,
      cols.map((c) => head(c)),
      show.rest ? head('Weitere', 'Weitere Aktivitäten, einzeln auf der Tagesseite') : null,
      head('Stimmung', 'Stimmung in 5 Stufen', 'mood-c'), h('th', {}),
      show.energy ? head('Energie', 'Energie in 5 Stufen', 'energy-c') : null)),
    h('tbody', {}, rows),
    h('tfoot', {}, h('tr', {}, h('td', { colspan: String(before) }),
      cols.map((c) => quotaCell(ym, c, c, imported.length ? imported.reduce((a, d) => a + ({ voll: 1, halb: 0.5 }[d.cols[c]] || 0), 0) / imported.length : null, 'der eingetragenen Tage')),
      h('td', { colspan: '4' }))));

  // Zusammenfassung: Durchschnitt, Verteilung auf die 5 Stufen, häufigste Gefühle
  const moods = data.map((d) => d?.mood ?? null);
  const energies = data.map((d) => d?.energy ?? null);
  const filled = data.filter(Boolean).length;
  const sumRow = (label, v, cls) => h('div', { class: 'sum-row' }, h('span', { class: 'sum-label' }, label), h('span', { class: `hand sum-val ${cls}-c` }, v == null ? '–' : fmt1(v)), meter(v, cls));
  const perLevel = [5, 4, 3, 2, 1].map((v) => [v, moods.filter((m) => m != null && Math.round(m) === v).length]);
  const top = Math.max(1, ...perLevel.map(([, n]) => n));
  const feel = {};
  for (const d of imported) for (const f of d.feelings) feel[f] = (feel[f] || 0) + 1;
  const feelings = Object.entries(feel).sort((a, b) => b[1] - a[1]).slice(0, 5);

  return [
    h('div', { class: 'table-wrap' }, table),
    h('div', { class: 'month-bottom' },
      curveBlock(moods, show.energy ? energies : null, data.map((d) => d?.sleepQ || ''), [], { levels: alt.levels, sleep: show.sq }),
      h('div', { class: 'pblock summary', id: 'summary' },
        h('h3', { class: 'hand' }, 'Zusammenfassung'),
        sumRow('Ø Stimmung', avg(moods), 'mood'),
        show.energy ? sumRow('Ø Energie', avg(energies), 'energy') : null,
        h('div', { class: 'mood-dist', id: 'mood-dist', role: 'group', 'aria-label': 'Tage pro Stimmung' }, perLevel.map(([v, n]) => {
          const fill = h('span', { class: 'md-fill', style: `width:${(n / top) * 100}%` }, n ? hatch({ seed: `md${ym}${v}`, aspect: (n / top) * 9, width: 1.1 }) : null);
          return h('div', { class: 'md-row', 'data-level': String(v), title: `${n} ${n === 1 ? 'Tag' : 'Tage'}` }, h('span', { class: 'md-name' }, alt.levels[v] || String(v)), h('span', { class: 'md-bar' }, fill), h('span', { class: 'md-n' }, String(n)));
        })),
        feelings.length ? h('p', { class: 'small', id: 'top-feelings' }, 'Häufigste Gefühle: ', h('span', { class: 'pmuted' }, feelings.map(([f, n]) => `${f} ${n}×`).join(' · '))) : null,
        h('div', { class: 'month-rating' }, h('span', { class: 'sum-label' }, 'Monat'), ratingPicker(`M-${ym}`, rating, 'row', `Bewertung ${monthName(ym)}`)),
        h('p', { class: 'pmuted small' }, `${filled} von ${daysIn} Tagen eingetragen.`)))];
}

/** Importierte Einträge eines Tages zum Lesen, oder null. */
export async function oldDay(id) {
  const alt = await loadAlt();
  const d = alt.days[id];
  if (!d) return null;
  const when = new Date(d.importedAt);
  return h('div', { class: 'old-day', id: 'old-day' },
    h('p', { class: 'pmuted small' }, importBadge(), ` am ${when.toLocaleDateString('de-DE')} aus der alten Mood-Tracker-App, nur zum Lesen.`),
    d.entries.map((e) => {
      const groups = {};
      for (const a of e.acts) (groups[groupOf(a)] ||= []).push(a);
      return h('div', { class: 'pblock old-entry' },
        h('h3', { class: 'hand' }, e.mood, e.t ? h('span', { class: 'pmuted old-time' }, `${e.t} Uhr`) : null),
        e.level != null ? h('div', { class: 'sum-row' }, h('span', { class: 'sum-label' }, 'Stimmung'), h('span', { class: 'hand sum-val mood-c' }, String(e.level)), meter(e.level, 'mood')) : null,
        e.energy != null ? h('div', { class: 'sum-row' }, h('span', { class: 'sum-label' }, 'Energie'), h('span', { class: 'hand sum-val energy-c' }, String(e.energy)), meter(e.energy, 'energy')) : null,
        e.scales && e.energy == null ? h('p', { class: 'small pmuted' }, e.scales) : null,
        e.title ? h('p', {}, h('b', {}, e.title)) : null,
        e.note ? h('p', { class: 'old-note' }, e.note) : null,
        GROUP_ORDER.filter((g) => groups[g]).map((g) => h('div', { class: 'old-acts' },
          h('span', { class: 'pmuted small' }, g === UNKNOWN && Object.keys(groups).length === 1 ? 'Aktivitäten' : g), groups[g].map((a) => h('span', { class: 'old-act' }, a)))));
    }));
}
