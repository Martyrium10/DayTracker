// Videotechnik für „Sekunde des Tages“: Ausschnitte rechnen und den Jahresfilm zusammensetzen.
// Alles passiert auf dem Gerät (WebCodecs, Bibliothek Mediabunny in js/vendor, MPL-2.0).
// Jede Sekunde wird gleich abgelegt: Hochformat 1080×1920, 30 Bilder, H.264 mit Ton, genau 30 Bilder ab einem
// Schlüsselbild. Deshalb lassen sich die Bilder zum Film aneinanderhängen, ohne neu zu rechnen; nur der Ton
// wird durchgehend neu geschrieben, damit an den Schnitten nichts knackt oder verrutscht.
// Neu gerechnet wird eine Sekunde nur, wenn das Datum ins Bild soll oder wenn sie von einem anderen Gerät stammt,
// dessen Videobausteine anders eingestellt sind (sig, siehe unten).

export const W = 1080;
export const H = 1920;
const FPS = 30;
const RATE = 48000;
const VIDEO_BITRATE = 8e6;
const AUDIO_BITRATE = 160000;
const FADE = 0.008; // weiches Ein- und Ausblenden des Tons an den Schnitten
const AVC = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];

let lib = null;
const load = () => (lib ||= import('./vendor/mediabunny.js').catch((e) => {
  lib = null;
  throw e;
}));

let videoCodec = null;
/** Passende H.264-Stufe dieses Geräts; Fehler, wenn es keine Videos schreiben kann. */
async function avcCodec() {
  if (videoCodec) return videoCodec;
  for (const codec of 'VideoEncoder' in window ? AVC : []) {
    const r = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate: VIDEO_BITRATE, framerate: FPS }).catch(() => null);
    if (r?.supported) return (videoCodec = codec);
  }
  throw new Error('Dieses Gerät kann keine Videos schneiden (H.264 fehlt).');
}
async function audioCodec(M) {
  const c = await M.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: RATE, bitrate: AUDIO_BITRATE });
  if (!c) throw new Error('Dieses Gerät kann keinen Ton für Videos schreiben.');
  return c;
}
const hex = (d) => Array.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');

/** Video öffnen: { input, video, audio, duration, width, height }. Am Ende close(v) aufrufen. */
export async function openVideo(blob) {
  const M = await load();
  const input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('In dieser Datei ist kein Video.');
    if (!(await video.canDecode())) throw new Error('Dieses Gerät kann das Videoformat nicht lesen. Versuch es auf dem anderen Gerät.');
    const audio = await input.getPrimaryAudioTrack();
    return {
      input, video,
      audio: audio && (await audio.canDecode()) ? audio : null,
      first: Math.max(0, await video.getFirstTimestamp()),
      duration: await video.computeDuration(),
      width: await video.getDisplayWidth(), height: await video.getDisplayHeight(),
    };
  } catch (e) {
    input.dispose?.();
    throw /unsupported|unrecognizable/i.test(e.message) ? new Error('Diese Datei ist kein lesbares Video.') : e;
  }
}
export const closeVideo = (v) => v?.input.dispose?.();

/** n kleine Bilder, gleichmäßig über das Video verteilt (für die Auswahlleiste). */
export async function stripFrames(v, n, height, onFrame) {
  const M = await load();
  const sink = new M.CanvasSink(v.video, { height: Math.round(height), width: Math.round((height * 9) / 16), fit: 'cover' });
  const at = Array.from({ length: n }, (_, i) => Math.max(v.first, ((i + 0.5) * v.duration) / n));
  let i = 0;
  for await (const c of sink.canvasesAtTimestamps(at)) onFrame(i++, c?.canvas || null);
}

