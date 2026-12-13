// Tagesfoto aufnehmen: erst Rückkamera, dann Frontkamera (oder per „Selfie zuerst“ umgekehrt), jede einzeln ausgelöst.
// In der App: native Kamera (Baustein @capgo/camera-preview, CameraX) mit echtem Foto in voller Auflösung,
// Zoomstufen inkl. Weitwinkel (0,5×). Die Vorschau liegt dabei hinter der Seite; die Seite ist an dieser
// Stelle durchsichtig („Loch“). Im Browser: Kamera über getUserMedia wie bisher.
// Gespeichert wird JPEG im Format 3:4 (hoch), Selfie gespiegelt wie in der Vorschau.
// Zusätzlich in der App: Knopf „Kamera-App“ öffnet pro Foto die Kamera-App des Handys (beste Qualität, HDR+);
// das Foto kommt direkt zurück in DayTracker (nicht in die Galerie).
// Vor dem Speichern: optionale Beschreibung und ungefährer Ort (Stadtteil, Stadt, Land).

import { h } from './ui.js';
import { savePhoto } from './photos.js';
import { logicalToday } from './plan.js';
import { plugin } from './native.js';
import { currentPosition, placeName, placeOn, placeText } from './ort.js';

const JPEG_Q = 0.92;
const FACING = { back: 'environment', front: 'user' };

let camEl = null;
let cam = null; // aktive Kamera (nativ oder Browser)

export function closeCamera() {
  cam?.stop();
  cam = null;
  camEl?.remove();
  camEl = null;
  document.body.classList.remove('pv-open');
  document.documentElement.classList.remove('cam-native');
}
window.addEventListener('hashchange', () => camEl && closeCamera());

// ---------- Hilfen ----------
const loadBitmap = (blob) => createImageBitmap(blob);
const toBlob = (c, q = JPEG_Q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));

/** Mittig auf 3:4 zuschneiden (optional spiegeln). Ist das Bild schon 3:4 und ungespiegelt, bleibt es unverändert. */
async function crop34(blob, mirror = false) {
  const bmp = await loadBitmap(blob);
  const [w, hh] = [bmp.width, bmp.height];
  if (!mirror && Math.abs(w / hh - 0.75) < 0.01) {
    bmp.close?.();
    return blob;
  }
  let sw = w;
  let sh = hh;
  if (w / hh > 3 / 4) sw = Math.round((hh * 3) / 4);
  else sh = Math.round((w * 4) / 3);
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d');
  if (mirror) ctx.setTransform(-1, 0, 0, 1, sw, 0);
  ctx.drawImage(bmp, (w - sw) / 2, (hh - sh) / 2, sw, sh, 0, 0, sw, sh);
  bmp.close?.();
  return toBlob(c);
}

function b64ToBlob(b64, type = 'image/jpeg') {
  const s = atob(b64.replace(/^data:[^,]*,/, ''));
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return new Blob([a], { type });
}

/** Zoomstufen für die Knöpfe aus dem möglichen Bereich: Weitwinkel (falls da), 1×, 2×. */
export function zoomSteps(min, max) {
  const out = [];
  if (min < 0.95) out.push(Math.round(min * 10) / 10);
  if (min <= 1 && max >= 1) out.push(1);
  if (max >= 2) out.push(2);
  return out.length > 1 ? out : [];
}
const zoomLabel = (z) => String(z).replace('.', ',') + '×';

// ---------- Kamera in der App (nativ) ----------
function nativeCam(CP, hole) {
  let running = false;
  let range = { min: 1, max: 1 };
  let gen = 0;
  return {
    native: true,
    async start(side) {
      const my = ++gen;
      if (running) await CP.stop().catch(() => {});
      running = false;
      const r = hole.getBoundingClientRect();
      await CP.start({
        position: side === 'front' ? 'front' : 'rear',
        toBack: true,
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
        aspectMode: 'cover',
        disableAudio: true,
        lockAndroidOrientation: true,
        force: true,
      });
      if (my !== gen) return false;
      running = true;
      const z = await CP.getZoom().catch(() => null);
      range = z ? { min: z.min, max: z.max } : { min: 1, max: 1 };
      return true;
    },
    stop() {
      gen++;
      running = false;
      CP.stop().catch(() => {});
    },
    zooms: () => zoomSteps(range.min, range.max),
    range: () => range,
    setZoom: (level) => CP.setZoom({ level: Math.min(range.max, Math.max(range.min, level)) }).catch(() => {}),
    focus: (x, y) => CP.setFocus?.({ x, y }).catch(() => {}),
    async shoot(side) {
      // Echtes Foto (nicht Videobild), so zugeschnitten wie die Vorschau; Selfie gespiegelt wie in der Vorschau.
      const res = await CP.capture({ quality: 92, mirrorFrontCamera: side === 'front', orientation: 'preview' });
      const blob = await crop34(b64ToBlob(res.value));
      return { blob, url: URL.createObjectURL(blob) };
    },
  };
}

