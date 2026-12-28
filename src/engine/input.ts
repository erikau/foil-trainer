import type { Controls } from '../sim/sim.ts';

const MAP: Record<string, 'press' | 'front' | 'back' | 'left' | 'right'> = {
  // A and D sit left and right, like the back and front foot in the side view. Arrows lean.
  Space: 'press', KeyA: 'back', KeyD: 'front', ArrowDown: 'back', ArrowUp: 'front',
  ArrowLeft: 'left', ArrowRight: 'right',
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

  read(): Controls {
    const held = new Set([...this.down, ...this.tapped, ...this.fingers.values()].map((c) => MAP[c]));
    this.tapped.clear();
    const on = (a: (typeof MAP)[string]) => held.has(a);
    return {
      press: on('press'),
      foot: (on('front') ? 1 : 0) - (on('back') ? 1 : 0),
      lean: (on('right') ? 1 : 0) - (on('left') ? 1 : 0),
    };
  }
}