/** Ton eines Abschnitts als genau dur Sekunden langes Stereo-Stück; ohne Tonspur Stille. */
async function renderAudio(M, track, start, dur, fade) {
  const ctx = new OfflineAudioContext(2, Math.round(dur * RATE), RATE);
  if (track) {
    const bufs = [];
    for await (const b of new M.AudioBufferSink(track).buffers(Math.max(0, start), start + dur)) bufs.push(b);
    if (bufs.length) {
      // Erst zu einem Stück zusammenfügen, damit beim Umrechnen der Abtastrate keine Nähte entstehen.
      const { sampleRate, numberOfChannels } = bufs[0].buffer;
      const t0 = bufs[0].timestamp;
      const last = bufs[bufs.length - 1];
      const all = new AudioBuffer({ numberOfChannels, sampleRate, length: Math.ceil((last.timestamp - t0) * sampleRate) + last.buffer.length + 1 });
      for (const { buffer, timestamp } of bufs) {
        for (let c = 0; c < numberOfChannels; c++) all.copyToChannel(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)), c, Math.round((timestamp - t0) * sampleRate));
      }
      const src = new AudioBufferSourceNode(ctx, { buffer: all });
      const gain = new GainNode(ctx);
      if (fade) {
        gain.gain.setValueAtTime(0, 0);
        gain.gain.linearRampToValueAtTime(1, FADE);
        gain.gain.setValueAtTime(1, dur - FADE);
        gain.gain.linearRampToValueAtTime(0, dur);
      }
      src.connect(gain).connect(ctx.destination);
      const off = t0 - start;
      src.start(Math.max(0, off), Math.max(0, -off));
    }
  }
  return ctx.startRendering();
}

function drawDate(ctx, text) {
  ctx.save();
  ctx.font = '600 46px system-ui, Roboto, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 64, H - 96);
  ctx.restore();
}

/** Abschnitt [start, start + dur] eines geöffneten Videos als eigenes MP4. Querformat wird mittig zugeschnitten. */
async function encodePiece(v, start, dur, { label = '', audio = true, onProgress = () => {} } = {}) {
  const M = await load();
  const out = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  let sig = '';
  const vs = new M.CanvasSource(canvas, {
    codec: 'avc', fullCodecString: await avcCodec(), bitrate: VIDEO_BITRATE, keyFrameInterval: 1,
    onEncodedPacket: (_, m) => m?.decoderConfig?.description && (sig ||= hex(m.decoderConfig.description)),
  });
  out.addVideoTrack(vs, { frameRate: FPS });
  const as = audio ? new M.AudioBufferSource({ codec: await audioCodec(M), bitrate: AUDIO_BITRATE }) : null;
  if (as) out.addAudioTrack(as);
  await out.start();
  try {
    if (as) await as.add(await renderAudio(M, v.audio, start, dur, true));
    const n = Math.round(dur * FPS);
    const at = Array.from({ length: n }, (_, i) => Math.max(v.first, start + i / FPS + 0.001));
    let i = 0;
    for await (const c of new M.CanvasSink(v.video, { width: W, height: H, fit: 'cover', poolSize: 2 }).canvasesAtTimestamps(at)) {
      if (c) ctx.drawImage(c.canvas, 0, 0); // fehlt ein Bild, bleibt das vorige stehen
      if (label) drawDate(ctx, label);
      await vs.add(i / FPS, 1 / FPS, i === 0 ? { keyFrame: true } : undefined);
      onProgress(++i / n);
    }
    await out.finalize();
  } catch (e) {
    await out.cancel().catch(() => {});
    throw e;
  }
  return { bytes: new Uint8Array(out.target.buffer), sig, canvas };
}

const SPARE = 1; // so viele Sekunden vor und nach der gewählten bleiben als Spielraum erhalten
const thumb = (v, start) => load().then(async (M) => {
  const c = await new M.CanvasSink(v.video, { width: 360, height: 640, fit: 'cover' }).getCanvas(Math.max(v.first, start + 0.5));
  const k = document.createElement('canvas');
  k.width = 360;
  k.height = 640;
  if (c) k.getContext('2d').drawImage(c.canvas, 0, 0);
  const b = await new Promise((r) => k.toBlob(r, 'image/webp', 0.75));
  return b && new Uint8Array(await b.arrayBuffer());
});

/**
 * Aus einem Video die Sekunde ab start machen: { second, thumb, sig } und, mit spare, dazu
 * { spare, at } = Ausschnitt mit Spielraum (bis 3 s) und die Stelle der Sekunde darin.
 */
