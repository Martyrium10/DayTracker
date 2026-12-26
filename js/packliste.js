// Packliste (Reiter „Mehr“): pro Reise eine eigene Liste aus der Vorlage.
// Bereich „reise“: ein Eintrag pro Reise { name, from, to, tags [], cats [{ id, phase, name, when [],
// items [{ id, name, done }] }], show [], hide [], createdAt }. cats ist eine Kopie der Vorlage (auch
// die gerade ausgeblendeten Kategorien), damit sich die Reiseart später noch ändern lässt.
// Bereich „packvorlage“, ID „vorlage“: { cats, v } wie oben, ohne done; v = Stand der Ergänzungen. Fehlt er, gilt packvorlage.js.
// Adressen: #packliste, #packliste/neu, #packliste/vorlage[/<schritt>],
// #packliste/<reise>[/<schritt>], #packliste/<reise>/reiseart.

import { h } from './ui.js';
import { store, onChange } from './store.js';
import { demoState } from './demo.js';
import { randomId } from './crypto.js';
import { checkSvg } from './todos.js';
import { logicalToday, addDays, parseDay } from './plan.js';
import { TAG_GROUPS, PHASES, startCats, addNew, TPL_VERSION, UNSORTED } from './packvorlage.js';

const COLL = 'reise';
const TPL_COLL = 'packvorlage';
const TPL_ID = 'vorlage';
const TPL_KEY = 'dt_packVorlage'; // „1“ = Änderungen an einer Reise auch in die Vorlage übernehmen
const TAG_NAMES = Object.fromEntries(TAG_GROUPS.flatMap(([, tags]) => tags));
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------- Daten ----------
const demo = () => demoState('packliste', () => {
  const trip = newTrip({ name: 'Skiurlaub (Beispiel)', from: addDays(logicalToday(), 21), to: addDays(logicalToday(), 28), tags: ['winter', 'ski', 'auto', 'ausland'] }, startCats());
  trip.id = 'demo-ski';
  for (const [cat, n] of [['organisieren', 4], ['dokumente', 2], ['kleidung', 3]]) {
    trip.cats.find((c) => c.id === cat).items.slice(0, n).forEach((it) => (it.done = true));
  }
  return { trips: [trip], cats: startCats() };
});

function newTrip({ name, from, to, tags }, cats) {
  return { name, from, to, tags, cats: clone(cats), show: [], hide: [], createdAt: Date.now() };
}

const norm = (id, d) => ({ id, name: d.name || 'Reise', from: d.from || '', to: d.to || '', tags: d.tags || [], cats: d.cats || [], show: d.show || [], hide: d.hide || [], createdAt: d.createdAt || 0 });

async function loadTrips() {
  if (demo()) return demo().trips;
  return (await store.list(COLL)).map((r) => norm(r.id, r.data));
}
async function loadTemplate() {
  if (demo()) return demo().cats;
  const saved = await store.get(TPL_COLL, TPL_ID);
  if (!saved?.cats) return startCats();
  return (saved.v || 1) < TPL_VERSION ? addNew(saved.cats) : saved.cats;
}

// Nacheinander speichern, damit bei schnellem Abhaken immer der letzte Stand gewinnt.
let queue = Promise.resolve();
const enqueue = (fn) => (queue = queue.catch(() => {}).then(fn));
function saveTrip(t) {
  if (demo()) return Promise.resolve();
  const { id, ...data } = clone(t);
  return enqueue(() => store.put(COLL, data, id));
}
function saveTemplate(cats) {
  if (demo()) return Promise.resolve();
  const data = { cats: clone(cats), v: TPL_VERSION };
  return enqueue(() => store.put(TPL_COLL, data, TPL_ID));
}

const visible = (t, c) => !t.hide.includes(c.id) && (t.show.includes(c.id) || !c.when.length || c.when.some((w) => t.tags.includes(w)));
const count = (cats) => {
  const items = cats.flatMap((c) => c.items);
  return { done: items.filter((i) => i.done).length, all: items.length };
};
const progress = (t) => count(t.cats.filter((c) => visible(t, c)));

