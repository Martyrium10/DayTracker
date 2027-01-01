// „Sekunde des Tages“: Karte auf Heute, Ausschnitt wählen, Ansicht einer Sekunde und die Seite
// „Film“ in SeiEcht (#fotos/film/JJJJ) mit Jahresfilm und Übersicht aller Tage.
// Gefilmt wird in der App mit der Kamera-App des Handys (dort auch Wechsel Selfie/Rückkamera).

import { h } from './ui.js';
import { logicalToday, parseDay } from './plan.js';
import { plugin } from './native.js';
import { fileUrl } from './photos.js';
import { allSeconds, secondOf, secondBlob, saveSecond, moveSecond, deleteSecond, failed, SECOND_EVENT } from './sekunden.js';
import { openVideo, closeVideo, stripFrames, checkEncoder, buildFilm, Cancelled } from './film.js';

const pad = (n) => String(n).padStart(2, '0');
const fmtDay = (day, o = { day: 'numeric', month: 'long', year: 'numeric' }) => parseDay(day).toLocaleDateString('de-DE', o);
const fmtLen = (s) => `${Math.floor(s / 60)}:${pad(s % 60)} min`;
const days = (n) => (n === 1 ? '1 Tag' : `${n} Tage`);
const SysCam = () => plugin('Camera');

// ---------- Vollbild (Auswählen, Ansehen) ----------
let layer = null; // { el, done }
function closeLayer() {
  layer?.done();
  layer?.el.remove();
  layer = null;
  document.body.classList.remove('pv-open');
}
window.addEventListener('hashchange', closeLayer);

