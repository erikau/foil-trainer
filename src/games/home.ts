import logo from '../brand/logo.svg';
import { h } from '../engine/dom.ts';
import type { Pane, Stage } from '../engine/stage.ts';
import { GAMES, type GameInstance, type GameModule, type Host } from './registry.ts';
import { credit } from './shell.ts';

/** How far back both cameras stand, so a wing overhead fits and both riders are drawn at the same size. */
const ROOM = 1.45;

interface Half { stage: Stage; show: GameInstance; root: HTMLElement; about: HTMLElement; go: HTMLButtonElement }

/** The first screen: every course beside the others at the same size, each with its rider playing live. A click anywhere on a half opens it. */
export class Home implements GameInstance {
  private readonly host: Host;
  private readonly halves: Half[];
  private readonly head: HTMLElement;
  private readonly offKey: () => void;

  /** `from`: the course the player comes back from. */
  constructor(host: Host, from: string | null) {
    this.host = host;
    host.input.capture = false;
    // The browser's back button can end a ride at any moment.
    host.sound.ride(0, false, false, false);
    host.sound.flap(0);
    this.halves = GAMES.slice(0, 2).map((g, i) => this.half(g, i ? host.stage.twin : host.stage));
    this.head = h('header', { class: 'masthead' }, h('img', { src: logo, alt: '', width: 64, height: 64 }),
      h('div', {}, h('h1', {}, 'Foil Trainer'), h('p', {}, 'Learn to foil. Pick a course.')));
    host.ui.replaceChildren(h('div', { class: 'home' }, this.head, ...this.halves.map((x) => x.root), credit()));
    this.halves[GAMES.findIndex((g) => g.id === from)]?.go.focus({ preventScroll: true });
    // Left and right pick a half, as they sit on the screen.
    this.offKey = host.input.onKey((c) => {
      if (c === 'ArrowLeft' || c === 'ArrowUp') this.halves[0].go.focus();
      if (c === 'ArrowRight' || c === 'ArrowDown') this.halves[1].go.focus();
    });
  }

  private half(g: GameModule, stage: Stage): Half {
    const { passed, total, stars, next } = g.standing(), open = (free = false) => this.host.open(g.id, free);
    const go = h('button', { id: `go-${g.id}`, class: 'go', onclick: () => open(), 'aria-describedby': `name-${g.id}` },
      next === null ? 'Choose a lesson' : passed ? `Continue with lesson ${next + 1}` : 'Start with lesson 1');
    const about = h('div', { class: 'about' }, h('h2', { id: `name-${g.id}` }, g.course), h('p', { class: 'pitch' }, g.pitch),
      h('p', { class: 'standing' }, passed ? `${passed} of ${total} passed` : `${total} lessons`,
        passed > 0 && h('span', { class: 'stars', 'aria-label': `${stars} of ${total * 3} stars` }, h('i', {}, '★'), ` ${stars}/${total * 3}`)),
      h('div', { class: 'actions' }, go, h('button', { onclick: () => open(true), 'aria-describedby': `name-${g.id}` }, 'Free ride')));
    const root = h('section', { class: `half ${g.id}`, 'aria-labelledby': `name-${g.id}`, onclick: (e: Event) => { if (!(e.target as HTMLElement).closest('button')) open(); } }, about);
    stage.room = ROOM;
    // The side view leads the rider a little. Here they stand in the middle.
    stage.ahead = -0.25;
    return { stage, show: g.show(stage), root, about, go };
  }

  /** The page decides where the halves and the words are. The riders are drawn in what is left. */
  private fit(): void {
    const head = this.head.getBoundingClientRect(), box = this.halves.map((x) => x.root.getBoundingClientRect());
    const stacked = box[1].top > box[0].top + 1;
    this.halves.forEach((x, i) => {
      const b = box[i], a = x.about.getBoundingClientRect();
      const pane: Pane = { x: b.left, y: b.top, w: Math.max(1, b.width), h: Math.max(1, b.height) };
      x.stage.pane = pane;
      // With room to spare the words stand beside the foil, at the outer edge, and the riders meet in the middle.
      const beside = b.width > a.width + 300, words = b.bottom - a.top;
      x.stage.inset = beside ? (i ? -1 : 1) * a.width * 0.55 : 0;
      x.stage.cover = { top: stacked && i ? 8 : head.bottom - b.top, bottom: beside ? Math.max(b.height * 0.18, words - b.height * 0.06) : words + 8 };
    });
  }

  frame(dt: number, now: number): void {
    this.fit();
    for (const x of this.halves) x.show.frame(dt, now);
  }

  dispose(): void {
    this.offKey();
    for (const { show, stage } of this.halves) {
      show.dispose();
      stage.pane = null;
      stage.room = 1;
      stage.ahead = 0;
      stage.inset = 0;
      stage.cover = { top: 0, bottom: 0 };
    }
    this.host.ui.replaceChildren();
  }
}
