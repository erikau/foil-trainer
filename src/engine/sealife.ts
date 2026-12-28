import * as THREE from 'three';
import type { WaveField } from '../sim/waves.ts';
import { DEEP_COLOR } from './water.ts';

/** Metres behind the rider: in front of the cutaway's back wall, which is at 3. */
const BEHIND = 2.35;
/** Nothing swims higher than this, as seen at the rider, so the foil and its height band stay clear. */
const CEILING = -0.92;
/** They pass at this share of the rider's speed, as if far away. At full speed they would streak by. */
const PARALLAX = 0.2;
/** Seconds of empty water between visits. */
const GAP = [9, 18], FIRST = [4, 8];

interface Creature {
  body: THREE.Group;
  /** Half its length and half its height, metres. */
  long: number; tall: number;
  /** Own swimming speed, m/s. */
  swim: number;
  move(t: number): void;
}

const between = (a: number, b: number) => a + Math.random() * (b - a);

/** Soft shading, mostly dissolved in the colour of the water, so nothing looks like a target or a cue. */
function skin(color: number, haze: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uHaze: { value: haze } },
    vertexShader: 'varying vec3 vN; varying float vY; void main(){ vec4 p = modelMatrix * vec4(position,1.0); vY = p.y; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uHaze; varying vec3 vN; varying float vY;
      ${DEEP_COLOR}
      void main() {
        vec3 c = uColor * (0.68 + 0.32 * normalize(vN).y);
        gl_FragColor = vec4(mix(c, deepColor(vY), uHaze), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** An ellipsoid, the only shape needed besides the smile. `pivot` shifts it away from the point it turns around. */
function blob(to: THREE.Object3D, m: THREE.Material, size: [number, number, number], at: [number, number, number], pivot: [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const b = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12).scale(...size).translate(...pivot), m);
  b.position.set(...at);
  to.add(b);
  return b;
}

/** Two eyes, looking along +x and a little outwards. */
function eyes(to: THREE.Object3D, haze: number, r: number, x: number, y: number, z: number): void {
  const dark = skin(0x10242c, haze), light = skin(0xffffff, haze);
  for (const s of [-1, 1]) {
    blob(to, dark, [r, r, r * 0.6], [x, y, z * s]);
    blob(to, light, [r * 0.36, r * 0.36, r * 0.3], [x + r * 0.3, y + r * 0.38, (z + r * 0.45) * s]);
  }
}

function smile(to: THREE.Object3D, haze: number, r: number, x: number, y: number, z: number, turn = 0): void {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.16, 6, 14, Math.PI * 0.8).rotateZ(Math.PI * 1.1), skin(0x10242c, haze));
  m.position.set(x, y, z);
  m.rotation.y = turn;
  to.add(m);
}

/** Not orange: that is the colour of the press cue. */
function school(): Creature {
  const body = new THREE.Group(), haze = 0.5, coat = skin(0xe8dc9a, haze), fin = skin(0xf8f2cc, haze);
  const fish = [[0.42, 0.04, 1], [0.02, 0.2, 0.85], [-0.06, -0.17, 0.9], [-0.48, 0.05, 0.75]].map(([x, y, size]) => {
    const g = new THREE.Group();
    blob(g, coat, [0.15, 0.1, 0.06], [0, 0, 0]);
    blob(g, fin, [0.06, 0.035, 0.012], [-0.02, 0.1, 0]).rotation.z = -0.4;
    blob(g, fin, [0.045, 0.024, 0.01], [0, -0.03, 0.06]).rotation.z = 0.5;
    const tail = new THREE.Group();
    tail.position.x = -0.14;
    for (const s of [-1, 1]) blob(tail, fin, [0.065, 0.028, 0.012], [0, 0, 0], [-0.05, 0, 0]).rotation.z = 0.6 * s;
    g.add(tail);
    eyes(g, haze, 0.024, 0.085, 0.02, 0.045);
    g.position.set(x, y, 0);
    g.scale.setScalar(size);
    body.add(g);
    return { g, tail, x, y };
  });
  return { body, long: 0.7, tall: 0.32, swim: 0.45, move: (t) => fish.forEach((f, i) => {
    f.tail.rotation.y = Math.sin(t * 9 + i * 1.7) * 0.5;
    f.g.position.set(f.x + Math.sin(t * 0.7 + i * 2) * 0.05, f.y + Math.sin(t * 1.3 + i * 1.9) * 0.025, 0);
  }) };
}

