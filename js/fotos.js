// Foto-Kalender (Reiter „Fotos“), Großansicht, „An diesem Tag“ und der BeReal-Import
// in den Einstellungen. Adressen: #fotos, #fotos/JJJJ-MM (zum Monat), #fotos/JJJJ-MM-TT (Großansicht),
// #fotos/film/JJJJ (Jahresfilm, js/filmseite.js).

import { h, msgLine } from './ui.js';
import { allPhotos, photosByDay, photosOf, onThisDay, fileUrl, PHOTO_COLL } from './photos.js';
import { store } from './store.js';
import { readExport, runImport } from './bereal.js';
import { logicalToday, parseDay, validDay } from './plan.js';
import { openCamera, galleryForm } from './kamera.js';
import { uploadPending, deletePhoto, updatePhoto, resolvePlaces } from './photos.js';
import { placeText } from './ort.js';
import { filmView, recordSecond, filmLink } from './filmseite.js';
import * as drive from './drive.js';
import * as sync from './sync.js';

const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const pad = (n) => String(n).padStart(2, '0');
const nf = (n) => n.toLocaleString('de-DE');
const fmtDay = (day, o = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) => parseDay(day).toLocaleDateString('de-DE', o);
const clock = (iso) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const yearsText = (n) => (n === 1 ? 'vor 1 Jahr' : `vor ${n} Jahren`);
const isVideo = (m) => (m?.mime || '').startsWith('video/');

// ---------- Vorschau-Paar (Rückfoto groß, Frontfoto klein in der Ecke) ----------
let io = null;
function lazy(img, id) {
  img.dataset.fid = id;
  if (!('IntersectionObserver' in window)) return load(img);
  io ||= new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) {
      io.unobserve(e.target);
      load(e.target);
    }
  }, { rootMargin: '400px' });
  io.observe(img);
}
function load(img) {
  fileUrl(img.dataset.fid).then((u) => {
    if (u) img.src = u;
  }).catch(() => img.classList.add('err'));
}

function thumbImg(m, cls) {
  const img = h('img', { class: cls, alt: '', draggable: 'false' });
  if (m?.flip) img.classList.add('mirror');
  if (m?.t || m?.raw) lazy(img, m.t || m.o); // raw: Vorschau entsteht noch, solange das Original zeigen
  else img.classList.add(isVideo(m) ? 'video' : 'err');
  return img;
}

export function thumbPair(p, { count = 0 } = {}) {
  const main = p.back || p.front;
  const inset = p.back && p.front ? p.front : null;
  return h('span', { class: 'ph-pair' },
    thumbImg(main, 'ph-main'),
    inset ? thumbImg(inset, 'ph-inset') : null,
    count > 1 ? h('span', { class: 'ph-count' }, String(count)) : null);
}

