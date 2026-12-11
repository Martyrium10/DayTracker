// Kalender-Reiter: Wochenansicht (Mo–So), nur lesen. Termine aus dem Google-Kalender (blau)
// und die eigenen Zeitblöcke aus der Tagesplanung (lila). Termine werden nie gespeichert.
// Adresse: #kalender/JJJJ-MM-TT (ein beliebiger Tag der Woche).

import { h } from './ui.js';
import * as gcal from './gcal.js';
import { isDemo, setDemo, getPlan, loadEvents, addDays, parseDay, validDay, fmtClock, logicalToday } from './plan.js';
import { isApp } from './native.js';

const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const monday = (day) => addDays(day, -((parseDay(day).getDay() + 6) % 7));

export function kalenderView(args = []) {
  const start = monday(validDay(args[0]) ? args[0] : logicalToday());
  const end = addDays(start, 7);
  const today = logicalToday();
  const root = h('section', { class: 'cal', id: 'kalender' });
  const fmt = (d, o) => parseDay(d).toLocaleDateString('de-DE', o);
  const range = `${fmt(start, { day: 'numeric', month: 'short' })} – ${fmt(addDays(start, 6), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const kw = (() => {
    const d = parseDay(addDays(start, 3));
    const jan4 = new Date(d.getFullYear(), 0, 4);
    return 1 + Math.round(((d - jan4) / 864e5 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  })();
  const body = h('div', {}, h('p', { class: 'muted' }, 'Lade …'));
  root.append(
    h('div', { class: 'thead' },
      h('div', { class: 'daynav' },
        h('a', { class: 'btn small', href: `#kalender/${addDays(start, -7)}`, id: 'prev-week', 'aria-label': 'Vorherige Woche' }, '‹'),
        h('h2', { class: 'hand day-h' }, `KW ${kw}`, h('span', { class: 'day-sub' }, range)),
        h('a', { class: 'btn small', href: `#kalender/${addDays(start, 7)}`, id: 'next-week', 'aria-label': 'Nächste Woche' }, '›'),
        start === monday(today) ? null : h('a', { class: 'btn small', href: '#kalender' }, 'Diese Woche')),
      h('button', { class: 'btn small' + (isDemo() ? ' on' : ''), type: 'button', id: 'demo-toggle', onclick: () => {
        setDemo(!isDemo());
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } }, isDemo() ? 'Beispieldaten aus' : 'Beispieldaten')),
    ...[isDemo() ? h('div', { class: 'banner demo', id: 'demo-banner' }, 'Beispieldaten: nur zum Anschauen. Nichts davon wird gespeichert oder abgeglichen.') : null,
    body].filter(Boolean));

  (async () => {
    await null;
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const [{ events, status, error }, plans] = await Promise.all([loadEvents(start, end), Promise.all(days.map(getPlan))]);
    if (!root.isConnected) return;
    const parts = [];
    if (status !== 'ok') parts.push(connectCard(status, error));
    parts.push(h('div', { class: 'week', id: 'week' }, days.map((d, i) => {
      const evs = gcal.onDay(events, d);
      const items = [
        ...evs.filter((e) => !e.allDay).map((e) => ({ s: fmtClock(e.start < parseDay(d) ? parseDay(d) : e.start), el: h('li', { class: 'wk-item ev', title: e.location || '' }, h('span', { class: 'wk-t' }, `${fmtClock(e.start)}–${fmtClock(e.end)}`), h('span', {}, e.title)) })),
        ...plans[i].blocks.map((b) => ({ s: b.from, el: h('li', { class: 'wk-item blk' }, h('span', { class: 'wk-t' }, `${b.from}–${b.to}`), h('span', {}, b.title)) })),
      ].sort((a, b) => a.s.localeCompare(b.s));
      return h('div', { class: 'wk-day' + (d === today ? ' today' : '') + (i > 4 ? ' weekend' : ''), 'data-day': d },
        h('a', { class: 'wk-head', href: `#heute/${d}`, title: 'Tag öffnen' }, h('span', { class: 'wk-wd' }, WD[i]), h('span', { class: 'wk-num hand' }, String(parseDay(d).getDate()))),
        h('ul', {},
          evs.filter((e) => e.allDay).map((e) => h('li', { class: 'wk-item allday' }, e.title)),
          items.map((x) => x.el)),
        !evs.length && !plans[i].blocks.length ? h('div', { class: 'wk-empty muted small' }, '–') : null);
    })));
    parts.push(h('div', { class: 'legend-row muted small' }, h('span', { class: 'lg ev' }), isApp() ? 'Termine (Handy-Kalender)' : 'Termine (Google-Kalender)', h('span', { class: 'lg blk' }), 'eigene Blöcke'));
    body.replaceChildren(...parts);
  })();
  return root;
}

function connectCard(status, error) {
  if (!gcal.configured()) return h('div', { class: 'card muted small' }, 'Google ist noch nicht eingerichtet.');
  const msg = h('div', { class: 'msg' });
  const btn = h('button', { class: 'btn primary small', type: 'button', id: 'cal-connect', onclick: async () => {
    try {
      await gcal.connect({ consent: status === 'off' });
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'msg error';
    }
  } }, status === 'off' ? 'Kalender verbinden' : 'Termine laden');
  const text = status === 'off'
    ? (isApp() ? 'Erlaube den Zugriff auf den Handy-Kalender, um Termine hier und auf der Heute-Seite zu sehen (nur lesen).' : 'Verbinde deinen Google-Kalender, um Termine hier und auf der Heute-Seite zu sehen (nur lesen).')
    : status === 'auth' ? (isApp() ? 'Der Zugriff auf den Handy-Kalender ist nicht erlaubt.' : 'Die Kalender-Anmeldung ist abgelaufen.') : `Termine konnten nicht geladen werden. ${error || ''}`;
  return h('div', { class: 'card cal-connect' }, h('p', { class: 'small' }, text), h('div', { class: 'row' }, btn), msg);
}