function openLayer(id, title, children, done = () => {}) {
  closeLayer();
  const el = h('div', { class: 'cam sek', id, role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' },
    h('div', { class: 'pv-head' }, h('div', { class: 'cam-label' }, title),
      h('button', { class: 'pv-close', type: 'button', 'aria-label': 'Schließen', id: 'sek-close', onclick: closeLayer }, '×')),
    children);
  el.onkeydown = (e) => e.key === 'Escape' && closeLayer();
  layer = { el, done };
  document.body.append(el);
  document.body.classList.add('pv-open');
  el.focus();
  return el;
}

const message = (title, text) => openLayer('sek-message', title, [h('p', { class: 'cam-msg sek-error', role: 'alert' }, text)]);

// ---------- Aufnehmen und Auswählen ----------
/** Kamera-App öffnen (nur in der Handy-App), danach die Sekunde wählen. */
export async function recordSecond(day, onSaved = () => {}) {
  if (!SysCam()) return message('Sekunde des Tages', 'Filmen geht in der Handy-App. Am PC kannst du ein fertiges Video wählen.');
  let blob;
  try {
    const res = await SysCam().recordVideo({ saveToGallery: false, isPersistent: false });
    blob = await (await fetch(res.webPath)).blob();
  } catch (e) {
    const m = String(e?.message || e);
    if (!/cancel/i.test(m)) message('Sekunde des Tages', 'Aufnahme fehlgeschlagen: ' + m);
    return;
  }
  pickSecond({ day, blob, src: 'kamera', onSaved });
}

/** Knopf, der ein Video aus der Galerie bzw. vom PC wählen lässt. */
function fileButton(label, id, day, cls = 'btn small', onSaved = () => {}) {
  const input = h('input', { type: 'file', accept: 'video/*', hidden: true, id: id + '-input' });
  input.onchange = () => {
    const blob = input.files[0];
    input.value = '';
    if (blob) pickSecond({ day, blob, src: 'galerie', onSaved });
  };
  return h('span', { class: 'sek-file' }, input, h('button', { class: cls, type: 'button', id, onclick: () => input.click() }, label));
}

const STRIP = 8;
/** Rahmen auf die beste Sekunde ziehen. entry: gespeicherte Sekunde, deren Ausschnitt verschoben wird. */
async function pickSecond({ day, blob, src, entry = null, onSaved = () => {} }) {
  const url = URL.createObjectURL(blob);
  const video = h('video', { class: 'sek-video', playsinline: true, loop: true, src: url });
  const strip = h('div', { class: 'sek-strip', id: 'sek-strip' }, Array.from({ length: STRIP }, () => h('canvas', { width: 1, height: 1 })));
  const frame = h('div', { class: 'sek-frame', id: 'sek-frame', role: 'slider', tabindex: '0', 'aria-label': 'Ausschnitt' });
  const info = h('span', { class: 'sek-info', id: 'sek-info' });
  const msg = h('p', { class: 'cam-msg', role: 'status', id: 'sek-msg' }, 'Video wird gelesen …');
  const back = h('button', { class: 'btn', type: 'button', 'aria-label': '0,1 Sekunden früher', id: 'sek-minus' }, '‹');
  const fwd = h('button', { class: 'btn', type: 'button', 'aria-label': '0,1 Sekunden später', id: 'sek-plus' }, '›');
  const save = h('button', { class: 'btn primary', type: 'button', id: 'sek-save', disabled: true }, 'Speichern');
  const again = src === 'kamera' ? h('button', { class: 'btn', type: 'button', id: 'sek-again', onclick: () => recordSecond(day, onSaved) }, 'Nochmal') : null;
  strip.append(frame);
  let v = null;
  let raf = 0;
  const el = openLayer('sek-pick', fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }), [
    h('div', { class: 'cam-stage' }, video),
    h('div', { class: 'sek-tools' }, strip, h('div', { class: 'sek-fine' }, back, info, fwd)),
    msg, h('div', { class: 'cam-controls' }, again, save)], () => {
    cancelAnimationFrame(raf);
    video.pause();
    URL.revokeObjectURL(url);
    closeVideo(v);
  });
  const open = () => layer?.el === el;

  try {
    const opened = await openVideo(blob);
    if (!open()) return closeVideo(opened);
    v = opened;
    await checkEncoder();
    if (v.duration < 0.99) throw new Error('Das Video ist kürzer als eine Sekunde. Bitte 2 bis 3 Sekunden filmen.');
  } catch (e) {
    if (open()) {
      msg.textContent = e.message;
      msg.classList.add('sek-error');
    }
    return;
  }
  if (!open()) return;
  const wide = v.width > v.height;
  const hint = wide ? 'Querformat: Links und rechts wird abgeschnitten.' : v.duration < 1.1 ? '' : 'Rahmen auf die beste Sekunde ziehen.';
  msg.textContent = hint;
  const max = Math.max(0, v.duration - 1);
  let start = Math.min(max, entry ? entry.at : max / 2);

  const show = (seek) => {
    const w = Math.max(1 / v.duration, 0.12); // bei langen Videos bleibt der Rahmen greifbar
    frame.style.width = `${Math.min(1, w) * 100}%`;
    frame.style.left = `${max ? (start / max) * (1 - Math.min(1, w)) * 100 : 0}%`;
    info.textContent = `ab ${start.toFixed(1).replace('.', ',')} s von ${v.duration.toFixed(1).replace('.', ',')} s`;
    for (const [k, x] of [['min', 0], ['max', max.toFixed(1)], ['now', start.toFixed(1)]]) frame.setAttribute('aria-value' + k, x);
    back.disabled = start <= 0;
    fwd.disabled = start >= max;
    if (seek) video.currentTime = start;
  };
  const move = (to) => {
    start = Math.min(max, Math.max(0, to));
    show(true);
  };
  back.onclick = () => move(start - 0.1);
  fwd.onclick = () => move(start + 0.1);
  frame.onkeydown = (e) => {
    const d = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key];
    if (d) move(start + d);
  };
  let drag = null;
  strip.onpointerdown = (e) => {
    const r = strip.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    const inFrame = e.clientX >= f.left && e.clientX <= f.right;
    const room = r.width - f.width;
    drag = { room, left: r.left, grab: inFrame ? e.clientX - f.left : f.width / 2 };
    strip.setPointerCapture(e.pointerId);
    strip.onpointermove(e);
  };
  strip.onpointermove = (e) => drag && drag.room > 0 && move(((e.clientX - drag.left - drag.grab) / drag.room) * max);
  strip.onpointerup = strip.onpointercancel = () => (drag = null);

  // Nur die gewählte Sekunde in Schleife zeigen; Antippen hält an
  const loop = () => {
    if (!video.paused && !drag && (video.currentTime >= start + 1 || video.currentTime < start - 0.15)) video.currentTime = start;
    raf = requestAnimationFrame(loop);
  };
  loop();
  const play = () => video.play().catch(() => {
    video.muted = true; // Ton erst nach einer Berührung erlaubt
    return video.play().catch(() => {});
  });
  video.onclick = () => {
    video.muted = false;
    if (video.paused) play();
    else video.pause();
  };
  show(true);
  play();
  save.disabled = false;
  stripFrames(v, STRIP, 112, (i, c) => {
    const k = strip.children[i];
    if (!c || !k) return;
    k.width = c.width;
    k.height = c.height;
    k.getContext('2d').drawImage(c, 0, 0);
  }).catch(() => {}); // ohne Leistenbilder geht es auch

  save.onclick = async () => {
    video.pause();
    el.querySelectorAll('.sek-tools button, .cam-controls button').forEach((b) => (b.disabled = true));
    strip.style.pointerEvents = 'none';
    msg.classList.remove('sek-error');
    msg.textContent = 'Speichere …';
    const onProgress = (p) => (msg.textContent = `Speichere … ${Math.round(p * 100)} %`);
    try {
      if (entry) await moveSecond(entry, blob, start, onProgress);
      else await saveSecond({ day, blob, start, src, onProgress });
      if (open()) closeLayer();
      onSaved();
    } catch (e) {
      msg.textContent = 'Speichern fehlgeschlagen: ' + (e?.message || e);
      msg.classList.add('sek-error');
      strip.style.pointerEvents = '';
      el.querySelectorAll('.sek-tools button, .cam-controls button').forEach((b) => (b.disabled = false));
      show(false);
    }
  };
}

