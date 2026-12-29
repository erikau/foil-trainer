import * as THREE from 'three';
import { chord, span, type Foil } from '../sim/foils.ts';
import { MAST, type SimState } from '../sim/sim.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** Tapered wing made from a few spanwise stations, with a slight droop at the tips. */
function wingGeometry(b: number, c: number, droop: number): THREE.BufferGeometry {
  const S = 20, R = 14, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= S; i++) {
    const u = (i / S) * 2 - 1, k = Math.sqrt(Math.max(0.03, 1 - Math.abs(u) ** 2.6));
    const ch = c * 1.18 * k, sweep = -0.35 * c * u * u;
    for (let j = 0; j < R; j++) {
      const a = (j / R) * Math.PI * 2, x = Math.cos(a) * 0.5;
      const th = Math.sin(a) * 0.065 * Math.sqrt(Math.max(0, 0.55 + x)) * 1.2;
      pos.push(x * ch + sweep, th * ch - droop * u * u, (u * b) / 2);
    }
  }
  for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) {
    const a = i * R + j, b2 = i * R + ((j + 1) % R);
    idx.push(a, b2, a + R, b2, b2 + R, a + R);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export interface Pose {
  /** Holding a tow rope: both hands forward. */
  tow?: boolean;
  /** Set while on the dock: position along it and how far through the jump. */
  dock?: { x: number; stride: number; jump: number };
  fall: number;
  /** Holding a wing. `turn` is which way the rider faces: 0 to the right, π to the left. `kneel` goes from 0 to 1. */
  wing?: { turn: number; kneel: number; hold(chest: THREE.Vector3): [THREE.Vector3, THREE.Vector3] };
  /** Standing on land: no board under the feet. */
  land?: boolean;
}

/** Rider, board and foil, posed from the simulation every frame. */
export class RiderView {
  readonly group = new THREE.Group();
  private readonly craft = new THREE.Group();
  private readonly limbs = new Map<string, THREE.Mesh>();
  private readonly head: THREE.Mesh;
  private readonly parts: THREE.Object3D[] = [];
  private arm = 0;
  /** Where the front hand is, for the tow rope. */
  readonly hand = V();

  /** `big`: a board with enough volume to float the rider. */
  constructor(foil: Foil, vest = 0xff6a2b, big = false) {
    const std = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
    const carbon = std(0x1b242b, 0.35, 0.3), wing = std(0xf4f7f5, 0.35), suit = std(0x17333f, 0.8), skin = std(0xc98f6b, 0.7);
    this.craft.rotation.order = 'YZX';
    const b = span(foil), c = chord(foil);
    const front = new THREE.Mesh(wingGeometry(b, c, 0.05 * b), wing);
    const fuse = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.68, 4, 10).rotateZ(Math.PI / 2).translate(-0.27, 0, 0), carbon);
    const stab = new THREE.Mesh(wingGeometry(Math.min(0.46, b * 0.42), 0.055, 0.01).translate(-0.6, 0.012, 0), carbon);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, MAST, 18).scale(0.12, 1, 0.017).translate(-0.12, MAST / 2, 0), carbon);
    const shape = new THREE.Shape();
    shape.moveTo(-0.62, -0.17); shape.lineTo(-0.62, 0.17);
    shape.bezierCurveTo(-0.3, 0.25, 0.25, 0.26, 0.6, 0.03);
    shape.lineTo(0.6, -0.03);
    shape.bezierCurveTo(0.25, -0.26, -0.3, -0.25, -0.62, -0.17);
    const boardGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.015, bevelSegments: 3, curveSegments: 14 });
    boardGeo.rotateX(-Math.PI / 2);
    if (big) boardGeo.scale(1.4, 1.5, 1.4);
    boardGeo.translate(-0.05, MAST, 0);
    const board = new THREE.Mesh(boardGeo, std(0xf2c33c, 0.5));
    this.craft.add(front, fuse, stab, mast, board);
    this.group.add(this.craft);

    const limb = (name: string, r: number, m: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, 1, 5, 12), m);
      this.limbs.set(name, mesh);
      this.group.add(mesh);
      this.parts.push(mesh);
    };
    for (const s of ['F', 'B']) {
      limb(`thigh${s}`, 0.075, suit); limb(`shin${s}`, 0.055, suit); limb(`foot${s}`, 0.045, carbon);
      limb(`upper${s}`, 0.045, suit); limb(`fore${s}`, 0.038, skin);
    }
    limb('torso', 0.135, std(vest, 0.7));
    limb('shoulders', 0.075, std(vest, 0.7));
    limb('hips', 0.095, suit);
    limb('neck', 0.05, skin);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), skin);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), std(0xf4f7f5, 0.4));
    helmet.position.y = 0.012;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.045, 0.03), std(0x0f1f27, 0.3));
    visor.position.set(0.02, 0.015, 0.1);
    this.head.add(helmet, visor);
    this.group.add(this.head);
  }

  private bone(name: string, a: THREE.Vector3, b: THREE.Vector3): void {
    const m = this.limbs.get(name)!, d = b.clone().sub(a), len = Math.max(0.01, d.length());
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    m.scale.set(1, len, 1);
  }

  /** Two-bone reach: where the middle joint goes so both bones meet. */
  private joint(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
    const d = b.clone().sub(a), len = Math.min(d.length(), (l1 + l2) * 0.999);
    d.normalize();
    const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return a.clone().addScaledVector(d, x).addScaledVector(p, h);
  }

  update(s: SimState, dt: number, pose: Pose): void {
    const fwd = V(Math.cos(s.heading), 0, Math.sin(s.heading));
    /** To the right of the board, and the way the rider faces. The same, unless a wing turns the rider round. */
    const across = V(-Math.sin(s.heading), 0, Math.cos(s.heading));
    const w = pose.wing, side = w ? across.clone().multiplyScalar(Math.cos(w.turn)).addScaledVector(fwd, Math.sin(w.turn)) : across;
    this.craft.visible = !pose.land;
    const wx = pose.dock ? pose.dock.x : s.x, wy = pose.dock ? -0.24 : s.y;
    this.craft.position.set(wx, wy - (pose.fall > 0 ? Math.min(0.5, pose.fall * 0.7) : 0), s.z);
    const tilt = pose.fall > 0 ? Math.min(1.35, pose.fall * 2) : 0;
    this.craft.rotation.set(s.roll + tilt, -s.heading, pose.dock ? 0 : s.pitch * 0.9 - 0.06);
    this.craft.updateMatrixWorld();
    const at = (x: number, y: number, z: number) => this.craft.localToWorld(V(x, y, z));

    const deck = MAST + 0.085;
    let footF = at(0.24, deck, 0.02), footB = at(-0.24, deck, 0.02);
    const up = UP.clone().addScaledVector(across, Math.tan(s.roll) * 0.8).normalize();
    const kneel = w?.kneel ?? 0;
    let hip = footF.clone().add(footB).multiplyScalar(0.5).addScaledVector(up, Math.min(0.88, 0.71 + s.leg * 0.82) - 0.3 * kneel).addScaledVector(fwd, -0.12 * kneel);
    // Pressing brings the chest down over the front foot, going light opens it up.
    const lean = 0.2 - s.leg * 0.5;
    // Weight moves over the foot that is pushing.
    hip.addScaledVector(fwd, s.foot * 0.09);
    let chest = hip.clone().addScaledVector(up, 0.47).addScaledVector(side, lean * 0.5).addScaledVector(fwd, 0.07 + s.foot * 0.07);
    this.arm += (s.drive - this.arm) * Math.min(1, dt * 9);

    if (pose.dock) {
      const { jump, stride } = pose.dock, o = V(wx - 0.35, 0.62, s.z - 0.62);
      const run = (k: number) => o.clone().add(V(Math.sin(stride + k) * 0.34, Math.max(0, Math.cos(stride + k)) * 0.22 + 0.06, 0));
      const hop = Math.sin(Math.min(1, jump) * Math.PI) * 0.16, j = Math.min(1, jump);
      footB = run(0).lerp(footB, Math.min(1, j * 1.25)); footF = run(Math.PI).lerp(footF, j * j);
      hip = o.clone().add(V(0.02, 0.86, 0)).lerp(hip, j).add(V(0, hop, 0));
      chest = o.clone().add(V(0.2, 1.3, 0.06)).lerp(chest, j).add(V(0, hop, 0));
    }
    if (pose.fall > 0) {
      const f = pose.fall, d = fwd.clone().multiplyScalar(Math.min(1.7, f * 2.3)).addScaledVector(side, Math.min(0.6, f * 0.8));
      const y = f * 0.8 - f * f * 3.4, floor = s.water.eta - 0.05;
      const move = (p: THREE.Vector3, k: number) => { p.add(d.clone().multiplyScalar(k)); p.y = Math.max(floor - 0.1 * k, p.y + y * k); };
      move(chest, 1.25); move(hip, 1.05); move(footF, 0.75); move(footB, 0.6);
      hip.sub(chest).setLength(0.48).add(chest);
      for (const p of [footF, footB]) { const v = p.clone().sub(hip); if (v.length() > 0.86) p.copy(hip).add(v.setLength(0.86)); }
    }

    const spine = chest.clone().sub(hip).normalize();
    const hf = hip.clone().addScaledVector(fwd, 0.1), hb = hip.clone().addScaledVector(fwd, -0.1);
    const kf = this.joint(hf, footF, 0.45, 0.45, side.clone().addScaledVector(fwd, 0.55));
    const kb = this.joint(hb, footB, 0.45, 0.45, side.clone().addScaledVector(fwd, 0.15));
    if (kneel > 0) {
      // Knees on the deck, feet behind.
      const knee = (z: number) => at(0.16, deck + 0.03, z), foot = (z: number) => at(-0.42, deck + 0.02, z), apart = 0.13 * Math.cos(w!.turn || 0);
      kf.lerp(knee(apart), kneel); kb.lerp(knee(-apart), kneel);
      footF.lerp(foot(apart), kneel); footB.lerp(foot(-apart), kneel);
    }
    this.bone('thighF', hf, kf); this.bone('shinF', kf, footF);
    this.bone('thighB', hb, kb); this.bone('shinB', kb, footB);
    const toe = side.clone().multiplyScalar(0.11);
    this.bone('footF', footF.clone().sub(toe.clone().multiplyScalar(0.6)), footF.clone().add(toe));
    this.bone('footB', footB.clone().sub(toe.clone().multiplyScalar(0.6)), footB.clone().add(toe));
    this.bone('torso', hip.clone().addScaledVector(spine, 0.03), chest.clone().addScaledVector(spine, -0.08));
    this.bone('hips', hf, hb);

    // Arms swing up as the rider goes light and push down with the press.
    const lift = -this.arm * 0.3;
    const sf = chest.clone().addScaledVector(fwd, 0.17), sb = chest.clone().addScaledVector(fwd, -0.17);
    this.bone('shoulders', sf.clone().addScaledVector(fwd, -0.05), sb.clone().addScaledVector(fwd, 0.05));
    const hfwd = sf.clone().addScaledVector(fwd, 0.36).addScaledVector(up, -0.08 + lift).addScaledVector(side, 0.2);
    const hbk = sb.clone().addScaledVector(fwd, -0.34).addScaledVector(up, -0.1 + lift * 0.9).addScaledVector(side, 0.18);
    if (pose.dock && pose.dock.jump < 0.6) { hfwd.copy(at(0.1, deck, -0.18)); hbk.copy(at(-0.5, deck, -0.12)); }
    if (pose.tow && !pose.dock && pose.fall === 0) {
      hfwd.copy(chest).addScaledVector(fwd, 0.62).addScaledVector(up, -0.16);
      hbk.copy(chest).addScaledVector(fwd, 0.3).addScaledVector(up, -0.18).addScaledVector(side, 0.2);
    }
    if (w && pose.fall === 0) { const [front, back] = w.hold(chest); hfwd.copy(front); hbk.copy(back); }
    const ef = this.joint(sf, hfwd, 0.27, 0.25, up.clone().negate()), eb = this.joint(sb, hbk, 0.27, 0.25, up.clone().negate());
    const reach = (sh: THREE.Vector3, h: THREE.Vector3) => { const v = h.clone().sub(sh); return v.length() > 0.52 ? sh.clone().add(v.setLength(0.52)) : h; };
    this.bone('upperF', sf, ef); this.hand.copy(reach(sf, hfwd));
    this.bone('foreF', ef, this.hand);
    this.bone('upperB', sb, eb); this.bone('foreB', eb, reach(sb, hbk));
    this.head.position.copy(chest).addScaledVector(spine, 0.2).addScaledVector(fwd, 0.03);
    this.head.rotation.set(0, -s.heading + 0.75 + (w ? w.turn * (1 - 1.5 / Math.PI) : 0), 0);
    this.bone('neck', chest, this.head.position);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
}
