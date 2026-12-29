import * as THREE from 'three';
import { Breeze } from '../../engine/breeze.ts';
import { Buoys } from '../../engine/buoys.ts';
import { h } from '../../engine/dom.ts';
import { RiderView } from '../../engine/rider.ts';
import type { CameraMode } from '../../engine/stage.ts';
import { Stepper } from '../../engine/stepper.ts';
import { touch } from '../../engine/touch.ts';
import { WingView } from '../../engine/wing.ts';
import { FOILS, foilById, stallSpeed } from '../../sim/foils.ts';
import { MAST } from '../../sim/sim.ts';
import { KNOT } from '../../sim/wind.ts';
import { loadProfile } from '../profile.ts';
import { loadSave, passed, standing, type Save } from '../progress.ts';
import { FootGuide } from '../pump/guide.ts';
import type { GameInstance, GameModule, Host } from '../registry.ts';
import { brand, credit, lock, starText } from '../shell.ts';
import { STEADY, WingBot } from './bot.ts';
import { FALLS } from './coach.ts';
import { FREE_DEFAULTS, SEAS, SIZES, WINDS, cruise, freeRide, sizeNote, type FreeOptions } from './free.ts';
import { WingHud, tell } from './hud.ts';
import { LESSONS, areaFor, goodSize, nextFoil, unlocked, type WingLesson } from './lessons.ts';
import { WingRun, type WingInput } from './run.ts';
import { WingShow } from './show.ts';

const REST: WingInput = { press: false, foot: 0, lean: 0, sheet: 0, lift: false };
/** Height of the sand in the beach lesson. */
const SAND = 0.16;
const ROOM = 1.45;

const where = (save: Save) => standing(LESSONS, save, (l) => save.openAll || unlocked(l, (x) => passed(save, x)));

class WingGame implements GameInstance {
  private readonly host: Host;
  private readonly store = loadSave('wing');
  private readonly profile = loadProfile();
  private readonly stepper = new Stepper();
  private tab: 'lessons' | 'free' = 'lessons';
  private settings = false;
  private more = false;
  private pick = 0;
  private foil = '1600';
  private free: FreeOptions = { ...FREE_DEFAULTS };

  private run!: WingRun;
  private rider!: RiderView;
  private wing!: WingView;
  private breeze!: Breeze;
  private buoys: Buoys | null = null;
  private guide: FootGuide | null = null;
  private bot: WingBot | null = null;
  private hud: WingHud | null = null;
  private overlay: HTMLElement | null = null;
  private mode: 'menu' | 'play' | 'paused' | 'over' = 'menu';
  private camera: CameraMode = 'chase';
  private input: WingInput = REST;
  private fall = 0;
  private overAt = 0;
  private fitAt = 0;
  /** Which way the rider faces and how far down they kneel, both eased. */
  private turn = Math.PI;
  private kneel = 0;
  private settled = 0;
  private wasLift = false;
  private wasAir = false;
  private offKey: () => void;

  constructor(host: Host, free = false) {
    this.host = host;
    host.sound.setMuted(this.profile.data.muted);
    host.stage.room = ROOM;
    this.offKey = host.input.onKey((c) => this.key(c));
    host.input.onBlur = () => { if (this.mode === 'play') this.pause(); };
    this.pick = where(this.store.data).next ?? 0;
    if (free) this.tab = 'free';
    this.menu();
  }

  dispose(): void {
    this.offKey();
    this.host.input.onBlur = null;
    this.host.input.capture = false;
    this.host.sound.flap(0);
    this.clearScene();
    this.host.stage.room = 1;
    this.host.ui.replaceChildren();
  }

  // --- Progress ------------------------------------------------------------
  private stars(l: WingLesson, foil: string): number { return this.store.data.stars[l.id]?.[foil] ?? 0; }
  private passed(l: WingLesson): boolean { return passed(this.store.data, l); }
  private open(l: WingLesson): boolean { return this.store.data.openAll || this.passed(l) || unlocked(l, (x) => this.passed(x)); }
  private foilOpen(l: WingLesson, id: string): boolean {
    if (this.store.data.openAll || id === '1600' || id === '2000' || this.stars(l, id) > 0) return true;
    return l.foils.some((f) => nextFoil(l, f) === id && this.stars(l, f) > 0);
  }

