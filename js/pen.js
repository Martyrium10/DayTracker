// Stift-Look: Schraffur wie mit dem Gelstift ausgemalt (nach Foto aus dem Notizbuch).
// Ein durchgehender Strich als dichtes Zickzack: diagonal (links unten ↔ rechts oben),
// Richtungswechsel an der Kästchenwand mit jedes Mal etwas anderem Abstand und Winkel,
// mal spitz, mal als enger gestauchter Bogen;
// oben links dichter. Jede Fläche bekommt eigene Striche, aber immer
// dieselben für dieselbe Stelle (fester Zufall aus einem Startwert), damit nichts flackert.

const SVG = 'http://www.w3.org/2000/svg';

export function seeded(seed) {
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
 * @param {boolean} [o.vertical=false] stehender Balken, von unten ausgemalt: gleiche Striche wie
 *   bei einem liegenden Balken, nur um 90° gedreht (sonst werden sie in schmalen, hohen Flächen
 *   zu kurzen, weit auseinanderliegenden Zacken)
 */
export function hatch({ seed, aspect = 1, half = false, width = 2, density = 1, vertical = false }) {
  const rnd = seeded(seed);
  const r = (a, b) => a + rnd() * (b - a);
  const H = 20;
  const W = H * (vertical ? 1 / aspect : aspect);
  const svg = el('svg', { class: 'hatch', viewBox: vertical ? `0 0 ${H} ${W}` : `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });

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
  const pts = [turn(c, side)];
  while (c < end) {
    // oben links dichter, danach etwas lockerer; jeder Schritt anders
    const base = (c < H * 0.45 ? 1.5 : 2.3) / density;
    c = Math.min(end, c + base * r(0.7, 1.35));
    side = 1 - side;
    pts.push(turn(c, side));
  }
  // Wendepunkte: mal spitz, mal als enger, gestauchter Bogen (schmales U)
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  // stehend: (x, y) → (H − y, W − x); Start unten, Striche bleiben „/“-schräg
  const f2 = (p) => (vertical ? `${(H - p[1]).toFixed(2)} ${(W - p[0]).toFixed(2)}` : `${p[0].toFixed(2)} ${p[1].toFixed(2)}`);
  const round = pts.map((p, i) => i > 0 && i < pts.length - 1 && rnd() < 0.5);
  const into = [], out = [];
  pts.forEach((p, i) => {
    if (!round[i]) return (into[i] = out[i] = p);
    const k = r(0.9, 2.4); // wie weit vor der Spitze der Bogen beginnt
    const dIn = Math.hypot(pts[i - 1][0] - p[0], pts[i - 1][1] - p[1]) || 1;
    const dOut = Math.hypot(pts[i + 1][0] - p[0], pts[i + 1][1] - p[1]) || 1;
    into[i] = lerp(p, pts[i - 1], Math.min(0.4, k / dIn));
    out[i] = lerp(p, pts[i + 1], Math.min(0.4, (k * r(0.8, 1.2)) / dOut));
  });
  let d = `M${f2(pts[0])}`;
  for (let i = 1; i < pts.length; i++) {
    const s0 = out[i - 1], e = into[i];
    // leicht gebogener Strich (Hand zieht nie ganz gerade)
    const bend = r(-0.5, 0.5);
    d += ` Q${f2([(s0[0] + e[0]) / 2 + bend, (s0[1] + e[1]) / 2 + bend])} ${f2(e)}`;
    if (round[i]) {
      // Bogen: Scheitel etwas über die Spitze hinaus, Weite jedes Mal anders
      const p = pts[i];
      const mid = lerp(into[i], out[i], 0.5);
      const apex = lerp(mid, p, r(1.2, 1.7));
      d += ` Q${f2(apex)} ${f2(out[i])}`;
    }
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
