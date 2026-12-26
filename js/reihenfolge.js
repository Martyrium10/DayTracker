// Reihenfolge der (großen) Gewohnheiten: in den Einstellungen per Ziehen änderbar, gilt auf allen Geräten.
// Bereich „gewohnheit“, ID „reihenfolge“: { ids }. Die Gewohnheiten selbst stehen in config.js.

import { h } from './ui.js';
import { store, onChange } from './store.js';
import { allHabits, setHabitOrder } from './config.js';
import { logicalToday } from './todos.js';

const COLL = 'gewohnheit';
const ID = 'reihenfolge';

/** Gespeicherte Reihenfolge laden (vor dem ersten Zeichnen und nach dem Abgleich). */
export async function loadHabitOrder() {
  setHabitOrder((await store.get(COLL, ID))?.ids || []);
}

let listening = false;
export function initHabitOrder() {
  if (!listening) {
    listening = true;
    onChange((coll, source) => coll === COLL && source === 'sync' && loadHabitOrder());
  }
  return loadHabitOrder().catch((e) => console.warn('Reihenfolge der Gewohnheiten nicht geladen', e));
}

export function habitOrderCard() {
  const ul = h('ul', { class: 'ho-list', id: 'habit-order' });
  const save = async (ids) => {
    setHabitOrder(ids);
    await store.put(COLL, { ids: allHabits(logicalToday()).map((x) => x.id) }, ID);
  };
  const idsNow = () => [...ul.children].map((li) => li.dataset.id);
  const draw = () => ul.replaceChildren(...allHabits(logicalToday()).map((x) => {
    const handle = h('button', { type: 'button', class: 'drag ho-drag', 'aria-label': `${x.label} verschieben (Pfeiltasten hoch und runter)` }, '⋮⋮');
    const li = h('li', { 'data-id': x.id }, handle, h('span', { class: 'ho-name' }, x.label), x.note ? h('small', { class: 'muted' }, x.note) : null);
    handle.onpointerdown = (e) => e.button || dragRow(e, li, ul, () => save(idsNow()));
    handle.onkeydown = (e) => {
      const to = e.key === 'ArrowUp' ? li.previousElementSibling : e.key === 'ArrowDown' ? li.nextElementSibling : null;
      if (!to) return;
      e.preventDefault();
      if (e.key === 'ArrowUp') to.before(li);
      else to.after(li);
      handle.focus();
      save(idsNow());
    };
    return li;
  }));
  draw();
  return h('div', { class: 'card', id: 'habit-order-card' }, h('h3', {}, 'Reihenfolge der Gewohnheiten'),
    h('p', { class: 'small muted' }, 'Am Griff ⋮⋮ ziehen. Gilt auf allen Geräten für Heute, Abendroutine und Tracker.'), ul,
    h('button', { type: 'button', class: 'btn small', id: 'habit-order-reset', onclick: async () => {
      setHabitOrder([]);
      await store.remove(COLL, ID);
      draw();
    } }, 'Standard wiederherstellen'));
}

/** Zeile li in ihrer Liste ziehen; done() nur, wenn sie woanders gelandet ist. */
function dragRow(e, li, ul, done) {
  e.preventDefault();
  const before = li.nextElementSibling;
  let y = e.clientY, moved = false, frame = 0;
  li.classList.add('dragging');
  const place = () => {
    const next = [...ul.children].find((x) => {
      const b = x.getBoundingClientRect();
      return x !== li && y < b.top + b.height / 2;
    }) || null;
    if (next !== li.nextElementSibling) ul.insertBefore(li, next);
  };
  // Am oberen und unteren Rand mitscrollen
  const scroll = () => {
    const bottom = innerHeight - 110;
    const by = y < 110 ? -8 : y > bottom ? 8 : 0;
    if (moved && by) {
      window.scrollBy(0, by);
      place();
    }
    frame = requestAnimationFrame(scroll);
  };
  const onMove = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    y = ev.clientY;
    moved ||= Math.abs(y - e.clientY) >= 4;
    if (moved) place();
  };
  const onEnd = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onEnd);
    window.removeEventListener('pointercancel', onEnd);
    li.classList.remove('dragging');
    if (ev.type === 'pointercancel') ul.insertBefore(li, before);
    else if (li.nextElementSibling !== before) done();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
  scroll();
}
