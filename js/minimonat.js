// Monatstracker der Routinen: Tracker → Monat, Umschalter oben. Adresse #tracker/klein/JJJJ-MM.
// Oben die Wochenziele: Zeile pro Routine, Spalte pro Woche; Antippen klappt die sieben Tage auf. Für die Monatsquote
// zählt eine Woche zu dem Monat, in dem ihr Sonntag liegt. Darunter die täglichen Routinen: Zeile pro Tag, Spalte pro
// Routine, nach Kategorien geordnet. Kreise bis heute lassen sich antippen.

import { h } from './ui.js';
import { logicalToday } from './plan.js';
import { addDays } from './todos.js';
import { paperTheme } from './theme.js';
import { hatch } from './pen.js';
import { loadMini, dueOn, miniShare, miniDot, miniCounts, tick, keepFresh, weeklyOn, weekStat, weekShare } from './mini.js';
import { quotaCell, modeSwitch, kindSwitch } from './tracker.js';

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const pad = (n) => String(n).padStart(2, '0');

export function miniMonth(param) {
  const today = logicalToday();
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(param || '') ? param : today.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${ym}-${pad(i + 1)}`);
  const other = (by) => {
    const d = new Date(y, m - 1 + by, 1);
    return `#tracker/klein/${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  };
  const monthName = new Date(y, m - 1, 1).toLocaleDateString('de-DE', { month: 'long' });
  const paper = h('section', { class: 'paper', id: 'mini-month' });
  paperTheme(paper);
  const body = h('div', { class: 'pbody' }, h('p', { class: 'pmuted' }, 'Lade …'));
  paper.append(
    h('div', { class: 'ptools' },
      modeSwitch('monat', today.startsWith(ym) ? today : `${ym}-01`, ym), kindSwitch('klein', ym)),
    h('div', { class: 'pnav' },
      h('a', { class: 'pbtn', href: other(-1), 'aria-label': 'Vorheriger Monat', id: 'mm-prev' }, '‹'),
      h('h2', { class: 'hand ptitle month-title' }, h('span', { class: 'accent' }, monthName.toUpperCase()), ' ', h('span', {}, String(y).slice(2))),
      h('a', { class: 'pbtn', href: other(1), 'aria-label': 'Nächster Monat', id: 'mm-next' }, '›'),
      ym === today.slice(0, 7) ? null : h('a', { class: 'pbtn', href: '#tracker/klein' }, 'Dieser Monat')),
    body,
    h('p', { class: 'mm-edit' }, h('a', { class: 'pbtn small', href: '#mini', id: 'mm-week' }, 'Wochenansicht und Bearbeiten')));

  let open = ''; // aufgeklappte Woche: „ID|Montag“
  async function load() {
    const data = await loadMini({ month: true });
    const dueBy = Object.fromEntries(days.map((d) => [d, new Set(dueOn(data.habits, data.days, d).map((x) => x.id))]));
    const cols = data.habits.filter((x) => days.some((d) => dueBy[d].has(x.id)));
    const weekly = data.habits.filter((x) => days.some((d) => weeklyOn([x], d).length));
    if (!cols.length && !weekly.length) {
      body.replaceChildren(h('p', { class: 'pmuted' }, 'In diesem Monat gibt es keine Routinen.'));
      return;
    }
    const first = (i) => (i === 0 || cols[i - 1].part !== cols[i].part ? ' gfirst' : ''); // Trennlinie zwischen Kategorien
    const isDone = (x, d) => !!data.days[d]?.done?.includes(x.id);
    const circle = (x, d, on) => h('span', { class: 'mini-dot' + (on ? ' some' : '') }, on ? h('span', { class: 'mini-dot-fill', style: 'height:100%' }, hatch({ seed: `mm${d}${x.id}`, width: 1, density: 1.2 })) : null);
    /** Kreis zum Antippen; free = Tag eines Wochenziels: ohne Haken nur ein Punkt, weil nichts verpasst ist. */
    const dot = (x, d, free) => {
      const on = isDone(x, d);
      const c = free && !on ? h('span', { class: 'mm-free' }) : circle(x, d, on);
      if (d > today) return c;
      const date = new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
      return h('button', { type: 'button', class: 'mm-tick', 'aria-pressed': String(on), 'aria-label': `${x.name}, ${date}`, onclick: () => tick(d, [x.id], !on) }, c);
    };
    const groups = data.groups.map((g) => [g.name, cols.filter((x) => x.part === g.id).length]).filter(([, n]) => n);
    const wrap = body.querySelector('.mm-daily');
    const scroll = wrap?.scrollLeft || 0;
    const daily = () => h('div', { class: 'table-wrap mm-daily' }, h('table', { class: 'month mini-month', id: 'mini-month-table' },
      h('thead', {},
        h('tr', { class: 'mm-groups' }, h('th', {}), groups.map(([name, n]) => h('th', { class: 'gfirst', colspan: String(n), title: name }, name)), h('th', { class: 'gfirst' })),
        h('tr', {}, h('th', {}), cols.map((x, i) => h('th', { class: 'vhead' + first(i), title: x.name }, h('span', {}, x.name))),
          h('th', { class: 'vhead gfirst' }, h('span', {}, 'Geschafft')))),
      h('tbody', {}, days.map((d) => {
        const date = new Date(y, m - 1, Number(d.slice(8)));
        const share = miniShare(data, d);
        return h('tr', { 'data-day': d, class: [d === today ? 'today' : '', d > today && !data.demo ? 'future' : '', date.getDay() === 0 ? 'sunday' : ''].join(' ').trim() },
          h('td', { class: 'dnum' }, h('span', {}, String(date.getDate())), h('span', { class: 'wd' }, date.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2))),
          cols.map((x, i) => h('td', { class: 'hcell' + first(i), 'data-mini': x.id }, dueBy[d].has(x.id) ? dot(x, d) : '')),
          h('td', { class: 'mm-sum gfirst' }, share ? [miniDot(share, d), h('span', {}, `${share.done}/${share.due}`)] : ''));
      })),
      h('tfoot', {}, h('tr', {}, h('td', {}),
        cols.map((x, i) => {
          const counted = days.filter((d) => dueBy[d].has(x.id) && miniCounts(data, d));
          const cell = quotaCell(ym, x.id, x.name, counted.length ? counted.filter((d) => isDone(x, d)).length / counted.length : null, `an ${counted.length} Tagen`);
          cell.className += first(i);
          return cell;
        }),
        monthQuota(ym, data, days, 'Gesamt')))));
    const title = (t) => (weekly.length && cols.length ? h('h3', { class: 'mm-title' }, t) : null);
    body.replaceChildren(...[
      weekly.length ? h('h3', { class: 'mm-title' }, 'Wochenziele') : null,
      weekly.length ? weekTable(data, weekly, dot) : null,
      title('Jeden Tag'),
      cols.length ? daily() : null,
    ].filter(Boolean));
    if (cols.length) body.querySelector('.mm-daily').scrollLeft = scroll;
  }
  /** Wochenziele: ein Feld pro Woche mit Balken und Stand, rechts die Monatsquote. */
  function weekTable(data, weekly, dot) {
    const weeks = []; // Montage aller Wochen, die den Monat berühren
    const shift = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    for (let d = addDays(days[0], -shift); d <= days.at(-1); d = addDays(d, 7)) weeks.push(d);
    const nr = (d) => Number(d.slice(8));
    /** Nur die Tage im Monat, z. B. „1.–3.“ */
    const span = (mon) => {
      const a = mon < days[0] ? days[0] : mon;
      const b = addDays(mon, 6) > days.at(-1) ? days.at(-1) : addDays(mon, 6);
      return a === b ? `${nr(a)}.` : `${nr(a)}.–${nr(b)}.`;
    };
    const isNow = (mon) => mon <= today && today <= addDays(mon, 6);
    const now = (mon) => (isNow(mon) ? ' now' : '');
    const table = h('table', { class: 'month mm-weeks', id: 'mini-week-table' });
    const draw = () => table.replaceChildren(
      h('thead', {}, h('tr', {}, h('th', {}), weeks.map((w) => h('th', { class: now(w).trim() }, span(w))), h('th', {}, '%'))),
      h('tbody', {}, weekly.flatMap((x) => {
        const q = weekShare(weeks.filter((w) => addDays(w, 6) <= days.at(-1)).map((w) => weekStat(data, x, w, !!data.demo)));
        const cell = (w) => {
          const s = weekStat(data, x, w);
          const key = `${x.id}|${w}`;
          const applies = s.goal && WEEKDAYS.some((_, i) => weeklyOn([x], addDays(w, i)).length);
          if (!applies || (w > today && !data.demo)) return h('td', { class: 'mw-none' }, applies ? '·' : '');
          const ok = s.done >= s.goal;
          return h('td', { class: (ok ? 'ok' : '') + now(w) + (open === key ? ' open' : '') },
            h('button', { type: 'button', 'data-week': w, 'aria-expanded': String(open === key), 'aria-label': `${x.name}, ${span(w)} ${monthName}: ${s.done} von ${s.goal}`,
              title: s.start && !ok ? 'Startwoche: zählt nicht für die Quote' : '', onclick: () => {
                open = open === key ? '' : key;
                draw();
              } },
            h('span', { class: 'mm-pips', 'aria-hidden': 'true' }, Array.from({ length: s.goal }, (_, i) => h('i', { class: i < s.done ? 'on' : '' }))),
            h('span', {}, `${s.done}/${s.goal}${ok ? ' ✓' : ''}`)));
        };
        const w = open.startsWith(`${x.id}|`) ? open.slice(x.id.length + 1) : '';
        return [
          h('tr', { 'data-mini': x.id }, h('th', { scope: 'row', class: 'mm-name' }, x.name), weeks.map(cell), h('td', { class: 'mm-q' }, q == null ? '–' : String(Math.round(q * 100)))),
          w ? h('tr', { class: 'mm-open' }, h('td', { colspan: String(weeks.length + 2) }, h('div', { class: 'mm-days' }, WEEKDAYS.map((l, i) => {
            const d = addDays(w, i);
            return h('span', { class: d > today ? 'future' : '', 'data-day': d }, h('small', {}, `${l} ${nr(d)}.`), weeklyOn([x], d).length ? dot(x, d, true) : '');
          })))) : null,
        ].filter(Boolean);
      })));
    draw();
    return h('div', { class: 'table-wrap mm-weekly' }, table);
  }
  keepFresh(paper, load);
  load();
  return paper;
}

/** Leiste über alle Routinen eines Monats (auch auf der großen Monatsseite). */
export function monthQuota(ym, data, days, label) {
  const shares = days.filter((d) => miniCounts(data, d)).map((d) => miniShare(data, d)).filter(Boolean);
  const due = shares.reduce((a, s) => a + s.due, 0);
  const cell = quotaCell(ym, 'mini', label, due ? shares.reduce((a, s) => a + s.done, 0) / due : null, 'der Routinen geschafft');
  cell.className += ' gfirst';
  return cell;
}
