import { BEST, FILLS, HOLD, SHEET_IN, SHEET_OUT, STALLS, type Wing } from '../../sim/wing.ts';
import { GUST, type WindField } from '../../sim/wind.ts';
import { AQUA, GOLD, GREEN, INK, ORANGE, prep } from '../../engine/dom.ts';

export interface DialState {
  wing: Wing;
  /** Where the true wind comes from, relative to the board, + right. */
  wind: number;
  /** The course to steer, relative to the board. */
  aim: number | null;
  /** The player works the back hand, so show where it should be. */
  sheet: boolean;
  land: boolean;
  /** The gusts around the rider, who is in the middle. */
  gusts: { wind: WindField; x: number; z: number; heading: number; t: number };
}

/** Metres from the middle of the dial to its edge, for the gusts: some seven seconds of warning. */
const RANGE = 60, CELLS = 40, ARROWS = 22;
const patch = document.createElement('canvas');
patch.width = patch.height = CELLS;

/** Gusts as pale patches with arrows, moving over the dial like rain on a radar. */
function drawGusts(g: CanvasRenderingContext2D, c: number, r: number, { wind, x, z, heading, t }: DialState['gusts']): void {
  const cos = Math.cos(heading), sin = Math.sin(heading), k = r / RANGE;
  /** How much of a gust there is, 0 to 1, some metres ahead of the rider and to the right. */
  const gust = (ahead: number, right: number) => Math.min(1, Math.max(0, (wind.gust(x + cos * ahead - sin * right, z + sin * ahead + cos * right, t) - GUST + 0.06) / 0.12));
  const p = patch.getContext('2d')!, img = p.createImageData(CELLS, CELLS), at = (i: number) => ((i + 0.5) / CELLS * 2 - 1) * RANGE;
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) img.data.set([176, 214, 255, 120 * gust(-at(j), at(i))], (j * CELLS + i) * 4);
  p.putImageData(img, 0, 0);
  g.save(); g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.clip();
  g.drawImage(patch, c - r, c - r, 2 * r, 2 * r);
  // Arrows ride along with the air: u is metres downwind, v across.
  const dx = -Math.cos(wind.from), dz = -Math.sin(wind.from), u0 = x * dx + z * dz - wind.clock(t) * wind.drift, v0 = -x * dz + z * dx, n = Math.ceil(RANGE / ARROWS) + 1;
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.5, r * 0.028); g.lineCap = g.lineJoin = 'round';
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const row = Math.round(v0 / ARROWS) + j, u = (Math.round(u0 / ARROWS) + i + (row & 1) / 2) * ARROWS - u0, v = row * ARROWS - v0;
    const ex = u * dx - v * dz, ez = u * dz + v * dx, ahead = ex * cos + ez * sin, right = -ex * sin + ez * cos, a = gust(ahead, right);
    if (a < 0.05 || Math.hypot(ahead, right) > RANGE) continue;
    g.save(); g.globalAlpha = a * 0.9; g.translate(c + right * k, c - ahead * k); g.rotate(Math.atan2(dz, dx) - heading);
    const w = r * 0.075;
    g.beginPath(); g.moveTo(-w, -w * 0.4); g.lineTo(0, -w * 1.5); g.lineTo(w, -w * 0.4); g.stroke(); g.restore();
  }
  g.restore();
}

