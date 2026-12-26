// Reiter „Mehr“ (3×3-Punkte): alle Tabs als Raster. TILES = Seiten, die es nur hier gibt (lila);
// neue Seite = neue Zeile. Die übrigen Tabs kommen aus der Leiste (TABS in main.js).

import { h, svgIcon } from './ui.js';
import { packSummary } from './packliste.js';
import { miniSummary } from './mini.js';

const TILES = [
  ['kalender', 'Kalender', () => 'Wochenansicht'],
  ['packliste', 'Packliste', packSummary],
  ['mini', 'Routinen', miniSummary],
];

/** Seiten, die unter „Mehr“ liegen (dort bleibt der Reiter „Mehr“ markiert). */
export const MORE_PAGES = TILES.map(([id]) => id);

/** Raster mit allen Tabs: zuerst (lila) die, die es nur hier gibt, dann die aus der Leiste. */
export function mehrView(tabs = []) {
  const tile = (id, label, cls = '') => h('a', { class: 'more-tile' + cls, href: `#${id}` }, svgIcon(id), h('span', {}, label));
  return h('section', { id: 'mehr' }, h('h2', {}, 'Mehr'),
    h('div', { class: 'more-tiles' },
      TILES.map(([id, label, info]) => {
        const el = tile(id, label, ' only');
        Promise.resolve(info()).then((text) => (el.title = text)); // Kurzinfo beim Darüberfahren (PC)
        return el;
      }),
      tabs.filter(([id]) => id !== 'mehr').map(([id, label]) => tile(id, label))));
}
