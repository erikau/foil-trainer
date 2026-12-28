import { stallSpeed } from '../../sim/foils.ts';
import type { LessonRun } from './run.ts';
import { DOCK_PLAN, STEP_TIME } from './run.ts';
import { wrap } from './lessons.ts';
import { holdKey, touch } from '../../engine/touch.ts';
import type { Input } from '../../engine/input.ts';
import { PumpMode, REST, pumpRing, pumpWord, type Mode, type Ring, type Word } from './cue.ts';
import { Dial } from './dial.ts';
import { GOLD, GREEN, INK, ORANGE, h, prep, tell } from './dom.ts';

/** Dock start: where the white line sits across the lane, and how many pixels a second takes. */
const LINE = 0.3, SCALE = 235;

export interface TouchHooks { input: Input; pause: () => void; tryIt: () => void }

const TOP = -0.05, LOW = -0.8;

export class Hud {
  readonly root: HTMLElement;
  private readonly el: Record<string, HTMLElement> = {};
  private readonly lane = h('canvas', { class: 'lane', 'aria-hidden': 'true' });
  private readonly dial: Dial;
  /** Eases the ring out and back in when the player keeps the beat alone. */
  private hide = 1;
  private lastDraw = 0;
  private readonly pumpMode = new PumpMode();
  /** Pump or glide right now. Null where the lesson doesn't switch between them. */
  mode: Mode | null = null;
  /** The map of rising water, one pixel per cell, scaled up when drawn. */
  private readonly cells = h('canvas', { width: 72, height: 14 });
  /** The same for the larger map in free ride, and the way that is up on it. */
  private readonly chartCells = h('canvas', { width: 64, height: 36 });
  private up = 0;
  private sayUntil = 0;
  private fixed: string;
  private shown = new Map<HTMLElement, string>();

  constructor(title: string, goal: string, keys: string, tip: string, demo: boolean, use: string[], hooks: TouchHooks) {
    const mk = (n: string, cls = n) => (this.el[n] = h('div', { class: cls }));
    this.fixed = tell(tip);
    const pad = touch.on && !demo;
    const press = h('div', { class: 'pad press', ...(pad ? { role: 'button', 'aria-label': 'Press down' } : {}) }, touch.on ? 'Press' : 'Space');
    this.dial = new Dial(pad ? holdKey(press, 'Space', hooks.input) : press);
    this.root = h('div', { class: 'hud' },
      // Holding anywhere on the water also counts as a press.
      pad && holdKey(h('div', { class: 'water-press' }), 'Space', hooks.input),
      h('div', { class: 'panel goal' },
        h('h2', {}, title), h('p', {}, goal),
        h('div', { class: 'bar' }, mk('fill')), mk('label'),
        demo && !touch.on && h('p', { class: 'demo' }, 'Demo. Press Enter to try it yourself.'),
        h('div', { class: 'touch-row' }, h('button', { class: 'pause', 'aria-label': 'Pause', onclick: hooks.pause }), demo && h('button', { class: 'go', onclick: hooks.tryIt }, 'Try it'))),
      h('div', { class: 'arrow-wrap' }, mk('arrow')),
      h('div', { class: 'panel gauges' },
        h('div', { class: 'gauge' }, h('span', { class: 'cap' }, 'Speed'),
          h('div', { class: 'track' }, mk('stallZone', 'zone bad'), mk('callZone', 'zone want'), mk('speedMark', 'mark')), mk('speedText', 'num')),
        h('div', { class: 'gauge' }, h('span', { class: 'cap' }, 'Height'),
          h('div', { class: 'track' }, mk('breachZone', 'zone bad top'), mk('touchZone', 'zone bad'), mk('band', 'zone want'), mk('heightMark', 'mark')), mk('heightText', 'num')),
        h('div', { class: 'gauge legs' }, h('span', { class: 'cap' }, 'Legs'), h('div', { class: 'track' }, mk('legs', 'level')), mk('legsText', 'num'))),
      h('div', { class: 'deck' }, h('div', { class: 'coach' }, mk('mode', 'mode'), mk('coach', 'line')),
        h('div', { class: 'cue-row' }, (this.el.panel = h('div', { class: 'panel rhythm' }, mk('cueText', 'cue-text'), this.lane)), !touch.on && this.dial.root),
        h('div', { class: 'keys' }, keys)),
      touch.on && this.pads(use, pad ? hooks.input : null));
    this.el.coach.setAttribute('role', 'status');
  }

