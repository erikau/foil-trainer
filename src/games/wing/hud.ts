import type { Input } from '../../engine/input.ts';
import { h } from '../../engine/dom.ts';
import { holdKey, touch } from '../../engine/touch.ts';
import { KNOT } from '../../sim/wind.ts';
import { HOLD } from '../../sim/wing.ts';
import { drawDial } from './dial.ts';
import { sheetCue, windAngle, wrap, type WingKey } from './lessons.ts';
import type { WingInput, WingRun } from './run.ts';
import { forFingers } from './words.ts';

export interface HudHooks { input: Input; pause: () => void; tryIt: () => void }
export const tell = (text: string): string => (touch.on ? forFingers(text) : text);

const TOP = -0.05, LOW = -0.95;
/** Each control: the key, its name on a small button, and in full. */
const PADS: Record<WingKey, [string, string, string, string][]> = {
  lean: [['ArrowLeft', '←', 'Left', 'Turn left'], ['ArrowRight', '→', 'Right', 'Turn right']],
  feet: [['KeyA', 'A', 'Back', 'Back foot'], ['KeyD', 'D', 'Front', 'Front foot']],
  sheet: [['KeyS', 'S', 'Let out', 'Let the back hand out'], ['KeyW', 'W', 'Pull in', 'Pull the back hand in']],
  lift: [['KeyE', 'E', 'Wing up', 'Hold the wing overhead']],
  space: [['Space', 'Space', 'Press', 'Press down']],
};

export class WingHud {
  readonly root: HTMLElement;
  private readonly el: Record<string, HTMLElement> = {};
  private readonly pads: Record<string, HTMLElement> = {};
  private readonly dial = h('canvas', { class: 'wind-dial', 'aria-hidden': 'true' });
  private readonly fixed: string;
  private sayUntil = 0;
  private readonly shown = new Map<HTMLElement, string>();

  constructor(run: WingRun, demo: boolean, hooks: HudHooks) {
    const { lesson } = run, mk = (n: string, cls = n) => (this.el[n] = h('div', { class: cls }));
    this.fixed = tell(lesson.tip);
    const live = touch.on && !demo;
    const pad = (k: WingKey) => PADS[k].map(([code, key, name, full]) => {
      const e = h('div', { class: 'pad', ...(live ? { role: 'button', 'aria-label': full } : {}) }, touch.on ? name : h('b', {}, key), touch.on ? null : h('span', {}, name));
      return (this.pads[code] = live ? holdKey(e, code, hooks.input) : e);
    });
    const group = (...keys: WingKey[]) => keys.filter((k) => lesson.keys.includes(k)).map((k) => h('div', { class: 'pair' }, ...pad(k)));
    const gauge = (cap: string, id: string, ...zones: HTMLElement[]) => h('div', { class: `gauge ${id}` }, h('span', { class: 'cap' }, cap), h('div', { class: 'track' }, ...zones, mk(`${id}Mark`, 'mark')), mk(`${id}Text`, 'num'));
    const controls = h('div', { class: 'wing-pads' }, h('div', { class: 'side-pads' }, ...group('feet', 'lean')), h('div', { class: 'side-pads' }, ...group('lift', 'space', 'sheet')));
    const wind = h('div', { class: 'panel wind' }, mk('windText', 'wind-text'), this.dial, mk('word', 'wind-word'));
    this.root = h('div', { class: 'hud wing-hud' },
      h('div', { class: 'panel goal' }, h('h2', {}, lesson.title), h('p', {}, lesson.goal),
        lesson.id !== 'free' && h('div', { class: 'bar' }, mk('fill')), mk('label'),
        demo && !touch.on && h('p', { class: 'demo' }, 'Demo. Press Enter to try it yourself.'),
        h('div', { class: 'touch-row' }, h('button', { class: 'pause', 'aria-label': 'Pause', onclick: hooks.pause }), demo && h('button', { class: 'go', onclick: hooks.tryIt }, 'Try it'))),
      h('div', { class: 'arrow-wrap' }, mk('arrow')),
      h('div', { class: 'panel gauges' },
        !lesson.land && gauge('Speed', 'speed', mk('stallZone', 'zone bad')),
        !lesson.land && gauge('Height', 'height', mk('breachZone', 'zone bad top'), mk('band', 'zone want')),
        gauge('Pull', 'pull', mk('overZone', 'zone bad top'), mk('pullBand', 'zone want'))),
      h('div', { class: 'deck' },
        h('div', { class: 'coach' }, mk('coach', 'line')),
        !touch.on && h('div', { class: 'wind-row' }, wind, controls),
        h('div', { class: 'keys' }, 'C camera  ·  R restart  ·  M sound  ·  Esc pause')),
      // Thumbs need the bottom of the screen, so the dial goes up to the other instruments.
      touch.on && wind, touch.on && !demo && controls);
    this.el.coach.setAttribute('role', 'status');
  }