/** You and the wing from above, with the board pointing up: the wind, where the wing pulls best, and where to go. */
export function drawDial(canvas: HTMLCanvasElement, d: DialState): void {
  const [g, w] = prep(canvas);
  if (!w) return;
  const c = w / 2, r = c - 13, s = d.wing.s, font = getComputedStyle(document.body).fontFamily;
  /** Angle from the bow, + right, as a canvas angle. */
  const at = (a: number) => a - Math.PI / 2, x = (a: number, k: number) => c + Math.sin(a) * k, y = (a: number, k: number) => c - Math.cos(a) * k;
  g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fillStyle = 'rgb(20 74 88)'; g.fill();
  if (!d.land) {
    // Nothing works straight into the wind.
    g.beginPath(); g.moveTo(c, c); g.arc(c, c, r, at(d.wind - 0.73), at(d.wind + 0.73)); g.closePath();
    g.fillStyle = 'rgb(255 122 61 / .3)'; g.fill();
  }
  // On top of that sector, because it is where they come from.
  if (d.gusts.wind.gusts) drawGusts(g, c, r, d.gusts);
  // The wing swings from its nose, out over the side away from the wind. `side` + means wind from the right.
  const tail = (sheet: number) => Math.PI + sheet * s.side, reach = r * 0.62, nose = { x: c - s.side * r * 0.1, y: c - r * 0.3 };
  const up = s.up > 0.5, clamp = (a: number) => Math.min(SHEET_OUT, Math.max(SHEET_IN, a));
  if (d.sheet && !up) {
    const a = Math.abs(s.awa), lo = clamp(a - STALLS + 0.03), hi = clamp(a - FILLS + 0.02);
    if (hi > lo) {
      g.beginPath(); g.moveTo(nose.x, nose.y); g.arc(nose.x, nose.y, reach * 1.12, at(tail(lo)), at(tail(hi)), s.side < 0); g.closePath();
      g.fillStyle = 'rgb(134 227 162 / .42)'; g.fill();
    }
    const best = tail(clamp(a - BEST));
    g.strokeStyle = GREEN; g.lineWidth = 2; g.setLineDash([4, 4]);
    g.beginPath(); g.moveTo(nose.x, nose.y); g.lineTo(nose.x + Math.sin(best) * reach * 1.12, nose.y - Math.cos(best) * reach * 1.12); g.stroke(); g.setLineDash([]);
  }
  // Board.
  if (!d.land) {
    g.beginPath(); g.moveTo(c, c - r * 0.52); g.quadraticCurveTo(c + r * 0.19, c - r * 0.18, c + r * 0.12, c + r * 0.44); g.lineTo(c - r * 0.12, c + r * 0.44); g.quadraticCurveTo(c - r * 0.19, c - r * 0.18, c, c - r * 0.52);
    g.fillStyle = '#f2c33c'; g.fill();
  }
  // Wing.
  const full = s.flutter < 0.35 && s.stall < 0.35, color = up ? AQUA : s.lean > HOLD * 0.88 || s.stall >= 0.35 ? ORANGE : full ? GREEN : '#c7d6d6';
  g.lineCap = 'round';
  if (up) {
    g.beginPath(); g.ellipse(c, c, r * 0.5, r * 0.24, s.awa, 0, Math.PI * 2);
    g.fillStyle = 'rgb(155 231 228 / .55)'; g.fill(); g.strokeStyle = AQUA; g.lineWidth = 3; g.stroke();
  } else {
    const a = tail(s.sheet), dx = Math.sin(a), dy = -Math.cos(a), belly = (full ? 0.2 : s.stall > 0.35 ? 0.1 : 0) * reach * s.side, wave = s.flutter > 0.35 && s.backed === 0;
    g.strokeStyle = INK; g.lineWidth = 11;
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath(); g.moveTo(nose.x, nose.y);
      if (wave) for (let i = 1; i <= 12; i++) { const k = i / 12, q = Math.sin(k * 11 - performance.now() / 45) * 4 * k; g.lineTo(nose.x + dx * reach * k - dy * q, nose.y + dy * reach * k + dx * q); }
      // It bellies out away from the wind.
      else g.quadraticCurveTo(nose.x + dx * reach * 0.45 + dy * belly, nose.y + dy * reach * 0.45 - dx * belly, nose.x + dx * reach, nose.y + dy * reach);
      g.stroke(); g.strokeStyle = color; g.lineWidth = 6;
    }
  }
  // The wind you feel.
  if (s.aws > 0.6) {
    const a = s.awa, tip = r * 0.62;
    g.strokeStyle = g.fillStyle = '#ffffff'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(x(a, r + 6), y(a, r + 6)); g.lineTo(x(a, tip + 8), y(a, tip + 8)); g.stroke();
    g.save(); g.translate(x(a, tip), y(a, tip)); g.rotate(a + Math.PI); g.beginPath(); g.moveTo(0, -4); g.lineTo(7, 10); g.lineTo(-7, 10); g.closePath(); g.fill(); g.restore();
  }
  g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.strokeStyle = AQUA; g.lineWidth = 2; g.stroke();
  if (!d.land) {
    // Where it really blows from, as on a wind vane.
    g.fillStyle = INK; g.strokeStyle = '#ffffff'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x(d.wind, r), y(d.wind, r), 9, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#ffffff'; g.font = `700 11px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('W', x(d.wind, r), y(d.wind, r) + 0.5);
  }
  if (d.aim !== null) {
    g.save(); g.translate(x(d.aim, r + 1), y(d.aim, r + 1)); g.rotate(d.aim);
    g.beginPath(); g.moveTo(0, -10); g.lineTo(9, 8); g.lineTo(-9, 8); g.closePath(); g.fillStyle = GOLD; g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke(); g.restore();
  }
}
