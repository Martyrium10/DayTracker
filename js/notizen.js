// Notizen (ersetzen Google Keep): Text mit Stichpunkten und Abhakpunkten, Tags statt Ordnern,
// Anheften, Archiv, Volltextsuche. Bereich „notiz“: ein verschlüsselter Eintrag pro Notiz.
// Felder: title, body (Text; Zeilen mit „• “ = Stichpunkt, „☐ “/„☑ “ = Abhakpunkt), tags [],
// pinned, archived, createdAt, editedAt (letztes Speichern; bestimmt die Reihenfolge).

import { h } from './ui.js';
import { store } from './store.js';
import * as sync from './sync.js';
import { checkSvg } from './todos.js';

export const COLL = 'notiz';
const DAY = 864e5;
const BULLET = '• ';
const OPEN = '☐ ';
const DONE = '☑ ';
const CARD_LINES = 14; // so viele Zeilen zeigt eine Karte, der Rest wird ausgeblendet
const COL_MIN = 230; // Mindestbreite einer Spalte im Raster (px)

// ---------- Text ----------
const kindOf = (line) => (line.startsWith(OPEN) ? 'open' : line.startsWith(DONE) ? 'done' : line.startsWith(BULLET) ? 'bullet' : 'text');
const stripPrefix = (line) => (kindOf(line) === 'text' ? line : line.slice(2));

/** Kurzschreibweisen am Zeilenanfang: „- “/„* “ → •, „[] “/„[ ] “ → ☐, „[x] “ → ☑. */
export function convertShorthand(line) {
  const m = /^(\s*)(- |\* |\[ ?\] |\[[xX]\] )/.exec(line);
  if (!m) return line;
  const p = m[2].trim();
  const pre = p === '-' || p === '*' ? BULLET : p.toLowerCase() === '[x]' ? DONE : OPEN;
  return pre + line.slice(m[0].length);
}

/** Abhakpunkt in Zeile i umschalten. Erledigtes rutscht ans Ende seines Abhak-Blocks, Wieder-offenes vor das erste Erledigte. */
export function toggleLine(body, i) {
  const lines = body.split('\n');
  const k = kindOf(lines[i]);
  if (k !== 'open' && k !== 'done') return body;
  const isCheck = (l) => ['open', 'done'].includes(kindOf(l));
  let a = i;
  let b = i;
  while (a > 0 && isCheck(lines[a - 1])) a--;
  while (b < lines.length - 1 && isCheck(lines[b + 1])) b++;
  const text = stripPrefix(lines[i]);
  lines.splice(i, 1);
  b--;
  if (k === 'open') lines.splice(b + 1, 0, DONE + text);
  else {
    let j = a;
    while (j <= b && kindOf(lines[j]) === 'open') j++;
    lines.splice(j, 0, OPEN + text);
  }
  return lines.join('\n');
}

const norm = (id, d) => ({
  id, title: '', body: '', tags: [], pinned: false, archived: false, createdAt: 0, editedAt: 0,
  ...d, tags: [...(d.tags || [])],
});
const dataOf = ({ id, ...d }) => d;
const clone = (n) => JSON.parse(JSON.stringify(n));
const isEmpty = (n) => !n.title.trim() && !n.body.trim();
const lower = (s) => s.toLocaleLowerCase('de-DE');

export async function loadNotes() {
  return (await store.list(COLL)).map((r) => norm(r.id, r.data));
}

/** Alle Tags mit Anzahl, alphabetisch. */
export function allTags(notes) {
  const m = new Map();
  notes.forEach((n) => n.tags.forEach((t) => m.set(t, (m.get(t) || 0) + 1)));
  return [...m].sort((a, b) => a[0].localeCompare(b[0], 'de'));
}

