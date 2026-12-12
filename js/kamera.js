// Tagesfoto aufnehmen: erst Rückkamera, dann Frontkamera (oder per „Selfie zuerst“ umgekehrt), jede einzeln ausgelöst.
// Läuft über die Kamera des Browsers bzw. der App-WebView (getUserMedia), damit die Seite
// selbst bestimmt, welche Kamera an ist. Gespeichert wird JPEG im Format 3:4 (hoch).

import { h } from './ui.js';
import { savePhoto } from './photos.js';
import { logicalToday } from './plan.js';

let camEl = null;
let stream = null;
let token = 0; // bricht einen noch laufenden Kamerastart ab

const stop = () => {
  token++;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
};

export function closeCamera() {
  stop();
  camEl?.remove();
  camEl = null;
  document.body.classList.remove('pv-open');
}
window.addEventListener('hashchange', () => camEl && closeCamera());

/** Öffnet die Kamera. onSaved(id) nach dem Speichern. */
export function openCamera({ day = logicalToday(), onSaved = () => {} } = {}) {
  closeCamera();
  // order: Reihenfolge der Seiten; „Selfie zuerst“ dreht sie um, solange noch nichts aufgenommen ist.
  const st = { order: ['back', 'front'], i: 0, shots: { back: null, front: null }, busy: false };
  const FACING = { back: 'environment', front: 'user' };
  const NAME = { back: 'Rückkamera', front: 'Frontkamera' };
  const side = () => st.order[st.i];
  const video = h('video', { class: 'cam-video', autoplay: true, playsinline: true, muted: true });
  video.muted = true;
  const still = h('img', { class: 'cam-still', alt: '', hidden: true });
  const inset = h('img', { class: 'cam-inset', alt: '', hidden: true });
  const label = h('div', { class: 'cam-label' });
  const msg = h('p', { class: 'cam-msg', role: 'status' });
  const controls = h('div', { class: 'cam-controls' });
  const el = h('div', { class: 'cam', id: 'camera', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'pv-head' }, label, h('button', { class: 'pv-close', type: 'button', 'aria-label': 'Schließen', id: 'cam-close', onclick: closeCamera }, '×')),
    h('div', { class: 'cam-stage' }, video, still, inset),
    msg, controls);
  camEl = el;
  document.body.append(el);
  document.body.classList.add('pv-open');

  const btn = (text, id, fn, cls = 'btn') => h('button', { class: cls, type: 'button', id, onclick: fn }, text);
  const urls = new Map(); // Aufnahme → Vorschau-URL (einmal erzeugen, nicht bei jedem Zeichnen)
  const urlOf = (shot) => {
    if (!shot) return '';
    if (!urls.has(shot)) urls.set(shot, shot.url);
    return urls.get(shot);
  };

  let ready = false;
  let live = ''; // Seite, deren Kamera gerade läuft (oder startet)
  const setReady = (v) => {
    ready = v;
    const b = controls.querySelector('#cam-shutter');
    if (b) b.disabled = !v;
  };
  async function start(which) {
    stop();
    setReady(false);
    live = which;
    const my = token;
    msg.textContent = '';
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // 2560×1920 reicht für 1440×1920 im Format 3:4 (BeReal: 1500×2000) und ist deutlich schneller als 12 MP
        video: { facingMode: { ideal: FACING[which] }, width: { ideal: 2560 }, height: { ideal: 1920 } },
      });
      if (my !== token || !camEl) return s.getTracks().forEach((t) => t.stop()); // inzwischen geschlossen/gewechselt
      stream = s;
      video.srcObject = s;
      await video.play().catch(() => {});
      if (my !== token) return;
      if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadeddata', r, { once: true }));
      if (my === token) setReady(true);
    } catch (e) {
      msg.textContent = e?.name === 'NotAllowedError'
        ? 'Kein Zugriff auf die Kamera. In Android: Einstellungen → Apps → DayTracker → Berechtigungen → Kamera.'
        : 'Kamera nicht verfügbar: ' + (e?.message || e);
    }
  }

  function draw() {
    const cur = side();
    const shot = st.shots[cur];
    const last = st.i === st.order.length - 1;
    const other = st.order[1 - st.i];
    label.textContent = `${st.i + 1}/2 ${NAME[cur]}`;
    video.classList.toggle('mirror', cur === 'front');
    video.hidden = !!shot;
    still.hidden = !shot;
    if (shot) still.src = urlOf(shot);
    inset.hidden = !(st.i === 1 && st.shots[other]);
    if (!inset.hidden) inset.src = urlOf(st.shots[other]);
    const c = [];
    if (!shot) {
      // links: Reihenfolge tauschen (nur vor dem ersten Foto), Mitte: Auslöser, rechts: ohne zweites Foto speichern
      c.push(st.i === 0
        ? btn(cur === 'back' ? '⇄ Selfie zuerst' : '⇄ Rückkamera zuerst', 'cam-swap', () => {
          st.order.reverse();
          draw();
          start(side());
        }, 'btn small')
        : h('span'));
      c.push(h('button', { class: 'cam-shutter', type: 'button', id: 'cam-shutter', 'aria-label': 'Auslösen', disabled: !ready, onclick: shoot }));
      c.push(last ? btn(`Ohne ${cur === 'front' ? 'Frontfoto' : 'Rückfoto'} speichern`, 'cam-skip', () => save(), 'btn small') : h('span'));
    } else if (!last) {
      c.push(btn('Nochmal', 'cam-retake', () => retake()), btn(`Weiter zur ${NAME[other]}`, 'cam-next', () => {
        st.i = 1;
        draw();
        if (live !== other) start(other);
      }, 'btn primary'));
    } else {
      c.push(btn('Nochmal', 'cam-retake', () => retake()), btn('Speichern', 'cam-save', () => save(), 'btn primary'));
    }
    controls.classList.toggle('shoot', !shot);
    controls.replaceChildren(...c);
  }

  function retake() {
    st.shots[side()] = null;
    draw();
    start(side());
  }

  function shoot() {
    if (!ready || !video.videoWidth) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    // Mittig auf 3:4 (hoch) zuschneiden
    let sw = vw;
    let sh = vh;
    if (vw / vh > 3 / 4) sw = Math.round((vh * 3) / 4);
    else sh = Math.round((vw * 4) / 3);
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const cur = side();
    const ctx = c.getContext('2d');
    // Selfie so speichern, wie die Vorschau es zeigt (gespiegelt), sonst springt das Bild nach dem Auslösen um.
    if (cur === 'front') ctx.setTransform(-1, 0, 0, 1, sw, 0);
    ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, sw, sh);
    // Sofort anzeigen (Canvas als Bild), JPEG im Hintergrund erzeugen: Auslösen fühlt sich ohne Wartezeit an.
    const pv = document.createElement('canvas'); // kleine Vorschau, schnell zu kodieren
    pv.width = 720;
    pv.height = 960;
    pv.getContext('2d').drawImage(c, 0, 0, pv.width, pv.height);
    const shot = { url: pv.toDataURL('image/jpeg', 0.8), blob: new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)) };
    st.shots[cur] = shot;
    setReady(false);
    draw();
    // Nach dem ersten Foto gleich die andere Kamera vorwärmen, damit „Weiter“ ohne Wartezeit geht.
    if (st.i === 0) start(st.order[1]);
    else stop();
  }

  async function save() {
    if (st.busy) return;
    st.busy = true;
    controls.querySelectorAll('button').forEach((b) => (b.disabled = true));
    msg.textContent = 'Speichere …';
    try {
      const [back, front] = await Promise.all([st.shots.back?.blob || null, st.shots.front?.blob || null]);
      const id = await savePhoto({ day, src: 'kamera', back, front });
      closeCamera();
      onSaved(id);
    } catch (e) {
      msg.textContent = 'Speichern fehlgeschlagen: ' + (e?.message || e);
      st.busy = false;
      draw();
    }
  }

  draw();
  start(side());
}