const isPast = (t) => !!(t.to || t.from) && (t.to || t.from) < logicalToday();
/** Kommende Reisen zuerst (nächste oben, ohne Datum danach), vergangene mit der neuesten zuerst. */
function sortTrips(trips) {
  const next = trips.filter((t) => !isPast(t)).sort((a, b) => (a.from || '9999').localeCompare(b.from || '9999') || b.createdAt - a.createdAt);
  const past = trips.filter(isPast).sort((a, b) => (b.to || b.from).localeCompare(a.to || a.from));
  return { next, past };
}

function whenText(t) {
  if (!t.from) return '';
  const days = Math.round((parseDay(t.from) - parseDay(logicalToday())) / 864e5);
  if (days > 1) return `in ${days} Tagen`;
  if (days === 1) return 'morgen';
  if (days === 0) return 'heute';
  return isPast(t) ? 'vorbei' : 'unterwegs';
}
const fmtDay = (d) => parseDay(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
const rangeText = (t) => [t.from, t.to].filter(Boolean).map(fmtDay).join(' – ');

/** Kurztext für die Kachel auf der Mehr-Seite. */
export async function packSummary() {
  const t = sortTrips(await loadTrips()).next[0];
  if (!t) return 'Listen für deine Reisen';
  const p = progress(t);
  return `${t.name}: ${p.done} von ${p.all}`;
}

// ---------- Seite ----------
let toastTimer = null;

export function packlisteView(args = []) {
  const [page = '', sub = ''] = args;
  const isTpl = page === 'vorlage';
  let trips = [];
  let tpl = [];
  let trip = null;
  let edit = isTpl;
  let showHidden = false;
  let adding = null; // Kategorie-ID, deren Eingabefeld nach dem Zeichnen den Fokus behält
  let draftText = '';
  let drag = null; // laufendes Ziehen { stop } (Abgleich wartet so lange)
  let reload = false; // Abgleich kam während des Ziehens
  const openCats = new Map(); // Kategorie-ID → auf/zu (ohne Eintrag: automatisch)

  const root = h('section', { class: 'pack', id: 'packliste' });
  const body = h('div', {}, h('p', { class: 'muted' }, 'Lade …'));
  const toast = h('div', { class: 'toast', id: 'toast', hidden: true, role: 'status' });
  root.append(body, toast);

  // Kommen über den Abgleich neue Haken vom anderen Gerät, sofort übernehmen.
  const unsub = onChange((coll, source) => {
    if (!root.isConnected) return unsub();
    if (source === 'sync' && (coll === COLL || coll === TPL_COLL) && page !== 'neu' && sub !== 'reiseart') load();
  });

  async function load() {
    if (drag) return void (reload = true);
    await queue.catch(() => {});
    [trips, tpl] = await Promise.all([loadTrips(), loadTemplate()]);
    if (drag) drag.stop();
    trip = trips.find((t) => t.id === page) || null;
    draw();
  }

  function showToast(text, undo) {
    clearTimeout(toastTimer);
    toast.hidden = false;
    toast.replaceChildren(h('span', {}, text),
      h('button', { class: 'link', type: 'button', id: 'undo', onclick: async () => {
        toast.hidden = true;
        await undo();
      } }, 'Rückgängig'));
    toastTimer = setTimeout(() => (toast.hidden = true), 5000);
  }

  // --- Ändern (Reise und/oder Vorlage) ---
  const alsoTpl = () => !isTpl && localStorage.getItem(TPL_KEY) === '1';
  const cats = () => (isTpl ? tpl : trip.cats);

  /** fn(cats) auf die gezeigte Liste und, wenn gewünscht, auch auf die Vorlage anwenden. */
  function change(fn, withTpl = alsoTpl()) {
    fn(cats());
    if (isTpl) saveTemplate(tpl);
    else {
      saveTrip(trip);
      if (withTpl) {
        fn(tpl);
        saveTemplate(tpl);
      }
    }
    draw();
  }
  /** Wie change, aber mit „Rückgängig“ (Löschen, Verschieben). */
  function changeUndo(text, fn, withTpl = alsoTpl()) {
    const before = clone(cats());
    const tplBefore = !isTpl && withTpl ? clone(tpl) : null;
    change(fn, withTpl);
    showToast(text, async () => {
      if (isTpl) saveTemplate((tpl = before));
      else {
        trip.cats = before;
        saveTrip(trip);
        if (tplBefore) saveTemplate((tpl = tplBefore));
      }
      if (demo()) demo().cats = tpl;
      draw();
    });
  }
  /** Kategorie in einer Liste finden; fehlt sie (nur in dieser Reise angelegt), dort anlegen. */
  const catIn = (list, cat) => {
    let c = list.find((x) => x.id === cat.id);
    if (!c) list.push((c = { id: cat.id, phase: cat.phase, name: cat.name, when: [...cat.when], items: [] }));
    return c;
  };

  // --- Bausteine ---
  const back = (href, text) => h('a', { class: 'pk-back', href }, '‹ ' + text);
  const bar = (p) => h('div', { class: 'pk-bar' }, h('i', { style: `width:${p.all ? (p.done / p.all) * 100 : 0}%` }));

  function tagChips(sel, toggle, groups = true) {
    const chip = ([id, label]) => {
      const b = h('button', { type: 'button', class: 'chip' + (sel.includes(id) ? ' on' : ''), 'aria-pressed': String(sel.includes(id)), 'data-tag': id }, label);
      b.onclick = () => {
        toggle(id);
        b.classList.toggle('on', sel.includes(id));
        b.setAttribute('aria-pressed', String(sel.includes(id)));
      };
      return b;
    };
    if (!groups) return h('div', { class: 'chips' }, TAG_GROUPS.flatMap(([, tags]) => tags.map(chip)));
    return TAG_GROUPS.map(([name, tags]) => [h('label', {}, name), h('div', { class: 'chips' }, tags.map(chip))]).flat();
  }
  const flip = (arr, id) => (arr.includes(id) ? arr.splice(arr.indexOf(id), 1) : arr.push(id));

  // --- Alle Reisen ---
  function drawTrips() {
    const { next, past } = sortTrips(trips);
    const card = (t) => {
      const p = progress(t);
      return h('a', { class: 'pk-trip', href: `#packliste/${t.id}`, 'data-id': t.id },
        h('div', { class: 'pk-row' }, h('b', {}, t.name), h('span', { class: 'muted small' }, whenText(t))),
        t.from || t.to ? h('div', { class: 'muted small' }, rangeText(t)) : null,
        bar(p), h('div', { class: 'muted small' }, `${p.done} von ${p.all} erledigt`));
    };
    body.replaceChildren(
      back('#mehr', 'Mehr'),
      h('h2', {}, 'Packliste'),
      h('div', { class: 'row pk-tools' },
        h('a', { class: 'btn small', href: '#packliste/neu', id: 'pk-new' }, '+ Neue Reise'),
        h('a', { class: 'btn small', href: '#packliste/vorlage', id: 'pk-template' }, 'Vorlage bearbeiten')),
      next.length ? h('div', { class: 'pk-trips' }, next.map(card))
        : h('div', { class: 'card placeholder' }, 'Noch keine Reise geplant. Lege eine an, dann entsteht die Liste passend zur Reiseart.'),
      past.length ? h('details', { class: 'pk-past' }, h('summary', { class: 'muted' }, `Vergangene Reisen (${past.length})`), h('div', { class: 'pk-trips' }, past.map(card))) : '');
  }

  // --- Reise anlegen oder Reiseart ändern ---
  function drawForm() {
    const t = trip;
    const tags = t ? [...t.tags] : [];
    const name = h('input', { type: 'text', id: 'pk-name', value: t?.name || '', placeholder: 'z. B. Skiurlaub', maxlength: '80', required: true, autocomplete: 'off' });
    const from = h('input', { type: 'date', id: 'pk-from', value: t?.from || '' });
    const to = h('input', { type: 'date', id: 'pk-to', value: t?.to || '' });
    const msg = h('div', { class: 'msg', role: 'status' });
    from.onchange = () => {
      if (from.value && to.value && to.value < from.value) to.value = from.value;
    };
    const form = h('form', { class: 'card', id: 'pk-form', oninput: () => (msg.textContent = '') },
      h('label', { for: 'pk-name' }, 'Name'), name,
      h('div', { class: 'pk-two' },
        h('div', {}, h('label', { for: 'pk-from' }, 'Von (optional)'), from),
        h('div', {}, h('label', { for: 'pk-to' }, 'Bis (optional)'), to)),
      tagChips(tags, (id) => flip(tags, id)),
      h('p', { class: 'small muted' }, 'Du kannst alles kombinieren. Kategorien, die nicht passen, werden ausgeblendet.'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit', id: 'pk-save' }, t ? 'Speichern' : 'Liste erstellen')), msg);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return;
      if (from.value && to.value && to.value < from.value) {
        msg.textContent = '„Bis“ liegt vor „Von“.';
        msg.className = 'msg error';
        return;
      }
      const data = { name: name.value.trim(), from: from.value, to: to.value, tags };
      const target = t || { id: randomId(), ...newTrip(data, tpl) };
      if (t) Object.assign(t, data);
      else if (demo()) demo().trips.push(target);
      await saveTrip(target);
      location.hash = `#packliste/${target.id}`;
    };
    body.replaceChildren(
      t ? back(`#packliste/${t.id}`, t.name) : back('#packliste', 'Alle Reisen'),
      h('h2', {}, t ? 'Reise ändern' : 'Neue Reise'), form,
      t ? h('button', { class: 'btn danger small', type: 'button', id: 'pk-delete', onclick: () => {
        // Zweimal tippen statt Dialog
        const b = body.querySelector('#pk-delete');
        if (b.dataset.sure) return removeTrip(t);
        b.dataset.sure = '1';
        b.textContent = 'Wirklich löschen?';
      } }, 'Reise löschen') : '');
    if (!t) name.focus();
  }

  async function removeTrip(t) {
    if (demo()) demo().trips = demo().trips.filter((x) => x !== t);
    else await enqueue(() => store.remove(COLL, t.id));
    location.hash = '#packliste';
  }

  // --- Liste (Reise oder Vorlage) ---
  function drawList() {
    const inPhase = (p) => cats().filter((c) => c.phase === p && (isTpl || visible(trip, c)));
    const base = isTpl ? '#packliste/vorlage' : `#packliste/${trip.id}`;
    const phase = PHASES.some(([id]) => id === sub) ? sub
      : isTpl ? 'packen' : (PHASES.find(([id]) => inPhase(id).some((c) => c.items.some((i) => !i.done))) || PHASES[1])[0];
    const shown = inPhase(phase);
    const firstOpen = shown.find((c) => c.items.some((i) => !i.done))?.id;
    // Automatisch offene Kategorie festhalten, damit beim Abhaken nichts auf- oder zuspringt.
    if (firstOpen && !shown.some((c) => openCats.get(c.id))) if (!openCats.has(firstOpen)) openCats.set(firstOpen, true);
    const allOpen = shown.length > 0 && shown.every((c) => openCats.get(c.id));

    const head = isTpl
      ? [back('#packliste', 'Alle Reisen'), h('h2', {}, 'Vorlage'), h('p', { class: 'small muted' }, 'Gilt für neue Reisen. Schon angelegte Reisen bleiben, wie sie sind.')]
      : (() => {
        const p = progress(trip);
        return [back('#packliste', 'Alle Reisen'),
          h('div', { class: 'pk-row' }, h('h2', { id: 'pk-title' }, trip.name), h('a', { class: 'btn small', href: `${base}/reiseart`, id: 'pk-trip-edit' }, 'Reise ändern')),
          h('div', { class: 'chips pk-tags' }, trip.tags.map((x) => h('span', { class: 'pk-tag' }, TAG_NAMES[x] || x))),
          bar(p), h('div', { class: 'small muted', id: 'pk-progress' }, [`${p.done} von ${p.all} erledigt`, whenText(trip)].filter(Boolean).join(' · '))];
      })();

    const tabs = h('div', { class: 'tseg pk-phases' }, PHASES.map(([id, label]) => {
      const p = count(inPhase(id));
      return h('a', { href: `${base}/${id}`, class: id === phase ? 'on' : '', 'data-phase': id }, label,
        isTpl ? null : h('span', { class: 'cnt' }, p.all && p.done === p.all ? '✓' : String(p.all - p.done)));
    }));

    const tplBox = h('input', { type: 'checkbox', id: 'pk-also' });
    tplBox.checked = alsoTpl();
    tplBox.onchange = () => (tplBox.checked ? localStorage.setItem(TPL_KEY, '1') : localStorage.removeItem(TPL_KEY));
    const tools = h('div', { class: 'row pk-tools' },
      isTpl ? null : h('button', { class: 'btn small' + (edit ? ' on' : ''), type: 'button', id: 'pk-edit', 'aria-pressed': String(edit), onclick: () => {
        edit = !edit;
        draw();
      } }, edit ? 'Fertig' : 'Bearbeiten'),
      h('button', { class: 'btn small', type: 'button', id: 'pk-all', onclick: () => {
        shown.forEach((c) => openCats.set(c.id, !allOpen));
        draw();
      } }, allOpen ? 'Alle zuklappen' : 'Alle aufklappen'),
      isTpl ? null : h('label', { class: 'check pk-also' }, tplBox, h('span', {}, 'Änderungen auch in die Vorlage')));

    const hidden = isTpl ? [] : cats().filter((c) => c.phase === phase && !visible(trip, c));
    body.replaceChildren(...head, tabs,
      h('p', { class: 'small muted pk-hint' }, PHASES.find(([id]) => id === phase)[2]),
      tools,
      h('div', { class: 'pk-cats' }, shown.map(catCard)),
      edit ? newCatForm(phase) : '',
      hidden.length ? hiddenBox(hidden) : '');
    if (adding) body.querySelector(`[data-add="${CSS.escape(adding)}"]`)?.focus({ preventScroll: true });
  }

  function catCard(c) {
    const open = !!openCats.get(c.id);
    const n = count([c]);
    const full = !isTpl && n.all > 0 && n.done === n.all;
    const toggle = h('button', { class: 'pk-head', type: 'button', 'aria-expanded': String(open), onclick: () => {
      openCats.set(c.id, !open);
      draw();
    } }, h('b', {}, c.name), h('span', { class: 'muted small' }, `${isTpl ? n.all : full ? '✓' : `${n.done} / ${n.all}`} ${open ? '▾' : '▸'}`));
    return h('div', { class: 'pk-cat' + (full ? ' full' : ''), 'data-cat': c.id }, toggle,
      open && edit ? catSettings(c) : null,
      open && c.id === UNSORTED && c.items.length ? h('p', { class: 'small muted pk-sorthint' }, 'Am Griff ⋮⋮ in eine andere Kategorie ziehen oder mit ⇄ auswählen (auch neue Kategorie). Das gilt auch für die Vorlage.') : null,
      open ? h('ul', { class: 'pk-items' }, c.items.map((it) => (edit ? editItem(c, it) : checkItem(c, it)))) : null,
      open ? addForm(c) : null);
  }

  /** Auswahl „Verschieben“: in jede andere Kategorie (alle Schritte) oder in eine neue. */
  function moveSelect(c, it) {
    const NEW = '+neu';
    const label = (x) => x.name + (isTpl || visible(trip, x) ? '' : ' (ausgeblendet)');
    const sel = h('select', { class: 'pk-move-sel', 'aria-label': `${it.name} verschieben`, 'data-move': it.id },
      h('option', { value: '' }, 'Verschieben nach …'),
      h('option', { value: NEW }, '+ Neue Kategorie …'),
      PHASES.map(([id, name]) => h('optgroup', { label: name }, cats().filter((x) => x.phase === id && x.id !== c.id).map((x) => h('option', { value: x.id }, label(x))))));
    const wrap = h('span', { class: 'pk-move', title: 'Verschieben' }, h('span', { 'aria-hidden': 'true' }, '⇄'), sel);
    sel.onchange = () => {
      if (sel.value !== NEW) {
        const target = cats().find((x) => x.id === sel.value);
        if (target) moveItem(c, it, target);
        return;
      }
      const inp = h('input', { type: 'text', placeholder: 'Name der neuen Kategorie', maxlength: '60', autocomplete: 'off', 'data-newcat': it.id, 'aria-label': 'Name der neuen Kategorie' });
      const form = h('form', { class: 'pk-add pk-move-new', onsubmit: (e) => {
        e.preventDefault();
        const name = inp.value.trim();
        if (name) moveItem(c, it, { id: randomId(), phase: c.phase, name, when: [] });
      } }, inp, h('button', { class: 'btn small', type: 'submit' }, 'Verschieben'), h('button', { class: 'pk-x', type: 'button', 'aria-label': 'Abbrechen', onclick: draw }, '×'));
      wrap.closest('li').replaceChildren(form);
      inp.focus();
    };
    return wrap;
  }

  /** Sache verschieben; place { before, after } = IDs der neuen Nachbarn (ohne: ans Ende). */
  function moveItem(from, it, target, place = {}) {
    adding = null;
    const fn = (list) => {
      const item = list.flatMap((x) => x.items).find((x) => x.id === it.id) || { id: it.id, name: it.name };
      for (const x of list) x.items = x.items.filter((y) => y.id !== it.id);
      const { items } = catIn(list, target);
      const before = items.findIndex((x) => x.id === place.before);
      const after = items.findIndex((x) => x.id === place.after);
      items.splice(before >= 0 ? before : after >= 0 ? after + 1 : items.length, 0, item);
    };
    if (from.id === target.id) return change(fn);
    // Aus „Undefiniert“ immer auch in der Vorlage, sonst müsste man bei jeder Reise neu sortieren.
    changeUndo(`„${it.name}“ → ${target.name}`, fn, alsoTpl() || (!isTpl && from.id === UNSORTED));
  }

  /** Griff zum Ziehen (Maus und Finger): in der Kategorie sortieren oder in eine andere ziehen. */
  function dragHandle(c, it) {
    const handle = h('span', { class: 'drag pk-drag', title: 'Ziehen zum Sortieren', 'aria-hidden': 'true' }, '⋮⋮');
    handle.onpointerdown = (e) => {
      if (drag || e.button) return;
      e.preventDefault();
      document.activeElement?.blur(); // offenes Umbenennen übernehmen (zeichnet evtl. neu)
      const li = body.querySelector(`li[data-id="${CSS.escape(it.id)}"]`);
      if (!li) return;
      let y = e.clientY;
      let closedCat = null; // zugeklappte Kategorie unter dem Zeiger
      let moved = false;
      let frame = 0;
      li.classList.add('dragging');

      const place = () => {
        const cards = [...body.querySelectorAll('.pk-cat')];
        const card = cards.find((x) => y < x.getBoundingClientRect().bottom) || cards.at(-1);
        const ul = card.querySelector('.pk-items');
        if (closedCat !== (ul ? null : card)) {
          closedCat?.classList.remove('drop');
          closedCat = ul ? null : card;
          closedCat?.classList.add('drop');
        }
        if (!ul) return;
        const next = [...ul.children].find((x) => {
          const b = x.getBoundingClientRect();
          return x !== li && y < b.top + b.height / 2;
        }) || null;
        if (li.parentElement !== ul || next !== li.nextElementSibling) ul.insertBefore(li, next);
      };
      // Am oberen und unteren Rand mitscrollen
      const scroll = () => {
        const top = document.querySelector('header.top').getBoundingClientRect().bottom + 50;
        const bottom = innerHeight - 120;
        const by = y < top ? Math.max(-14, (y - top) / 5) : y > bottom ? Math.min(14, (y - bottom) / 5) : 0;
        if (moved && by) {
          window.scrollBy(0, by);
          place();
        }
        frame = requestAnimationFrame(scroll);
      };
      const onMove = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        y = ev.clientY;
        if (!moved && Math.abs(y - e.clientY) < 4) return;
        moved = true;
        place();
      };
      const stop = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('hashchange', stop);
        li.classList.remove('dragging');
        closedCat?.classList.remove('drop');
        drag = null;
      };
      const finish = () => {
        if (reload) {
          reload = false;
          load();
        }
      };
      const onCancel = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        stop();
        draw();
        finish();
      };
      const onUp = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        stop();
        const id = (closedCat || li.closest('.pk-cat')).dataset.cat;
        const target = cats().find((x) => x.id === id);
        const at = closedCat ? {} : { before: li.nextElementSibling?.dataset.id, after: li.previousElementSibling?.dataset.id };
        const i = c.items.findIndex((x) => x.id === it.id);
        const same = target === c && (closedCat || (c.items[i + 1]?.id === at.before && c.items[i - 1]?.id === at.after));
        if (moved && target && !same) moveItem(c, it, target, at);
        else draw();
        finish();
      };
      drag = { stop };
      frame = requestAnimationFrame(scroll);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('hashchange', stop);
    };
    return handle;
  }

  function checkItem(c, it) {
    const flipItem = () => {
      it.done = !it.done;
      saveTrip(trip);
      draw();
    };
    return h('li', { class: it.done ? 'done' : '', 'data-id': it.id }, dragHandle(c, it),
      h('button', { class: 'pk-item', type: 'button', role: 'checkbox', 'aria-checked': String(!!it.done), 'data-item': it.id, onclick: flipItem },
        h('span', { class: 'tcheck mini' + (it.done ? ' on' : '') }, checkSvg(it.id, !!it.done)), h('span', {}, it.name)),
      c.id === UNSORTED ? moveSelect(c, it) : null,
      // Nur aus dieser Reise löschen, nie aus der Vorlage (das geht unter „Bearbeiten“)
      h('button', { class: 'pk-x red', type: 'button', title: 'Aus dieser Reise löschen', 'aria-label': `${it.name} aus dieser Reise löschen`, 'data-remove': it.id, onclick: () => changeUndo(`„${it.name}“ aus dieser Reise gelöscht`, (list) => {
        const x = list.find((y) => y.id === c.id);
        if (x) x.items = x.items.filter((y) => y.id !== it.id);
      }, false) }, '×'));
  }

  function editItem(c, it) {
    const inp = h('input', { type: 'text', value: it.name, maxlength: '120', 'aria-label': 'Sache umbenennen', 'data-rename': it.id });
    inp.onchange = () => {
      const name = inp.value.trim();
      if (!name) return void (inp.value = it.name);
      change((list) => {
        const x = list.find((y) => y.id === c.id)?.items.find((y) => y.id === it.id);
        if (x) x.name = name;
      });
    };
    return h('li', { class: 'pk-edit', 'data-id': it.id }, dragHandle(c, it), inp, moveSelect(c, it),
      h('button', { class: 'pk-x', type: 'button', 'aria-label': `${it.name} löschen`, onclick: () => changeUndo(`„${it.name}“ gelöscht`, (list) => {
        const x = list.find((y) => y.id === c.id);
        if (x) x.items = x.items.filter((y) => y.id !== it.id);
      }) }, '×'));
  }

  function addForm(c) {
    const inp = h('input', { type: 'text', placeholder: '+ Sache hinzufügen', maxlength: '120', 'data-add': c.id, 'aria-label': `Sache zu ${c.name} hinzufügen`, autocomplete: 'off', enterkeyhint: 'done' });
    if (adding === c.id) inp.value = draftText;
    inp.oninput = () => {
      adding = c.id;
      draftText = inp.value;
    };
    inp.onblur = () => {
      if (inp.isConnected && !inp.value) adding = null;
    };
    return h('form', { class: 'pk-add', onsubmit: (e) => {
      e.preventDefault();
      const name = inp.value.trim();
      if (!name) return;
      const id = randomId();
      adding = c.id;
      draftText = '';
      change((list) => catIn(list, c).items.push({ id, name }));
    } }, inp, h('button', { class: 'btn small', type: 'submit', 'aria-label': 'Hinzufügen' }, '+'));
  }

  function catSettings(c) {
    const name = h('input', { type: 'text', value: c.name, maxlength: '60', 'aria-label': 'Kategorie umbenennen', class: 'pk-catname' });
    name.onchange = () => {
      const v = name.value.trim();
      if (!v) return void (name.value = c.name);
      change((list) => {
        const x = list.find((y) => y.id === c.id);
        if (x) x.name = v;
      });
    };
    const when = [...c.when];
    return h('div', { class: 'pk-catset' },
      h('div', { class: 'pk-row' }, name,
        isTpl ? null : h('button', { class: 'btn small', type: 'button', 'data-hide': c.id, onclick: () => {
          trip.show = trip.show.filter((x) => x !== c.id);
          if (!trip.hide.includes(c.id)) trip.hide.push(c.id);
          saveTrip(trip);
          draw();
        } }, 'Ausblenden'),
        h('button', { class: 'btn small danger', type: 'button', 'data-del': c.id, onclick: () => changeUndo(`Kategorie „${c.name}“ gelöscht`, (list) => {
          const i = list.findIndex((y) => y.id === c.id);
          if (i >= 0) list.splice(i, 1);
        }) }, 'Löschen')),
      h('details', {}, h('summary', { class: 'small muted' }, c.when.length ? `Nur bei: ${c.when.map((w) => TAG_NAMES[w] || w).join(', ')}` : 'Bei jeder Reise'),
        tagChips(when, (id) => {
          flip(when, id);
          // Ohne Neuzeichnen, damit die Auswahl offen bleibt
          for (const list of [cats(), alsoTpl() ? tpl : null]) {
            const x = list?.find((y) => y.id === c.id);
            if (x) x.when = [...when];
          }
          if (isTpl) saveTemplate(tpl);
          else {
            // In dieser Reise sichtbar lassen, auch wenn das Merkmal hier nicht passt
            if (!visible(trip, c)) trip.show.push(c.id);
            saveTrip(trip);
            if (alsoTpl()) saveTemplate(tpl);
          }
        }, false)));
  }

  function newCatForm(phase) {
    const inp = h('input', { type: 'text', id: 'pk-newcat', placeholder: 'Neue Kategorie', maxlength: '60', autocomplete: 'off' });
    return h('form', { class: 'pk-add pk-newcat', onsubmit: (e) => {
      e.preventDefault();
      const name = inp.value.trim();
      if (!name) return;
      const id = randomId();
      openCats.set(id, true);
      adding = id;
      draftText = '';
      change((list) => list.push({ id, phase, name, when: [], items: [] }));
    } }, inp, h('button', { class: 'btn small', type: 'submit' }, 'Anlegen'));
  }

  function hiddenBox(hidden) {
    return h('div', { class: 'pk-hidden', id: 'pk-hidden' },
      h('span', {}, 'Ausgeblendet: ', showHidden ? 'antippen zum Einblenden' : hidden.map((c) => c.name).join(', ')), ' ',
      h('button', { class: 'link', type: 'button', id: 'pk-show-hidden', onclick: () => {
        showHidden = !showHidden;
        draw();
      } }, showHidden ? 'fertig' : 'anzeigen'),
      showHidden ? h('div', { class: 'chips' }, hidden.map((c) => h('button', { class: 'chip ghost', type: 'button', 'data-show': c.id, onclick: () => {
        trip.hide = trip.hide.filter((x) => x !== c.id);
        if (!visible(trip, c)) trip.show.push(c.id);
        openCats.set(c.id, true);
        saveTrip(trip);
        draw();
      } }, '+ ' + c.name))) : null);
  }

  function draw() {
    if (!root.isConnected) return;
    if (page === 'neu') drawForm();
    else if (isTpl) drawList();
    else if (!trip) drawTrips();
    else if (sub === 'reiseart') drawForm();
    else drawList();
  }

  load();
  return root;
}