// ---------- Kamera im Browser (getUserMedia) ----------
function webCam(video) {
  let stream = null;
  let token = 0;
  let range = { min: 1, max: 1 };
  const track = () => stream?.getVideoTracks()[0];
  const stop = () => {
    token++;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  };
  return {
    native: false,
    async start(side) {
      stop();
      const my = token;
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // so groß wie möglich; das Foto selbst kommt, wo es geht, über ImageCapture in voller Auflösung
        video: { facingMode: { ideal: FACING[side] }, width: { ideal: 4096 }, height: { ideal: 3072 } },
      });
      if (my !== token || !camEl) {
        s.getTracks().forEach((t) => t.stop());
        return false;
      }
      stream = s;
      video.srcObject = s;
      await video.play().catch(() => {});
      if (my !== token) return false;
      if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadeddata', r, { once: true }));
      const zc = track()?.getCapabilities?.().zoom;
      range = zc ? { min: zc.min, max: zc.max } : { min: 1, max: 1 };
      return my === token;
    },
    stop,
    zooms: () => zoomSteps(range.min, range.max),
    range: () => range,
    setZoom: (level) => track()?.applyConstraints({ advanced: [{ zoom: Math.min(range.max, Math.max(range.min, level)) }] }).catch(() => {}),
    focus: () => {},
    async shoot(side) {
      const mirror = side === 'front';
      // Sofort ein Standbild aus dem Video (für die Anzeige) …
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      let sw = vw;
      let sh = vh;
      if (vw / vh > 3 / 4) sw = Math.round((vh * 3) / 4);
      else sh = Math.round((vw * 4) / 3);
      const c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      const ctx = c.getContext('2d');
      if (mirror) ctx.setTransform(-1, 0, 0, 1, sw, 0);
      ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, sw, sh);
      const pv = document.createElement('canvas');
      pv.width = 720;
      pv.height = 960;
      pv.getContext('2d').drawImage(c, 0, 0, pv.width, pv.height);
      // … und das eigentliche Foto: ImageCapture (volle Auflösung), sonst das Videobild.
      const frame = () => toBlob(c);
      let blob = null;
      if ('ImageCapture' in window && track()) {
        try {
          const photo = await Promise.race([new window.ImageCapture(track()).takePhoto(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))]);
          const b = await crop34(photo, mirror);
          const bmp = await loadBitmap(b);
          if (bmp.width >= sw) blob = b; // nur nehmen, wenn es nicht kleiner ist als das Videobild
          bmp.close?.();
        } catch {
          /* Videobild nehmen */
        }
      }
      return { blob: blob || (await frame()), url: pv.toDataURL('image/jpeg', 0.8) };
    },
  };
}