// ---------- Reiter Fotos ----------
export function fotosView(args = []) {
  if (args[0] === 'film') return filmView(args[1]);
  const root = h('section', { class: 'fotos', id: 'fotos' });
  const body = h('div', {}, h('p', { class: 'muted' }, 'Lade …'));
  root.append(body);
  const arg = args[0] || '';
  if (arg === 'neu') setTimeout(() => openCamera({ onSaved: () => (location.hash = '#heute') }));
  if (arg === 'filmen') setTimeout(() => recordSecond(logicalToday(), () => (location.hash = '#heute')));

  (async () => {
    const [byDay, list] = await Promise.all([photosByDay(), allPhotos()]);
    const days = Object.keys(byDay).sort();
    if (!days.length) {
      body.replaceChildren(
        h('div', { class: 'thead' }, h('h2', {}, 'SeiEcht'), filmLink()),
        h('div', { class: 'card placeholder', id: 'fotos-empty' },
          h('p', {}, 'Noch keine Fotos.'),
          h('p', { class: 'small' }, 'Alte BeReals holst du unter ', h('a', { href: '#einstellungen/sync' }, 'Einstellungen → Sync → BeReal importieren'), ' (am PC).')));
      return;
    }
    const today = logicalToday();
    const first = days[0].slice(0, 7);
    const lastMonth = [today.slice(0, 7), days[days.length - 1].slice(0, 7)].sort().pop();
    const months = [];
    for (let [y, m] = lastMonth.split('-').map(Number); `${y}-${pad(m)}` >= first; m === 1 ? ((m = 12), y--) : m--) months.push(`${y}-${pad(m)}`);
    const years = [...new Set(months.map((m) => m.slice(0, 4)))];

    const memory = h('div', { class: 'ph-memory', id: 'fotos-memory' });
    fillMemory(memory, today);
    const refill = () => (memory.isConnected ? fillMemory(memory, logicalToday()) : window.removeEventListener('dt-photos', refill));
    window.addEventListener('dt-photos', refill);

    body.replaceChildren(
      h('div', { class: 'thead' },
        h('h2', {}, 'SeiEcht', h('span', { class: 'day-sub', id: 'fotos-count' }, `${nf(list.length)} Aufnahmen an ${nf(days.length)} Tagen`)),
        h('div', { class: 'row tight ph-years' }, filmLink(), years.map((y) =>
          h('button', { class: 'btn small', type: 'button', onclick: () => root.querySelector(`[data-year="${y}"]`)?.scrollIntoView({ behavior: 'smooth' }) }, y)))),
      memory,
      h('div', { class: 'ph-months' }, months.map((ym, i) => monthBlock(ym, byDay, days, today, i === 0 || months[i - 1].slice(0, 4) !== ym.slice(0, 4)))));

    if (/^\d{4}-\d{2}$/.test(arg)) root.querySelector(`[data-month="${arg}"]`)?.scrollIntoView();
    if (validDay(arg) && byDay[arg]) {
      root.querySelector(`[data-month="${arg.slice(0, 7)}"]`)?.scrollIntoView();
      openViewer(arg);
    }
  })();
  return root;
}

function monthBlock(ym, byDay, days, today, firstOfYear) {
  const [y, m] = ym.split('-').map(Number);
  const firstWd = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const len = new Date(y, m, 0).getDate();
  const cells = [];
  for (let i = 0; i < firstWd; i++) cells.push(h('span', { class: 'ph-cell blank' }));
  for (let d = 1; d <= len; d++) {
    const day = `${ym}-${pad(d)}`;
    const ps = byDay[day];
    const num = h('span', { class: 'ph-num' }, String(d));
    if (!ps) cells.push(h('span', { class: 'ph-cell' + (day === today ? ' today' : '') + (day > today ? ' future' : '') }, num));
    else cells.push(h('button', { class: 'ph-cell has' + (day === today ? ' today' : ''), type: 'button', 'data-day': day, 'aria-label': fmtDay(day), onclick: () => openViewer(day, { days }) },
      thumbPair(ps[0], { count: ps.length }), num));
  }
  const n = cells.filter((c) => c.classList.contains('has')).length;
  return h('div', { class: 'ph-month', 'data-month': ym, 'data-year': firstOfYear ? String(y) : null },
    h('h3', { class: 'hand' }, parseDay(`${ym}-01`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }), h('span', { class: 'muted small' }, n ? `  ${n} Tage` : '')),
    h('div', { class: 'ph-grid' }, WD.map((w) => h('span', { class: 'ph-wd' }, w)), cells));
}

