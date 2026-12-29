import type { Controls } from '../sim/sim.ts';
import type { WingControls } from '../sim/wing.ts';

type Action = 'press' | 'front' | 'back' | 'left' | 'right' | 'in' | 'out' | 'lift';
const MAP: Record<string, Action> = {
  // A and D sit left and right, like the back and front foot in the side view. Arrows lean.
  Space: 'press', KeyA: 'back', KeyD: 'front', ArrowDown: 'back', ArrowUp: 'front',
  ArrowLeft: 'left', ArrowRight: 'right',
  // The wing: back hand in and out, and overhead.
  KeyW: 'in', KeyS: 'out', KeyE: 'lift',
};

/** Keyboard state. Ignores key repeat and lets go of everything when focus is lost. */
export class Input {
  private readonly down = new Set<string>();
  /** Keys tapped since the last read, so a tap shorter than one frame still counts. */
  private readonly tapped = new Set<string>();
  /** What each finger is holding, by pointer id. */
  private readonly fingers = new Map<number, string>();
  private readonly listeners = new Set<(code: string) => void>();
  onBlur: (() => void) | null = null;
  /** While true, game keys are swallowed so Space doesn't click buttons or scroll. */
  capture = false;

  constructor() {
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (this.capture && MAP[e.code]) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.tapped.add(e.code);
      for (const l of [...this.listeners]) l(e.code);
    });
    addEventListener('keyup', (e) => {
      if (this.capture && MAP[e.code]) e.preventDefault();
      this.down.delete(e.code);
    });
    const release = () => { this.clear(); this.onBlur?.(); };
    addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  }

  onKey(fn: (code: string) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** A finger goes down on an on-screen key, or lifts (null). */
  finger(id: number, code: string | null): void {
    if (code) { this.fingers.set(id, code); this.tapped.add(code); } else this.fingers.delete(id);
  }

  clear(): void { this.down.clear(); this.tapped.clear(); this.fingers.clear(); }

  private held(): Set<Action> {
    const held = new Set([...this.down, ...this.tapped, ...this.fingers.values()].map((c) => MAP[c]));
    this.tapped.clear();
    return held;
  }

  private board(on: Set<Action>): Controls {
    return {
      press: on.has('press'),
      foot: (on.has('front') ? 1 : 0) - (on.has('back') ? 1 : 0),
      lean: (on.has('right') ? 1 : 0) - (on.has('left') ? 1 : 0),
    };
  }

  read(): Controls { return this.board(this.held()); }

  /** Board and wing together. */
  readWing(): Controls & WingControls {
    const on = this.held();
    return { ...this.board(on), sheet: (on.has('in') ? 1 : 0) - (on.has('out') ? 1 : 0), lift: on.has('lift') };
  }
}