/** Nachholen aus der Galerie / vom PC: Rückfoto (Pflicht), Frontfoto (optional), Tag. */
export function galleryForm(day, onSaved = () => {}) {
  const back = h('input', { type: 'file', accept: 'image/*', id: 'gal-back' });
  const front = h('input', { type: 'file', accept: 'image/*', id: 'gal-front' });
  const date = h('input', { type: 'date', id: 'gal-day', value: day, max: logicalToday() });
  const msg = h('p', { class: 'small msg', role: 'status' });
  const go = h('button', { class: 'btn primary', type: 'submit', id: 'gal-save' }, 'Speichern');
  const form = h('form', { class: 'gal-form', id: 'gal-form', onsubmit: async (e) => {
    e.preventDefault();
    const b = back.files[0];
    if (!b) return (msg.textContent = 'Bitte mindestens ein Foto wählen.');
    go.disabled = true;
    msg.textContent = 'Speichere …';
    try {
      const d = date.value || day;
      // Aufnahmezeit: Dateidatum, wenn es zum Tag passt, sonst 12 Uhr an dem Tag
      const lm = new Date(b.lastModified || Date.now());
      const sameDay = `${lm.getFullYear()}-${String(lm.getMonth() + 1).padStart(2, '0')}-${String(lm.getDate()).padStart(2, '0')}` === d;
      const takenAt = (sameDay ? lm : new Date(`${d}T12:00:00`)).toISOString();
      const id = await savePhoto({ day: d, takenAt, src: 'galerie', back: b, front: front.files[0] || null });
      form.remove();
      onSaved(id);
    } catch (err) {
      msg.textContent = 'Speichern fehlgeschlagen: ' + (err?.message || err);
      go.disabled = false;
    }
  } },
    h('label', { for: 'gal-day' }, 'Tag'), date,
    h('label', { for: 'gal-back' }, 'Rückfoto'), back,
    h('label', { for: 'gal-front' }, 'Frontfoto (optional)'), front,
    h('div', { class: 'row' }, go, h('button', { class: 'btn', type: 'button', onclick: () => form.remove() }, 'Abbrechen')),
    msg);
  return form;
}
