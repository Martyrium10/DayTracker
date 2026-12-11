// Stift-Look: Schraffur wie mit dem Gelstift ausgemalt (nach Foto aus dem Notizbuch).
// Diagonale Striche von links unten nach rechts oben, dick, leicht krumm, mit Papier
// dazwischen; oben links dichter. Jede Fläche bekommt eigene Striche, aber immer
// dieselben für dieselbe Stelle (fester Zufall aus einem Startwert), damit nichts flackert.

const SVG = 'http://www.w3.org/2000/svg';

function seeded(seed) {
  let a = 2166136261;
  for (const ch of String(seed)) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const el = (tag, attrs) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/**
 * Schraffur als SVG, füllt das Elternelement (position: absolute; inset: 0).
 * @param {object} o
 * @param {string} o.seed    Startwert, z. B. Datum + Gewohnheit
 * @param {number} [o.aspect=1]  Breite / Höhe der Fläche
 * @param {boolean} [o.half=false] nur Dreieck oben links + Diagonale
 * @param {number} [o.width=2]  Strichbreite in Pixeln
 */
export function hatch({ seed, aspect = 1, half = false, width = 2 }) {
  const rnd = seeded(seed);
  const r = (a, b) => a + rnd() * (b - a);
  const H = 20;
  const W = H * aspect;
  const svg = el('svg', { class: 'hatch', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });

  // Strich entlang x + y = c (von links unten nach rechts oben), an den Rand geschnitten.
  const stroke = (c, opts = {}) => {
    const x1 = Math.max(0, c - H), y1 = c - x1; // unten/links
    const x2 = Math.min(W, c), y2 = c - x2; // oben/rechts
    if (x2 - x1 < 1.5) return;
    const len = Math.hypot(x2 - x1, y2 - y1);
    // Anfang und Ende: mal etwas zu kurz, mal etwas drüber
    const s0 = r(-0.06, 0.1), s1 = r(-0.06, 0.1);
    const ax = x1 + (x2 - x1) * s0, ay = y1 + (y2 - y1) * s0;
    const bx = x2 - (x2 - x1) * s1, by = y2 - (y2 - y1) * s1;
    // leichte Krümmung quer zum Strich
    const bend = r(-0.9, 0.9) * Math.min(1, len / 20);
    const mx = (ax + bx) / 2 + bend * 0.7, my = (ay + by) / 2 + bend * 0.7;
    svg.append(el('path', {
      d: `M${ax.toFixed(2)} ${ay.toFixed(2)} Q${mx.toFixed(2)} ${my.toFixed(2)} ${bx.toFixed(2)} ${by.toFixed(2)}`,
      'stroke-width': (width * r(0.85, 1.15) * (opts.w || 1)).toFixed(2),
      opacity: (opts.o ?? r(0.78, 0.95)).toFixed(2),
    }));
  };

  const limit = half ? H - 1.5 : W + H;
  // Grundschraffur: bei einem Kästchen etwa 6–7 Striche, Papier bleibt dazwischen frei
  const gap = H / 4.6;
  for (let c = r(1.5, 3); c < limit; c += gap * r(0.85, 1.15)) stroke(c);
  // oben links dichter: ein paar zusätzliche, überlappende Striche
  const extra = 1 + Math.floor(rnd() * 2);
  for (let i = 0; i < extra; i++) stroke(r(1, H * 0.55), { o: r(0.55, 0.85) });
  // halb: kräftige Diagonale von links unten nach rechts oben
  if (half) stroke(H, { w: 1.1, o: 0.95 });
  return svg;
}