function turtle(): Creature {
  const body = new THREE.Group(), haze = 0.48, green = skin(0x9fd08a, haze), shell = skin(0x8a6a48, haze), spot = skin(0xb08d62, haze), belly = skin(0xe9d9a6, haze);
  blob(body, shell, [0.27, 0.15, 0.21], [0, 0.03, 0]);
  blob(body, belly, [0.25, 0.07, 0.19], [0, -0.04, 0]);
  for (const [x, y, r] of [[0, 0.09, 0.06], [-0.14, 0.055, 0.045], [0.14, 0.055, 0.045]]) blob(body, spot, [r, r * 0.8, 0.02], [x, y, 0.165 - Math.abs(x) * 0.2]);
  const head = new THREE.Group();
  head.position.set(0.33, 0.05, 0);
  blob(head, green, [0.1, 0.085, 0.08], [0, 0, 0]);
  eyes(head, haze, 0.024, 0.035, 0.025, 0.066);
  smile(head, haze, 0.025, 0.045, -0.018, 0.073, 0.35);
  body.add(head);
  const front = [-1, 1].map((s) => blob(body, green, [0.06, 0.02, 0.15], [0.15, -0.03, 0.14 * s], [-0.04, 0, 0.12 * s]));
  const back = [-1, 1].map((s) => blob(body, green, [0.08, 0.018, 0.05], [-0.22, -0.04, 0.09 * s], [-0.06, 0, 0.02 * s]));
  return { body, long: 0.45, tall: 0.26, swim: 0.3, move: (t) => {
    front.forEach((f, i) => { f.rotation.x = (i ? 1 : -1) * (0.35 + Math.sin(t * 2) * 0.6); });
    back.forEach((f, i) => { f.rotation.y = Math.sin(t * 2 + i * Math.PI) * 0.3; });
    head.rotation.z = Math.sin(t) * 0.08;
    body.rotation.z = Math.sin(t * 2 - 0.8) * 0.04;
  } };
}

/** Soft arms hanging in a ring, each a chain that sways. Returns the function that moves them. */
function arms(to: THREE.Object3D, m: THREE.Material, n: number, ring: number, y: number, thick: number, link: number, spread: number): (t: number) => void {
  const chains = Array.from({ length: n }, (_, i) => {
    const a = ((i + 0.5) / n) * Math.PI * 2, links: THREE.Group[] = [];
    let at = to;
    for (let k = 0; k < 4; k++) {
      const g = new THREE.Group(), w = thick * (1 - k * 0.18);
      if (k) g.position.y = -link; else g.position.set(Math.cos(a) * ring, y, Math.sin(a) * ring);
      blob(g, m, [w, link * 0.68, w], [0, 0, 0], [0, -link / 2, 0]);
      at.add(g);
      at = g;
      links.push(g);
    }
    return { a, links };
  });
  return (t) => chains.forEach(({ a, links }) => links.forEach((g, k) => {
    g.rotation.z = Math.cos(a) * spread * (k ? 0.25 : 1) + Math.sin(t * 1.8 - k * 0.8 + a) * 0.14;
  }));
}

function jellyfish(): Creature {
  const body = new THREE.Group(), haze = 0.52, pink = skin(0xf3b6d8, haze), pale = skin(0xffe0f0, haze), bell = new THREE.Group();
  bell.add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), pink));
  blob(bell, pale, [0.185, 0.035, 0.185], [0, -0.02, 0]);
  const face = new THREE.Group();
  face.rotation.y = -0.9;
  eyes(face, haze, 0.02, 0.165, 0.05, 0.055);
  bell.add(face);
  body.add(bell);
  const sway = arms(body, pale, 6, 0.1, -0.03, 0.016, 0.08, 0.12);
  return { body, long: 0.25, tall: 0.4, swim: 0.12, move: (t) => {
    const p = Math.sin(t * 2.2);
    bell.scale.set(1 + p * 0.07, 1 - p * 0.09, 1 + p * 0.07);
    sway(t);
  } };
}

function octopus(): Creature {
  const body = new THREE.Group(), haze = 0.5, coat = skin(0xc7a2e8, haze);
  blob(body, coat, [0.16, 0.18, 0.15], [0, 0.1, 0]);
  const face = new THREE.Group();
  face.rotation.y = -0.75;
  eyes(face, haze, 0.028, 0.125, 0.08, 0.065);
  body.add(face);
  const sway = arms(body, coat, 7, 0.09, 0, 0.04, 0.075, 0.55);
  return { body, long: 0.35, tall: 0.3, swim: 0.25, move: (t) => { sway(t); body.rotation.z = Math.sin(t * 1.1) * 0.07; } };
}