/** Knöpfe zum Aufnehmen: Filmen nur in der App und nur für heute. */
function addButtons(day, { have = false, onSaved } = {}) {
  const film = SysCam() && day === logicalToday();
  return [
    film ? h('button', { class: 'btn small primary', type: 'button', id: 'sek-film', onclick: () => recordSecond(day, onSaved) }, have ? 'Neu filmen' : '🎬 Filmen') : null,
    fileButton(SysCam() ? (have && !film ? 'Ersetzen' : 'Aus Galerie') : have ? 'Anderes Video' : 'Video wählen', 'sek-gallery', day, 'btn small' + (film ? '' : ' primary'), onSaved)];
}

const stateText = (s) => (failed.has(s.day) ? `Schneiden fehlgeschlagen: ${failed.get(s.day)}` : s.raw ? 'Wird im Hintergrund geschnitten …' : s.pending ? '⇡ Wartet aufs Hochladen' : '');

// ---------- Eine Sekunde ansehen ----------
async function viewSecond(day) {
  const s = await secondOf(day);
  const video = h('video', { class: 'sek-video', playsinline: true, loop: true, autoplay: true, id: 'sek-view-video' });
  video.onclick = () => (video.paused ? video.play() : video.pause());
  const msg = h('p', { class: 'cam-msg', role: 'status' }, s ? stateText(s) : day === logicalToday() ? 'Heute noch keine Sekunde.' : 'An diesem Tag fehlt die Sekunde.');
  const move = s?.o && h('button', { class: 'btn small', type: 'button', id: 'sek-move', onclick: async () => {
    move.disabled = true;
    msg.textContent = 'Ausschnitt wird geladen …';
    try {
      await pickSecond({ day, blob: await secondBlob(day, 'o'), entry: await secondOf(day) });
    } catch (e) {
      msg.textContent = 'Ausschnitt nicht erreichbar: ' + e.message;
      move.disabled = false;
    }
  } }, 'Ausschnitt ändern');
  const del = s && h('button', { class: 'btn small', type: 'button', id: 'sek-delete', onclick: async () => {
    if (!del.dataset.sure) {
      del.dataset.sure = '1';
      del.textContent = 'Wirklich löschen?';
      return;
    }
    await deleteSecond(day);
    closeLayer();
  } }, 'Löschen');
  openLayer('sek-view', fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), [
    h('div', { class: 'cam-stage' }, s ? video : h('p', { class: 'muted' }, 'Keine Sekunde')),
    msg, h('div', { class: 'cam-controls' }, move, addButtons(day, { have: !!s }), del)]);
  if (s?.s) fileUrl(s.s, 'video/mp4').then((u) => (video.src = u)).catch((e) => (msg.textContent = 'Nicht erreichbar: ' + e.message));
}

