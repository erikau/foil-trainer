import * as THREE from 'three';
import { WaveMarks } from '../../engine/marks.ts';
import { Rope } from '../../engine/rope.ts';
import { RiderView } from '../../engine/rider.ts';
import type { CameraMode } from '../../engine/stage.ts';
import { Stepper } from '../../engine/stepper.ts';
import { Store } from '../../engine/store.ts';
import { FOILS, foilById, stallSpeed } from '../../sim/foils.ts';
import type { GameInstance, GameModule, Host } from '../registry.ts';
import { Bot, STEADY } from './bot.ts';
import { FALLS } from './coach.ts';
import { FREE_DEFAULTS, SEAS, SEA_NOTES, freeRide, type FreeOptions } from './free.ts';
import logo from '../../brand/logo.svg';
import { touch } from '../../engine/touch.ts';
import { FootGuide } from './guide.ts';
import { h, tell } from './dom.ts';
import type { Mode } from './cue.ts';
import { Hud } from './hud.ts';
import { LAB_TESTS, LabRun, type LabTest } from './lab.ts';
import { ADVICE, LESSONS, lessonFoils, nextFoil, type Lesson } from './lessons.ts';
import { DOCK_LENGTH, DOCK_PLAN, LessonRun } from './run.ts';

interface Save { weight: number; stars: Record<string, Record<string, number>>; muted: boolean; openAll: boolean }
type Tab = 'lessons' | 'lab' | 'free';

class PumpGame implements GameInstance {
  private readonly host: Host;
  private readonly store = new Store<Save>('foil-trainer/pump', { weight: 75, stars: {}, muted: false, openAll: false }, (d) => ({
    weight: Number.isFinite(d.weight) ? Math.min(120, Math.max(45, d.weight)) : 75,
    stars: d.stars && typeof d.stars === 'object' ? d.stars : {}, muted: !!d.muted, openAll: !!d.openAll,
  }));
  private readonly stepper = new Stepper();
  private tab: Tab = 'lessons';
  private settings = false;
  private more = false;
  private pick = 0;
  private foil = '1600';
  private free: FreeOptions = { ...FREE_DEFAULTS };
  private labPick: { a: string; b: string; test: LabTest } = { a: '1600', b: '600', test: 'glide' };

  private run!: LessonRun;
  private rider!: RiderView;
  private bot: Bot | null = null;
  private lab: LabRun | null = null;
  private hud: Hud | null = null;
  private overlay: HTMLElement | null = null;
  private mode: 'menu' | 'play' | 'paused' | 'over' | 'lab' = 'menu';
  private camera: CameraMode = 'side';
  private fall = 0;
  private overAt = 0;
  private now = 0;
  private lastCue = '';
  private lastMode: Mode | null = null;
  private lastPumps = 0;
  private lastShown = 0;
  private rope: Rope | null = null;
  private guide: FootGuide | null = null;
  private marks: WaveMarks | null = null;
  private wasWet = false;
  private wasOver = false;
  private fitAt = 0;
  private gates: THREE.Mesh[] = [];
  private offKey: () => void;

  constructor(host: Host) {
    this.host = host;
    host.sound.setMuted(this.store.data.muted);
    this.offKey = host.input.onKey((c) => this.key(c));
    host.input.onBlur = () => { if (this.mode === 'play') this.pause(); };
    const next = LESSONS.findIndex((l) => !this.passed(l));
    this.pick = next < 0 ? 0 : next;
    this.menu();
  }

  dispose(): void {
    this.offKey();
    this.host.input.onBlur = null;
    this.clearScene();
    this.host.ui.replaceChildren();
  }

  // --- Progress ------------------------------------------------------------
  private stars(l: Lesson, foil: string): number { return this.store.data.stars[l.id]?.[foil] ?? 0; }
  private passed(l: Lesson): boolean { return Object.values(this.store.data.stars[l.id] ?? {}).some((n) => n > 0); }
  private open(i: number): boolean { return i === 0 || this.store.data.openAll || this.passed(LESSONS[i]) || this.passed(LESSONS[i - 1]); }
  private foilOpen(l: Lesson, id: string): boolean {
    if (this.store.data.openAll || id === '1600' || id === '2000' || this.stars(l, id) > 0) return true;
    return l.foils.some((f) => nextFoil(l, f) === id && this.stars(l, f) > 0);
  }