async function fillMemory(el, day) {
  const [list, own] = await Promise.all([onThisDay(day), photosOf(day)]);
  // Ganz vorne das heutige Foto (das neueste, falls mehrere); fehlt es, ein Knopf zum Aufnehmen.
  const todayTile = own.length
    ? h('button', { class: 'ph-mem ph-today', type: 'button', id: 'fotos-today', 'data-day': day, onclick: () => openViewer(day, { index: own.length - 1 }) },
      thumbPair(own[own.length - 1], { count: own.length }),
      h('span', { class: 'ph-cap' }, 'Heute ' + clock(own[own.length - 1].takenAt)))
    : h('button', { class: 'ph-mem ph-today ph-shoot', type: 'button', id: 'fotos-today', onclick: () => openCamera({ day }) },
      h('span', { class: 'ph-pair ph-empty' }, h('span', {}, '📷'), h('span', { class: 'small' }, 'Aufnehmen')),
      h('span', { class: 'ph-cap' }, 'Heute'));
  el.replaceChildren(
    h('h3', { class: 'hand' }, list.length ? 'Heute und an diesem Tag' : 'Heute'),
    h('div', { class: 'ph-strip' }, todayTile, list.map(({ years, day: d, photos, exact }) =>
      h('button', { class: 'ph-mem' + (exact ? '' : ' near'), type: 'button', 'data-day': d, onclick: () => openViewer(d) },
        thumbPair(photos[0], { count: photos.length }),
        h('span', { class: 'ph-cap' }, yearsText(years) + (exact ? '' : ` · ${fmtDay(d, { day: 'numeric', month: 'numeric' })}`))))));
}

// ---------- Heute und Tracker ----------
/** Karte für Heute: nur Tagesfoto aufnehmen / nachholen. Angesehen wird im Reiter SeiEcht. */
export function photoCard(day) {
  const card = h('div', { class: 'card c-photo', id: 'photo-card' });
  const isToday = day === logicalToday();
  let form = null;
  const fill = () => photosOf(day).then((own) => {
    if (!card.isConnected && card.dataset.done) return window.removeEventListener('dt-photos', fill);
    card.dataset.done = '1';
    const tools = h('div', { class: 'row tight ph-tools' },
      isToday ? h('button', { class: 'btn small primary', type: 'button', id: 'photo-shoot', onclick: () => openCamera({ day }) }, own.length ? '📷 Noch eins' : '📷 Aufnehmen') : null,
      h('button', { class: 'btn small', type: 'button', id: 'photo-gallery', onclick: () => {
        if (form?.isConnected) return form.remove();
        form = galleryForm(day);
        card.append(form);
      } }, isToday ? 'Aus Galerie' : 'Nachholen'));
    const saving = own.some((p) => p.back?.raw || p.front?.raw);
    const waiting = own.filter((p) => p.pending).length;
    const status = own.length
      ? h('p', { class: 'small', id: 'photo-status' }, `✓ ${own.length === 1 ? '1 Foto' : own.length + ' Fotos'} ${isToday ? 'heute' : 'an diesem Tag'}`,
        saving ? ' (wird im Hintergrund gespeichert …)' : waiting ? ` (${waiting} ⇡ wartet aufs Hochladen)` : '', ' · ', h('a', { href: `#fotos/${day.slice(0, 7)}` }, 'in SeiEcht ansehen'))
      : h('p', { class: 'small muted', id: 'photo-status' }, isToday ? 'Heute noch kein Foto.' : 'Kein Foto an diesem Tag.');
    card.replaceChildren(...[h('div', { class: 'ph-head' }, h('h3', { class: 'hand' }, 'Tagesfoto'), tools), status, form?.isConnected ? form : null].filter(Boolean));
  }).catch(() => {});
  window.addEventListener('dt-photos', fill);
  fill();
  return card;
}

/** Block für die Tracker-Tagesseite. Ohne Fotos unsichtbar. */
export function trackerPhotos(day) {
  const el = h('div', { class: 'pblock tphotos', id: 'day-photos', hidden: true });
  photosOf(day).then((ps) => {
    if (!ps.length) return;
    el.hidden = false;
    el.replaceChildren(h('h3', { class: 'hand' }, 'Fotos'),
      h('div', { class: 'ph-strip' }, ps.map((p, i) => h('button', { class: 'ph-mem', type: 'button', onclick: () => openViewer(day, { index: i }) },
        thumbPair(p), h('span', { class: 'ph-cap' }, clock(p.takenAt))))));
  }).catch(() => {});
  return el;
}