  /** Without `input` (a demo) only the press button shows, as part of the cue. */
  private pads(use: string[], input: Input | null): HTMLElement {
    const key = (code: string, label: string, name: string) => (this.el[code] = holdKey(h('div', { class: 'pad', role: 'button', 'aria-label': name }, label), code, input!));
    const feet = use.includes('feet'), lean = use.includes('lean');
    // With nothing else to reach for, the press button goes in the middle, right below the rider.
    return h('div', { class: feet || lean ? 'pads' : 'pads solo' },
      (feet || lean) && h('div', { class: 'side-pads' },
        input && feet && h('div', { class: 'pair' }, key('KeyA', 'Back', 'Back foot'), key('KeyD', 'Front', 'Front foot')),
        input && lean && h('div', { class: 'pair' }, key('ArrowLeft', '◀', 'Lean left'), key('ArrowRight', '▶', 'Lean right'))),
      this.dial.root);
  }

  private text(n: string, v: string): void {
    const e = this.el[n];
    if (this.shown.get(e) !== v) { e.textContent = v; this.shown.set(e, v); }
  }
  say(text: string, now: number, seconds = 3.2): void { this.text('coach', tell(text)); this.sayUntil = now + seconds; }

  /** `rest` is the time since the last simulation step, so the lane moves evenly. */
  update(run: LessonRun, now: number, rest: number, alpha: number, zone: [number, number] | null): void {
    const { sim, view, dock } = run, s = sim.s, e = this.el;
    if (now > this.sayUntil) this.text('coach', view.hint ? tell(view.hint) : this.fixed);
    this.showMode(run, s.t + rest);
    // On the dock the foot buttons light up just before each foot lands.
    const landing = dock && dock.phase !== 'done' && dock.t + rest > DOCK_PLAN[dock.next].at - 0.12 ? DOCK_PLAN[dock.next].key : '';
    this.el.KeyA?.classList.toggle('want', view.want === -1 || landing === 'A');
    this.el.KeyD?.classList.toggle('want', view.want === 1 || landing === 'D');
    e.fill.style.transform = `scaleX(${Math.min(1, Math.max(0, view.progress))})`;
    e.fill.parentElement!.hidden = run.lesson.id === 'free';
    this.text('label', view.label);

    // Gauges ---------------------------------------------------------------
    const stall = stallSpeed(run.foil, run.mass), max = stall * 2.3, onDock = dock && dock.phase !== 'done';
    const pc = (v: number) => `${Math.min(100, Math.max(0, v * 100))}%`;
    e.stallZone.style.height = pc(stall / max);
    e.speedMark.style.bottom = pc((onDock ? 0 : s.speed) / max);
    this.text('speedText', `${((onDock ? 0 : s.speed) * 3.6).toFixed(0)} km/h`);
    e.callZone.hidden = !zone;
    if (zone) { e.callZone.style.bottom = pc((zone[0] * stall) / max); e.callZone.style.height = pc(((zone[1] - zone[0]) * stall) / max); }
    const y = (d: number) => (d - LOW) / (0 - LOW);
    e.breachZone.style.height = pc(1 - y(TOP - 0.03));
    e.touchZone.style.height = pc(0.1);
    e.heightMark.style.bottom = pc(y(view.level ? s.y : s.depth));
    this.text('heightText', `${Math.max(0, (s.depth + 0.8) * 100).toFixed(0)} cm`);
    e.band.hidden = !view.band;
    if (view.band) { e.band.style.bottom = pc(y(view.band[0])); e.band.style.height = pc(y(view.band[1]) - y(view.band[0])); }
    e.legs.style.height = pc(s.stamina);
    e.legs.classList.toggle('low', s.stamina < 0.25);
    this.text('legsText', `${(s.stamina * 100).toFixed(0)}%`);

    // Steering -------------------------------------------------------------
    const off = view.heading === undefined || view.hideArrow || !run.lesson.keys.includes('lean') ? 0 : wrap(view.heading - s.heading);
    e.arrow.classList.toggle('on', Math.abs(off) > 0.2);
    e.arrow.style.transform = `rotate(${off}rad)`;

    // Lane -----------------------------------------------------------------
    const dt = Math.min(0.1, now - this.lastDraw);
    this.lastDraw = now;
    // The lane is for things a ring can't show. The beat itself is on the press button.
    const chart = !!view.chart && !view.hideMap;
    const laneOn = !!onDock || run.lesson.id === 'glide' || (!view.hideMap && (!!view.wave || !!view.bump || chart));
    this.root.classList.toggle('with-chart', chart);
    e.panel.classList.toggle('in-zone', chart && !!view.zone);
    e.panel.hidden = !laneOn;
    // On the dock and in the glide the lane has the words, so on a phone it can sit closer to the button.
    const laneOnly = !!onDock || run.lesson.id === 'glide';
    this.root.classList.toggle('lane-only', laneOnly);
    this.dial.root.hidden = !touch.on && laneOnly;
    if (onDock) this.dockLane(run, rest);
    else if (run.lesson.id === 'glide') this.speedLane(run);
    else if (chart) this.chartLane(run, dt);
    else if (view.wave && !view.hideMap) this.waveLane(run, now);
    else if (view.bump && !view.hideMap) this.bumpLane(run);
    this.pressDial(run, s.t + rest, alpha, dt);
  }