export function matches(n, q) {
  if (!q) return true;
  const hay = lower([n.title, n.body, ...n.tags.map((t) => '#' + t)].join('\n'));
  return lower(q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** Text mit lila markierten Treffern (sicher: nur Textknoten). */
function marked(text, q) {
  const words = q ? lower(q).split(/\s+/).filter(Boolean) : [];
  if (!words.length || !text) return [text];
  const low = lower(text);
  const out = [];
  let pos = 0;
  while (pos < text.length) {
    let best = -1;
    let len = 0;
    for (const w of words) {
      const i = low.indexOf(w, pos);
      if (i >= 0 && (best < 0 || i < best)) [best, len] = [i, w.length];
    }
    if (best < 0) break;
    out.push(text.slice(pos, best), h('mark', {}, text.slice(best, best + len)));
    pos = best + len;
  }
  out.push(text.slice(pos));
  return out;
}

function fmtEdited(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / DAY);
  if (days === 0) return 'heute ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (days === 1) return 'gestern';
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}

// Beispieldaten: alles nur im Speicher der Seite, nie gespeichert oder abgeglichen.
let demo = null; // Notizen, solange eingeschaltet (bis Ausschalten oder Neuladen)
const db = {
  put: (data, id) => (demo ? Promise.resolve(id || 'demo-' + Math.random().toString(36).slice(2)) : store.put(COLL, data, id)),
  remove: (id) => (demo ? Promise.resolve() : store.remove(COLL, id)),
};
const saveNote = (n) => db.put(dataOf(n), n.id || undefined);

// ---------- Seite ----------
let toastTimer = null;

export function notizenView(args = []) {
  const tab = args[0] === 'archiv' ? 'archiv' : 'notizen';
  const tagSel = args[1] ? decodeURIComponent(args[1]) : '';
  let notes = [];
  let query = '';
  let editTags = false;
  // Eingabe oben: null = zugeklappt; sonst Entwurf { id ('' = neu), title, body, tags, pinned }
  let draft = null;

  const root = h('section', { class: 'notes', id: 'notes' });
  const body = h('div', {}, h('p', { class: 'muted' }, 'Lade …'));
  const toast = h('div', { class: 'toast', id: 'toast', hidden: true, role: 'status' });
  const href = (t = tab, g = tagSel) => `#notizen/${t}${g ? '/' + encodeURIComponent(g) : ''}`;
  const demoBtn = h('button', {
    class: 'btn small' + (demo ? ' on' : ''), type: 'button', id: 'demo-toggle',
    title: 'Beispielnotizen anzeigen (wird nicht gespeichert)',
    onclick: () => {
      demo = demo ? null : demoData();
      const target = '#notizen/notizen';
      if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
      else location.hash = target;
    },
  }, demo ? 'Beispieldaten aus' : 'Beispieldaten');
  root.append(
    h('div', { class: 'thead' }, h('h2', { class: 'hand day-h' }, 'Notizen'), demoBtn),
    demo ? h('div', { class: 'banner demo', id: 'demo-banner' }, 'Beispieldaten: nur zum Anschauen und Ausprobieren. Nichts davon wird gespeichert oder abgeglichen, deine echten Notizen bleiben unberührt.') : '',
    body, toast);

  async function load() {
    if (demo) {
      await null; // erst zeichnen, wenn die Seite eingehängt ist
      notes = demo;
    } else notes = await loadNotes();
    draw();
  }

  function showToast(text, undo) {
    clearTimeout(toastTimer);
    toast.hidden = false;
    toast.replaceChildren(h('span', {}, text),
      undo ? h('button', { class: 'link', type: 'button', id: 'undo', onclick: async () => {
        toast.hidden = true;
        await undo();
      } }, 'Rückgängig') : '');
    toastTimer = setTimeout(() => (toast.hidden = true), 5000);
  }

  // --- Aktionen ---
  const find = (id) => notes.find((n) => n.id === id);

  async function commit() {
    if (!draft) return;
    const d = draft;
    d.title = d.title.trim();
    d.body = d.body.replace(/\s+$/, '');
    if (d.id) {
      const n = find(d.id);
      if (n && !isEmpty(d)) {
        Object.assign(n, { title: d.title, body: d.body, tags: d.tags, pinned: d.pinned, editedAt: Date.now() });
        await saveNote(n);
      }
    } else if (!isEmpty(d)) {
      const now = Date.now();
      const n = norm('', { title: d.title, body: d.body, tags: d.tags, pinned: d.pinned, archived: tab === 'archiv', createdAt: now, editedAt: now });
      n.id = await saveNote(n);
      notes.push(n);
    }
    draft = null;
    draw();
  }

  /** Entwurf geändert? (Beim Wechsel zu einer anderen Notiz oder Seite wird dann gespeichert.) */
  function dirty() {
    if (!draft) return false;
    const n = draft.id ? find(draft.id) : null;
    if (!n) return !isEmpty(draft);
    return draft.title.trim() !== n.title || draft.body.replace(/\s+$/, '') !== n.body || draft.pinned !== n.pinned || draft.tags.join('\n') !== n.tags.join('\n');
  }

  async function startEdit(n) {
    if (draft && draft.id === n?.id) return;
    if (dirty()) await commit();
    draft = n ? { id: n.id, title: n.title, body: n.body, tags: [...n.tags], pinned: n.pinned } : { id: '', title: '', body: '', tags: tagSel ? [tagSel] : [], pinned: false };
    draw();
    const el = document.getElementById(n ? 'note-body' : 'note-title');
    el?.focus();
    if (n) document.getElementById('note-editor')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  async function togglePin(n) {
    n.pinned = !n.pinned;
    if (draft?.id === n.id) draft.pinned = n.pinned;
    await saveNote(n);
    draw();
  }

  async function setArchived(n, on) {
    const before = clone(n);
    n.archived = on;
    if (on) n.pinned = false;
    await saveNote(n);
    if (draft?.id === n.id) draft = null;
    draw();
    showToast(on ? 'Archiviert' : 'Aus dem Archiv geholt', async () => {
      Object.assign(n, before);
      await saveNote(n);
      draw();
    });
  }

  async function del(n) {
    const before = clone(n);
    await db.remove(n.id);
    notes = notes.filter((x) => x.id !== n.id);
    if (draft?.id === n.id) draft = null;
    draw();
    showToast('Gelöscht', async () => {
      await db.put(dataOf(before), before.id);
      notes.push(before);
      draw();
    });
  }

  async function toggleCheck(n, i) {
    if (draft?.id === n.id && draft.body === n.body) draft.body = toggleLine(draft.body, i);
    n.body = toggleLine(n.body, i);
    await saveNote(n);
    draw();
  }

  async function renameTag(from, to) {
    to = to.trim().replace(/^#/, '');
    if (!to || to === from) return;
    for (const n of notes.filter((x) => x.tags.includes(from))) {
      n.tags = [...new Set(n.tags.map((t) => (t === from ? to : t)))];
      await saveNote(n);
    }
    if (draft) draft.tags = [...new Set(draft.tags.map((t) => (t === from ? to : t)))];
    if (tagSel === from) location.hash = href(tab, to);
    else draw();
  }

  async function deleteTag(tag) {
    for (const n of notes.filter((x) => x.tags.includes(tag))) {
      n.tags = n.tags.filter((t) => t !== tag);
      await saveNote(n);
    }
    if (draft) draft.tags = draft.tags.filter((t) => t !== tag);
    if (tagSel === tag) location.hash = href(tab, '');
    else draw();
  }

  // --- Zeichnen ---
  let lastCols = 0;
  function draw() {
    if (!root.isConnected) return;
    const focus = document.activeElement;
    const focusId = focus?.id;
    const sel = focusId && 'selectionStart' in focus ? [focus.selectionStart, focus.selectionEnd] : null;
    const scroll = window.scrollY;

    const tabs = h('div', { class: 'tseg', role: 'tablist' },
      [['notizen', 'Notizen'], ['archiv', 'Archiv']].map(([id, label]) => {
        const n = notes.filter((x) => x.archived === (id === 'archiv')).length;
        return h('a', { href: href(id), class: id === tab ? 'on' : '', id: `tab-${id}` }, label, n ? h('span', { class: 'cnt' }, String(n)) : null);
      }));
    const search = h('input', { type: 'search', id: 'note-search', placeholder: 'Suchen …', value: query, 'aria-label': 'Notizen durchsuchen', autocomplete: 'off' });
    search.oninput = () => {
      query = search.value;
      draw();
    };
    search.onkeydown = (e) => {
      if (e.key === 'Escape') {
        query = '';
        draw();
      }
    };
    const top = h('div', { class: 'nbar' }, tabs, h('div', { class: 'nsearch' }, h('span', { class: 'nsearch-ico', 'aria-hidden': 'true' }, '⌕'), search));

    const tags = allTags(notes);
    const chips = h('div', { class: 'chips', id: 'tag-bar' },
      h('a', { href: href(tab, ''), class: 'chip' + (!tagSel ? ' on' : '') }, 'Alle'),
      tags.map(([t, c]) => h('a', { href: href(tab, t), class: 'chip' + (tagSel === t ? ' on' : ''), 'data-tag': t }, '#' + t, h('span', { class: 'cnt' }, String(c)))),
      tags.length ? h('button', { class: 'chip ghost', type: 'button', id: 'edit-tags', onclick: () => ((editTags = !editTags), draw()) }, editTags ? 'Fertig' : '✎ Tags') : null);

    const parts = [top, chips];
    if (editTags) parts.push(tagEditor(tags));
    if (!query || draft) parts.push(editor());

    let shown;
    if (query) shown = notes.filter((n) => matches(n, query) && (!tagSel || n.tags.includes(tagSel)));
    else shown = notes.filter((n) => n.archived === (tab === 'archiv') && (!tagSel || n.tags.includes(tagSel)));
    shown.sort((a, b) => b.editedAt - a.editedAt);

    if (query) {
      parts.push(h('p', { class: 'muted small', id: 'search-info' }, shown.length ? `${shown.length} Treffer (Notizen und Archiv)` : 'Keine Treffer.'));
      if (shown.length) parts.push(grid(shown, 'grid-search'));
    } else if (!shown.length) {
      parts.push(h('p', { class: 'muted empty' }, tab === 'archiv' ? 'Archiv ist leer.' : tagSel ? `Keine Notizen mit #${tagSel}.` : 'Noch keine Notizen.'));
    } else if (tab === 'notizen') {
      const pinned = shown.filter((n) => n.pinned);
      const rest = shown.filter((n) => !n.pinned);
      if (pinned.length) parts.push(h('h3', { class: 'hand nsec' }, 'Angeheftet'), grid(pinned, 'grid-pinned'));
      if (rest.length) parts.push(pinned.length ? h('h3', { class: 'hand nsec' }, 'Weitere') : '', grid(rest, 'grid-rest'));
    } else parts.push(grid(shown, 'grid-archiv'));

    body.replaceChildren(...parts);
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) {
        el.focus({ preventScroll: true });
        if (sel && 'setSelectionRange' in el) try { el.setSelectionRange(...sel); } catch { /* nicht jedes Feld */ }
      }
    }
    window.scrollTo(0, scroll);
    lastCols = colCount();
  }

  const colCount = () => Math.max(window.innerWidth <= 640 ? 2 : 1, Math.floor((root.clientWidth + 12) / (COL_MIN + 12)) || 1);

  /** Karten-Raster wie Keep: jede Karte in die gerade kürzeste Spalte (geschätzte Höhe), Lesereihenfolge zeilenweise. */
  function grid(list, id) {
    const n = colCount();
    const cols = Array.from({ length: n }, () => ({ el: h('div', { class: 'ncol' }), hgt: 0 }));
    list.forEach((note) => {
      const c = cols.reduce((a, b) => (b.hgt < a.hgt ? b : a));
      c.el.append(card(note));
      c.hgt += 3 + Math.min(CARD_LINES, note.body.split('\n').length) + (note.title ? 1.5 : 0) + (note.tags.length ? 1 : 0);
    });
    return h('div', { class: 'ngrid', id, style: `--cols:${n}` }, cols.map((c) => c.el));
  }

  function card(n) {
    const editing = draft?.id === n.id;
    const lines = n.body.split('\n');
    const cut = lines.length > CARD_LINES;
    const rows = lines.slice(0, CARD_LINES).map((line, i) => {
      const k = kindOf(line);
      const text = marked(stripPrefix(line), query);
      if (k === 'open' || k === 'done')
        return h('div', { class: 'nl check' + (k === 'done' ? ' done' : '') },
          h('button', { class: 'tcheck mini' + (k === 'done' ? ' on' : ''), type: 'button', 'aria-label': k === 'done' ? 'Wieder offen' : 'Abhaken', 'aria-pressed': String(k === 'done'),
            onclick: (e) => (e.stopPropagation(), toggleCheck(n, i)) }, checkSvg(n.id + ':' + stripPrefix(line), k === 'done')),
          h('span', {}, text));
      if (k === 'bullet') return h('div', { class: 'nl bullet' }, h('span', { class: 'dot', 'aria-hidden': 'true' }, '•'), h('span', {}, text));
      return h('div', { class: 'nl' + (line.trim() ? '' : ' blank') }, text);
    });
    const pin = h('button', { class: 'npin' + (n.pinned ? ' on' : ''), type: 'button', title: n.pinned ? 'Lösen' : 'Anheften', 'aria-label': n.pinned ? 'Lösen' : 'Anheften', 'aria-pressed': String(n.pinned),
      onclick: (e) => (e.stopPropagation(), togglePin(n)) }, '📌');
    return h('article', {
      class: 'ncard' + (editing ? ' sel' : '') + (n.pinned ? ' pinned' : ''), 'data-id': n.id, tabindex: '0',
      onclick: () => startEdit(n),
      onkeydown: (e) => e.target === e.currentTarget && e.key === 'Enter' && startEdit(n),
    },
    n.archived ? null : pin,
    n.title ? h('h4', { class: 'ntitle' }, marked(n.title, query)) : null,
    n.body ? h('div', { class: 'nbody' + (cut ? ' cut' : '') }, rows) : null,
    h('div', { class: 'nfoot' },
      n.tags.map((t) => h('span', { class: 'ntag' + (query && lower('#' + t).includes(lower(query).replace(/^#/, '')) ? ' hit' : '') }, '#' + t)),
      query && n.archived ? h('span', { class: 'ntag arch' }, 'Archiv') : null,
      h('span', { class: 'ndate', title: 'Zuletzt bearbeitet' }, fmtEdited(n.editedAt))));
  }

  // --- Eingabe oben ---
  function editor() {
    if (!draft) {
      return tab === 'archiv' ? null : h('button', { class: 'nnew', type: 'button', id: 'note-new', onclick: () => startEdit(null) }, 'Notiz schreiben …');
    }
    const d = draft;
    const n = d.id ? find(d.id) : null;
    const title = h('input', { type: 'text', id: 'note-title', placeholder: 'Titel', value: d.title, autocomplete: 'off', 'aria-label': 'Titel' });
    title.oninput = () => (d.title = title.value);
    title.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('note-body')?.focus();
      }
    };
    const ta = h('textarea', { id: 'note-body', placeholder: 'Notiz … („- “ = Stichpunkt, „[] “ = Abhaken)', 'aria-label': 'Text' });
    ta.value = d.body;
    const grow = () => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(window.innerHeight * 0.6, ta.scrollHeight + 2) + 'px';
    };
    requestAnimationFrame(grow);
    ta.oninput = () => {
      // Kurzschreibweise in der aktuellen Zeile umwandeln
      const pos = ta.selectionStart;
      const start = ta.value.lastIndexOf('\n', pos - 1) + 1;
      const endI = ta.value.indexOf('\n', pos);
      const end = endI < 0 ? ta.value.length : endI;
      const line = ta.value.slice(start, end);
      const conv = convertShorthand(line);
      if (conv !== line) {
        ta.value = ta.value.slice(0, start) + conv + ta.value.slice(end);
        const p = Math.max(start, pos + conv.length - line.length);
        ta.setSelectionRange(p, p);
      }
      d.body = ta.value;
      grow();
    };
    ta.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey) return;
      const pos = ta.selectionStart;
      const start = ta.value.lastIndexOf('\n', pos - 1) + 1;
      const line = ta.value.slice(start, pos);
      const k = kindOf(line);
      if (k === 'text') return;
      e.preventDefault();
      if (!stripPrefix(line).trim() && ta.selectionEnd === pos && (ta.value[pos] === '\n' || pos === ta.value.length)) {
        // leerer Punkt: Liste beenden
        ta.setRangeText('', start, pos, 'end');
      } else ta.setRangeText('\n' + (k === 'bullet' ? BULLET : OPEN), pos, ta.selectionEnd, 'end');
      d.body = ta.value;
      grow();
    };

    /** Präfix für die markierten Zeilen setzen oder (wenn alle ihn schon haben) entfernen. */
    const setPrefix = (pre) => {
      const v = ta.value;
      const s = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
      let e = v.indexOf('\n', ta.selectionEnd);
      if (e < 0) e = v.length;
      const lines = v.slice(s, e).split('\n');
      const want = pre === BULLET ? ['bullet'] : ['open', 'done'];
      const all = lines.every((l) => want.includes(kindOf(l)));
      const out = lines.map((l) => (all ? stripPrefix(l) : want.includes(kindOf(l)) ? l : pre + stripPrefix(l))).join('\n');
      ta.focus();
      ta.setRangeText(out, s, e, 'select');
      if (lines.length === 1) ta.setSelectionRange(s + out.length, s + out.length);
      d.body = ta.value;
      grow();
    };

    const tagRow = tagInput(d);
    const pinBtn = h('button', { class: 'btn small' + (d.pinned ? ' on' : ''), type: 'button', id: 'note-pin', 'aria-pressed': String(d.pinned), onclick: () => {
      d.pinned = !d.pinned;
      pinBtn.classList.toggle('on', d.pinned);
      pinBtn.setAttribute('aria-pressed', String(d.pinned));
    } }, '📌 Anheften');
    const tools = h('div', { class: 'ntools' },
      h('button', { class: 'btn small', type: 'button', id: 'note-bullet', title: 'Stichpunkt (oder „- “ tippen)', onmousedown: (e) => e.preventDefault(), onclick: () => setPrefix(BULLET) }, '• Stichpunkt'),
      h('button', { class: 'btn small', type: 'button', id: 'note-check', title: 'Abhakpunkt (oder „[] “ tippen)', onmousedown: (e) => e.preventDefault(), onclick: () => setPrefix(OPEN) }, '☐ Abhaken'),
      pinBtn);

    const delBtn = n ? h('button', { class: 'btn small danger', type: 'button', id: 'note-delete', onclick: () => del(n) }, 'Löschen') : null;
    const archBtn = n ? h('button', { class: 'btn small', type: 'button', id: 'note-archive', onclick: () => setArchived(n, !n.archived) }, n.archived ? 'Aus dem Archiv' : 'Archivieren') : null;
    const btns = h('div', { class: 'row nbtns' },
      delBtn, archBtn,
      h('span', { class: 'grow' }, n ? h('span', { class: 'muted small' }, `Erstellt ${new Date(n.createdAt).toLocaleDateString('de-DE')}`) : null),
      h('button', { class: 'btn small', type: 'button', id: 'note-cancel', onclick: () => ((draft = null), draw()) }, 'Abbrechen'),
      h('button', { class: 'btn primary small', type: 'submit', id: 'note-save' }, 'Speichern'));

    return h('form', {
      class: 'card neditor' + (d.id ? ' editing' : ''), id: 'note-editor',
      onsubmit: (e) => (e.preventDefault(), commit()),
      onkeydown: (e) => {
        if (e.key === 'Escape' && !e.target.closest('.combo')) {
          draft = null;
          draw();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          commit();
        }
      },
    }, d.id ? h('div', { class: 'small nedit-hint' }, 'Notiz bearbeiten') : null, title, ta, tools, tagRow, btns);
  }

  /** Tags der Notiz als Chips + Eingabe mit ▾ für vorhandene Tags. */
  function tagInput(d) {
    const chipsEl = h('div', { class: 'ntags' });
    const inp = h('input', { type: 'text', id: 'note-tag', placeholder: 'Tag hinzufügen …', autocomplete: 'off', 'aria-label': 'Tag', role: 'combobox', 'aria-expanded': 'false' });
    const list = h('ul', { class: 'combo-list', role: 'listbox', hidden: true, id: 'tag-list' });
    const wrap = h('div', { class: 'combo ntag-combo' });
    const drawChips = () => chipsEl.replaceChildren(...d.tags.map((t) =>
      h('span', { class: 'ntag edit' }, '#' + t, h('button', { type: 'button', 'aria-label': `Tag ${t} entfernen`, onclick: () => {
        d.tags = d.tags.filter((x) => x !== t);
        drawChips();
        fill();
      } }, '×'))));
    const add = (t) => {
      t = t.trim().replace(/^#/, '').replace(/,/g, '');
      if (t && !d.tags.includes(t)) d.tags.push(t);
      inp.value = '';
      drawChips();
      close();
    };
    const fill = () => {
      const q = lower(inp.value.trim().replace(/^#/, ''));
      const opts = allTags(notes).map(([t]) => t).filter((t) => !d.tags.includes(t) && (!q || lower(t).includes(q)));
      list.replaceChildren(...opts.map((t) => h('li', { role: 'option', tabindex: '-1', onmousedown: (e) => e.preventDefault(), onclick: () => (add(t), inp.focus()) }, '#' + t)));
      if (q && !opts.some((t) => lower(t) === q)) list.append(h('li', { role: 'option', class: 'new', tabindex: '-1', onmousedown: (e) => e.preventDefault(), onclick: () => (add(inp.value), inp.focus()) }, `Neu: #${inp.value.trim().replace(/^#/, '')}`));
      return list.children.length;
    };
    const open = () => {
      list.hidden = !fill();
      inp.setAttribute('aria-expanded', String(!list.hidden));
    };
    const close = () => {
      list.hidden = true;
      inp.setAttribute('aria-expanded', 'false');
    };
    inp.oninput = () => (inp.value.includes(',') ? add(inp.value) : open());
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (inp.value.trim()) add(inp.value);
      } else if (e.key === 'Escape' && !list.hidden) {
        e.stopPropagation();
        close();
      } else if (e.key === 'Backspace' && !inp.value && d.tags.length) {
        d.tags.pop();
        drawChips();
      } else if (e.key === 'ArrowDown' && !list.hidden) {
        e.preventDefault();
        list.firstChild?.focus();
      }
    };
    list.onkeydown = (e) => {
      const li = e.target;
      if (e.key === 'ArrowDown') (e.preventDefault(), li.nextSibling?.focus());
      else if (e.key === 'ArrowUp') (e.preventDefault(), (li.previousSibling || inp).focus());
      else if (e.key === 'Enter') (e.preventDefault(), li.click());
      else if (e.key === 'Escape') (e.stopPropagation(), close(), inp.focus());
    };
    inp.onblur = () => setTimeout(() => !wrap.contains(document.activeElement) && close(), 100);
    const arrow = h('button', { type: 'button', class: 'combo-btn', id: 'note-tag-arrow', 'aria-label': 'Vorhandene Tags', tabindex: '-1', onclick: () => (list.hidden ? (open(), inp.focus()) : close()) }, '▾');
    wrap.append(inp, arrow, list);
    drawChips();
    return h('div', { class: 'ntagrow' }, chipsEl, wrap);
  }

  function tagEditor(tags) {
    const box = h('div', { class: 'card listedit', id: 'tag-editor' });
    box.append(h('p', { class: 'muted small' }, 'Umbenennen ändert den Tag in allen Notizen. Löschen entfernt nur den Tag, die Notizen bleiben.'));
    tags.forEach(([t, c]) => {
      const name = h('input', { type: 'text', value: t, 'aria-label': 'Name des Tags' });
      name.onchange = () => (name.value.trim() ? renameTag(t, name.value) : (name.value = t));
      const delBtn = h('button', { class: 'btn small danger', type: 'button' }, 'Löschen');
      delBtn.onclick = () => {
        if (!delBtn.dataset.sure) {
          delBtn.dataset.sure = '1';
          delBtn.textContent = `Wirklich? Aus ${c} Notiz${c > 1 ? 'en' : ''}`;
          return;
        }
        deleteTag(t);
      };
      box.append(h('div', { class: 'lrow' }, h('span', { class: 'muted' }, '#'), name, delBtn));
    });
    return box;
  }

  // Beim Verlassen der Seite geänderten Entwurf speichern
  const leave = () => dirty() && commit();
  window.addEventListener('hashchange', leave, { once: true });
  window.addEventListener('pagehide', leave, { once: true });

  // Spaltenzahl an die Breite anpassen
  const onResize = () => {
    if (!root.isConnected) return window.removeEventListener('resize', onResize);
    if (colCount() !== lastCols) draw();
  };
  window.addEventListener('resize', onResize);

  // Neu laden, wenn der Abgleich Daten gebracht hat (nicht während bearbeitet wird).
  const unsub = sync.onSyncState((st) => {
    if (!root.isConnected) return unsub();
    if (st.status === 'ok' && !demo && !draft && !root.contains(document.activeElement)) load();
  });
  load();
  return root;
}

// ---------- Beispieldaten ----------
export function demoData() {
  const now = Date.now();
  let k = 0;
  const N = (title, body, tags, over = {}) => norm('demo-' + k++, { title, body, tags, createdAt: now - (k + 3) * DAY, editedAt: now - k * 5 * 3600e3, ...over });
  return [
    N('Packliste Wochenende', '☐ Ladekabel\n☐ Wanderschuhe\n☐ Regenjacke\n☐ Snacks\n☑ Zugtickets\n☑ Zahnbürste', ['reise'], { pinned: true }),
    N('Ideen Geburtstag Lea', '• Fotobuch vom Sommer\n• Kochkurs zu zweit\n• Konzertkarten (Band nachschauen)', ['geschenke', 'familie'], { pinned: true }),
    N('WLAN Gäste', 'Name: Gaeste-Netz\nPasswort steht auf der Karte am Router.', ['haushalt']),
    N('Bücher', '☐ Der Distelfink\n☐ Klara und die Sonne\n☐ Die Mittagsfrau\n☑ Kairos\n☑ Stoner', ['lesen']),
    N('', 'Mehr Wasser trinken, Flasche auf den Schreibtisch stellen.', []),
    N('Rezept Linsensuppe', '• 250 g rote Linsen\n• 1 Zwiebel, 2 Karotten\n• 1 l Gemüsebrühe\n• Kreuzkümmel, Zitrone\n\nZwiebel und Karotten anschwitzen, Linsen und Brühe dazu, 20 Min. köcheln, pürieren. Mit Zitrone abschmecken.', ['rezepte', 'kochen']),
    N('Filme', '☐ Past Lives\n☐ Perfect Days\n☐ Anatomie eines Falls', ['filme']),
    N('Gedanken zum Jahr', 'Was hat gut getan?\n• Spaziergänge am Morgen\n• Weniger Handy am Abend\n\nWas will ich ändern?\n• Früher schlafen\n• Öfter Freunde treffen', ['journal']),
    N('Fahrrad', 'Kette ölen, Bremsen prüfen lassen. Werkstatt in der Bahnhofstraße hat samstags offen.', ['haushalt']),
    N('Urlaub Sommer', '• Portugal oder Schottland?\n• Budget ca. 1.500 €\n• Zug statt Flug prüfen', ['reise']),
    N('Alte Einkaufsliste', '☑ Milch\n☑ Brot\n☑ Äpfel', ['einkauf'], { archived: true }),
    N('Umzug 2025', '☑ Kartons\n☑ Ummelden\n☑ Nachsendeauftrag', ['haushalt'], { archived: true, editedAt: now - 300 * DAY }),
  ];
}