  // --- Scene ---------------------------------------------------------------
  private clearScene(): void {
    this.rider?.dispose();
    this.wing?.dispose();
    this.breeze?.dispose();
    this.guide?.dispose();
    this.guide = null;
    this.buoys = null;
    this.host.stage.clearProps();
  }

  private prepare(lesson: WingLesson, foil: string): void {
    this.clearScene();
    const { stage } = this.host;
    this.run = new WingRun(lesson, foilById(foil), this.profile.data.weight);
    this.rider = new RiderView(foilById(foil), undefined, true);
    this.wing = new WingView(this.run.wing.area);
    this.breeze = new Breeze();
    stage.wind = this.run.wind;
    stage.scene.add(this.rider.group, this.wing.group, this.breeze.mesh);
    if (lesson.gates) this.buoys = new Buoys(lesson.gates, stage.props, 1.3);
    if (lesson.keys.includes('feet') && lesson.view === 'side') { this.guide = new FootGuide(touch.on); stage.scene.add(this.guide.group); }
    if (lesson.land) this.buildBeach();
    stage.resetCamera();
    stage.ahead = 0;
    // On the beach there is no foil to show, so the feet can go lower.
    stage.room = lesson.land ? 1.25 : ROOM;
    this.stepper.reset();
    this.camera = lesson.view;
    this.fall = 0;
    this.input = REST;
    this.turn = this.run.wing.s.side > 0 ? Math.PI : 0;
    this.kneel = lesson.kneels ? 1 : 0;
    this.settled = 0;
    this.wasLift = this.wasAir = false;
  }

