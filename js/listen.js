// To-do-Listen: Einstellungen „To-dos in Listen einteilen“ und „Eigene Listen“ (gelten auf allen Geräten).
// Bereich „todometa“, ID „listen“: { sort, extra: [{ id, name, icon }] }.
// Einkauf und die eigenen Listen (höchstens MAX_EXTRA) stehen getrennt von den anderen To-dos: eigener Knopf
// neben Aktiv/Irgendwann/Erledigt (Adresse #todos/<id>), in Abendroutine und Widget nur mit Datum oder Deadline.

import { h } from './ui.js';
import { store, onChange } from './store.js';
import { randomId } from './crypto.js';

const COLL = 'todometa';
const ID = 'listen';
const TODO_COLL = 'todo';
export const MAX_EXTRA = 2;
const SHOP = { id: 'einkauf', name: 'Einkauf', icon: '🛒' };
const ICONS = [['📌', 'Pinnnadel'], ['⭐', 'Stern'], ['🎁', 'Geschenk'], ['📚', 'Bücher'], ['🎬', 'Film'], ['🎵', 'Musik'], ['🎮', 'Spiele'], ['🍽️', 'Essen'], ['✈️', 'Reise'], ['🔧', 'Werkzeug'], ['💡', 'Idee'], ['🌱', 'Pflanze'], ['💼', 'Arbeit'], ['❤️', 'Herz']];

let conf = { sort: true, extra: [] };

/** Einstellungen laden (vor dem ersten Zeichnen und nach dem Abgleich). */
export async function loadListConf() {
  const d = await store.get(COLL, ID);
  conf = { sort: d?.sort !== false, extra: (d?.extra || []).slice(0, MAX_EXTRA) };
}

let listening = false;
export function initListConf() {
  if (!listening) {
    listening = true;
    onChange((coll, source) => coll === COLL && source === 'sync' && loadListConf());
  }
  return loadListConf().catch((e) => console.warn('Einstellungen der To-do-Listen nicht geladen', e));
}

const save = async (change) => {
  await loadListConf(); // frisch lesen: der Abgleich kann inzwischen etwas gebracht haben
  change(conf);
  await store.put(COLL, { sort: conf.sort, extra: conf.extra }, ID);
};

/** Werden To-dos in Listen (Privat, Haushalt …) eingeteilt? Die Einteilung bleibt auch bei „aus“ gespeichert. */
export const sortOn = () => conf.sort;
/** Getrennte Listen in fester Reihenfolge: Einkauf, dann die eigenen. */
export const apartLists = () => [SHOP, ...conf.extra];
export const isApartList = (id) => apartLists().some((l) => l.id === id);
export const isApart = (t) => isApartList(t.list);
/** Darf die Aufgabe bei den anderen To-dos stehen (Abendroutine „Rest“, Widget)? Getrennte nur mit Datum, Deadline oder wenn schon eingeplant. */
export const showsElsewhere = (t) => !isApart(t) || !!(t.due || t.deadline || t.planned);
/** Listen zum Einteilen, ergänzt um die getrennten (Einkauf gibt es immer, auch wenn früher gelöscht). */
export const withApart = (lists) => [...lists, ...apartLists().filter((a) => !lists.some((l) => l.id === a.id)).map((a, i) => ({ id: a.id, name: a.name, order: 999 + i }))];
/** Liste für neue Aufgaben ohne Angabe: die erste, die nicht getrennt steht. */
export const firstList = (lists) => lists.find((l) => !isApartList(l.id))?.id || '';

// ---------- Einstellungen ----------
export function listSortCard() {
  const box = h('input', { type: 'checkbox', id: 'list-sort', checked: sortOn() });
  box.onchange = () => save((c) => (c.sort = box.checked));
  return h('div', { class: 'card', id: 'list-sort-card' },
    h('h3', {}, 'Listen'),
    h('label', { class: 'check', for: 'list-sort' }, box, h('span', {}, 'To-dos in Listen einteilen')),
    h('p', { class: 'small muted' }, 'Aus: Listenfilter und das Feld „Liste“ sind weg. Die Einteilung jeder Aufgabe bleibt gespeichert und ist beim Einschalten wieder da. Gilt auf allen Geräten.'));
}

const iconSelect = (cur, attrs) => h('select', { class: 'xl-icon', 'aria-label': 'Symbol', ...attrs },
  ICONS.map(([v, label]) => h('option', { value: v, selected: v === cur, 'aria-label': label }, v)));

export function extraListsCard() {
  const box = h('div', { id: 'extra-lists' });
  const nameInput = (attrs) => h('input', { type: 'text', maxlength: 24, autocomplete: 'off', ...attrs });
  const update = (id, change) => save((c) => {
    const l = c.extra.find((x) => x.id === id);
    if (l) change(l);
  });
  const row = (l) => {
    const icon = iconSelect(l.icon, {});
    icon.onchange = () => update(l.id, (x) => (x.icon = icon.value));
    const name = nameInput({ value: l.name, 'aria-label': 'Name der Liste' });
    name.onchange = () => {
      const v = name.value.trim();
      if (!v) return (name.value = l.name);
      l.name = v;
      return update(l.id, (x) => (x.name = v));
    };
    const del = h('button', { class: 'btn small danger', type: 'button' }, 'Löschen');
    del.onclick = async () => {
      const mine = (await store.list(TODO_COLL)).filter((r) => r.data.list === l.id);
      if (!del.dataset.sure) {
        del.dataset.sure = '1';
        del.textContent = mine.length ? `Wirklich? ${mine.length} ${mine.length > 1 ? 'Einträge' : 'Eintrag'} weg` : 'Wirklich?';
        return;
      }
      // Erst die Einträge, dann die Liste: sonst tauchten sie bei einem Abbruch unter „Aktiv“ auf.
      for (const r of mine) await store.remove(TODO_COLL, r.id);
      await save((c) => (c.extra = c.extra.filter((x) => x.id !== l.id)));
      draw();
    };
    return h('div', { class: 'xl-row', 'data-list': l.id }, icon, name, del);
  };
  const addRow = () => {
    const used = conf.extra.map((l) => l.icon);
    const icon = iconSelect(ICONS.find(([v]) => !used.includes(v))[0], { id: 'xl-new-icon' });
    const name = nameInput({ id: 'xl-new', placeholder: 'Neue Liste …', 'aria-label': 'Name der neuen Liste' });
    return h('form', { class: 'xl-row', onsubmit: async (e) => {
      e.preventDefault();
      const v = name.value.trim();
      if (!v) return;
      name.value = '';
      await save((c) => c.extra.length < MAX_EXTRA && c.extra.push({ id: 'eigen-' + randomId(), name: v, icon: icon.value }));
      draw();
    } }, icon, name, h('button', { class: 'btn small', type: 'submit' }, 'Anlegen'));
  };
  const draw = () => box.replaceChildren(...conf.extra.map(row), ...(conf.extra.length < MAX_EXTRA ? [addRow()] : []));
  draw();
  return h('div', { class: 'card', id: 'extra-lists-card' },
    h('h3', {}, 'Eigene Listen'),
    h('p', { class: 'small muted' }, `Bis zu ${MAX_EXTRA} Listen, die wie die Einkaufsliste einen eigenen Knopf haben und nicht unter Aktiv, Irgendwann und Erledigt stehen. In Abendroutine und Widget erscheinen ihre Einträge nur mit Datum oder Deadline. Gilt auf allen Geräten.`),
    box);
}