// ---------- Großansicht ----------
let viewerEl = null;

export async function openViewer(day, { index = 0, days = null } = {}) {
  days ||= Object.keys(await photosByDay()).sort();
  closeViewer();
  const st = { day, index, swap: false, bts: false };
  const stage = h('div', { class: 'pv-stage' });
  const info = h('div', { class: 'pv-info' });
  const prev = h('button', { class: 'pv-nav prev', type: 'button', 'aria-label': 'Vorheriger Tag', id: 'pv-prev' }, '‹');
  const next = h('button', { class: 'pv-nav next', type: 'button', 'aria-label': 'Nächster Tag', id: 'pv-next' }, '›');
  const title = h('div', { class: 'pv-title' });
  const el = h('div', { class: 'pviewer', id: 'pviewer', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'pv-head' }, title, h('button', { class: 'pv-close', type: 'button', 'aria-label': 'Schließen', id: 'pv-close', onclick: closeViewer }, '×')),
    h('div', { class: 'pv-body' }, prev, stage, next),
    info);
  const step = (dir) => {
    const i = days.indexOf(st.day) + dir;
    if (i < 0 || i >= days.length) return;
    Object.assign(st, { day: days[i], index: 0, swap: false, bts: false });
    draw();
  };
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  el.onkeydown = (e) => {
    if (e.key === 'Escape') closeViewer();
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  };
  let x0 = null;
  stage.addEventListener('pointerdown', (e) => (x0 = e.clientX));
  stage.addEventListener('pointerup', (e) => {
    if (x0 == null) return;
    const dx = e.clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  });

  async function draw() {
    const ps = await photosOf(st.day);
    const p = ps[st.index] || ps[0];
    if (!p) return closeViewer();
    const pos = days.indexOf(st.day);
    prev.disabled = pos <= 0;
    next.disabled = pos < 0 || pos >= days.length - 1;
    title.replaceChildren(h('strong', {}, fmtDay(st.day)),
      ps.length > 1 ? h('span', { class: 'pv-dots' }, ps.map((_, i) => h('button', { class: 'pv-dot' + (i === st.index ? ' on' : ''), type: 'button', 'aria-label': `Aufnahme ${i + 1}`, onclick: () => {
        Object.assign(st, { index: i, swap: false, bts: false });
        draw();
      } }))) : '');

    const big = st.swap && p.front && p.back ? p.front : p.back || p.front;
    const small = p.back && p.front ? (st.swap ? p.back : p.front) : null;
    const mainEl = st.bts && p.bts ? mediaEl(p.bts, 'pv-main', true) : mediaEl(big, 'pv-main');
    const insetEl = small && !st.bts ? mediaEl(small, 'pv-inset') : null;
    if (insetEl) insetEl.onclick = (e) => {
      e.stopPropagation();
      st.swap = !st.swap;
      draw();
    };
    stage.replaceChildren(...[mainEl, insetEl].filter(Boolean));

    const lines = [];
    let t = `Aufgenommen ${clock(p.takenAt)}`;
    if (p.moment) t += ` · BeReal um ${clock(p.moment)}`;
    if (p.late) t += ' (spät)';
    lines.push(h('p', { class: 'small muted' }, t));
    lines.push(captionEl(p, draw));
    if (p.place || p.placeQ) {
      const x = h('button', { class: 'pv-x', type: 'button', id: 'pv-place-del', title: 'Ort entfernen', 'aria-label': 'Ort entfernen' }, '×');
      x.onclick = async () => {
        if (!x.dataset.sure) {
          x.dataset.sure = '1';
          x.textContent = 'Ort entfernen?';
          return;
        }
        await updatePhoto(p, { place: null, placeQ: null });
        draw();
      };
      lines.push(h('p', { class: 'small pv-place', id: 'pv-place' }, '⌖ ', p.place ? placeText(p.place) : h('span', { class: 'muted' }, 'Ort wird ermittelt, sobald Internet da ist'), ' ', x));
    }
    if (p.music) lines.push(h('p', { class: 'small' }, `♪ ${p.music.track}${p.music.artist ? ' – ' + p.music.artist : ''}`));
    const links = [];
    if (p.loc) links.push(h('a', { class: 'btn small', target: '_blank', rel: 'noopener noreferrer', id: 'pv-map',
      href: `https://www.openstreetmap.org/?mlat=${p.loc.lat.toFixed(5)}&mlon=${p.loc.lon.toFixed(5)}#map=15/${p.loc.lat.toFixed(5)}/${p.loc.lon.toFixed(5)}` }, '⌖ Karte'));
    if (p.bts) links.push(h('button', { class: 'btn small' + (st.bts ? ' on' : ''), type: 'button', id: 'pv-bts', onclick: () => {
      st.bts = !st.bts;
      draw();
    } }, st.bts ? 'Foto zeigen' : '▶ Hinter den Kulissen'));
    links.push(h('a', { class: 'btn small', href: `#tracker/tag/${st.day}`, onclick: closeViewer }, 'Tag im Tracker'));
    const del = h('button', { class: 'btn small danger', type: 'button', id: 'pv-delete' }, 'Löschen');
    del.onclick = async () => {
      if (!del.dataset.sure) {
        del.dataset.sure = '1';
        del.textContent = 'Wirklich löschen?';
        return;
      }
      await deletePhoto(p);
      const rest = await photosOf(st.day);
      if (!rest.length) {
        days = days.filter((d) => d !== st.day);
        const i = days.findIndex((d) => d > st.day);
        if (!days.length) return closeViewer();
        st.day = days[i >= 0 ? i : days.length - 1];
      }
      Object.assign(st, { index: 0, swap: false, bts: false });
      draw();
    };
    links.push(del);
    if (p.pending) lines.push(h('p', { class: 'small muted', id: 'pv-pending' }, '⇡ Noch nicht hochgeladen (passiert automatisch, sobald Google erreichbar ist).'));
    lines.push(h('div', { class: 'row tight' }, links));
    info.replaceChildren(...lines);
  }

  viewerEl = el;
  document.body.append(el);
  document.body.classList.add('pv-open');
  el.tabIndex = -1;
  el.focus();
  draw();
}

