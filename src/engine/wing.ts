import * as THREE from 'three';
import type { SimState } from '../sim/sim.ts';
import type { WingState } from '../sim/wing.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
/** Points across the span and along the chord of the canopy. */
const SPAN = 18, CHORD = 7;
/** From the shoulders to the strut, with bent arms. */
const REACH = 0.56;

/** The inflatable wing: leading edge, strut and a canopy that fills, flutters and swings overhead. */
export class WingView {
  readonly group = new THREE.Group();
  private readonly canopy: THREE.BufferGeometry;
  private readonly rest: Float32Array;
  private readonly chord: number;
  private fill = 0;
  private shake = 0;

  constructor(area: number) {
    const chord = Math.sqrt(area / 1.95), half = chord * 1.22;
    this.chord = chord;
    // Seen from the strut: x towards the leading edge, y away from the rider, z along the span.
    const lead = (u: number) => V(0.52 * chord - 0.42 * chord * Math.abs(u) ** 1.9, 0.2 * half * Math.abs(u) ** 1.5, u * half);
    const trail = (u: number) => V(-0.5 * chord + 0.2 * chord * Math.abs(u) ** 2.6, 0.2 * half * Math.abs(u) ** 1.5, u * half * 0.96);
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const white = new THREE.Color(0xf6f9f7), teal = new THREE.Color(0x1f8f9b), ink = new THREE.Color(0x12333d);
    for (let i = 0; i <= SPAN; i++) for (let j = 0; j <= CHORD; j++) {
      const u = (i / SPAN) * 2 - 1, p = lead(u).lerp(trail(u), j / CHORD), c = Math.abs(u) > 0.62 ? teal : Math.abs(u) < 0.06 ? ink : white;
      pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b);
      if (i < SPAN && j < CHORD) { const a = i * (CHORD + 1) + j; idx.push(a, a + 1, a + CHORD + 1, a + 1, a + CHORD + 2, a + CHORD + 1); }
    }
    this.rest = new Float32Array(pos);
    this.canopy = new THREE.BufferGeometry();
    this.canopy.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.canopy.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.canopy.setIndex(idx);
    // Thin cloth: you can see the water and the rider through it.
    const cloth = new THREE.Mesh(this.canopy, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75, transparent: true, opacity: 0.8, depthWrite: false }));
    cloth.renderOrder = 8;
    cloth.frustumCulled = false;
    const tube = new THREE.MeshStandardMaterial({ color: 0x17333f, roughness: 0.7 });
    const edge = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => lead(i / 6 - 1))), 40, 0.085, 10), tube);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.065, chord, 12).rotateZ(-Math.PI / 2).translate(0.02 * chord, 0, 0), tube);
    const grip = (x: number) => new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 14, Math.PI).rotateZ(Math.PI).translate(x, -0.05, 0), new THREE.MeshStandardMaterial({ color: 0xffcf5a, roughness: 0.6 }));
    this.group.add(cloth, edge, strut, grip(0.26 * chord), grip(-0.12 * chord));
  }

  /** Puts the wing in the rider's hands and returns where they hold it: front hand, back hand. */
  hold(s: SimState, w: WingState, chest: THREE.Vector3, kneel: number): [THREE.Vector3, THREE.Vector3] {
    const fwd = V(Math.cos(s.heading), 0, Math.sin(s.heading)), right = V(-fwd.z, 0, fwd.x), windward = right.clone().multiplyScalar(w.side);
    const k = w.up * w.up * (3 - 2 * w.up), c = Math.cos(w.sheet), n = Math.sin(w.sheet);
    // Leaned over the rider, so the lower tip stays clear of the water. More so on the knees.
    const tilt = 0.62 + 0.5 * kneel;
    const front = fwd.clone().multiplyScalar(c).addScaledVector(windward, n);
    const pull = fwd.clone().multiplyScalar(n).addScaledVector(windward, -c).multiplyScalar(Math.cos(tilt)).addScaledVector(UP, Math.sin(tilt));
    // Overhead its nose points into the wind.
    const nose = fwd.clone().multiplyScalar(Math.cos(w.awa)).addScaledVector(right, Math.sin(w.awa)).addScaledVector(UP, 0.05 + 0.25 * w.carry).normalize();
    const x = front.lerp(nose, k).normalize(), y = pull.lerp(UP, k);
    y.addScaledVector(x, -y.dot(x)).normalize();
    this.group.matrixAutoUpdate = false;
    const at = chest.clone().addScaledVector(y, REACH + 0.08 * k).addScaledVector(x, -0.07 * this.chord);
    this.group.matrix.makeBasis(x, y, x.clone().cross(y)).setPosition(at);
    this.group.matrixWorldNeedsUpdate = true;
    const grip = (q: number) => at.clone().addScaledVector(x, q * this.chord).addScaledVector(y, -0.12);
    return [grip(0.26), grip(-0.12)];
  }

  /** The canopy billows when full and shakes when it flutters. */
  update(w: WingState, now: number, dt: number): void {
    const e = Math.min(1, dt * 9);
    this.fill += (Math.max(w.stall * 0.8, 1 - w.flutter) * Math.min(1, w.aws / 5) - this.fill) * e;
    this.shake += (w.flutter * Math.min(1, w.aws / 7) - this.shake) * e;
    const p = this.canopy.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i <= SPAN; i++) for (let j = 0; j <= CHORD; j++) {
      const a = i * (CHORD + 1) + j, t = j / CHORD, u = (i / SPAN) * 2 - 1;
      const belly = 4 * t * (1 - t) * (1 - 0.6 * u * u) * 0.17 * this.chord * this.fill;
      const flap = Math.sin(now * 23 - t * 7 + u * 4) * t * t * 0.13 * this.chord * this.shake;
      p.setY(a, this.rest[a * 3 + 1] + belly + flap);
    }
    p.needsUpdate = true;
    this.canopy.computeVertexNormals();
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
}
