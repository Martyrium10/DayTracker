// Hell/Dunkel für die ganze App, pro Gerät (localStorage). Im Tracker: hell = Kästchenpapier,
// dunkel = schwarzes Notizbuch. Früher galt der Schalter nur im Tracker (dt_trackerTheme).

import { h } from './ui.js';
import { systemBars } from './native.js';

const KEY = 'dt_theme';
const BG_KEY = 'dt_bg';
// Hintergründe (nur im Dunkel-Modus). base = Grundfarbe unter dem Verlauf (auch Statusleiste).
export const BACKGROUNDS = [
  ['standard', 'Standard', '#16171a'],
  ['fokus', 'Fokus', '#030023'],
  ['nachtblau', 'Nachtblau', '#010814'],
  ['wald', 'Wald', '#020c08'],
];
export const getBg = () => {
  const v = localStorage.getItem(BG_KEY);
  return BACKGROUNDS.some(([id]) => id === v) ? v : 'standard';
};
const OLD_KEY = 'dt_trackerTheme';

export const getTheme = () => ((localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY)) === 'light' ? 'light' : 'dark');

/** Papier (Tracker) an das aktuelle Theme anpassen. */
export function paperTheme(paper) {
  const light = getTheme() === 'light';
  paper.classList.toggle('paper-light', light);
  paper.classList.toggle('paper-dark', !light);
}

export function applyTheme() {
  const light = getTheme() === 'light';
  const bg = getBg();
  const root = document.documentElement;
  root.classList.toggle('light', light);
  for (const [id] of BACKGROUNDS) root.classList.toggle(`bg-${id}`, !light && id === bg && id !== 'standard');
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', light ? 'light' : 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f4f3ef' : BACKGROUNDS.find(([id]) => id === bg)[2]);
  document.querySelectorAll('.paper').forEach(paperTheme);
  systemBars(light);
}

/** Auswahl Hell/Dunkel für die Einstellungen. */
export function themeChoice() {
  const mk = (val, text) => {
    const b = h('button', { class: 'btn small' + (getTheme() === val ? ' on' : ''), type: 'button', id: `theme-${val}` }, text);
    b.onclick = () => {
      localStorage.setItem(KEY, val);
      applyTheme();
      wrap.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    };
    return b;
  };
  const wrap = h('div', { class: 'row tight' }, mk('dark', '☾ Dunkel'), mk('light', '☀ Hell'));
  return wrap;
}

/** Auswahl Hintergrund für die Einstellungen (Vorschau als kleines Feld). */
export function bgChoice() {
  const wrap = h('div', { class: 'row tight bg-choice', id: 'bg-choice' });
  for (const [id, label] of BACKGROUNDS) {
    const b = h('button', { class: 'btn small bg-opt' + (getBg() === id ? ' on' : ''), type: 'button', id: `bg-${id}`, 'aria-pressed': String(getBg() === id) },
      h('span', { class: `bg-swatch sw-${id}` }), label);
    b.onclick = () => {
      localStorage.setItem(BG_KEY, id);
      applyTheme();
      wrap.querySelectorAll('button').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
    };
    wrap.append(b);
  }
  return wrap;
}

export function themeToggle() {
  const btn = h('button', { class: 'theme-btn', type: 'button', id: 'theme-toggle' });
  const label = () => {
    const light = getTheme() === 'light';
    btn.textContent = light ? '☾' : '☀';
    btn.title = light ? 'Dunkel' : 'Hell';
    btn.setAttribute('aria-label', light ? 'Dunkles Design' : 'Helles Design');
  };
  btn.onclick = () => {
    localStorage.setItem(KEY, getTheme() === 'light' ? 'dark' : 'light');
    applyTheme();
    label();
  };
  label();
  return btn;
}
