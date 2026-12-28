import type { Mode, Ring, Word } from './cue.ts';
import { AQUA, GREEN, ORANGE, h, prep } from './dom.ts';

/** Canvas size as a multiple of the button. Matches .dial canvas in style.css. */
const SPAN = 1.9;
/** Gap between button and track, and width of the track, pixels. */
const GAP = 4, TRACK = 10;

export interface DialState {
  ring: Ring;
  word: Word | null;
  /** The rider is pressing. */
  down: boolean;
  /** Now is the time to press. */
  due: boolean;
  /** Strength of the ring, 0 to 1. */
  alpha: number;
  /** Pump or glide, in lessons that have both. */
  mode: Mode | null;
  /** Pressing isn't part of this step. */
  off: boolean;
}

/**
 * The press button and its cue in one place. A ring closes in on the button: press when it lands.
 * A line then runs round the button: let go when it is full. It all sits outside the button, so a thumb never hides it.
 */
export class Dial {
  readonly root: HTMLElement;
  private readonly canvas = h('canvas', { 'aria-hidden': 'true' });
  private readonly word = h('div', { class: 'word' });
  private readonly button: HTMLElement;

  constructor(button: HTMLElement) {
    this.button = button;
    this.root = h('div', { class: 'dial' }, this.canvas, button, this.word);
  }

  update(d: DialState): void {
    this.button.classList.toggle('down', d.down);
    this.button.classList.toggle('due', d.due && !d.down);
    this.root.classList.toggle('off', d.off);
    if (d.mode) this.root.dataset.mode = d.mode; else delete this.root.dataset.mode;
    this.word.hidden = !d.word || d.off;
    if (d.word && this.word.textContent !== d.word.text) this.word.textContent = d.word.text;
    if (d.word && this.word.dataset.tone !== d.word.tone) this.word.dataset.tone = d.word.tone;
    this.draw(d);
  }

  private draw({ ring, word, down, alpha, mode, off }: DialState): void {
    const [g, w] = prep(this.canvas);
    if (off || !w) return;
    const c = w / 2, r = w / SPAN / 2 + GAP + TRACK / 2, edge = r + TRACK / 2, far = c - 3;
    const circle = (radius: number, width: number, color: string, a: number, share = 1) => {
      g.globalAlpha = a; g.strokeStyle = color; g.lineWidth = width;
      g.beginPath(); g.arc(c, c, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share); g.stroke();
    };
    circle(r, TRACK, 'rgb(10 39 48)', 0.72);
    // A calm, full circle: nothing to press.
    if (mode === 'glide' && !down) circle(r, TRACK, AQUA, 0.8);
    const color = ring.shown ? AQUA : ORANGE;
    if (ring.phase === 'close') {
      // A halo that shrinks at an even speed shows the moment coming, even from the corner of an eye.
      const at = edge + (far - edge) * (1 - ring.k), a = alpha * Math.min(1, ring.k * 5);
      if (at - edge > 0.5) circle((at + edge) / 2, at - edge, color, 0.38 * a);
      circle(at, 5, color, a);
    } else if (ring.phase === 'hold') {
      // Glows until someone presses. After an early release the line fades but doesn't ask for another press.
      if (!down && ring.open) circle(edge + 6, 8, color, 0.5 * alpha);
      circle(r, TRACK, ring.shown ? AQUA : down || !ring.open ? GREEN : ORANGE, alpha * (down || ring.open ? 1 : 0.4), ring.k);
    }
    // Full and still held: stays lit until you let go.
    if (down && word?.tone === 'light' && ring.phase !== 'hold') circle(r, TRACK, AQUA, 1);
    g.globalAlpha = 1;
  }
}
