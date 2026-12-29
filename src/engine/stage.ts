import * as THREE from 'three';
import type { SimState } from '../sim/sim.ts';
import type { WaveField } from '../sim/waves.ts';
import type { WindField } from '../sim/wind.ts';
import { SeaLife } from './sealife.ts';
import { Water } from './water.ts';

export type CameraMode = 'side' | 'chase' | 'pair';
/** Part of the page, in pixels from its top left corner. */
export interface Pane { x: number; y: number; w: number; h: number }

/** Renderer, sky, water, spray and camera, shared by every game. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 1200);
  readonly renderer: THREE.WebGLRenderer;
  readonly water: Water;
  /** Wind whose gusts show on the water. Cleared with the props. */
  wind: WindField | null = null;
  private readonly life = new SeaLife();
  /** Objects belonging to the current lesson. */
  readonly props = new THREE.Group();
  /** Pixels at the left hidden by a panel, so the rider can be framed beside it. Negative: at the right. */
  inset = 0;
  /** Side view: metres to look ahead of the rider. */
  ahead = 0;
  /** How far back the camera stands compared with normal. A wing overhead needs more room. */
  room = 1;
  private away = 5.4;
  /** Pixels hidden by panels above and below, on small screens. The rider is fitted in between. */
  cover = { top: 0, bottom: 0 };
  /** Where to draw. Null fills the page. */
  pane: Pane | null = null;
  private readonly host: HTMLElement;
  private readonly full: Pane = { x: 0, y: 0, w: 1, h: 1 };
  private other: Stage | null = null;
  private w = 1;
  private h = 1;
  /** Distance between the two riders in the pair view. */
  gap = 0;
  private readonly markers = new THREE.Group();
  private readonly far = new THREE.Group();
  private readonly spray: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly drops = Array.from({ length: 420 }, () => ({ p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), life: 0 }));
  private nextDrop = 0;
  private readonly look = new THREE.Vector3();
  private snap = true;
  private camHeading = 0;

  /** `renderer`: draw with one that is there already, for a second scene on the same page. */
  constructor(host: HTMLElement, renderer?: THREE.WebGLRenderer) {
    this.host = host;
    this.renderer = renderer ?? new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    if (!renderer) {
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.renderer.toneMapping = THREE.NoToneMapping;
      host.appendChild(this.renderer.domElement);
    }
    const horizon = new THREE.Color(0xd3e6e6), sun = new THREE.Vector3(0.45, 0.42, -0.78).normalize();
    this.scene.fog = new THREE.Fog(horizon, 90, 620);
    this.scene.add(new THREE.HemisphereLight(0xe8f6ff, 0x2f6a70, 2.1));
    const key = new THREE.DirectionalLight(0xfff0d2, 2.6);
    key.position.set(5, 8, 9);
    this.scene.add(key);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { h: { value: horizon }, sun: { value: sun } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 h, sun; varying vec3 d; void main(){ vec3 n = normalize(d);
        vec3 c = mix(h, vec3(0.23,0.50,0.72), smoothstep(0.0, 0.55, n.y));
        c += vec3(1.0,0.85,0.6) * (pow(max(dot(n,sun),0.0), 700.0) + 0.22*pow(max(dot(n,sun),0.0), 9.0));
        gl_FragColor = vec4(c,1.0);
        #include <colorspace_fragment>
      }`,
    }));
    this.far.add(sky);
    // A low coastline on the horizon gives the eye something to judge speed against.
    for (const [r, tall, mix, seed] of [[520, 44, 0.62, 1.3], [460, 24, 0.38, 4.1]]) {
      const pos: number[] = [], idx: number[] = [], n = 260;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, f = (k: number, o: number) => Math.sin(a * k + seed * o);
        const ridge = Math.max(0, 0.42 + 0.5 * f(3, 1) + 0.24 * f(7, 2.3) + 0.12 * f(17, 3.1) + 0.06 * f(41, 1.7));
        pos.push(Math.cos(a) * r, -3, Math.sin(a) * r, Math.cos(a) * r, -3 + ridge * tall, Math.sin(a) * r);
        if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      this.far.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4d7f86).lerp(horizon, mix), fog: false, side: THREE.DoubleSide })));
    }
    this.scene.add(this.far, this.props);
    const ball = new THREE.SphereGeometry(0.16, 14, 10), red = new THREE.MeshStandardMaterial({ color: 0xff6a2b, roughness: 0.6 }), white = new THREE.MeshStandardMaterial({ color: 0xf4f7f5, roughness: 0.6 });
    for (let i = 0; i < 14; i++) this.markers.add(new THREE.Mesh(ball, i % 2 ? white : red));
    this.scene.add(this.markers);
    this.water = new Water(sun, horizon);
    this.scene.add(this.water.group, this.life.group);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.drops.length * 3), 3));
    this.spray = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xf2fdff, size: 0.045, transparent: true, opacity: 0.85, depthWrite: false }));
    this.spray.frustumCulled = false;
    this.spray.renderOrder = 7;
    this.scene.add(this.spray);
    const size = () => {
      this.full.w = Math.max(1, host.clientWidth);
      this.full.h = Math.max(1, host.clientHeight);
      if (!renderer) this.renderer.setSize(this.full.w, this.full.h);
      this.fit();
    };
    new ResizeObserver(size).observe(host);
    size();
  }

  /** A second scene with its own water and camera, drawn by the same renderer. Give both a `pane`. Made once, on first use. */
  get twin(): Stage { return this.other ??= new Stage(this.host, this.renderer); }

  private fit(): void {
    const { w, h } = this.pane ?? this.full;
    this.w = w;
    this.h = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Screen pixels per metre at the rider, in the side view. */
  get pixels(): number { return this.h / (2 * this.away * Math.tan((this.camera.fov * Math.PI) / 360)); }

  /** Metres in view behind the rider, in the side view. The camera looks a little ahead. */
  get reach(): number { return this.w / (2 * this.pixels) - 0.35; }

  clearProps(): void {
    this.wind = null;
    for (const o of [...this.props.children]) {
      o.removeFromParent();
      o.traverse((m) => { if (m instanceof THREE.Mesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
    }
  }
  resetCamera(): void { this.snap = true; }

  splash(x: number, y: number, z: number, n: number, power: number, vx = 0, vz = 0): void {
    for (let i = 0; i < n; i++) {
      const d = this.drops[this.nextDrop++ % this.drops.length], a = Math.random() * Math.PI * 2, r = Math.random() * power;
      d.p.set(x, y, z);
      d.v.set(Math.cos(a) * r * 0.6 + vx, (0.5 + Math.random()) * power, Math.sin(a) * r * 0.6 + vz);
      d.life = 0.9;
    }
  }

  /** Spray from the mast, and from the board when it touches. */
  wake(s: SimState, dt: number): void {
    const cx = Math.cos(s.heading), cz = Math.sin(s.heading);
    if (Math.random() < dt * s.speed * 9) this.splash(s.x - cx * 0.15, s.water.eta, s.z - cz * 0.15, 1, 0.5 + s.speed * 0.07, cx * s.speed * 0.45, cz * s.speed * 0.45);
    if (s.wet && Math.random() < dt * 60) this.splash(s.x + cx * 0.3, s.water.eta, s.z + cz * 0.3, 4, 1.3, cx * s.speed * 0.5, cz * s.speed * 0.5);
  }

  frame(s: SimState, waves: WaveField, mode: CameraMode, dt: number, realTime: number, lift: number): void {
    this.fit();
    const cut = mode === 'side';
    this.water.update(waves, s.t, realTime, s.x, s.z, cut, lift, this.wind);
    this.far.position.set(s.x, 0, s.z);
    const base = Math.round(s.x / 10) * 10;
    this.markers.children.forEach((m, i) => {
      const x = base + (i - 7) * 10;
      m.position.set(x, waves.height(x, s.z - 7, s.t) + 0.05, s.z - 7);
      m.visible = mode !== 'chase';
    });

    const k = this.snap ? 1 : 1 - Math.exp(-dt * 5);
    const target = new THREE.Vector3(), eye = new THREE.Vector3();
    if (mode === 'side') {
      // Look ahead only as far as keeps the rider on a narrow screen.
      const half = 5.4 * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect;
      const a = Math.min(this.ahead, Math.max(0, half - 1.5));
      const high = (this.room - 1) * 1.1;
      this.away = (5.4 + a * 0.9) * this.room;
      target.set(s.x + 0.35 + a, 0.42 + high, s.z);
      eye.set(s.x + 0.15 + a, 0.62 + high, s.z + this.away);
    } else if (mode === 'pair') {
      target.set(s.x, 0.4, s.z);
      eye.set(s.x, 2.4 + this.gap * 0.12, s.z + 8 + this.gap * 0.95);
    } else {
      const d = Math.atan2(Math.sin(s.heading - this.camHeading), Math.cos(s.heading - this.camHeading));
      this.camHeading = this.snap ? s.heading : this.camHeading + d * (1 - Math.exp(-dt * 2.2));
      const c = Math.cos(this.camHeading), n = Math.sin(this.camHeading);
      const back = 5.4 * this.room;
      target.set(s.x + c * 2.6, 0.05 + s.water.eta * 0.4 + (this.room - 1) * 1.4, s.z + n * 2.6);
      eye.set(s.x - c * back - n * 1.3, 2.75 * this.room + Math.max(0, waves.height(s.x - c * back, s.z - n * back, s.t)) * 0.6, s.z - n * back + c * 1.3);
    }
    if (mode === 'chase') { this.camera.position.lerp(eye, this.snap ? 1 : 1 - Math.exp(-dt * 9)); this.look.lerp(target, this.snap ? 1 : 1 - Math.exp(-dt * 10)); }
    else { this.camera.position.set(eye.x, THREE.MathUtils.lerp(this.camera.position.y, eye.y, k), eye.z); this.look.set(target.x, THREE.MathUtils.lerp(this.look.y, target.y, k), target.z); }
    if (this.snap || !cut) this.life.clear();
    this.life.group.visible = cut;
    this.snap = false;
    this.camera.lookAt(this.look);
    // Tall or crowded screens need a wider view. Rider and foil fill 64% of the height from the side, less from behind, centred at 40%.
    const { w, h, cover } = this, free = Math.max(80, h - cover.top - cover.bottom);
    const wide = Math.max(1, (0.72 * h) / (w - Math.abs(this.inset)), cover.bottom ? ((mode === 'side' ? 0.72 : 0.5) * h) / free : 1);
    this.camera.fov = (Math.atan(Math.tan((21 * Math.PI) / 180) * wide) * 360) / Math.PI;
    const up = cover.bottom ? h / 2 - (0.105 * h) / wide - (cover.top + free / 2) : 0;
    if (this.inset || up) this.camera.setViewOffset(w, h, -this.inset / 2, up, w, h);
    else { this.camera.clearViewOffset(); this.camera.updateProjectionMatrix(); }
    if (cut) this.life.update(this.camera, waves, s.t, dt, realTime, s.x, s.z, s.heading);

    const a = this.spray.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.drops.forEach((d, i) => {
      if (d.life > 0) { d.life -= dt; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt); if (d.life <= 0 || (d.v.y < 0 && d.p.y < s.water.eta - 0.03)) { d.life = 0; d.p.y = -99; } }
      a.setXYZ(i, d.p.x, d.p.y, d.p.z);
    });
    a.needsUpdate = true;
    const { x, y } = this.pane ?? this.full, bottom = this.full.h - y - h;
    this.renderer.setScissorTest(!!this.pane);
    this.renderer.setScissor(x, bottom, w, h);
    this.renderer.setViewport(x, bottom, w, h);
    this.renderer.render(this.scene, this.camera);
  }
}