  private showMode(run: LessonRun, t: number): void {
    const { lesson, view, dock } = run, now = this.pumpMode.update(run.rhythm, t);
    const both = !lesson.continuous && lesson.cues !== 'off' && lesson.id !== 'glide' && !view.noPump && !view.hideCues && !(dock && dock.phase !== 'done');
    this.mode = both ? now : null;
    this.el.mode.hidden = !this.mode;
    if (!this.mode) return;
    this.text('mode', this.mode === 'pump' ? 'Pump' : 'Glide');
    if (this.el.mode.dataset.mode !== this.mode) this.el.mode.dataset.mode = this.mode;
  }

  private word(text: string, cue: 'press' | 'light' | 'glide' | 'go'): void {
    this.text('cueText', text);
    if (this.el.cueText.dataset.cue !== cue) this.el.cueText.dataset.cue = cue;
  }

  private prep(): [CanvasRenderingContext2D, number, number] {
    const p = prep(this.lane), g = p[0];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 15px ${getComputedStyle(document.body).fontFamily}`;
    return p;
  }

  private line(g: CanvasRenderingContext2D, x: number, hh: number, pressed: boolean): void {
    g.globalAlpha = 1;
    if (pressed) { g.fillStyle = 'rgb(255 255 255 / .28)'; g.fillRect(x - 9, 0, 18, hh); }
    g.fillStyle = '#ffffff';
    g.fillRect(x - 2, 0, 4, hh);
  }

  /** The press button and its ring. `t` is the time to draw. */
  private pressDial(run: LessonRun, t: number, alpha: number, dt: number): void {
    const { rhythm, view, dock, lesson, sim } = run, s = sim.s;
    this.hide += ((view.hideCues ? 0 : 1) - this.hide) * Math.min(1, dt * 6);
    let ring: Ring = REST, word: Word | null = null, due = false, strength = 1;
    if (dock && dock.phase !== 'done') {
      // Each running step is a tap as the ring lands.
      const step = DOCK_PLAN[dock.next], left = step.at - (dock.t + t - s.t);
      due = dock.phase === 'ready' || (step.key === 'Space' && left <= 0);
      if (dock.phase !== 'ready' && step.key === 'Space' && left > 0) ring = { phase: 'close', k: Math.max(0, 1 - left / STEP_TIME), shown: false, open: true };
    } else if (lesson.id === 'glide') {
      const ratio = s.speed / sim.stall;
      due = run.tow.speed === 0 && ratio > 1.12 && ratio < 1.45;
    } else {
      strength = (view.hideCues ? 1 : alpha) * this.hide;
      ring = pumpRing(rhythm, t);
      due = ring.phase === 'hold' && !ring.shown && ring.open && !view.hideCues && alpha > 0;
      if (view.hideCues) word = { text: 'Your beat', tone: 'light' };
      else if (alpha > 0 && !(view.wave && ring.phase === 'rest' && !s.pressed)) word = pumpWord(rhythm, t, s.pressed);
    }
    if (s.over > 0.05 && lesson.id !== 'glide') word = { text: 'Let go!', tone: 'press' };
    this.dial.update({ ring, word, down: s.pressed, due, alpha: strength, mode: this.mode, off: !!view.noPump });
  }

  /** Lesson 1: speed runs down along the lane and into the band where a pump is due. */
  private speedLane(run: LessonRun): void {
    const s = run.sim.s, ratio = s.speed / run.sim.stall, off = run.tow.speed === 0;
    if (s.over > 0.05) this.word('Let go!', 'press');
    else this.word(off ? 'Gliding' : run.tow.pull > 8 ? 'Rope pulling' : 'Rope slack', off ? 'press' : 'glide');
    const [g, w, hh] = this.prep(), at = (q: number) => ((q - 0.85) / 1.05) * w, y = hh * 0.22, bh = hh * 0.46;
    g.fillStyle = 'rgb(255 122 61 / .45)';
    g.fillRect(0, y, at(1.04), bh);
    g.fillStyle = GREEN;
    g.fillRect(at(1.12), y, at(1.45) - at(1.12), bh);
    g.fillStyle = INK;
    g.fillText(touch.on ? 'Tap now' : 'Tap Space here', (at(1.12) + at(1.45)) / 2, y + bh / 2);
    g.fillStyle = '#ffffff';
    g.fillText('Stall', at(1.04) / 2, y + bh / 2);
    const x = Math.min(w - 4, Math.max(4, at(ratio)));
    this.line(g, x, hh, s.pressed);
    g.textAlign = x > w - 90 ? 'right' : 'left';
    g.fillText(`${(s.speed * 3.6).toFixed(0)} km/h`, x + (x > w - 90 ? -10 : 10), hh * 0.88);
  }

  /** The wave from the side, moving left to right, with the pocket in green and you on it. */
  private waveLane(run: LessonRun, now: number): void {
    const { p, rate, zone, caught } = run.view.wave!, soon = p + rate * 0.8;
    const ahead = p > zone[1] || (caught && soon > zone[1]), back = p < zone[0] || (caught && soon < zone[0]);
    if (run.sim.s.over > 0.05) this.word('Let go!', 'press');
    else if (!caught) this.word('Catch the wave', 'light');
    else this.word(ahead ? 'Too far ahead' : back ? 'Dropping back' : 'In the pocket', ahead || back ? 'press' : 'light');
    // From a little behind the crest to just past the trough in front.
    const [g, w, hh] = this.prep(), FROM = -0.22, TO = 0.95;
    const at = (q: number) => ((q - FROM) / (TO - FROM)) * w, top = (q: number) => hh * (0.52 - 0.3 * Math.cos(2 * Math.PI * q));
    const water = (a: number, b: number, fill: string) => {
      g.beginPath(); g.moveTo(at(a), hh);
      for (let i = 0; i <= 60; i++) { const q = a + ((b - a) * i) / 60; g.lineTo(at(q), top(q)); }
      g.lineTo(at(b), hh); g.closePath(); g.fillStyle = fill; g.fill();
    };
    water(FROM, TO, 'rgb(60 140 158 / .75)');
    water(zone[0], zone[1], GREEN);
    g.fillStyle = INK;
    g.fillText('Pocket', at((zone[0] + zone[1]) / 2) - 4, hh * 0.86);
    g.fillStyle = '#ffffff';
    if (w > 420) g.fillText('Trough', at(0.6), hh * 0.93);
    const x = Math.min(w - 12, Math.max(12, at(p))), y = top(Math.min(TO, Math.max(FROM, p))) - 11, off = ahead || back;
    // Which way you are drifting along the wave.
    const drift = Math.max(-1, Math.min(1, rate * 9)), len = Math.abs(drift) * 46;
    if (len > 7) {
      const d = Math.sign(drift), tip = x + d * (12 + len);
      g.strokeStyle = g.fillStyle = off ? ORANGE : '#ffffff'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(x + d * 12, y); g.lineTo(tip - d * 8, y); g.stroke();
      g.beginPath(); g.moveTo(tip, y); g.lineTo(tip - d * 10, y - 7); g.lineTo(tip - d * 10, y + 7); g.fill();
    }
    g.beginPath(); g.arc(x, y, off ? 10 + Math.sin(now * 8) : 9, 0, Math.PI * 2);
    g.fillStyle = off ? ORANGE : '#ffffff'; g.fill();
    g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke();
  }

  /** The water from above, the way it travels up. Green lifts you, and the ring is the next bump. */
  private bumpLane(run: LessonRun): void {
    const { sim } = run, s = sim.s, b = run.view.bump!, right = b.dz > 0;
    if (s.over > 0.05) this.word('Let go!', 'press');
    else if (b.state === 'ride') this.word('Ride it', 'light');
    else this.word(right ? 'Go right' : 'Go left', 'go');
    const [g, w, hh] = this.prep(), m = sim.waves.trains[0], L = (2 * Math.PI) / m.k;
    // Wide enough for the bumps on both sides, and from the crest behind you to the trough ahead.
    const WIDE = 2.3 * L, BACK = 0.3 * L, LONG = 0.75 * L, X = (z: number) => (0.5 + z / WIDE) * w, Y = (x: number) => (1 - (x + BACK) / LONG) * hh;
    const cw = this.cells.width, ch = this.cells.height, c = this.cells.getContext('2d')!, img = c.createImageData(cw, ch);
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const up = sim.waves.sample(s.x + (1 - (j + 0.5) / ch) * LONG - BACK, 0, s.z + ((i + 0.5) / cw - 0.5) * WIDE, s.t).w;
      const k = Math.min(1, Math.max(0, up / (m.w * L * 0.022)));
      img.data.set([40 + 94 * k, 110 + 117 * k, 128 + 34 * k, 255 * (0.35 + 0.65 * k)], (j * cw + i) * 4);
    }
    c.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.cells, 0, 0, w, hh);
    if (b.state !== 'ride') {
      // The ring sits on the part of the face that carries, and closes as the bump gets to its best.
      const r = Math.min(hh * 0.36, 13 + Math.max(0, b.dt) * 2.2), x = Math.min(w - r - 4, Math.max(r + 4, X(b.dz)));
      // Not orange: that means pump.
      g.strokeStyle = GOLD; g.lineWidth = 4;
      g.beginPath(); g.ellipse(x, Y(0), r * 1.5, r, 0, 0, Math.PI * 2); g.stroke();
    }
    g.save();
    g.translate(X(0), Y(0)); g.rotate(s.heading);
    g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath();
    g.fillStyle = '#ffffff'; g.fill();
    g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
    g.restore();
  }

  /**
   * The waves around you from above, at the same scale both ways. Green carries you, exactly where the water is tinted.
   * Lighter water is a crest. Up is the way the waves travel, or your own way where you ride both in and out.
   */
  private chartLane(run: LessonRun, dt: number): void {
    const { sim, view } = run, s = sim.s, v = view.chart!;
    if (s.over > 0.05) this.word('Let go!', 'press'); else this.word(v.word, v.tone);
    const [g, w, hh] = this.prep(), m = sim.waves.trains[0], L = (2 * Math.PI) / m.k, px = hh / (1.3 * L);
    this.up += wrap((v.turn ? s.heading : 0) - this.up) * Math.min(1, dt * 2.5);
    const cos = Math.cos(this.up), sin = Math.sin(this.up);
    const cw = this.chartCells.width, ch = this.chartCells.height, c = this.chartCells.getContext('2d')!, img = c.createImageData(cw, ch);
    const high = sim.waves.trains.reduce((a, b) => a + b.a, 0) || 1;
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const right = (((i + 0.5) / cw - 0.5) * w) / px, on = ((0.5 - (j + 0.5) / ch) * hh) / px;
      const q = sim.waves.sample(s.x + on * cos - right * sin, 0, s.z + on * sin + right * cos, s.t);
      const f = Math.min(1, Math.max(0, (q.w - 0.08) / 0.37)), k = f * f * (3 - 2 * f), top = 1 + 0.45 * (q.eta / high);
      img.data.set([34 * top + (134 - 34 * top) * k, 98 * top + (227 - 98 * top) * k, 118 * top + (162 - 118 * top) * k, 255], (j * cw + i) * 4);
    }
    c.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.chartCells, 0, 0, w, hh);
    if (v.target) {
      const { ahead, side } = v.target, r = Math.min(17, hh * 0.15), edge = (q: number, size: number) => Math.min(size - r - 5, Math.max(r + 5, q));
      const x = edge(w / 2 + (side * cos - ahead * sin) * px, w), y = edge(hh / 2 - (ahead * cos + side * sin) * px, hh);
      for (const [color, width] of [[INK, 7], [GOLD, 4]] as const) { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); }
    }
    g.save();
    g.translate(w / 2, hh / 2); g.rotate(s.heading - this.up);
    g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath();
    g.fillStyle = '#ffffff'; g.fill();
    g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
    g.restore();
  }

  /** The dock start as one timeline: steps, back foot, front foot. */
  private dockLane(run: LessonRun, rest: number): void {
    const d = run.dock!, t = d.phase === 'ready' ? 0 : d.t + rest, step = DOCK_PLAN[d.next];
    this.word(d.phase === 'ready' ? tell('Tap Space to run') : step.key === 'Space' ? 'Step' : step.key === 'A' ? 'Back foot' : 'Front foot', 'press');
    const [g, w, hh] = this.prep(), x0 = w * LINE, y = hh * 0.2, bh = hh * 0.5;
    DOCK_PLAN.forEach((p, i) => {
      const bw = p.key === 'Space' ? 58 : touch.on ? 47 : 36, name = touch.on ? { Space: 'Press', A: 'Back', D: 'Front' }[p.key] : p.key, x = x0 + (p.at - t) * SCALE;
      g.globalAlpha = i < d.next ? 0.35 : 1;
      g.fillStyle = i < d.next ? GREEN : ORANGE;
      g.beginPath(); g.roundRect(x - bw / 2, y, bw, bh, 7); g.fill();
      g.fillStyle = INK;
      g.fillText(name, x, y + bh / 2 + 1);
    });
    this.line(g, x0, hh, false);
  }
}
