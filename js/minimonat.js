// Monatstracker der Routinen: Tracker → Monat, Umschalter oben. Adresse #tracker/klein/JJJJ-MM.
// Zeile pro Tag, Spalte pro Routine, nach Kategorien geordnet, Wochenziele zuletzt (Wochenstand nach jedem Sonntag;
// eine Woche zählt zu dem Monat, in dem ihr Sonntag liegt). Kreise bis heute lassen sich antippen.

import { h } from './ui.js';
import { logicalToday } from './plan.js';
import { paperTheme } from './theme.js';
import { hatch } from './pen.js';
import { loadMini, dueOn, miniShare, miniDot, miniCounts, tick, keepFresh, weeklyOn, weekStat, weekShare } from './mini.js';
import { quotaCell, modeSwitch, kindSwitch } from './tracker.js';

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

  async function load() {
    const data = await loadMini({ month: true });
    const dueBy = Object.fromEntries(days.map((d) => [d, new Set(dueOn(data.habits, data.days, d).map((x) => x.id))]));
    const cols = data.habits.filter((x) => days.some((d) => dueBy[d].has(x.id)));
    const weekBy = Object.fromEntries(days.map((d) => [d, new Set(weeklyOn(data.habits, d).map((x) => x.id))]));
    const weekly = data.habits.filter((x) => days.some((d) => weekBy[d].has(x.id)));
    const sundays = days.filter((d) => new Date(y, m - 1, Number(d.slice(8))).getDay() === 0);
    if (!cols.length && !weekly.length) {
      body.replaceChildren(h('p', { class: 'pmuted' }, 'In diesem Monat gibt es keine Routinen.'));
      return;
    }
    const first = (i) => (i === 0 || cols[i - 1].part !== cols[i].part ? ' gfirst' : ''); // Trennlinie zwischen Kategorien
    const isDone = (x, d) => !!data.days[d]?.done?.includes(x.id);
    const dot = (x, d) => {
      const week = weekBy[d].has(x.id);
      if (!week && !dueBy[d].has(x.id)) return '';
      const on = isDone(x, d);
      const c = week && !on ? h('span', { class: 'mm-free' }) : h('span', { class: 'mini-dot' + (on ? ' some' : '') }, on ? h('span', { class: 'mini-dot-fill', style: 'height:100%' }, hatch({ seed: `mm${d}${x.id}`, width: 1, density: 1.2 })) : null);
      if (d > today) return c;
      return h('button', { type: 'button', class: 'mm-tick', 'aria-pressed': String(on), 'aria-label': `${x.name}, ${Number(d.slice(8))}. ${monthName}`, onclick: () => tick(d, [x.id], !on) }, c);
    };
    const groups = data.groups.map((g) => [g.name, cols.filter((x) => x.part === g.id).length]).filter(([, n]) => n);
    if (weekly.length) groups.push(['Wochenziele', weekly.length]);
    const wfirst = (i) => (i ? '' : ' gfirst');
    /** Wochenstand unter dem Sonntag; kommende Wochen bleiben weg. */
    const weekRow = (sunday) => {
      const stats = weekly.map((x) => weekStat(data, x, sunday));
      const monday = new Date(y, m - 1, Number(sunday.slice(8)) - 6);
      if (!data.demo && `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}` > today) return null;
      return h('tr', { class: 'mm-week', 'data-week': sunday },
        h('td', { colspan: String(cols.length + 1) }, !data.demo && sunday >= today ? 'Woche bisher' : 'Woche'),
        stats.map((s, i) => {
          const ok = s.goal && s.done >= s.goal;
          return h('td', { class: (ok ? 'ok' : '') + wfirst(i), 'data-mini': weekly[i].id, title: s.start && !ok ? 'Startwoche: zählt nicht für die Quote' : '' }, s.goal && weekBy[sunday].has(weekly[i].id) ? `${s.done}/${s.goal}${ok ? ' ✓' : ''}` : '');
        }), h('td', { class: 'gfirst' }));
    };
    const wrap = body.querySelector('.table-wrap');
    const scroll = wrap?.scrollLeft || 0;
    body.replaceChildren(h('div', { class: 'table-wrap' }, h('table', { class: 'month mini-month', id: 'mini-month-table' },
      h('thead', {},
        h('tr', { class: 'mm-groups' }, h('th', {}), groups.map(([name, n]) => h('th', { class: 'gfirst', colspan: String(n) }, name)), h('th', { class: 'gfirst' })),
        h('tr', {}, h('th', {}), cols.map((x, i) => h('th', { class: 'vhead' + first(i), title: x.name }, h('span', {}, x.name))),
          weekly.map((x, i) => h('th', { class: 'vhead' + wfirst(i), title: `${x.name}, Wochenziel` }, h('span', {}, x.name))), h('th', { class: 'vhead gfirst' }, h('span', {}, 'Geschafft')))),
      h('tbody', {}, days.flatMap((d) => {
        const date = new Date(y, m - 1, Number(d.slice(8)));
        const share = miniShare(data, d);
        const tr = h('tr', { 'data-day': d, class: [d === today ? 'today' : '', d > today && !data.demo ? 'future' : '', date.getDay() === 0 ? 'sunday' : ''].join(' ').trim() },
          h('td', { class: 'dnum' }, h('span', {}, String(date.getDate())), h('span', { class: 'wd' }, date.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2))),
          cols.map((x, i) => h('td', { class: 'hcell' + first(i), 'data-mini': x.id }, dueBy[d].has(x.id) ? dot(x, d) : '')),
          weekly.map((x, i) => h('td', { class: 'hcell' + wfirst(i), 'data-mini': x.id }, weekBy[d].has(x.id) ? dot(x, d) : '')),
          h('td', { class: 'mm-sum gfirst' }, share ? [miniDot(share, d), h('span', {}, `${share.done}/${share.due}`)] : ''));
        return [tr, weekly.length && sundays.includes(d) ? weekRow(d) : null].filter(Boolean);
      })),
      h('tfoot', {}, h('tr', {}, h('td', {}),
        cols.map((x, i) => {
          const counted = days.filter((d) => dueBy[d].has(x.id) && miniCounts(data, d));
          const cell = quotaCell(ym, x.id, x.name, counted.length ? counted.filter((d) => isDone(x, d)).length / counted.length : null, `an ${counted.length} Tagen`);
          cell.className += first(i);
          return cell;
        }),
        weekly.map((x, i) => {
          const stats = sundays.map((d) => weekStat(data, x, d, !!data.demo)).filter((s) => s.closed);
          const cell = quotaCell(ym, x.id, x.name, weekShare(stats), `in ${stats.length} ${stats.length === 1 ? 'Woche' : 'Wochen'}`);
          cell.className += wfirst(i);
          return cell;
        }),
        monthQuota(ym, data, days, 'Gesamt'))))));
    body.querySelector('.table-wrap').scrollLeft = scroll;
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