  // --- Scene ---------------------------------------------------------------
  private clearScene(): void {
    this.rider?.dispose();
    this.rope?.dispose();
    this.rope = null;
    this.guide?.dispose();
    this.guide = null;
    this.marks?.dispose();
    this.marks = null;
    this.lab?.sides.forEach((s) => s.view?.dispose());
    this.lab = null;
    this.gates = [];
    this.host.stage.clearProps();
    this.host.stage.gap = 0;
  }

  private prepare(lesson: Lesson, foil: string): void {
    this.clearScene();
    this.run = new LessonRun(lesson, foilById(foil), this.store.data.weight);
    this.rider = new RiderView(foilById(foil));
    this.host.stage.scene.add(this.rider.group);
    if (lesson.tow) { this.rope = new Rope(); this.host.stage.scene.add(this.rope.mesh); }
    if (lesson.footGuide) { this.guide = new FootGuide(touch.on); this.host.stage.scene.add(this.guide.group); }
    if (lesson.id === 'free') { this.marks = new WaveMarks(); this.host.stage.scene.add(this.marks.group); }
    this.host.stage.resetCamera();
    this.stepper.reset();
    this.camera = lesson.view;
    this.host.stage.ahead = lesson.ahead ?? 0;
    this.fall = 0;
    this.lastCue = '';
    this.lastMode = null;
    this.lastPumps = this.lastShown = 0;
    this.wasWet = this.wasOver = false;
    if (lesson.dockStart || lesson.course?.dock) this.buildDock(lesson.dockStart ? 0 : -3);
    lesson.course?.gates.forEach((g) => {
      const buoy = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.7, 20), new THREE.MeshStandardMaterial({ color: 0xff6a2b, roughness: 0.5 }));
      buoy.position.set(g.x, 0.6, g.z);
      this.host.stage.props.add(buoy);
      this.gates.push(buoy);
    });
  }

  private buildDock(end: number): void {
    const wood = () => new THREE.MeshStandardMaterial({ color: 0x9a7b5c, roughness: 0.9 });
    const len = DOCK_LENGTH + 5;
    for (let i = 0; i < len / 0.25; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 1.5), wood());
      p.position.set(end - 0.5 - i * 0.25, 0.58, -1.15);
      this.host.stage.props.add(p);
    }
    for (let i = 0; i < 4; i++) for (const z of [-0.5, -1.8]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 12), wood());
      p.position.set(end - 0.7 - i * 2.8, -0.95, z);
      this.host.stage.props.add(p);
    }
  }

  // --- Menu ----------------------------------------------------------------
  private menu(): void {
    this.mode = 'menu';
    this.host.input.capture = false;
    this.hud = null;
    this.overlay = null;
    // A rider pumps along behind the menu.
    this.prepare({ ...freeRide({ ...FREE_DEFAULTS, fresh: true }), keys: [] }, this.tab === 'lessons' ? this.foil : '1600');
    this.bot = new Bot(3, STEADY);
    this.renderMenu();
    this.showPick();
  }

  /** Redraws the menu. `anchor` is the id of an element that should stay where it is on screen. */
  private renderMenu(anchor?: string): void {
    const at = (id?: string) => (id ? document.getElementById(id)?.getBoundingClientRect().top : undefined);
    const scroll = this.host.ui.querySelector('.body')?.scrollTop ?? 0, before = at(anchor), focus = document.activeElement?.id;
    const tab = (id: Tab, name: string) => h('button', { id: `tab-${id}`, class: 'tab', 'aria-pressed': String(this.tab === id), onclick: () => { this.tab = id; this.renderMenu(); this.host.ui.querySelector('.body')!.scrollTop = 0; this.showPick(); } }, name);
    const body = h('div', { class: 'body' }, ...(this.tab === 'lessons' ? this.lessonsTab() : this.tab === 'lab' ? this.labTab() : this.freeTab()), this.credit());
    const panel = h('div', { class: 'menu' },
      h('header', { class: 'brand' },
        h('img', { src: logo, alt: '', width: 96, height: 96 }),
        h('div', {}, h('h1', {}, 'Pump Foil Trainer'), h('p', {}, 'Learn the timing of pump foiling', h('span', {}, ', from your first glide to a 2 km downwind run.')))),
      h('nav', { 'aria-label': 'Sections' }, tab('lessons', 'Lessons'), tab('free', 'Free ride'), tab('lab', 'Foil lab')),
      body, this.settingsBar());
    this.host.ui.replaceChildren(panel);
    // The menu is rebuilt on every choice, so keep the reader's place and the keyboard's.
    body.scrollTop = scroll;
    if (before !== undefined) body.scrollTop += (at(anchor) ?? before) - before;
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    const beside = innerWidth - panel.offsetWidth;
    this.host.stage.inset = beside > 200 ? panel.offsetWidth : 0;
  }

  /** Scrolls the list just enough to show the open lesson, from its title if it is taller than the list. */
  private showPick(): void {
    const body = this.host.ui.querySelector('.body'), card = body?.querySelector('.open');
    if (!body || !card) return;
    const b = body.getBoundingClientRect(), c = card.getBoundingClientRect();
    if (c.top < b.top) body.scrollTop += c.top - b.top - 8;
    else if (c.bottom > b.bottom) body.scrollTop += Math.min(c.bottom - b.bottom, c.top - b.top) - 8;
  }

  /** Who made this, at the end of every tab. */
  private credit(): HTMLElement {
    return h('p', { class: 'credit' }, 'Created by Erik Tveitnes · ',
      h('a', { id: 'linkedin', href: 'https://www.linkedin.com/in/erik-tveitnes/', target: '_blank', rel: 'noopener', 'aria-label': 'Erik Tveitnes on LinkedIn (opens in a new tab)' }, 'LinkedIn'));
  }

  private settingsBar(): HTMLElement {
    const d = this.store.data, sound = () => (d.muted ? 'sound off' : 'sound on');
    const sum = h('span', {}), update = () => { sum.textContent = `${d.weight} kg, ${sound()}`; kg.value = `${d.weight} kg`; };
    const kg = h('output', {});
    const check = (id: string, name: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'check' }, h('input', { id, type: 'checkbox', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), name);
    const box = h('details', { class: 'settings', open: this.settings, ontoggle: () => { this.settings = box.open; } },
      h('summary', { id: 'settings' }, h('b', {}, 'Settings'), sum),
      h('div', {},
        h('label', { class: 'weight' }, 'Your weight', h('input', { id: 'weight', type: 'range', min: 45, max: 120, value: d.weight, oninput: (e: Event) => { d.weight = Number((e.target as HTMLInputElement).value); update(); this.store.save(); }, onchange: () => this.renderMenu() }), kg),
        check('sound', 'Sound', !d.muted, () => { this.toggleMute(); update(); }),
        check('all', 'Unlock all lessons and foils', d.openAll, (v) => { d.openAll = v; this.store.save(); this.renderMenu(); })));
    update();
    return box;
  }
  private toggleMute(): void {
    this.store.data.muted = !this.store.data.muted;
    this.store.save();
    this.host.sound.setMuted(this.store.data.muted);
  }

  private starText(n: number): HTMLElement {
    return h('span', { class: 'stars', 'aria-label': `${n} of 3 stars` }, h('i', {}, '★'.repeat(n)), '★'.repeat(3 - n));
  }

  private lock(): HTMLElement { return h('span', { class: 'lock', role: 'img', 'aria-label': 'Locked' }); }

  /** The list of lessons. The chosen one opens in place, with its instructions and the start button. */
  private lessonsTab(): HTMLElement[] {
    const chosen = LESSONS[this.pick];
    if (!chosen.foils.includes(this.foil) || !this.foilOpen(chosen, this.foil)) this.foil = '1600';
    return [h('ol', { class: 'lessons' }, ...LESSONS.map((l, i) => {
      const on = i === this.pick, ok = this.open(i), id = `lesson-${l.id}`;
      const best = Math.max(0, ...Object.values(this.store.data.stars[l.id] ?? {}));
      const row = h('button', { id, class: 'lesson', 'aria-expanded': String(on), disabled: !ok, onclick: () => { if (on) return; this.pick = i; this.more = false; this.renderMenu(id); this.showPick(); } },
        h('span', { class: 'n' }, String(i + 1)), h('span', { class: 't' }, l.title), ok ? this.starText(best) : this.lock());
      return h('li', { class: on ? 'open' : '' }, row, on && this.lessonCard(l, i));
    }))];
  }

  private lessonCard(l: Lesson, i: number): HTMLElement {
    const f = foilById(this.foil);
    const foils = h('div', { class: 'foils', role: 'group', 'aria-label': 'Foil size' }, ...lessonFoils(l).map((x) => {
      const ok = this.foilOpen(l, x.id);
      return h('button', { id: `foil-${x.id}`, 'aria-pressed': String(x.id === this.foil), disabled: !ok, title: ok ? x.character : 'Pass this lesson on the next bigger foil first', onclick: () => { this.foil = x.id; this.renderMenu(); } },
        h('b', {}, x.name), ok ? this.starText(this.stars(l, x.id)) : this.lock());
    }));
    const more = h('details', { class: 'more', open: this.more, ontoggle: () => { this.more = more.open; } },
      h('summary', { id: 'more' }, 'More about this lesson'), ...l.briefing.map((p) => h('p', {}, tell(p))));
    return h('div', { class: 'card-body' },
      h('p', { class: 'goal-line' }, `Goal: ${l.goal[0].toLowerCase()}${l.goal.slice(1)}`),
      h('ul', { class: 'steps' }, ...l.steps.map((p) => h('li', {}, tell(p)))),
      h('dl', { class: 'aims' }, h('dt', {}, this.starText(2)), h('dd', {}, l.stars[0]), h('dt', {}, this.starText(3)), h('dd', {}, l.stars[1])),
      more,
      h('div', { class: 'pick-foil' }, h('h3', {}, 'Foil size, cm²'), foils,
        h('p', { class: 'char' }, `${f.character} Flies from about ${(stallSpeed(f, this.store.data.weight) * 3.6).toFixed(0)} km/h.`)),
      h('div', { class: 'cta' },
        h('button', { class: 'go play', onclick: () => this.start(l, this.foil) }, `Start lesson ${i + 1}`),
        h('button', { onclick: () => this.start(l, this.foil, true) }, 'Watch demo')));
  }

  private choice<T extends string>(name: string, options: [T, string][], value: T, set: (v: T) => void): HTMLElement {
    return h('div', { class: 'row' }, h('span', {}, name), h('div', { class: 'seg', role: 'group', 'aria-label': name },
      ...options.map(([v, t]) => h('button', { id: `${name}-${v}`, 'aria-pressed': String(v === value), onclick: () => { set(v); this.renderMenu(); } }, t))));
  }

  private labTab(): HTMLElement[] {
    const ids = FOILS.map((f) => [f.id, f.name] as [string, string]), L = this.labPick;
    return [h('section', { class: 'detail' }, h('h2', {}, 'Compare two foils'),
      h('p', {}, 'Same rider, same water, two foils side by side. Watch how speed, height and distance differ.'),
      this.choice('Orange', ids, L.a, (v) => { L.a = v; }), this.choice('Blue', ids, L.b, (v) => { L.b = v; }),
      this.choice('Test', LAB_TESTS.map((t) => [t.id, t.name] as [LabTest, string]), L.test, (v) => { L.test = v; }),
      h('p', { class: 'char' }, LAB_TESTS.find((t) => t.id === L.test)!.what),
      h('div', { class: 'cta' }, h('button', { class: 'go play', onclick: () => this.startLab() }, 'Run the test')))];
  }

  private freeTab(): HTMLElement[] {
    const o = this.free;
    const check = (k: 'guide' | 'trim' | 'cues' | 'tint' | 'fresh' | 'slow', name: string) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o[k], onchange: (e: Event) => { o[k] = (e.target as HTMLInputElement).checked; } }), name);
    return [h('section', { class: 'detail' }, h('h2', {}, 'Free ride'), h('p', {}, 'Pick your water and practise anything you like.'),
      this.choice('Foil', FOILS.map((f) => [f.id, f.name] as [string, string]), this.foil, (v) => { this.foil = v; }),
      this.choice('Water', Object.entries(SEAS) as [FreeOptions['sea'], string][], o.sea, (v) => { o.sea = v; }),
      h('p', { class: 'char' }, SEA_NOTES[o.sea]),
      o.sea !== 'flat' && h('label', { class: 'row' }, h('span', {}, 'Wave size'), h('input', { type: 'range', min: 10, max: 100, value: o.size, oninput: (e: Event) => { o.size = Number((e.target as HTMLInputElement).value); } })),
      h('div', { class: 'checks' }, o.sea !== 'flat' && check('guide', 'Show the map and what to catch'), check('trim', 'Trim the nose for me'), check('cues', 'Show the timing ring'), check('tint', 'Tint rising water'), check('fresh', 'Legs never tire'), check('slow', 'Slow motion')),
      h('div', { class: 'cta' }, h('button', { class: 'go play', onclick: () => this.start(freeRide(o), this.foil) }, 'Start free ride')))];
  }

  // --- Playing -------------------------------------------------------------
  private start(lesson: Lesson, foil: string, demo = false): void {
    this.host.sound.unlock();
    this.prepare(lesson, foil);
    this.bot = demo ? new Bot(1 + Math.floor(Math.random() * 6), { delay: 0, jitter: 0.02 }) : null;
    const names = { space: 'Space: hold to press, release to go light', feet: 'A back foot, D front foot', lean: '← and →: lean' };
    this.hud = new Hud(lesson.title, lesson.goal, [...lesson.keys.map((k) => names[k]), 'C camera', 'R restart', 'Esc pause'].join('  ·  '), lesson.tip, demo, lesson.keys, { input: this.host.input, pause: () => this.key('Escape'), tryIt: () => this.start(lesson, foil) });
    this.overlay = null;
    this.host.ui.replaceChildren(this.hud.root);
    this.host.stage.inset = 0;
    (document.activeElement as HTMLElement | null)?.blur();
    this.host.input.clear();
    this.host.input.capture = true;
    this.mode = 'play';
  }
  private again(): void { this.start(this.run.lesson, this.run.foil.id, !!this.bot); }

  private startLab(): void {
    this.host.sound.unlock();
    this.clearScene();
    const L = this.labPick;
    this.lab = new LabRun(L.a, L.b, this.store.data.weight, L.test);
    this.lab.sides.forEach((s, i) => { s.view = new RiderView(foilById(s.foil), i ? 0x3aa7e0 : 0xff6a2b); this.host.stage.scene.add(s.view.group); });
    this.host.stage.resetCamera();
    this.host.stage.ahead = 0;
    this.host.stage.inset = 0;
    this.stepper.reset();
    this.mode = 'lab';
    this.overlay = null;
    this.host.input.capture = true;
    this.host.ui.replaceChildren(h('div', { class: 'hud' }, h('div', { class: 'panel lab' }), h('button', { class: 'leave', onclick: () => this.menu() }, 'Back')));
  }

  private show(...kids: (Node | string)[]): void {
    this.overlay?.remove();
    this.overlay = h('div', { class: 'overlay' }, h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', tabindex: -1 }, ...kids));
    this.host.ui.append(this.overlay);
    this.host.input.capture = false;
    // Focus the card, not a button: a late pump on Space must not click anything.
    const card = this.overlay.querySelector<HTMLElement>('.card')!;
    card.focus();
    // The same goes for a finger still tapping the beat.
    if (touch.on) { card.inert = true; setTimeout(() => { card.inert = false; }, 450); }
  }

  private pause(): void {
    this.mode = 'paused';
    this.show(h('h2', {}, 'Paused'), h('p', {}, this.run.lesson.goal), h('div', { class: 'actions' },
      h('button', { class: 'go', onclick: () => this.resume() }, 'Continue'), h('button', { onclick: () => this.again() }, 'Restart'),
      h('button', { onclick: () => { this.resume(); this.key('KeyC'); } }, 'Switch view'), h('button', { onclick: () => this.menu() }, 'Menu')));
  }
  private resume(): void {
    this.overlay?.remove();
    this.overlay = null;
    this.host.input.clear();
    this.host.input.capture = true;
    this.mode = 'play';
  }

  private key(code: string): void {
    if (code === 'KeyM' && this.mode !== 'menu') this.toggleMute();
    if (code === 'Escape') {
      if (this.mode === 'play') this.pause();
      else if (this.mode === 'paused') this.resume();
      else if (this.mode === 'over' || this.mode === 'lab') this.menu();
      return;
    }
    if (code === 'Enter' && this.overlay && document.activeElement?.tagName !== 'BUTTON') { this.overlay.querySelector<HTMLButtonElement>('.go')?.click(); return; }
    if (this.mode === 'play' && this.bot && code === 'Enter') { this.start(this.run.lesson, this.run.foil.id); return; }
    if (code === 'KeyR' && (this.mode === 'play' || this.mode === 'over' || this.mode === 'paused')) this.again();
    if (code === 'KeyC' && this.mode === 'play') { this.camera = this.camera === 'side' ? 'chase' : 'side'; this.host.stage.resetCamera(); }
  }

  private finish(): void {
    const { run } = this, o = run.outcome!, l = run.lesson, foil = run.foil.id;
    const demo = !!this.bot;
    const menu = h('button', { onclick: () => this.menu() }, 'Menu');
    if (o.kind === 'fell') {
      const f = FALLS[o.cause];
      this.show(h('h2', {}, f.title), h('p', {}, f.why), h('p', { class: 'fix' }, tell(f.fix)),
        h('p', { class: 'char' }, l.id === 'free' ? run.view.label : `You got to: ${run.view.label}`),
        h('div', { class: 'actions' }, h('button', { class: 'go', onclick: () => this.again() }, 'Try again'),
          !demo && l.id !== 'free' && h('button', { onclick: () => this.start(l, foil, true) }, 'Watch a demo') || '', menu));
      return;
    }
    if (demo) {
      this.show(h('h2', {}, 'That’s the idea'), h('p', {}, tell(l.tip)), h('div', { class: 'actions' }, h('button', { class: 'go', onclick: () => this.start(l, foil) }, 'Your turn'), menu));
      return;
    }
    const all = this.store.data.stars, prev = all[l.id]?.[foil] ?? 0;
    all[l.id] = { ...all[l.id], [foil]: Math.max(prev, o.stars) };
    this.store.save();
    this.host.sound.pass();
    const i = LESSONS.indexOf(l), next = LESSONS[i + 1], smaller = nextFoil(l, foil);
    const acts: HTMLElement[] = [];
    if (next) acts.push(h('button', { onclick: () => { this.pick = i + 1; this.tab = 'lessons'; this.foil = '1600'; this.menu(); } }, `Next: ${next.title}`));
    if (smaller) acts.push(h('button', { onclick: () => { this.foil = smaller; this.start(l, smaller); } }, `Same on the ${smaller}`));
    acts.push(h('button', { onclick: () => this.again() }, 'Again'), menu);
    acts[0].classList.add('go');
    const r = run.rhythm, off = r.pumps.length ? r.pumps.reduce((a, p) => a + p.error, 0) / r.pumps.length : 0;
    this.show(this.starText(o.stars), h('h2', {}, `${l.title}: passed`),
      h('p', {}, r.pumps.length > 2 && l.id !== 'glide' ? `${Math.round(r.accuracy * 100)}% of your pumps were on time.${Math.abs(off) > 0.05 ? ` You tend to be a little ${off > 0 ? 'late' : 'early'}.` : ''}` : tell(l.tip)),
      o.stars < 3 ? h('p', { class: 'char' }, `For ${o.stars + 1} stars: ${l.stars[o.stars - 1].toLowerCase()}.`) : '',
      h('div', { class: 'actions' }, ...acts));
  }

  // --- Every frame -----------------------------------------------------------
  /** Tells the camera which part of a touch screen the panels leave free. */
  private fit(): void {
    const { stage } = this.host, root = touch.on && this.mode !== 'menu' ? this.hud?.root : null;
    if (!root) { stage.cover = { top: 0, bottom: 0 }; return; }
    const top = innerHeight > innerWidth ? root.querySelector('.goal')!.getBoundingClientRect().bottom : 10;
    // The coach line sits above the lane, or alone when there is no lane. Its height changes, so allow for one line.
    const lane = root.querySelector('.rhythm:not([hidden])')?.getBoundingClientRect().top ?? root.querySelector('.deck')!.getBoundingClientRect().bottom;
    stage.cover = { top, bottom: innerHeight - lane + 44 };
  }

  frame(dt: number, now: number): void {
    this.now = now;
    const { stage, sound, input } = this.host;
    if (now > this.fitAt || now < this.fitAt - 1) { this.fitAt = now + 0.3; this.fit(); }
    if (this.mode === 'lab' && this.lab) { this.labFrame(this.lab, dt); return; }
    const run = this.run, active = this.mode === 'play' || this.mode === 'menu';
    if (active && !run.outcome) {
      this.stepper.advance(dt, run.lesson.timeScale * run.pace, () => {
        if (!run.outcome) run.step(this.bot ? this.bot.act(run) : input.read());
      });
    }
    // Draw slightly ahead of the last step, so motion is even at any frame rate.
    const rest = run.outcome ? 0 : this.stepper.rest, now0 = run.sim.s;
    const s = { ...now0, t: now0.t + rest, x: now0.x + Math.cos(now0.heading) * now0.speed * rest, z: now0.z + Math.sin(now0.heading) * now0.speed * rest, y: now0.y + now0.vy * rest };

    if (this.mode === 'play') {
      const message = run.takeMessage();
      if (message) this.hud!.say(message, now);
      this.sounds(run, !!message);
      if (run.outcome) {
        this.mode = 'over';
        this.overAt = now;
        if (run.outcome.kind === 'fell') { sound.splash(); stage.splash(s.x + Math.cos(s.heading), s.water.eta, s.z + Math.sin(s.heading), 90, 3.2); }
      }
    }
    if (this.mode === 'over') {
      if (run.outcome?.kind === 'fell') this.fall += dt;
      if (!this.overlay && now - this.overAt > (run.outcome?.kind === 'fell' ? 1.1 : 0.5)) this.finish();
    }
    if (this.mode === 'menu' && run.outcome) { this.prepare(run.lesson, run.foil.id); this.bot = new Bot(3, STEADY); return; }

    const d = run.dock;
    const towed = !!run.lesson.tow && run.tow.speed > 0;
    const pose = { tow: towed, fall: this.fall, dock: d && d.phase !== 'done' ? { x: d.x + 0.0, stride: d.phase === 'ready' ? 0.4 : (d.x + DOCK_LENGTH) * 3.1, jump: d.phase === 'front' ? 0.55 + d.t - d.backAt : d.phase === 'jump' ? Math.max(0, d.t - DOCK_PLAN[d.next].at + 0.35) * 1.4 : 0 } : undefined };
    this.rider.update(s, active ? dt : 0, pose);
    this.rope?.update(this.rider.hand, s.heading, run.tow.pull, towed && this.fall === 0, dt);
    if (this.guide) {
      this.guide.group.visible = this.mode !== 'menu' && this.fall === 0;
      this.guide.update(s, now, run.view.want ?? 0, run.view.band, this.camera === 'side', stage.pixels, stage.reach, run.view.path);
    }
    if (this.marks) {
      this.marks.group.visible = this.mode !== 'menu' && this.camera === 'chase' && this.fall === 0;
      this.marks.update(s, run.sim.waves, !!run.view.zone, run.view.meet, active ? dt : 0, now);
    }
    if (active && !pose.dock) stage.wake(s, dt);
    this.gates.forEach((g, i) => {
      const on = i === (run.view.gate ?? 0);
      g.scale.setScalar(on ? 1.25 + Math.sin(now * 5) * 0.08 : 0.8);
      const m = g.material as THREE.MeshStandardMaterial;
      m.color.set(on ? 0xff6a2b : i < (run.view.gate ?? 0) ? 0x6fc7c2 : 0xf4f7f5);
      m.emissive.set(on ? 0x6a2000 : 0);
    });
    sound.ride(s.speed, s.wet, towed, this.mode === 'play' && !pose.dock);
    const cam = pose.dock ? { ...s, x: d!.x + 0.4 } : s;
    stage.frame(cam, run.sim.waves, this.camera, dt, now, run.lesson.showLift ? 1 : 0);
    this.hud?.update(run, now, rest, this.cueAlpha(run), run.lesson.id === 'glide' ? [1.12, 1.45] : null);
    // Eyes are on the water, so the change from glide to pump and back is also heard.
    const mode = this.mode === 'play' ? this.hud?.mode ?? null : null;
    if (mode && this.lastMode && mode !== this.lastMode && !run.outcome) sound.mode(mode === 'pump');
    this.lastMode = mode;
  }

  /** How strongly the ring shows: always, growing fainter, faint, or not at all. */
  private cueAlpha(run: LessonRun): number {
    const c = run.lesson.cues;
    if (run.view.hideCues) return 0;
    return c === 'full' ? 1 : c === 'off' ? 0 : c === 'light' ? 0.6 : Math.max(0.35, Math.min(1, (13 - run.sim.s.t) / 3));
  }

  private sounds(run: LessonRun, spoken: boolean): void {
    const { sound } = this.host, r = run.rhythm, s = run.sim.s;
    if (run.dock && run.dock.phase !== 'done') return;
    // Tones follow the beat itself, exactly as the ring does.
    const n = r.next, cue = n && r.cue === 'press' ? `p${n.id}` : r.cue;
    const silent = run.lesson.cues === 'off' || run.view.hideCues;
    if (cue !== this.lastCue && !silent) {
      if (cue[0] === 'p') sound.cuePress(); else if (this.lastCue[0] === 'p') sound.cueLight();
    }
    this.lastCue = cue;
    if (r.pumps.length > this.lastPumps) {
      this.lastPumps = r.pumps.length;
      const p = r.pumps[r.pumps.length - 1];
      if (p.good) sound.good();
      else if (!spoken && r.struggle > 1 && !silent) this.hud!.say(ADVICE[p.verdict], this.now, 1.6);
    }
    if (r.shownCount > this.lastShown) { this.lastShown = r.shownCount; this.hud!.say('Watch this one: the coach does it for you. Then it’s your turn.', this.now, 5); }
    if (s.over > 0.05 && !this.wasOver && !run.outcome) this.hud!.say('Let go! Holding on stalls the wing and pushes the board down.', this.now, 2.2);
    this.wasOver = s.over > 0.05;
    if (s.wet && !this.wasWet && !run.outcome) this.hud!.say(s.pressed ? 'Touched down. Let go of Space.' : 'Board touched. Keep pumping.', this.now, 1.4);
    this.wasWet = s.wet;
  }

  private labFrame(lab: LabRun, dt: number): void {
    const { stage, sound } = this.host;
    if (!lab.done) this.stepper.advance(dt, 1, () => lab.step());
    for (const x of lab.sides) {
      x.view!.update(x.sim.s, dt, { fall: 0 });
      if (x.ended === null) stage.wake(x.sim.s, dt);
    }
    const [a, b] = lab.sides.map((x) => x.sim.s);
    stage.gap = Math.abs(a.x - b.x);
    stage.frame({ ...a, x: (a.x + b.x) / 2, z: 0, t: Math.max(a.t, b.t) }, lab.sides[0].sim.waves, 'pair', dt, this.now, 0);
    sound.ride(0, false, false, false);
    const row = (name: string, f: (i: number) => string) => h('tr', {}, h('th', { scope: 'row' }, name), h('td', {}, f(0)), h('td', {}, f(1)));
    const S = lab.sides;
    this.host.ui.querySelector('.lab')?.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {}, h('td', {}), h('th', { class: 'a', scope: 'col' }, S[0].foil), h('th', { class: 'b', scope: 'col' }, S[1].foil))),
      h('tbody', {}, row('Speed', (i) => `${(S[i].sim.s.speed * 3.6).toFixed(0)} km/h`), row('Height', (i) => `${Math.max(0, (S[i].sim.s.depth + 0.8) * 100).toFixed(0)} cm`),
        row('Distance', (i) => `${S[i].sim.s.distance.toFixed(0)} m`), row('Time', (i) => `${S[i].sim.s.t.toFixed(1)} s`), row('Status', (i) => (S[i].sim.s.fallen ? 'Down' : 'Flying')))));
    if (lab.done && !this.overlay) {
      this.show(h('h2', {}, 'Result'), h('p', {}, lab.summary()), h('div', { class: 'actions' },
        h('button', { class: 'go', onclick: () => this.menu() }, 'Back to the lab'), h('button', { onclick: () => this.startLab() }, 'Run again')));
      this.overlay!.classList.add('low');
    }
  }
}

export const pumpGame: GameModule = { id: 'pump', title: 'Pump Foil Trainer', start: (host) => new PumpGame(host) };