// ---------- Karte auf Heute ----------
export function secondCard(day) {
  const card = h('div', { class: 'card c-second', id: 'second-card' });
  const isToday = day === logicalToday();
  const fill = async () => {
    const list = await allSeconds();
    const s = list.find((x) => x.day === day);
    const year = day.slice(0, 4);
    const n = list.filter((x) => x.day.startsWith(year)).length;
    const state = s && stateText(s);
    card.replaceChildren(
      h('div', { class: 'ph-head' }, h('h3', { class: 'hand' }, 'Sekunde des Tages'),
        h('div', { class: 'row tight ph-tools' }, s ? h('button', { class: 'btn small', type: 'button', id: 'sek-open', onclick: () => viewSecond(day) }, '▶ Ansehen') : addButtons(day))),
      h('p', { class: 'small' + (s ? '' : ' muted'), id: 'second-status' }, s ? `✓ Gespeichert${state ? ` (${state})` : ''}` : isToday ? 'Heute noch keine Sekunde. 2 bis 3 Sekunden filmen reichen.' : 'Keine Sekunde an diesem Tag.',
        n ? [' · ', h('a', { href: `#fotos/film/${year}` }, `Film ${year}: ${days(n)}, ${fmtLen(n)}`)] : null));
  };
  let seen = false;
  const run = () => {
    if (seen && !card.isConnected) return window.removeEventListener(SECOND_EVENT, run);
    seen = true;
    fill().catch(() => {});
  };
  window.addEventListener(SECOND_EVENT, run);
  run();
  return card;
}

// ---------- Film ----------
/** Umschalter oben in SeiEcht: Fotos | Film, auf beiden Seiten an derselben Stelle. */
export const modeSwitch = (now) => h('div', { class: 'tseg sek-mode', id: 'seiecht-mode', role: 'group', 'aria-label': 'Fotos oder Film' },
  [['fotos', 'Fotos', '#fotos'], ['film', 'Film', '#fotos/film']].map(([id, label, href]) =>
    h('a', { href, class: id === now ? 'on' : '', 'aria-current': id === now ? 'page' : null }, label)));

/** Fertigen Film ablegen: Handy → Galerie (Filme/Tagwerk), PC → Download. Gibt den Ort zurück. */
async function saveFilm(blob, name, onProgress, signal) {
  const saver = plugin('FilmSaver');
  if (!saver) {
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return 'in den Downloads';
  }
  await saver.begin({ name });
  try {
    const STEP = 3 << 19; // 1,5 MB, durch 3 teilbar
    for (let pos = 0; pos < blob.size; pos += STEP) {
      if (signal.stop) throw new Cancelled('Abgebrochen');
      const url = await new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = () => no(r.error);
        r.readAsDataURL(blob.slice(pos, pos + STEP));
      });
      await saver.write({ data: url.slice(url.indexOf(',') + 1) });
      onProgress(Math.min(1, (pos + STEP) / blob.size));
    }
    await saver.finish();
  } catch (e) {
    await saver.abort().catch(() => {});
    throw e;
  }
  return 'in der Galerie (Filme/Tagwerk)';
}