  private buildBeach(): void {
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(7, 13, 1.2, 64), new THREE.MeshStandardMaterial({ color: 0xe6d3a4, roughness: 1 }));
    sand.position.y = SAND - 0.6;
    this.host.stage.props.add(sand);
    // A flag shows where the wind blows, as on any beach.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 8), new THREE.MeshStandardMaterial({ color: 0xf4f7f5 }));
    pole.position.set(4.2, SAND + 1.3, 3.2);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.5).translate(0.45, 0, 0), new THREE.MeshStandardMaterial({ color: 0x1f8f9b, side: THREE.DoubleSide }));
    flag.position.set(4.2, SAND + 2.3, 3.2);
    flag.name = 'flag';
    this.host.stage.props.add(pole, flag);
  }

  // --- Menu ----------------------------------------------------------------
  private menu(): void {
    this.mode = 'menu';
    this.host.input.capture = false;
    this.hud = null;
    this.overlay = null;
    this.prepare(cruise(), '1600');
    this.bot = new WingBot(3, STEADY);
    this.renderMenu();
    this.showPick();
  }

  /** Redraws the menu. `anchor` is the id of an element that should stay where it is on screen. */
  private renderMenu(anchor?: string): void {
    const { ui, stage } = this.host;
    const at = (id?: string) => (id ? document.getElementById(id)?.getBoundingClientRect().top : undefined);
    const scroll = ui.querySelector('.body')?.scrollTop ?? 0, before = at(anchor), focus = document.activeElement?.id;
    const tab = (id: 'lessons' | 'free', name: string) => h('button', { id: `tab-${id}`, class: 'tab', 'aria-pressed': String(this.tab === id), onclick: () => { this.tab = id; this.renderMenu(); ui.querySelector('.body')!.scrollTop = 0; this.showPick(); } }, name);
    const body = h('div', { class: 'body' }, ...(this.tab === 'lessons' ? this.lessonsTab() : this.freeTab()), credit());
    const panel = h('div', { class: 'menu' },
      brand(this.host, 'Wing Foil Trainer', 'Learn to wing foil', ', from holding the wing on the beach to your first jumps.'),
      h('nav', { class: 'two', 'aria-label': 'Sections' }, tab('lessons', 'Lessons'), tab('free', 'Free ride')),
      body, this.settingsBar());
    ui.replaceChildren(panel);
    body.scrollTop = scroll;
    if (before !== undefined) body.scrollTop += (at(anchor) ?? before) - before;
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    stage.inset = innerWidth - panel.offsetWidth > 200 ? panel.offsetWidth : 0;
  }

  /** Scrolls the list just enough to show the open lesson. */
  private showPick(): void {
    const body = this.host.ui.querySelector('.body'), card = body?.querySelector('.open');
    if (!body || !card) return;
    const b = body.getBoundingClientRect(), c = card.getBoundingClientRect();
    if (c.top < b.top) body.scrollTop += c.top - b.top - 8;
    else if (c.bottom > b.bottom) body.scrollTop += Math.min(c.bottom - b.bottom, c.top - b.top) - 8;
  }

  private settingsBar(): HTMLElement {
    const d = this.store.data, me = this.profile.data, kg = h('output', {}), sum = h('span', {});
    const update = () => { sum.textContent = `${me.weight} kg, ${me.muted ? 'sound off' : 'sound on'}`; kg.value = `${me.weight} kg`; };
    const box = h('details', { class: 'settings', open: this.settings, ontoggle: () => { this.settings = box.open; } },
      h('summary', { id: 'settings' }, h('b', {}, 'Settings'), sum),
      h('div', {},
        h('label', { class: 'weight' }, 'Your weight', h('input', { id: 'weight', type: 'range', min: 45, max: 120, value: me.weight, oninput: (e: Event) => { me.weight = Number((e.target as HTMLInputElement).value); update(); this.profile.save(); }, onchange: () => this.renderMenu() }), kg),
        this.check('sound', 'Sound', !me.muted, () => { this.toggleMute(); update(); }),
        this.check('all', 'Unlock all lessons and foils', d.openAll, (v) => { d.openAll = v; this.store.save(); this.renderMenu(); })));
    update();
    return box;
  }
  private check(id: string, name: string, on: boolean, set: (v: boolean) => void): HTMLElement {
    return h('label', { class: 'check' }, h('input', { id, type: 'checkbox', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), name);
  }
  private toggleMute(): void {
    this.profile.data.muted = !this.profile.data.muted;
    this.profile.save();
    this.host.sound.setMuted(this.profile.data.muted);
  }

  private lessonsTab(): HTMLElement[] {
    const chosen = LESSONS[this.pick];
    if (!chosen.foils.includes(this.foil) || !this.foilOpen(chosen, this.foil)) this.foil = '1600';
    return [h('ol', { class: 'lessons' }, ...LESSONS.map((l, i) => {
      const on = i === this.pick, ok = this.open(l), id = `lesson-${l.id}`, best = Math.max(0, ...Object.values(this.store.data.stars[l.id] ?? {}));
      const row = h('button', { id, class: 'lesson', 'aria-expanded': String(on), disabled: !ok, onclick: () => { if (on) return; this.pick = i; this.more = false; this.renderMenu(id); this.showPick(); } },
        h('span', { class: 'n' }, String(i + 1)), h('span', { class: 't' }, l.title), ok ? starText(best) : lock());
      return h('li', { class: on ? 'open' : '' }, row, on && this.lessonCard(l, i));
    }))];
  }

  private lessonCard(l: WingLesson, i: number): HTMLElement {
    const f = foilById(this.foil), kg = this.profile.data.weight;
    const foils = h('div', { class: 'foils', role: 'group', 'aria-label': 'Foil size' }, ...FOILS.filter((x) => l.foils.includes(x.id)).map((x) => {
      const ok = this.foilOpen(l, x.id);
      return h('button', { id: `foil-${x.id}`, 'aria-pressed': String(x.id === this.foil), disabled: !ok, title: ok ? x.character : 'Pass this lesson on the next bigger foil first', onclick: () => { this.foil = x.id; this.renderMenu(); } },
        h('b', {}, x.name), ok ? starText(this.stars(l, x.id)) : lock());
    }));
    const more = h('details', { class: 'more', open: this.more, ontoggle: () => { this.more = more.open; } },
      h('summary', { id: 'more' }, 'More about this lesson'), ...l.briefing.map((p) => h('p', {}, tell(p))));
    return h('div', { class: 'card-body' },
      h('p', { class: 'goal-line' }, `Goal: ${l.goal[0].toLowerCase()}${l.goal.slice(1)}`),
      h('ul', { class: 'steps' }, ...l.steps.map((p) => h('li', {}, tell(p)))),
      h('dl', { class: 'aims' }, h('dt', {}, starText(2)), h('dd', {}, l.stars[0]), h('dt', {}, starText(3)), h('dd', {}, l.stars[1])),
      more,
      h('p', { class: 'char' }, `Wind ${l.gear.knots} knots, wing ${areaFor(l.gear.area, kg)} m² for your weight.`),
      l.foils.length > 1 && h('div', { class: 'pick-foil' }, h('h3', {}, 'Foil size, cm²'), foils,
        h('p', { class: 'char' }, `Flies from about ${(stallSpeed(f, kg) / KNOT).toFixed(0)} knots. ${f.area < 0.13 ? 'Smaller foils go faster and need more speed for every turn.' : 'Big foils lift early and forgive a lot.'}`)),
      h('div', { class: 'cta' },
        h('button', { class: 'go play', onclick: () => this.start(l, this.foil) }, `Start lesson ${i + 1}`),
        h('button', { onclick: () => this.start(l, this.foil, true) }, 'Watch demo')));
  }

  private choice<T extends string | number>(name: string, options: [T, string][], value: T, set: (v: T) => void): HTMLElement {
    return h('div', { class: 'row' }, h('span', {}, name), h('div', { class: 'seg', role: 'group', 'aria-label': name },
      ...options.map(([v, t]) => h('button', { id: `${name}-${v}`, 'aria-pressed': String(v === value), onclick: () => { set(v); this.renderMenu(); } }, t))));
  }

  private freeTab(): HTMLElement[] {
    const o = this.free, kg = this.profile.data.weight;
    return [h('section', { class: 'detail' }, h('h2', {}, 'Free ride'), h('p', {}, 'Pick your wind, wing and water. Tacks, jibes and jumps are counted for you.'),
      this.choice('Wind, kn', WINDS.map((k) => [k, String(k)] as [number, string]), o.knots, (v) => { o.knots = v; o.area = SIZES.reduce((a, b) => (Math.abs(b - goodSize(v, kg)) < Math.abs(a - goodSize(v, kg)) ? b : a)); }),
      this.choice('Wing, m²', SIZES.map((k) => [k, String(k)] as [number, string]), o.area, (v) => { o.area = v; }),
      h('p', { class: 'char' }, sizeNote(o.knots, o.area, kg)),
      this.choice('Foil', FOILS.map((f) => [f.id, f.name] as [string, string]), this.foil, (v) => { this.foil = v; }),
      this.choice('Water', Object.entries(SEAS) as [FreeOptions['sea'], string][], o.sea, (v) => { o.sea = v; }),
      h('div', { class: 'checks' }, this.check('gusts', 'Gusts', o.gusts, (v) => { o.gusts = v; }), this.check('auto', 'Work the back hand for me', o.auto, (v) => { o.auto = v; }), this.check('slow', 'Slow motion', o.slow, (v) => { o.slow = v; })),
      h('div', { class: 'cta' }, h('button', { class: 'go play', onclick: () => this.start(freeRide(o, kg), this.foil) }, 'Start free ride')))];
  }

  // --- Playing -------------------------------------------------------------
  private start(lesson: WingLesson, foil: string, demo = false): void {
    const { host } = this;
    host.sound.unlock();
    this.prepare(lesson, foil);
    this.bot = demo ? new WingBot(1 + Math.floor(Math.random() * 6), STEADY) : null;
    this.hud = new WingHud(this.run, demo, { input: host.input, pause: () => this.key('Escape'), tryIt: () => this.start(lesson, foil) });
    this.overlay = null;
    host.ui.replaceChildren(this.hud.root);
    host.stage.inset = 0;
    (document.activeElement as HTMLElement | null)?.blur();
    host.input.clear();
    host.input.capture = true;
    this.mode = 'play';
  }
  private again(): void { this.start(this.run.lesson, this.run.foil.id, !!this.bot); }

  private show(...kids: (Node | string)[]): void {
    this.overlay?.remove();
    this.overlay = h('div', { class: 'overlay' }, h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', tabindex: -1 }, ...kids));
    this.host.ui.append(this.overlay);
    this.host.input.capture = false;
    // Focus the card, not a button: a key or finger still down from the ride must not click anything.
    const card = this.overlay.querySelector<HTMLElement>('.card')!;
    card.focus();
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
      if (this.mode === 'play') this.pause(); else if (this.mode === 'paused') this.resume(); else if (this.mode === 'over') this.menu(); else this.host.open(null);
      return;
    }
    if (code === 'Enter' && this.overlay && document.activeElement?.tagName !== 'BUTTON') { this.overlay.querySelector<HTMLButtonElement>('.go')?.click(); return; }
    if (this.mode === 'play' && this.bot && code === 'Enter') { this.start(this.run.lesson, this.run.foil.id); return; }
    if (code === 'KeyR' && this.mode !== 'menu') this.again();
    if (code === 'KeyC' && this.mode === 'play') { this.camera = this.camera === 'side' ? 'chase' : 'side'; this.host.stage.resetCamera(); }
  }

  private finish(): void {
    const { run } = this, o = run.outcome!, l = run.lesson, foil = run.foil.id, demo = !!this.bot;
    const menu = h('button', { onclick: () => this.menu() }, 'Menu');
    if (o.kind === 'fell') {
      const f = FALLS[o.cause];
      this.show(h('h2', {}, f.title), h('p', {}, f.why), h('p', { class: 'fix' }, tell(f.fix)), h('p', { class: 'char' }, l.id === 'free' ? run.view.label : `You got to: ${run.view.label}`),
        h('div', { class: 'actions' }, h('button', { class: 'go', onclick: () => this.again() }, 'Try again'),
          !demo && l.id !== 'free' ? h('button', { onclick: () => this.start(l, foil, true) }, 'Watch a demo') : '', menu));
      return;
    }
    if (demo) {
      this.show(h('h2', {}, 'That’s the idea'), h('p', {}, tell(l.tip)), h('div', { class: 'actions' }, h('button', { class: 'go', onclick: () => this.start(l, foil) }, 'Your turn'), menu));
      return;
    }
    const all = this.store.data.stars;
    all[l.id] = { ...all[l.id], [foil]: Math.max(this.stars(l, foil), o.stars) };
    this.store.save();
    this.host.sound.pass();
    const i = LESSONS.indexOf(l), next = LESSONS.find((x) => !this.passed(x) && this.open(x)) ?? LESSONS[i + 1], smaller = nextFoil(l, foil);
    const acts: HTMLElement[] = [];
    if (next) acts.push(h('button', { onclick: () => { this.pick = LESSONS.indexOf(next); this.tab = 'lessons'; this.foil = '1600'; this.menu(); } }, `Next: ${next.title}`));
    if (smaller) acts.push(h('button', { onclick: () => { this.foil = smaller; this.start(l, smaller); } }, `Same on the ${smaller}`));
    acts.push(h('button', { onclick: () => this.again() }, 'Again'), menu);
    acts[0].classList.add('go');
    this.show(starText(o.stars), h('h2', {}, `${l.title}: passed`), h('p', {}, tell(l.tip)),
      o.stars < 3 ? h('p', { class: 'char' }, `For ${o.stars + 1} stars: ${l.stars[o.stars - 1].toLowerCase()}.`) : '', h('div', { class: 'actions' }, ...acts));
  }

  // --- Every frame -----------------------------------------------------------
  /** Tells the camera which part of a touch screen the panels leave free. */
  private fit(): void {
    const { stage } = this.host, root = touch.on && this.mode !== 'menu' ? this.hud?.root : null;
    if (!root) { stage.cover = { top: 0, bottom: 0 }; return; }
    const top = innerHeight > innerWidth ? root.querySelector('.goal')!.getBoundingClientRect().bottom : 10;
    stage.cover = { top, bottom: innerHeight - root.querySelector('.deck')!.getBoundingClientRect().top };
  }

  frame(dt: number, now: number): void {
    const { stage, sound, input } = this.host, run = this.run, active = this.mode === 'play' || this.mode === 'menu';
    if (now > this.fitAt || now < this.fitAt - 1) { this.fitAt = now + 0.3; this.fit(); }
    if (active && !run.outcome) {
      // Remembered, so the buttons on screen show what the rider did.
      this.stepper.advance(dt, run.lesson.timeScale, () => { if (!run.outcome) { this.input = this.bot ? { ...this.bot.act(run) } : input.readWing(); run.step(this.input); } });
    }
    const rest = run.outcome ? 0 : this.stepper.rest, n = run.sim.s, land = run.lesson.land;
    const s = { ...n, t: n.t + rest, x: n.x + Math.cos(n.heading) * n.speed * rest * (land ? 0 : 1), z: n.z + Math.sin(n.heading) * n.speed * rest * (land ? 0 : 1), y: land ? SAND - MAST - 0.085 : n.y + n.vy * rest };

    if (this.mode === 'play') {
      const message = run.takeMessage();
      if (message) this.hud!.say(message, now);
      if (run.outcome) {
        this.mode = 'over';
        this.overAt = now;
        if (run.outcome.kind === 'fell' && !land && run.outcome.cause !== 'drifted') { sound.splash(); stage.splash(s.x + Math.cos(s.heading), s.water.eta, s.z + Math.sin(s.heading), 90, 3.2); }
      }
    }
    if (this.mode === 'over') {
      const o = run.outcome!;
      if (o.kind === 'fell' && !land && o.cause !== 'drifted') this.fall += dt;
      if (!this.overlay && now - this.overAt > (this.fall ? 1.1 : 0.5)) this.finish();
    }
    if (this.mode === 'menu' && run.outcome) { this.prepare(cruise(), '1600'); this.bot = new WingBot(3, STEADY); return; }

    const w = run.wing.s, slow = active ? dt * run.lesson.timeScale : 0;
    // The rider changes feet a moment after the wing has settled on its new side.
    const face = w.side > 0 ? Math.PI : 0;
    this.settled = Math.abs(this.turn - face) > 0.01 && w.up < 0.1 ? this.settled + slow : 0;
    if (this.settled > 0.8) this.turn += Math.sign(face - this.turn) * Math.min(Math.abs(face - this.turn), slow * 7);
    this.kneel += ((run.view.kneel ? 1 : 0) - this.kneel) * Math.min(1, slow * 5);
    this.wing.update(w, now, active ? dt : 0);
    this.rider.update(s, slow, { fall: this.fall, land, wing: { turn: this.turn, kneel: this.kneel, hold: (chest) => this.wing.hold(s, w, chest, this.kneel) } });
    this.breeze.update(run.wind, s.x, s.z, s.t, slow);
    if (land) { const flag = stage.props.getObjectByName('flag'); if (flag) flag.rotation.y = -(run.wind.origin + Math.PI) + Math.sin(now * 9) * 0.12; }
    this.buoys?.update(run.view.gate ?? 0, now);
    if (this.guide) {
      this.guide.group.visible = this.mode !== 'menu' && this.fall === 0 && !s.air;
      this.guide.update(s, now, run.view.want?.foot ?? 0, run.view.band, this.camera === 'side', stage.pixels, stage.reach);
    }
    if (active && !land && !s.air) stage.wake(s, dt);
    if (this.wasAir && !s.air) { stage.splash(s.x, s.water.eta, s.z, 40, 2); }
    this.wasAir = s.air;
    const playing = this.mode === 'play', lift = !!run.view.want?.lift;
    if (playing && lift !== this.wasLift && !run.outcome) { if (lift) sound.cuePress(0.8); else sound.cueLight(0.8); }
    this.wasLift = lift;
    sound.ride(land ? w.aws * 0.6 : Math.max(s.speed, w.aws * 0.7), s.wet && s.speed > 1, false, playing);
    sound.flap(playing ? w.flutter * Math.min(1, w.aws / 8) * (1 - 0.6 * w.up) : 0);
    stage.frame(s, run.sim.waves, this.camera, dt, now, 0);
    this.hud?.update(run, this.input, now);
  }
}

export const wingGame: GameModule = {
  id: 'wing', title: 'Wing Foil Trainer', course: 'Wing foiling',
  pitch: 'The wind is the engine. Learn to hold the wing, fly and turn, all the way to your first jumps.',
  standing: () => where(loadSave('wing').data),
  show: (stage) => new WingShow(stage),
  start: (host, free) => new WingGame(host, free),
};