function whale(): Creature {
  const body = new THREE.Group(), haze = 0.62, blue = skin(0x8fb4d6, haze), pale = skin(0xe6f1f6, haze);
  blob(body, blue, [0.5, 0.24, 0.23], [0.1, 0, 0]);
  blob(body, pale, [0.42, 0.17, 0.2], [0.14, -0.085, 0]);
  const tail = new THREE.Group();
  tail.position.set(-0.28, 0.03, 0);
  blob(tail, blue, [0.26, 0.085, 0.07], [0, 0, 0], [-0.15, 0, 0]);
  for (const s of [-1, 1]) blob(tail, blue, [0.07, 0.022, 0.15], [-0.4, 0.01, 0.09 * s]).rotation.y = 0.5 * s;
  tail.rotation.z = -0.2;
  body.add(tail);
  const fins = [-1, 1].map((s) => blob(body, blue, [0.07, 0.02, 0.13], [0.2, -0.12, 0.17 * s], [-0.03, 0, 0.09 * s]));
  eyes(body, haze, 0.025, 0.4, 0.03, 0.18);
  smile(body, haze, 0.045, 0.43, -0.045, 0.185, 0.5);
  return { body, long: 0.75, tall: 0.3, swim: 0.35, move: (t) => {
    tail.rotation.z = -0.15 + Math.sin(t * 1.5) * 0.22;
    fins.forEach((f, i) => { f.rotation.x = (i ? 1 : -1) * (0.5 + Math.sin(t * 1.5) * 0.2); });
    body.rotation.z = Math.sin(t * 1.5 + 1) * 0.03;
  } };
}

/** Now and then a sea creature swims through the background of the side view. Only for looks: nothing in a game reads it. */
export class SeaLife {
  readonly group = new THREE.Group();
  private readonly kinds: Creature[] = [school(), turtle(), jellyfish(), octopus(), whale()];
  private now: Creature | null = null;
  private last: Creature | null = null;
  private wait = between(FIRST[0], FIRST[1]);
  /** Place relative to the rider along x, height below the surface, and the way it swims. */
  private x = 0;
  private y = 0;
  private dir: 1 | -1 = -1;
  private riderX = 0;
  private readonly corner = new THREE.Vector3();

  constructor() {
    for (const k of this.kinds) { k.body.visible = false; this.group.add(k.body); }
  }

  /** Empties the water, for when the view or the rider jumps. */
  clear(): void {
    if (!this.now) return;
    this.now.body.visible = false;
    this.now = null;
    this.wait = between(FIRST[0], FIRST[1]);
  }

  /** Where the edge of the picture is at the creatures' distance, from the bottom corners of the screen. */
  private edge(camera: THREE.Camera, side: number, z: number): THREE.Vector3 {
    const c = this.corner.set(side, -1, 0.5).unproject(camera).sub(camera.position);
    return c.multiplyScalar((z - camera.position.z) / c.z).add(camera.position);
  }

  /** Call after the camera has moved. `x`, `z` and `heading` are the rider's. */
  update(camera: THREE.Camera, waves: WaveField, t: number, dt: number, realTime: number, x: number, z: number, heading: number): void {
    const moved = x - this.riderX, back = z - BEHIND;
    this.riderX = x;
    camera.updateMatrixWorld();
    const left = this.edge(camera, -1, back).x - x, right = this.edge(camera, 1, back).x - x, floor = this.corner.y;
    if (!this.now) {
      this.wait -= dt;
      if (this.wait > 0) return;
      const choice = this.kinds.filter((k) => k !== this.last), c = choice[Math.floor(Math.random() * choice.length)];
      this.now = this.last = c;
      // It comes from ahead, so the rider's own speed never drags it backwards.
      this.dir = Math.cos(heading) < 0 ? 1 : -1;
      this.x = this.dir < 0 ? right + c.long : left - c.long;
      const eye = camera.position, top = eye.y - ((eye.y - CEILING) * (eye.z - back)) / (eye.z - z) - c.tall;
      this.y = between(Math.min(top, Math.max(top - 1.3, floor + c.tall)), top);
      c.body.visible = true;
    }
    const c = this.now;
    // On a narrow screen everything is slower, or it would be gone at once.
    const calm = Math.min(1, Math.max(0.5, (right - left) / 9));
    this.x += (this.dir * c.swim * dt - moved * PARALLAX) * calm;
    if (this.x < left - c.long - 0.1 || this.x > right + c.long + 0.1) {
      c.body.visible = false;
      this.now = null;
      this.wait = between(GAP[0], GAP[1]);
      return;
    }
    c.move(realTime);
    // Mirrored to face the way it swims, and turned a little towards the viewer, so the face shows.
    c.body.scale.x = this.dir;
    c.body.rotation.y = -0.35 * this.dir;
    // Water moves less the deeper it is, but a trough must never uncover the creature.
    c.body.position.set(x + this.x, this.y + Math.sin(realTime * 0.8) * 0.04 + waves.height(x + this.x, back, t) * 0.6, back);
  }
}
