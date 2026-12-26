// Reiter „Mehr“: Kacheln für Funktionen, die man seltener braucht. Neue Kachel = neue Zeile in TILES.

import { h, svgIcon } from './ui.js';
import { packSummary } from './packliste.js';

const TILES = [
  ['kalender', 'Kalender', () => 'Wochenansicht'],
  ['packliste', 'Packliste', packSummary],
];

/** Seiten, die unter „Mehr“ liegen (dort bleibt der Reiter „Mehr“ markiert). */
export const MORE_PAGES = TILES.map(([id]) => id);

export function mehrView() {
  return h('section', { id: 'mehr' }, h('h2', {}, 'Mehr'),
    h('div', { class: 'more-tiles' }, TILES.map(([id, label, info]) => {
      const sub = h('span', { class: 'muted small' }, '\u00a0');
      Promise.resolve(info()).then((text) => (sub.textContent = text));
      return h('a', { class: 'more-tile', href: `#${id}` }, svgIcon(id), h('b', {}, label), sub);
    })));
}