/** Beschreibung anzeigen; „✎“ öffnet ein Textfeld zum Ändern. */
function captionEl(p, redraw) {
  const wrap = h('div', { class: 'pv-cap', id: 'pv-cap' });
  const show = () => {
    const edit = h('button', { class: 'pv-x', type: 'button', id: 'pv-cap-edit', 'aria-label': 'Beschreibung bearbeiten', title: 'Beschreibung bearbeiten' }, p.caption ? '✎' : '✎ Beschreibung');
    edit.onclick = editMode;
    wrap.replaceChildren(p.caption ? h('p', { class: 'pv-caption' }, p.caption, ' ', edit) : h('p', {}, edit));
  };
  const editMode = () => {
    const ta = h('textarea', { class: 'pv-cap-input', id: 'pv-cap-input', rows: 3, maxlength: 2000, placeholder: 'Beschreibung' });
    ta.value = p.caption || '';
    const save = h('button', { class: 'btn small primary', type: 'button', id: 'pv-cap-save' }, 'Speichern');
    save.onclick = async () => {
      save.disabled = true;
      await updatePhoto(p, { caption: ta.value.trim() || null });
      redraw();
    };
    ta.onkeydown = (e) => e.stopPropagation(); // Pfeiltasten nicht zum Blättern
    wrap.replaceChildren(ta, h('div', { class: 'row tight' }, save, h('button', { class: 'btn small', type: 'button', onclick: show }, 'Abbrechen')));
    ta.focus();
  };
  show();
  return wrap;
}

