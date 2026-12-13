// Minimaler EXIF-Leser für JPEG: liest nur Textfelder (Make, Model, LensModel).
// Wofür: erkennen, ob ein Foto aus der Kamera-App mit der Front- oder Rückkamera gemacht wurde.

const TAGS = { 0x010f: 'make', 0x0110: 'model', 0xa434: 'lensModel' };

/** { make, model, lensModel } (soweit vorhanden) aus den JPEG-Bytes; {} wenn nichts lesbar ist. */
export function readExif(buf) {
  const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  const out = {};
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return out;
  let p = 2;
  while (p + 4 <= v.byteLength) {
    if (v.getUint8(p) !== 0xff) break;
    const marker = v.getUint8(p + 1);
    const len = v.getUint16(p + 2);
    if (marker === 0xe1 && v.getUint32(p + 4) === 0x45786966) return parseTiff(v, p + 10, out); // „Exif“
    if (marker === 0xda) break; // Bilddaten beginnen
    p += 2 + len;
  }
  return out;
}

function parseTiff(v, t, out) {
  if (t + 8 > v.byteLength) return out;
  const le = v.getUint16(t) === 0x4949;
  const u16 = (o) => v.getUint16(o, le);
  const u32 = (o) => v.getUint32(o, le);
  const str = (o, n) => {
    let s = '';
    for (let i = 0; i < n && o + i < v.byteLength; i++) {
      const c = v.getUint8(o + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };
  const ifd = (o, depth = 0) => {
    if (o + 2 > v.byteLength || depth > 1) return;
    const n = u16(o);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      if (e + 12 > v.byteLength) return;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      if (tag === 0x8769) ifd(t + u32(e + 8), depth + 1); // Exif-Unterverzeichnis
      else if (tag === 0x920a && type === 5) { // Brennweite (Bruch)
        const o = t + u32(e + 8);
        if (o + 8 <= v.byteLength && u32(o + 4)) out.focal = Math.round((u32(o) / u32(o + 4)) * 1000) / 1000;
      }
      else if (TAGS[tag] && type === 2) out[TAGS[tag]] = str(count <= 4 ? e + 8 : t + u32(e + 8), count);
    }
  };
  try {
    ifd(t + u32(t + 4));
  } catch {
    /* kaputte EXIF-Daten: so viel wie gelesen */
  }
  return out;
}

/** Brennweite in mm aus „2740/1000“, „2.74“ oder einer Zahl; sonst null. */
export function focalMm(x) {
  if (typeof x === 'number') return Number.isFinite(x) && x > 0 ? x : null;
  const m = String(x ?? '').trim().match(/^([\d.]+)(?:\s*\/\s*([\d.]+))?/);
  if (!m) return null;
  const v = m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1]);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * 'front' | 'back' | null.
 * 1. Objektivname (falls vorhanden, z. B. „… front camera …“).
 * 2. Brennweite: Die Pixel-Kamera schreibt keinen Objektivnamen. Pixel 8a (gemessen 13.12.2026):
 *    Front 2,74 mm (3024×4032), Haupt 5,43 mm (3472×4624, auch bei 2× gleich). Die Weitwinkel-Kamera
 *    hinten hat eine noch kürzere Brennweite (unter 2,5 mm), daher Front nur im Bereich 2,5–3,2 mm.
 */
export function cameraSide(exif) {
  const s = `${exif.lensModel || ''}`.toLowerCase();
  if (/front|selfie|user/.test(s)) return 'front';
  if (/back|rear|main|wide|tele/.test(s)) return 'back';
  const f = focalMm(exif.focal);
  if (f == null) return null;
  return f >= 2.5 && f <= 3.2 ? 'front' : 'back';
}