let built = null; // zuletzt gebauter Film ohne Datum: { key, url, blob }

export function filmView(arg) {
  const today = logicalToday();
  const year = /^\d{4}$/.test(arg || '') ? arg : today.slice(0, 4);
  const root = h('section', { class: 'fotos film', id: 'film' });
  const body = h('div', {}, h('p', { class: 'muted' }, 'Lade …'));
  const grid = h('div', { class: 'ph-months' });
  root.append(modeSwitch('film'), body);
  const video = h('video', { class: 'film-video', controls: true, playsinline: true, hidden: true, id: 'film-video' });
  const msg = h('p', { class: 'small', role: 'status', id: 'film-msg' });
  const bar = h('div', { class: 'ph-progress', hidden: true, id: 'film-progress' }, h('span', { style: 'width:0%' }));
  const date = h('input', { type: 'checkbox', id: 'film-date' });
  const play = h('button', { class: 'btn primary', type: 'button', id: 'film-play' }, '▶ Film abspielen');
  const save = h('button', { class: 'btn', type: 'button', id: 'film-save' }, 'Als Video speichern');
  const stop = h('button', { class: 'btn', type: 'button', id: 'film-stop', hidden: true }, 'Abbrechen');
  const count = h('span', { class: 'day-sub', id: 'film-count' });
  let list = [];
  let signal = null;

  const ready = () => list.filter((s) => s.s);
  async function film(withLabel) {
    const use = ready();
    const key = use.map((s) => s.day + s.s).join();
    if (!withLabel && built?.key === key) return built.blob;
    const items = use.map((s) => ({ sig: s.sig, label: fmtDay(s.day), read: () => secondBlob(s.day, 's').catch((e) => {
      throw new Error(`Die Sekunde vom ${fmtDay(s.day)} ist nicht erreichbar (${e.message}). Bitte abgleichen und noch einmal versuchen.`);
    }) }));
    const blob = await buildFilm(items, { withLabel, signal, onProgress: (p) => progress(p, `Film wird zusammengesetzt … ${Math.round(p * items.length)} von ${items.length}`) });
    if (!withLabel) {
      if (built) URL.revokeObjectURL(built.url);
      built = { key, blob, url: URL.createObjectURL(blob) };
    }
    return blob;
  }
  function progress(p, text) {
    bar.firstChild.style.width = `${Math.round(p * 100)}%`;
    msg.textContent = text;
  }
  /** Lange Arbeit mit Balken und „Abbrechen“; der Bildschirm bleibt dabei an. */
  async function work(fn) {
    signal = { stop: false };
    msg.className = 'small';
    [play, save, date].forEach((b) => (b.disabled = true));
    bar.hidden = stop.hidden = false;
    progress(0, 'Film wird vorbereitet …');
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      msg.textContent = (await fn()) || '';
    } catch (e) {
      msg.textContent = e instanceof Cancelled ? 'Abgebrochen.' : 'Hat nicht geklappt: ' + (e?.message || e);
      if (!(e instanceof Cancelled)) msg.className = 'small msg error';
    } finally {
      lock?.release().catch(() => {});
      bar.hidden = stop.hidden = true;
      signal = null;
      buttons();
    }
  }
  const buttons = () => [play, save, date].forEach((b) => (b.disabled = !!signal || !ready().length));
  stop.onclick = () => signal && (signal.stop = true);
  play.onclick = () => work(async () => {
    await film(false);
    video.src = built.url;
    video.hidden = false;
    video.play().catch(() => {});
  });
  save.onclick = () => work(async () => {
    const blob = await film(date.checked);
    const where = await saveFilm(blob, `Tagwerk Film ${year}${date.checked ? ' mit Datum' : ''}.mp4`, (p) => progress(p, 'Film wird gespeichert …'), signal);
    return `✓ Gespeichert ${where}, ${(blob.size / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 0 })} MB.`;
  });

  function drawMonths() {
    const byDay = new Map(list.map((s) => [s.day, s]));
    const last = year === today.slice(0, 4) ? Number(today.slice(5, 7)) : year < today ? 12 : 0;
    const months = [];
    for (let m = last; m >= 1; m--) {
      const cells = Array.from({ length: (new Date(year, m - 1, 1).getDay() + 6) % 7 }, () => h('span', { class: 'ph-cell blank' }));
      for (let d = 1; d <= new Date(year, m, 0).getDate(); d++) {
        const day = `${year}-${pad(m)}-${pad(d)}`;
        const s = byDay.get(day);
        const num = h('span', { class: 'ph-num' }, String(d));
        if (day > today) {
          cells.push(h('span', { class: 'ph-cell future' }, num));
          continue;
        }
        const img = s && h('img', { class: 'ph-main', alt: '', draggable: 'false' });
        if (s?.t) fileUrl(s.t).then((u) => (img.src = u)).catch(() => {});
        cells.push(h('button', { class: 'ph-cell sek-day' + (s ? ' has' : '') + (day === today ? ' today' : ''), type: 'button', 'data-day': day,
          'aria-label': `${fmtDay(day)}: ${s ? 'ansehen' : 'fehlt'}`, onclick: () => viewSecond(day) }, s ? h('span', { class: 'ph-pair' }, img) : null, num));
      }
      months.push(h('div', { class: 'ph-month', 'data-month': `${year}-${pad(m)}` },
        h('h3', { class: 'hand' }, new Date(year, m - 1, 1).toLocaleDateString('de-DE', { month: 'long' })),
        h('div', { class: 'ph-grid' }, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => h('span', { class: 'ph-wd' }, w)), cells)));
    }
    grid.replaceChildren(...months);
  }

  async function fill() {
    const all = await allSeconds();
    list = all.filter((s) => s.day.startsWith(year));
    const years = [...new Set([...all.map((s) => s.day.slice(0, 4)), today.slice(0, 4), year])].sort().reverse();
    const end = year === today.slice(0, 4) ? today : `${year}-12-31`;
    const span = list.length ? Math.round((parseDay(end) - parseDay(list[0].day)) / 864e5) + 1 : 0;
    const missing = Math.max(0, span - list.length);
    count.textContent = list.length ? `${days(list.length)} · ${fmtLen(list.length)}${missing ? ` · ${missing === 1 ? '1 Tag fehlt' : `${missing} Tage fehlen`}` : ''}` : 'Noch keine Sekunde. Tippe auf einen Tag, um eine hinzuzufügen.';
    if (!body.querySelector('#film-play')) {
      body.replaceChildren(
        h('div', { class: 'thead' }, h('h2', {}, `Film ${year}`, count),
          h('div', { class: 'row tight ph-years' }, years.length > 1 ? years.filter((y) => y !== year).map((y) => h('a', { class: 'btn small', href: `#fotos/film/${y}` }, y)) : null)),
        h('div', { class: 'card film-card' }, video,
          h('div', { class: 'row' }, play, save, stop),
          h('label', { class: 'check', for: 'film-date' }, date, h('span', {}, 'Datum im gespeicherten Video einblenden (dauert länger)')),
          bar, msg),
        h('p', { class: 'small muted' }, 'Tag antippen: ansehen, ersetzen oder nachholen.'), grid);
    }
    buttons();
    drawMonths();
  }
  let seen = false;
  const run = () => {
    if (seen && !root.isConnected) return window.removeEventListener(SECOND_EVENT, run);
    seen = true;
    fill().catch((e) => (msg.textContent = e.message));
  };
  // Beim Verlassen der Seite nicht im Hintergrund weiterrechnen
  window.addEventListener('hashchange', () => signal && (signal.stop = true), { once: true });
  window.addEventListener(SECOND_EVENT, run);
  run();
  return root;
}