function mediaEl(m, cls, autoplay = false) {
  if (isVideo(m)) {
    const v = h('video', { class: cls, controls: true, playsinline: true, loop: true, preload: 'metadata' });
    if (autoplay) v.autoplay = true;
    fileUrl(m.o, m.mime).then((u) => u && (v.src = u)).catch(() => v.classList.add('err'));
    return v;
  }
  const img = h('img', { class: cls, alt: '', draggable: 'false' });
  if (m.flip) img.classList.add('mirror');
  // Erst die Vorschau (schon da), dann das Original
  if (m.t) fileUrl(m.t).then((u) => u && !img.dataset.full && (img.src = u)).catch(() => {});
  fileUrl(m.o, m.mime).then((u) => {
    if (u) {
      img.dataset.full = '1';
      img.src = u;
    }
  }).catch(() => img.classList.add('err'));
  return img;
}

export function closeViewer() {
  viewerEl?.remove();
  viewerEl = null;
  document.body.classList.remove('pv-open');
}
window.addEventListener('hashchange', closeViewer);

// ---------- Einstellungen: BeReal-Import ----------
const imp = { state: 'idle', progress: null, data: null, signal: null, error: '', startedAt: 0, startDone: 0 };
const impListeners = new Set();
const impUpdate = (patch) => {
  Object.assign(imp, patch);
  impListeners.forEach((fn) => fn());
};
window.addEventListener('beforeunload', (e) => {
  if (imp.state === 'running') e.preventDefault();
});

async function startImport() {
  if (!drive.hasToken() && !(await drive.trySilent())) await drive.signIn();
  imp.signal = { stop: false };
  impUpdate({ state: 'running', error: '', startedAt: Date.now(), startDone: null });
  try {
    const st = await runImport(imp.data, {
      signal: imp.signal,
      onProgress: (p) => {
        if (imp.startDone == null) imp.startDone = p.done;
        impUpdate({ progress: p });
      },
    });
    impUpdate({ state: imp.signal.stop && st.done < st.total ? 'stopped' : 'done' });
    sync.syncNow({ quiet: true, why: 'Foto-Import' });
  } catch (e) {
    impUpdate({ state: e instanceof drive.AuthError ? 'auth' : 'error', error: e.message });
    sync.syncNow({ quiet: true, why: 'Foto-Import' });
  }
}