export async function makeSecond(blob, start, { spare = true, onProgress = () => {} } = {}) {
  const v = await openVideo(blob);
  try {
    const from = Math.max(0, start - SPARE);
    const len = Math.max(1, Math.floor((Math.min(v.duration, start + 1 + SPARE) - from) * FPS) / FPS);
    const total = spare ? 1 + len : 1;
    const { bytes: second, sig } = await encodePiece(v, start, 1, { onProgress: (p) => onProgress(p / total) });
    const out = { second, sig, thumb: await thumb(v, start) };
    if (spare) Object.assign(out, { at: start - from, spare: (await encodePiece(v, from, len, { onProgress: (p) => onProgress((1 + p * len) / total) })).bytes });
    return out;
  } finally {
    closeVideo(v);
  }
}

/** Kann dieses Gerät Sekunden schneiden? Wirft sonst eine verständliche Meldung. */
export async function checkEncoder() {
  await avcCodec();
  await audioCodec(await load());
}

/** Sammelt, was Mediabunny schreibt, als Blob-Teile (der Browser darf sie auslagern, statt alles im Arbeitsspeicher zu halten). */
function blobTarget(M) {
  let parts = []; // lückenlos, aufsteigend: { pos, blob }
  const put = (pos, data) => {
    const end = pos + data.byteLength;
    const before = [];
    const after = [];
    for (const p of parts) {
      const pe = p.pos + p.blob.size;
      if (p.pos < pos) before.push(pe <= pos ? p : { pos: p.pos, blob: p.blob.slice(0, pos - p.pos) });
      if (pe > end) after.push(p.pos >= end ? p : { pos: end, blob: p.blob.slice(end - p.pos) });
    }
    parts = [...before, { pos, blob: new Blob([data]) }, ...after];
  };
  return {
    target: new M.StreamTarget(new WritableStream({ write: (c) => put(c.position, c.data) }), { chunked: true, chunkSize: 4 << 20 }),
    blob: () => new Blob(parts.map((p) => p.blob), { type: 'video/mp4' }),
  };
}

export class Cancelled extends Error {}

/**
 * Film aus Sekunden: items = [{ sig, label, read() → Blob }] in der richtigen Reihenfolge.
 * withLabel: Datum ins Bild (rechnet jede Sekunde neu, dauert länger). signal.stop = true bricht ab.
 */
export async function buildFilm(items, { withLabel = false, onProgress = () => {}, signal = {} } = {}) {
  const M = await load();
  const same = items.every((x) => x.sig && x.sig === items[0].sig);
  let own = null; // Einstellungen dieses Geräts; nur nötig, wenn neu gerechnet wird
  const sink = blobTarget(M);
  const out = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: false }), target: sink.target });
  const vs = new M.EncodedVideoPacketSource('avc');
  const as = new M.AudioBufferSource({ codec: await audioCodec(M), bitrate: AUDIO_BITRATE });
  out.addVideoTrack(vs, { frameRate: FPS });
  out.addAudioTrack(as);
  await out.start();
  let config = null;
  let sec = 0;
  try {
    for (const it of items) {
      if (signal.stop) throw new Cancelled('Abgebrochen');
      let v = await openVideo(await it.read());
      try {
        await as.add(await renderAudio(M, v.audio, 0, 1, false));
        if (withLabel || (!same && it.sig !== own)) {
          const piece = await encodePiece(v, 0, 1, { label: withLabel ? it.label : '', audio: false });
          own ||= piece.sig;
          closeVideo(v);
          v = await openVideo(new Blob([piece.bytes]));
        }
        const dc = await v.video.getDecoderConfig();
        if (!config) config = hex(dc.description);
        else if (config !== hex(dc.description)) throw new Error('Die Sekunden passen nicht zusammen.');
        for await (const p of new M.EncodedPacketSink(v.video).packets()) {
          await vs.add(p.clone({ timestamp: sec + Math.max(0, p.timestamp) }), { decoderConfig: dc });
        }
      } finally {
        closeVideo(v);
      }
      onProgress(++sec / items.length);
    }
    await out.finalize();
  } catch (e) {
    await out.cancel().catch(() => {});
    throw e;
  }
  return sink.blob();
}
