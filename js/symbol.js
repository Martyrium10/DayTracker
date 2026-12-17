// App-Symbol wählbar (Einstellungen → Design), pro Gerät (localStorage).
// Browser: Tab-Symbol (Favicon) wechselt sofort. Android-App: Symbol auf dem Startbildschirm
// über den eigenen Baustein AppSymbol (ein activity-alias pro Symbol im Manifest).

import { h } from './ui.js';
import { isApp, plugin } from './native.js';

const KEY = 'dt_symbol';
export const SYMBOL_DEFAULT = 10;
// Nummer = Datei icons/symbole/symbol-<nr>.svg und Android-Eintrag .Symbol<nr>
export const SYMBOLS = [
  [1, 'Haken weiß in der Sonne'],
  [2, 'Haken ausgeschnitten'],
  [3, 'Bergkamm als Haken'],
  [4, 'Berg als Haken'],
  [5, 'Bergsee'],
  [6, 'Sonnenring'],
  [7, 'Pfad im Tal'],
  [8, 'Sternbild'],
  [9, 'Sonnenstrahlen'],
  [10, 'Große Sonne'],
];

export const symbolUrl = (nr) => `icons/symbole/symbol-${nr}.svg`;

export function getSymbol() {
  const v = Number(localStorage.getItem(KEY));
  return SYMBOLS.some(([n]) => n === v) ? v : SYMBOL_DEFAULT;
}

/** Tab-Symbol auf das gewählte Symbol setzen (PNG-Rückfall entfernen, sonst nimmt der Browser ihn evtl.). */
export function applySymbol() {
  const nr = getSymbol();
  document.querySelectorAll('link[rel="icon"]').forEach((l) => l.remove());
  document.head.append(h('link', { rel: 'icon', href: symbolUrl(nr), type: 'image/svg+xml' }));
}

async function setSymbol(nr) {
  localStorage.setItem(KEY, String(nr));
  applySymbol();
  const p = plugin('AppSymbol');
  if (p) await p.set({ nr });
}

/** Beim Start der App: Startbildschirm-Symbol an die gespeicherte Wahl angleichen. */
export async function syncAppSymbol() {
  const p = plugin('AppSymbol');
  if (!p || localStorage.getItem(KEY) == null) return;
  try {
    const { nr } = await p.get();
    if (nr !== getSymbol()) await p.set({ nr: getSymbol() });
  } catch { /* alte App ohne Baustein */ }
}

/** Karte für die Einstellungen. */
export function symbolCard() {
  const msg = h('p', { class: 'small muted', id: 'symbol-msg' });
  const grid = h('div', { class: 'symbol-grid', id: 'symbol-grid', role: 'radiogroup', 'aria-label': 'App-Symbol' });
  for (const [nr, label] of SYMBOLS) {
    const on = getSymbol() === nr;
    const b = h('button', { class: 'symbol-opt' + (on ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(on), title: label, 'data-nr': String(nr) },
      h('img', { src: symbolUrl(nr), alt: '', width: 56, height: 56 }),
      h('span', { class: 'small' }, String(nr)));
    b.onclick = async () => {
      grid.querySelectorAll('button').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-checked', String(x === b));
      });
      try {
        await setSymbol(nr);
        msg.textContent = isApp() ? `Symbol ${nr} gewählt. Der Startbildschirm braucht ein paar Sekunden, bis er es zeigt.` : `Symbol ${nr} gewählt.`;
      } catch (e) {
        msg.textContent = 'Symbol konnte nicht gewechselt werden: ' + (e?.message || e);
      }
    };
    grid.append(b);
  }
  return h('div', { class: 'card', id: 'symbol-card' },
    h('h3', {}, 'App-Symbol'),
    h('p', { class: 'small muted', style: 'margin-bottom:8px' }, isApp()
      ? 'Symbol auf dem Startbildschirm. Gilt pro Gerät. Beim Wechsel kann sich die App kurz schließen.'
      : 'Symbol im Browser-Tab. Gilt pro Gerät.'),
    grid,
    msg);
}
