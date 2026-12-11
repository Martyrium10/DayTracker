// Hell/Dunkel für die ganze App, pro Gerät (localStorage). Im Tracker: hell = Kästchenpapier,
// dunkel = schwarzes Notizbuch. Früher galt der Schalter nur im Tracker (dt_trackerTheme).

import { h } from './ui.js';
import { systemBars } from './native.js';

const KEY = 'dt_theme';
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
  document.documentElement.classList.toggle('light', light);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', light ? 'light' : 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f4f3ef' : '#16171a');
  document.querySelectorAll('.paper').forEach(paperTheme);
  systemBars(light);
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
