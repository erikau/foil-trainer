import * as THREE from 'three';
import type { SimState } from '../sim/sim.ts';
import type { WaveField } from '../sim/waves.ts';

const SEG = 56;
/** A flat ring that lies on the water and follows its shape. */
class FloatingRing {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly inner: number;
  private readonly outer: number;
  constructor(color: number, inner: number, outer: number) {
    this.inner = inner;
    this.outer = outer;
    const g = new THREE.BufferGeometry(), ix: number[] = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
    for (let i = 0; i < SEG; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setIndex(ix);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }
  place(waves: WaveField, t: number, x: number, z: number, scale: number): void {
    const p = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2, c = Math.cos(a) * scale, n = Math.sin(a) * scale;
      [this.inner, this.outer].forEach((r, j) => p.setXYZ(i * 2 + j, x + c * r, waves.height(x + c * r, z + n * r, t) + 0.05, z + n * r));
    }
    p.needsUpdate = true;
  }
}

/** What the water has to offer, drawn on the water: a green ring around you while a wave carries you, and a gold mark where to meet the next. */
export class WaveMarks {
  readonly group = new THREE.Group();
  private readonly zone = new FloatingRing(0xb9ffca, 1.2, 1.36);
  private readonly meet = new FloatingRing(0xffcf5a, 1.7, 2.15);
  private readonly pin: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  private readonly at = new THREE.Vector2();
  private inZone = 0;
  private shown = 0;

  constructor() {
    this.pin = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.95, 4), new THREE.MeshBasicMaterial({ color: 0xffcf5a, transparent: true, opacity: 0, depthWrite: false }));
    this.pin.rotation.x = Math.PI;
    this.pin.renderOrder = 8;
    this.group.add(this.zone.mesh, this.meet.mesh, this.pin);
  }

  update(s: SimState, waves: WaveField, zone: boolean, meet: { x: number; z: number } | undefined, dt: number, now: number): void {
    this.inZone += ((zone ? 1 : 0) - this.inZone) * Math.min(1, dt * 7);
    this.zone.mesh.visible = this.inZone > 0.02;
    this.zone.mesh.material.opacity = 0.9 * this.inZone;
    if (this.zone.mesh.visible) this.zone.place(waves, s.t, s.x, s.z, 1.25 - 0.25 * this.inZone);

    // Small corrections slide. For a new place the mark fades out first, so it never flies across the water.
    const far = !!meet && Math.hypot(meet.x - this.at.x, meet.z - this.at.y) > 5;
    if (meet && this.shown < 0.03) this.at.set(meet.x, meet.z);
    else if (meet && !far) this.at.lerp(new THREE.Vector2(meet.x, meet.z), Math.min(1, dt * 4));
    this.shown += ((meet && !far ? 1 : 0) - this.shown) * Math.min(1, dt * 8);
    this.meet.mesh.visible = this.pin.visible = this.shown > 0.02;
    this.meet.mesh.material.opacity = this.pin.material.opacity = 0.95 * this.shown;
    if (!this.meet.mesh.visible) return;
    this.meet.place(waves, s.t, this.at.x, this.at.y, 1 + 0.06 * Math.sin(now * 4));
    this.pin.position.set(this.at.x, waves.height(this.at.x, this.at.y, s.t) + 1.55 + 0.12 * Math.sin(now * 4), this.at.y);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of [this.zone.mesh, this.meet.mesh, this.pin]) { m.geometry.dispose(); m.material.dispose(); }
  }
}