  private text(n: string, v: string): void {
    const e = this.el[n];
    if (e && this.shown.get(e) !== v) { e.textContent = v; this.shown.set(e, v); }
  }
  say(text: string, now: number, seconds = 3.4): void { this.text('coach', tell(text)); this.sayUntil = now + seconds; }

  update(run: WingRun, input: WingInput, now: number): void {
    const { sim, wing, view, lesson, wind } = run, s = sim.s, w = wing.s, e = this.el, want = view.want ?? {};
    if (now > this.sayUntil) this.text('coach', view.hint ? tell(view.hint) : this.fixed);
    this.text('label', view.label);
    if (e.fill) e.fill.style.transform = `scaleX(${Math.min(1, Math.max(0, view.progress))})`;

    const pc = (v: number) => `${Math.min(100, Math.max(0, v * 100))}%`;
    if (!lesson.land) {
      const max = sim.stall * 4;
      e.stallZone.style.height = pc(sim.stall / max);
      e.speedMark.style.bottom = pc(s.speed / max);
      this.text('speedText', `${(s.speed / KNOT).toFixed(0)} kn`);
      const y = (d: number) => (d - LOW) / (0 - LOW);
      e.breachZone.style.height = pc(1 - y(TOP - 0.03));
      e.heightMark.style.bottom = pc(y(s.depth));
      this.text('heightText', s.air ? 'Air' : `${Math.max(0, (s.depth + 0.8) * 100).toFixed(0)} cm`);
      e.band.hidden = !view.band;
      if (view.band) { e.band.style.bottom = pc(y(view.band[0])); e.band.style.height = pc(y(view.band[1]) - y(view.band[0])); }
    }
    // The scale ends a little above what a rider can hold.
    const top = HOLD * 1.3;
    e.overZone.style.height = pc(1 - HOLD / top);
    e.pullMark.style.bottom = pc(Math.max(w.lean, w.share * 0.9) / top);
    this.text('pullText', `${(w.pull / 9.81).toFixed(0)} kg`);
    e.pullBand.hidden = !view.pull;
    if (view.pull) { e.pullBand.style.bottom = pc(view.pull[0] / top); e.pullBand.style.height = pc((view.pull[1] - view.pull[0]) / top); }

    const steers = lesson.keys.includes('lean') && view.heading !== undefined, off = steers ? wrap(view.heading! - s.heading) : 0;
    e.arrow.classList.toggle('on', Math.abs(off) > 0.2);
    e.arrow.style.transform = `rotate(${off}rad)`;

    const hand = lesson.keys.includes('sheet'), cue = want.lift ? 0 : want.sheet ?? (view.pull ? (w.share > view.pull[1] ? -1 : w.share < view.pull[0] ? (w.stall > 0.35 ? -1 : 1) : 0) : sheetCue(wing));
    drawDial(this.dial, { wing, wind: windAngle(sim, wind), aim: steers ? off : null, sheet: hand, land: !!lesson.land, gusts: { wind, x: s.x, z: s.z, heading: s.heading, t: s.t } });
    const gust = wind.untilGust(s.x, s.z, Math.cos(s.heading) * s.speed, Math.sin(s.heading) * s.speed, s.t), kn = `${(wind.speed * wind.strength(s.x, s.z, s.t) / KNOT).toFixed(0)} kn`;
    this.text('windText', gust === 0 ? `Gust, ${kn}` : gust === null ? `Wind ${kn}` : `${touch.on ? '' : `Wind ${kn}, `}${touch.on ? 'Gust' : 'gust'} in ${Math.ceil(gust)} s`);
    e.windText.classList.toggle('gust', gust !== null);
    e.windText.classList.toggle('now', gust === 0);
    const [word, tone] = want.lift && w.up < 0.6 ? ['Wing up', 'do'] : !want.lift && w.up > 0.4 && lesson.id !== 'free' ? ['Wing down', 'do'] : w.up > 0.5 ? ['Overhead', 'calm']
      : w.backed > 0.1 ? ['Backwinded', 'do'] : cue > 0 ? [hand ? 'Pull in' : 'Fluttering', 'do'] : cue < 0 ? [hand ? 'Let out' : 'Stalled', 'do'] : w.flutter > 0.35 ? ['Fluttering', 'calm'] : ['Pulling well', 'good'];
    this.text('word', word);
    if (e.word.dataset.tone !== tone) e.word.dataset.tone = tone;

    const down: Record<string, boolean> = { KeyW: input.sheet > 0, KeyS: input.sheet < 0, KeyE: input.lift, KeyA: input.foot < 0, KeyD: input.foot > 0, ArrowLeft: input.lean < 0, ArrowRight: input.lean > 0, Space: input.press };
    const due: Record<string, boolean> = { KeyW: hand && cue > 0, KeyS: hand && cue < 0, KeyE: !!want.lift, KeyA: want.foot === -1, KeyD: want.foot === 1, ArrowLeft: off < -0.25, ArrowRight: off > 0.25, Space: !!want.press };
    for (const [code, pad] of Object.entries(this.pads)) { pad.classList.toggle('held', down[code]); pad.classList.toggle('want', due[code] && !down[code]); }
  }
}