export function importCard() {
  const card = h('div', { class: 'card', id: 'bereal-card' });
  const msg = msgLine();
  const input = h('input', { type: 'file', webkitdirectory: true, multiple: true, hidden: true, id: 'bereal-input' });
  input.onchange = async () => {
    if (!input.files.length) return;
    msg.show('Lese den Ordner …');
    try {
      const data = await readExport(input.files);
      input.value = '';
      msg.show('');
      impUpdate({ data, state: 'ready', progress: null });
      await startImport();
    } catch (e) {
      msg.show(e.message, 'error');
    }
  };
  const pick = (label) => h('button', { class: 'btn primary', type: 'button', id: 'bereal-pick', onclick: () => input.click() }, label);

  let mounted = false;
  let last = 0;
  let timer = null;
  // Während des Imports höchstens zweimal pro Sekunde neu zeichnen
  const throttled = () => {
    if (imp.state !== 'running') return render();
    clearTimeout(timer);
    timer = setTimeout(render, Math.max(0, 500 - (Date.now() - last)));
  };
  const render = async () => {
    if (mounted && !card.isConnected) return impListeners.delete(throttled);
    mounted = true;
    last = Date.now();
    const connected = await sync.isConnected();
    const have = (await store.ids(PHOTO_COLL)).length;
    const out = [h('h3', {}, 'BeReal importieren'), input];
    const p = imp.progress;
    if (!connected) {
      out.push(h('p', { class: 'small muted' }, 'Die Fotos werden verschlüsselt in Google Drive abgelegt. Dafür zuerst oben „Mit Google verbinden“.'));
    } else if (imp.state === 'idle') {
      out.push(
        h('p', { class: 'small muted' }, 'Entpackten BeReal-Export wählen (Ordner mit memories.json und Photos). Fotos werden verschlüsselt nach Google Drive geladen; schon importierte werden übersprungen. Der Browser fragt evtl., ob er die Dateien „hochladen“ darf: Sie bleiben auf dem PC und gehen nur verschlüsselt nach Drive.'),
        have ? h('p', { class: 'small' }, `Schon da: ${nf(have)} Aufnahmen.`) : null,
        h('div', { class: 'row' }, pick('BeReal-Ordner wählen')));
    } else {
      const pct = p ? Math.round((p.done / Math.max(1, p.total)) * 100) : 0;
      let eta = '';
      if (imp.state === 'running' && p && imp.startDone != null && p.done > imp.startDone + 2) {
        const rate = (p.done - imp.startDone) / (Date.now() - imp.startedAt);
        const min = Math.ceil((p.total - p.done) / rate / 60000);
        eta = ` · noch ca. ${min} Min.`;
      }
      out.push(h('div', { class: 'ph-progress', id: 'bereal-progress' }, h('span', { style: `width:${pct}%` })),
        h('p', { class: 'small', id: 'bereal-status' }, p ? `${nf(p.done)} von ${nf(p.total)} Aufnahmen${eta}` : 'Starte …'));
      if (p && (p.missing || p.failed)) out.push(h('p', { class: 'small muted' }, [p.missing ? `${p.missing} ohne Fotodatei übersprungen. ` : '', p.failed ? `${p.failed} fehlgeschlagen (beim nächsten Durchlauf neu versucht).` : ''].join('')));
      if (imp.state === 'running') {
        out.push(h('p', { class: 'small muted' }, 'Tab offen lassen und den PC nicht schlafen lassen. Anhalten ist jederzeit möglich, es geht später da weiter.'),
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'bereal-stop', onclick: () => {
            imp.signal.stop = true;
            msg.show('Hält nach den laufenden Fotos an …');
          } }, 'Anhalten')));
      } else if (imp.state === 'auth') {
        out.push(h('p', { class: 'small msg error' }, 'Google-Anmeldung abgelaufen (gilt am PC eine Stunde).'),
          h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', id: 'bereal-resume', onclick: async (e) => {
            e.target.disabled = true;
            try {
              await drive.signIn();
              await startImport();
            } catch (err) {
              msg.show(err.message, 'error');
              e.target.disabled = false;
            }
          } }, 'Anmelden und weiter')));
      } else if (imp.state === 'stopped') {
        out.push(h('p', { class: 'small' }, 'Angehalten.'), h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', id: 'bereal-resume', onclick: () => startImport().catch((e) => msg.show(e.message, 'error')) }, 'Weiter')));
      } else if (imp.state === 'done') {
        out.push(h('p', { class: 'small msg ok', id: 'bereal-done' }, `Fertig. ${nf(have)} Aufnahmen im `, h('a', { href: '#fotos' }, 'SeiEcht'), '.'),
          h('div', { class: 'row' }, pick('Anderen Ordner wählen')));
      } else if (imp.state === 'error') {
        out.push(h('p', { class: 'small msg error' }, imp.error), h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', id: 'bereal-resume', onclick: () => startImport().catch((e) => msg.show(e.message, 'error')) }, 'Erneut versuchen')));
      }
    }
    out.push(msg);
    card.replaceChildren(...out);
  };
  impListeners.add(throttled);
  render();
  return card;
}

// Wartende Fotos hochladen, sobald der Abgleich wieder klappt
sync.onSyncState((st) => {
  if (st.status === 'ok') {
    uploadPending();
    resolvePlaces();
  }
});
