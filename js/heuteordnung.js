// Anordnung der Karten auf der Heute-Seite: in den Einstellungen per Ziehen änderbar, Karten ausblendbar.
// Handy (eine Spalte) und PC (zwei Spalten) getrennt, beides gilt auf allen Geräten.
// Bereich „heute“, ID „handy“ bzw. „pc“: { cols: [[Karten-IDs], …], hidden: [Karten-IDs] }.
// „Guten Morgen“ gehört nicht dazu: steht immer oben, solange Schlafzeiten fehlen.

import { h } from './ui.js';
import { store } from './store.js';
import { dragRow } from './reihenfolge.js';

const COLL = 'heute';
const CARDS = {
  goals: 'Hauptziele', todos: 'To-dos', schedule: 'Zeitplan', habits: 'Gewohnheiten',
  minis: 'Routinen', mood: 'Momentstimmung', energy: 'Momentenergie', photo: 'Tagesfoto', sekunde: 'Sekunde des Tages',
};
const DEFAULTS = {
  handy: [['minis', 'photo', 'sekunde', 'goals', 'todos', 'schedule', 'habits', 'mood', 'energy']],
  pc: [['schedule'], ['goals', 'todos', 'habits', 'minis', 'mood', 'energy', 'photo', 'sekunde']],
};

/** Schmale Ansicht (eine Spalte)? Gleiche Grenze wie in css/app.css. */
export const narrow = matchMedia('(max-width: 820px)');
export const currentKind = () => (narrow.matches ? 'handy' : 'pc');

/** Gespeichertes prüfen: Unbekanntes und Doppeltes weg, neue Karten hinter ihre Nachbarin aus dem Standard, sonst ans Ende der Spalte. */
function clean(kind, saved) {
  const seen = new Set();
  const cols = DEFAULTS[kind].map((def, i) => (saved?.cols?.[i] || (saved ? [] : def)).filter((id) => CARDS[id] && !seen.has(id) && seen.add(id)));
  DEFAULTS[kind].forEach((def, i) => def.forEach((id, k) => {
    if (seen.has(id)) return;
    const col = cols.find((c) => c.includes(def[k - 1]));
    if (col) col.splice(col.indexOf(def[k - 1]) + 1, 0, id);
    else cols[i].push(id);
  }));
  return { cols, hidden: (saved?.hidden || []).filter((id) => CARDS[id]) };
}

/** Beide Anordnungen: { handy, pc }, je { cols, hidden }. */
export async function loadLayouts() {
  const [handy, pc] = await Promise.all(['handy', 'pc'].map(async (kind) => clean(kind, await store.get(COLL, kind))));
  return { handy, pc };
}

// ---------- Einstellungen ----------
export function layoutCard() {
  let kind = currentKind();
  let layouts = null;
  const tabs = h('div', { class: 'tseg small', role: 'group', 'aria-label': 'Anordnung für', id: 'layout-kind' });
  const box = h('div', { class: 'lo-cols', id: 'layout-cols' });

  const save = () => {
    const cols = [...box.querySelectorAll('.ho-list')].map((ul) => [...ul.children].map((li) => li.dataset.id));
    layouts[kind] = { cols, hidden: layouts[kind].hidden };
    return store.put(COLL, layouts[kind], kind);
  };

  function row(id, uls) {
    const { hidden } = layouts[kind];
    const name = CARDS[id];
    const handle = h('button', { type: 'button', class: 'drag ho-drag', 'aria-label': `${name} verschieben (Pfeiltasten)` }, '⋮⋮');
    const show = h('input', { type: 'checkbox', checked: !hidden.includes(id), 'aria-label': `${name} anzeigen` });
    const li = h('li', { 'data-id': id, class: hidden.includes(id) ? 'lo-off' : '' }, handle, h('label', { class: 'lo-name' }, h('span', { class: 'ho-name' }, name), show));
    show.onchange = () => {
      layouts[kind].hidden = layouts[kind].hidden.filter((x) => x !== id).concat(show.checked ? [] : [id]);
      li.classList.toggle('lo-off', !show.checked);
      save();
    };
    handle.onpointerdown = (e) => e.button || dragRow(e, li, uls, save);
    handle.onkeydown = (e) => {
      const ul = li.parentElement;
      const other = uls[uls.indexOf(ul) + (e.key === 'ArrowRight' ? 1 : -1)];
      if (e.key === 'ArrowUp' && li.previousElementSibling) li.previousElementSibling.before(li);
      else if (e.key === 'ArrowDown' && li.nextElementSibling) li.nextElementSibling.after(li);
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && other) other.insertBefore(li, other.children[[...ul.children].indexOf(li)] || null);
      else return;
      e.preventDefault();
      handle.focus();
      save();
    };
    return li;
  }

  function draw() {
    tabs.replaceChildren(...[['handy', 'Handy'], ['pc', 'PC']].map(([k, label]) =>
      h('button', { type: 'button', class: k === kind ? 'on' : '', 'aria-pressed': String(k === kind), 'data-kind': k, onclick: () => ((kind = k), draw()) }, label)));
    const { cols } = layouts[kind];
    const uls = cols.map((_, i) => h('ul', { class: 'ho-list', 'aria-label': cols.length > 1 ? ['Linke Spalte', 'Rechte Spalte'][i] : 'Karten' }));
    cols.forEach((ids, i) => uls[i].append(...ids.map((id) => row(id, uls))));
    box.classList.toggle('two', cols.length > 1);
    box.replaceChildren(...uls.map((ul, i) => h('div', { class: 'lo-col' }, cols.length > 1 ? h('p', { class: 'small muted' }, ['Links', 'Rechts'][i]) : null, ul)));
  }

  loadLayouts().then((l) => {
    layouts = l;
    draw();
  });
  return h('div', { class: 'card', id: 'layout-card' }, h('h3', {}, 'Heute-Seite anordnen'),
    h('p', { class: 'small muted' }, 'Am Griff ⋮⋮ ziehen. Ohne Haken ist die Karte ausgeblendet, ihre Daten bleiben erhalten. Handy und PC haben je eine eigene Anordnung, die auf allen Geräten gilt. „Guten Morgen“ steht immer oben, solange Schlafzeiten fehlen.'),
    tabs, box,
    h('button', { type: 'button', class: 'btn small', id: 'layout-reset', onclick: async () => {
      await store.remove(COLL, kind);
      layouts[kind] = clean(kind, null);
      draw();
    } }, 'Standard wiederherstellen'));
}