/** Öffnet die Kamera. onSaved(id) nach dem Speichern. */
export function openCamera({ day = logicalToday(), onSaved = () => {} } = {}) {
  closeCamera();
  // order: Reihenfolge der Seiten; „Selfie zuerst“ dreht sie um, solange noch nichts aufgenommen ist.
  // review: Abschluss (Beschreibung, Ort, Speichern).
  const st = { order: ['back', 'front'], i: 0, shots: { back: null, front: null }, busy: false, review: false, zoom: 1,
    caption: '', pos: null, place: null, placeState: placeOn() ? 'suche' : 'aus' };
  const NAME = { back: 'Rückkamera', front: 'Frontkamera' };
  const side = () => st.order[st.i];
  const CP = plugin('CameraPreview');
  const video = h('video', { class: 'cam-video', autoplay: true, playsinline: true, muted: true });
  video.muted = true;
  const hole = h('div', { class: 'cam-hole', id: 'cam-hole' }); // durchsichtig: dahinter liegt die native Vorschau
  const still = h('img', { class: 'cam-still', alt: '', hidden: true });
  const inset = h('img', { class: 'cam-inset', alt: '', hidden: true });
  const zoomBar = h('div', { class: 'cam-zoom', id: 'cam-zoom', hidden: true });
  const label = h('div', { class: 'cam-label' });
  const SysCam = CP ? plugin('Camera') : null;
  const appBtn = SysCam ? h('button', { class: 'btn small cam-app', type: 'button', id: 'cam-app', onclick: () => viaCameraApp() }, '📷 Kamera-App') : null;
  const msg = h('p', { class: 'cam-msg', role: 'status' });
  const extra = h('div', { class: 'cam-extra', id: 'cam-extra', hidden: true });
  const controls = h('div', { class: 'cam-controls' });
  const frame = h('div', { class: 'cam-frame' }, CP ? hole : video, still, inset, zoomBar);
  const stage = h('div', { class: 'cam-stage' }, frame);
  const el = h('div', { class: 'cam' + (CP ? ' native' : ''), id: 'camera', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'pv-head' }, label, appBtn, h('button', { class: 'pv-close', type: 'button', 'aria-label': 'Schließen', id: 'cam-close', onclick: closeCamera }, '×')),
    stage, msg, extra, controls);
  camEl = el;
  document.body.append(el);
  document.body.classList.add('pv-open');
  if (CP) document.documentElement.classList.add('cam-native');
  cam = CP ? nativeCam(CP, hole) : webCam(video);
  const myCam = cam;

  // Rahmen im Format 3:4 so groß wie möglich in die Bühne legen (die native Vorschau braucht feste Maße).
  const fit = () => {
    const r = stage.getBoundingClientRect();
    let w = r.width;
    let hh = (w * 4) / 3;
    if (hh > r.height) {
      hh = r.height;
      w = (hh * 3) / 4;
    }
    frame.style.width = Math.floor(w) + 'px';
    frame.style.height = Math.floor(hh) + 'px';
  };
  fit();
  if (!CP) {
    const onResize = () => (camEl === el ? fit() : window.removeEventListener('resize', onResize));
    window.addEventListener('resize', onResize);
  }

  // Ort: einmal beim Öffnen suchen, Namen im Hintergrund holen.
  if (st.placeState === 'suche') {
    currentPosition().then(async (pos) => {
      if (!pos) return (st.placeState = 'keiner');
      st.pos = pos;
      try {
        st.place = await placeName(pos);
        st.placeState = st.place ? 'ok' : 'keiner';
      } catch {
        st.placeState = 'später'; // ohne Netz: Namen werden nachgeholt
      }
    }).finally(() => camEl === el && st.review && drawExtra());
  }

  const btn = (text, id, fn, cls = 'btn') => h('button', { class: cls, type: 'button', id, onclick: fn }, text);

  let ready = false;
  let live = ''; // Seite, deren Kamera gerade läuft (oder startet)
  const setReady = (v) => {
    ready = v;
    const b = controls.querySelector('#cam-shutter');
    if (b) b.disabled = !v;
    drawZoom();
  };
  async function start(which) {
    setReady(false);
    live = which;
    msg.textContent = '';
    try {
      if (cam !== myCam) return;
      const ok = await myCam.start(which);
      if (!ok || cam !== myCam || live !== which) return;
      st.zoom = 1;
      setReady(true);
    } catch (e) {
      if (cam !== myCam) return;
      if (live === which) live = '';
      const m = String(e?.message || e);
      msg.textContent = e?.name === 'NotAllowedError' || /permission/i.test(m)
        ? 'Kein Zugriff auf die Kamera. In Android: Einstellungen → Apps → DayTracker → Berechtigungen → Kamera.'
        : 'Kamera nicht verfügbar: ' + m;
    }
  }

  function drawZoom() {
    const steps = ready ? myCam.zooms() : [];
    const shot = st.shots[side()];
    zoomBar.hidden = !steps.length || !!shot || st.review;
    if (zoomBar.hidden) return;
    // aktive Stufe: die nächstkleinere zur aktuellen Zoomstufe
    const active = steps.reduce((a, z) => (st.zoom >= z - 0.05 ? z : a), steps[0]);
    zoomBar.replaceChildren(...steps.map((z) => h('button', { class: 'cam-z' + (z === active ? ' on' : ''), type: 'button', 'data-z': z, onclick: () => setZoom(z) },
      z === active && Math.abs(st.zoom - z) > 0.05 ? zoomLabel(Math.round(st.zoom * 10) / 10) : zoomLabel(z))));
  }
  function setZoom(z) {
    const { min, max } = myCam.range();
    st.zoom = Math.min(max, Math.max(min, z));
    myCam.setZoom(st.zoom);
    drawZoom();
  }

  // Zoomen mit zwei Fingern, Tippen = scharfstellen
  const touches = new Map();
  let pinch = null;
  const target = CP ? hole : video;
  target.style.touchAction = 'none';
  target.addEventListener('pointerdown', (e) => {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: st.zoom };
    }
  });
  target.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2 && ready) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.d > 10) setZoom(Math.round(pinch.z * (d / pinch.d) * 10) / 10);
    }
  });
  const up = (e) => {
    if (touches.size === 1 && !pinch && ready) {
      const r = target.getBoundingClientRect();
      myCam.focus((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    }
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
  };
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', (e) => {
    touches.delete(e.pointerId);
    pinch = null;
  });

  function drawExtra() {
    if (!st.review) {
      extra.hidden = true;
      return;
    }
    extra.hidden = false;
    const ta = extra.querySelector('#cam-caption') || h('textarea', { class: 'cam-caption', id: 'cam-caption', rows: 2, maxlength: 2000, placeholder: 'Beschreibung (optional)',
      oninput: (e) => (st.caption = e.target.value) });
    ta.value = st.caption;
    const s = st.placeState;
    const text = s === 'ok' ? placeText(st.place)
      : s === 'suche' ? 'Ort wird gesucht …'
        : s === 'später' ? 'Ort wird nachgetragen, sobald Internet da ist'
          : s === 'aus' ? 'Ort speichern ist aus (Einstellungen)'
            : s === 'entfernt' ? 'Ohne Ort'
              : 'Kein Ort (Standort nicht verfügbar)';
    const canDrop = s === 'ok' || s === 'später' || s === 'suche';
    const place = h('p', { class: 'cam-place', id: 'cam-place' }, '⌖ ', text,
      canDrop ? h('button', { class: 'pv-x', type: 'button', id: 'cam-place-del', 'aria-label': 'Ohne Ort speichern', title: 'Ohne Ort speichern', onclick: () => {
        st.placeState = 'entfernt';
        drawExtra();
      } }, '×') : null);
    extra.replaceChildren(ta, place);
  }

  function draw() {
    const cur = side();
    const shot = st.shots[cur];
    const last = st.i === st.order.length - 1;
    const other = st.order[1 - st.i];
    st.review = st.review || (last && !!shot);
    const shown = shot || (st.review ? st.shots[other] : null);
    label.textContent = st.review ? 'Speichern' : `${st.i + 1}/2 ${NAME[cur]}`;
    video.classList.toggle('mirror', cur === 'front');
    video.hidden = !!shown;
    hole.classList.toggle('covered', !!shown);
    still.hidden = !shown;
    if (shown) still.src = shown.url;
    inset.hidden = !(st.i === 1 && shot && st.shots[other]);
    if (!inset.hidden) inset.src = st.shots[other].url;
    const c = [];
    if (st.review) {
      c.push(btn('Zurück', 'cam-back', () => {
        st.review = false;
        if (shot) st.shots[cur] = null;
        draw();
        start(cur);
      }), btn('Speichern', 'cam-save', () => save(), 'btn primary'));
    } else if (!shot) {
      // links: Reihenfolge tauschen (nur vor dem ersten Foto), Mitte: Auslöser, rechts: ohne zweites Foto weiter
      c.push(st.i === 0
        ? btn(cur === 'back' ? '⇄ Selfie zuerst' : '⇄ Rückkamera zuerst', 'cam-swap', () => {
          st.order.reverse();
          draw();
          start(side());
        }, 'btn small')
        : h('span'));
      c.push(h('button', { class: 'cam-shutter', type: 'button', id: 'cam-shutter', 'aria-label': 'Auslösen', disabled: !ready, onclick: shoot }));
      c.push(last ? btn(`Ohne ${cur === 'front' ? 'Frontfoto' : 'Rückfoto'} weiter`, 'cam-skip', () => {
        st.review = true;
        myCam.stop();
        live = '';
        draw();
      }, 'btn small') : h('span'));
    } else {
      c.push(btn('Nochmal', 'cam-retake', () => retake()), btn(`Weiter zur ${NAME[other]}`, 'cam-next', () => {
        st.i = 1;
        draw();
        if (live !== other) start(other);
      }, 'btn primary'));
    }
    if (appBtn) appBtn.hidden = !!shot || st.review;
    controls.classList.toggle('shoot', !shot && !st.review);
    controls.replaceChildren(...c);
    drawZoom();
    drawExtra();
  }

  function retake() {
    st.shots[side()] = null;
    draw();
    if (live !== side()) start(side());
  }

  async function shoot() {
    if (!ready || st.busy) return;
    const cur = side();
    st.busy = true;
    setReady(false);
    msg.textContent = 'Foto wird aufgenommen …';
    try {
      st.shots[cur] = await myCam.shoot(cur);
      msg.textContent = '';
    } catch (e) {
      msg.textContent = 'Aufnahme fehlgeschlagen: ' + (e?.message || e);
      st.busy = false;
      setReady(true);
      return;
    }
    st.busy = false;
    draw();
    // Nach dem ersten Foto gleich die andere Kamera starten (verdeckt vom Standbild), damit „Weiter“ schnell geht.
    if (st.i === 0) start(st.order[1]);
    else {
      myCam.stop();
      live = '';
    }
  }

  // Foto über die Kamera-App des Handys (eigene Aktivität). Eigene Kamera vorher freigeben.
  async function viaCameraApp() {
    if (st.busy || st.review || st.shots[side()]) return;
    const cur = side();
    st.busy = true;
    myCam.stop();
    live = '';
    setReady(false);
    msg.textContent = cur === 'front' ? 'In der Kamera-App auf die Frontkamera umschalten.' : '';
    try {
      const res = await SysCam.takePhoto({ quality: 100, correctOrientation: true, saveToGallery: false, editable: 'no' });
      if (cam !== myCam) return;
      const raw = await (await fetch(res.webPath)).blob();
      const blob = await crop34(raw.type ? raw : new Blob([raw], { type: 'image/jpeg' }));
      st.shots[cur] = { blob, url: URL.createObjectURL(blob) };
      msg.textContent = '';
      st.busy = false;
      draw();
      if (st.i === 0) start(st.order[1]);
    } catch (e) {
      st.busy = false;
      if (cam !== myCam) return;
      const m = String(e?.message || e);
      msg.textContent = /cancel/i.test(m) ? '' : 'Kamera-App: ' + m;
      start(cur); // abgebrochen: eigene Kamera wieder an
    }
  }

  async function save() {
    if (st.busy) return;
    st.busy = true;
    controls.querySelectorAll('button').forEach((b) => (b.disabled = true));
    msg.textContent = 'Speichere …';
    try {
      const keep = st.placeState !== 'entfernt' && st.placeState !== 'aus';
      const id = await savePhoto({ day, src: 'kamera', back: st.shots.back?.blob || null, front: st.shots.front?.blob || null,
        caption: st.caption, place: keep && st.place ? st.place : null, pos: keep && !st.place ? st.pos : null });
      closeCamera();
      onSaved(id);
    } catch (e) {
      msg.textContent = 'Speichern fehlgeschlagen: ' + (e?.message || e);
      st.busy = false;
      draw();
    }
  }

  draw();
  // Erst nach dem Layout starten, damit die native Vorschau die richtige Größe bekommt.
  requestAnimationFrame(() => {
    fit();
    start(side());
  });
}

/** Nachholen aus der Galerie / vom PC: Rückfoto (Pflicht), Frontfoto (optional), Tag, Beschreibung. */
export function galleryForm(day, onSaved = () => {}) {
  const back = h('input', { type: 'file', accept: 'image/*', id: 'gal-back' });
  const front = h('input', { type: 'file', accept: 'image/*', id: 'gal-front' });
  const date = h('input', { type: 'date', id: 'gal-day', value: day, max: logicalToday() });
  const caption = h('textarea', { id: 'gal-caption', rows: 2, maxlength: 2000, placeholder: 'optional' });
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
      const id = await savePhoto({ day: d, takenAt, src: 'galerie', back: b, front: front.files[0] || null, caption: caption.value });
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
    h('label', { for: 'gal-caption' }, 'Beschreibung'), caption,
    h('div', { class: 'row' }, go, h('button', { class: 'btn', type: 'button', onclick: () => form.remove() }, 'Abbrechen')),
    msg);
  return form;
}
