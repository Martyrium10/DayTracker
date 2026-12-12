// Tagesfoto aufnehmen: erst Rückkamera, dann Frontkamera, jede einzeln ausgelöst.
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
  const st = { step: 'back', shots: { back: null, front: null }, busy: false };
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
  const urlOf = (b) => (b ? URL.createObjectURL(b) : '');

  let ready = false;
  const setReady = (v) => {
    ready = v;
    const b = controls.querySelector('#cam-shutter');
    if (b) b.disabled = !v;
  };
  async function start(facing) {
    stop();
    setReady(false);
    const my = token;
    msg.textContent = '';
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 4032 }, height: { ideal: 3024 } },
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
    const front = st.step === 'front';
    const shot = st.shots[st.step];
    label.textContent = front ? '2/2 Frontkamera' : '1/2 Rückkamera';
    video.classList.toggle('mirror', front);
    video.hidden = !!shot;
    still.hidden = !shot;
    if (shot) still.src = urlOf(shot);
    inset.hidden = !(front && st.shots.back);
    if (!inset.hidden) inset.src = urlOf(st.shots.back);
    const c = [];
    if (!shot) {
      c.push(h('button', { class: 'cam-shutter', type: 'button', id: 'cam-shutter', 'aria-label': 'Auslösen', disabled: !ready, onclick: shoot }));
      if (front) c.push(btn('Ohne Frontfoto speichern', 'cam-skip', () => save(), 'btn small'));
    } else if (!front) {
      c.push(btn('Nochmal', 'cam-retake', () => retake()), btn('Weiter zur Frontkamera', 'cam-next', () => {
        st.step = 'front';
        draw();
        start('user');
      }, 'btn primary'));
    } else {
      c.push(btn('Nochmal', 'cam-retake', () => retake()), btn('Speichern', 'cam-save', () => save(), 'btn primary'));
    }
    controls.replaceChildren(...c);
  }

  function retake() {
    st.shots[st.step] = null;
    draw();
    start(st.step === 'front' ? 'user' : 'environment');
  }

  async function shoot() {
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
    const ctx = c.getContext('2d');
    ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, sw, sh);
    stop();
    setReady(false);
    st.shots[st.step] = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
    draw();
  }

  async function save() {
    if (st.busy) return;
    st.busy = true;
    controls.querySelectorAll('button').forEach((b) => (b.disabled = true));
    msg.textContent = 'Speichere …';
    try {
      const id = await savePhoto({ day, src: 'kamera', back: st.shots.back, front: st.shots.front });
      closeCamera();
      onSaved(id);
    } catch (e) {
      msg.textContent = 'Speichern fehlgeschlagen: ' + (e?.message || e);
      st.busy = false;
      draw();
    }
  }

  draw();
  start('environment');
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
