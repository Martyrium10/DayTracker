// Stift-Look: Schraffur wie mit dem Gelstift ausgemalt (nach Foto aus dem Notizbuch).
// Ein durchgehender Strich als dichtes Zickzack: diagonal (links unten ↔ rechts oben),
// Richtungswechsel an der Kästchenwand mit jedes Mal etwas anderem Abstand und Winkel;
// oben links dichter. Jede Fläche bekommt eigene Striche, aber immer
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
 * @param {number} [o.density=1] höher = dichter
 */
export function hatch({ seed, aspect = 1, half = false, width = 2, density = 1 }) {
  const rnd = seeded(seed);
  const r = (a, b) => a + rnd() * (b - a);
  const H = 20;
  const W = H * aspect;
  const svg = el('svg', { class: 'hatch', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });

  // Punkt auf der Linie x + y = c: an der Wand links/unten (side 0) oder oben/rechts (side 1).
  const wall = (c, side) =>
    side === 0 ? (c <= H ? [0, c] : [c - H, H]) : c <= W ? [c, 0] : [W, c - W];
  // Wendepunkt: mal etwas vor der Wand, selten ein wenig drüber
  const turn = (c, side) => {
    const [x, y] = wall(c, side);
    const [ox, oy] = wall(c, 1 - side);
    const len = Math.hypot(ox - x, oy - y) || 1;
    const inset = rnd() < 0.15 ? r(-0.6, 0) : r(0.2, 1.6);
    const u = Math.min(0.4, inset / len);
    return [x + (ox - x) * u + r(-0.25, 0.25), y + (oy - y) * u + r(-0.25, 0.25)];
  };

  // Ein durchgehender Strich: Zickzack von oben links nach unten rechts.
  const end = half ? H - 0.8 : W + H - 0.5;
  let c = r(0.4, 1.4);
  let side = 0;
  let [px, py] = turn(c, side);
  let d = `M${px.toFixed(2)} ${py.toFixed(2)}`;
  while (c < end) {
    // oben links dichter, danach etwas lockerer; jeder Schritt anders
    const base = (c < H * 0.45 ? 1.5 : 2.3) / density;
    c = Math.min(end, c + base * r(0.7, 1.35));
    side = 1 - side;
    const [x, y] = turn(c, side);
    // leicht gebogener Strich (Hand zieht nie ganz gerade)
    const bend = r(-0.5, 0.5);
    const mx = (px + x) / 2 + bend, my = (py + y) / 2 + bend;
    d += ` Q${mx.toFixed(2)} ${my.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`;
    [px, py] = [x, y];
  }
  svg.append(el('path', { d, 'stroke-width': width.toFixed(2), opacity: r(0.85, 0.95).toFixed(2) }));

  // halb: kräftige Diagonale von links unten nach rechts oben
  if (half) {
    const a = r(-0.4, 0.4), b = r(-0.4, 0.4);
    svg.append(el('path', {
      d: `M${(0.3 + a).toFixed(2)} ${(H - 0.3).toFixed(2)} Q${(H / 2 + b).toFixed(2)} ${(H / 2 + b).toFixed(2)} ${(H - 0.3).toFixed(2)} ${(0.3 + a).toFixed(2)}`,
      'stroke-width': (width * 1.15).toFixed(2),
    }));
  }
  return svg;
}
