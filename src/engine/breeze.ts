import * as THREE from 'three';
import type { WindField } from '../sim/wind.ts';

const N = 150, REACH = 34;

/** Wind you can see: streaks just over the water that run with it. Gusts show as longer, brighter ones. */
export class Breeze {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly at = Array.from({ length: N }, () => ({ x: (Math.random() - 0.5) * 2 * REACH, z: (Math.random() - 0.5) * 2 * REACH, y: 0.06 + Math.random() ** 3 * 2.4, age: Math.random() * 3 }));
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }), N);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  /** `behind`: only show streaks beyond the rider. From the side, nearer ones would cross the water that is cut open. */
  update(wind: WindField, x: number, z: number, t: number, dt: number, behind = false): void {
    this.at.forEach((p, i) => {
      const v = wind.at(p.x, p.z, t), speed = Math.hypot(v.x, v.z);
      p.x += v.x * dt; p.z += v.z * dt; p.age += dt;
      // Streaks that leave the area come back in on the other side.
      if (p.x - x > REACH) p.x -= 2 * REACH; else if (x - p.x > REACH) p.x += 2 * REACH;
      if (p.z - z > REACH) p.z -= 2 * REACH; else if (z - p.z > REACH) p.z += 2 * REACH;
      if (p.age > 3) p.age = 0;
      const life = Math.sin((p.age / 3) * Math.PI), near = behind && p.z > z ? 0 : Math.max(0, 1 - Math.hypot(p.x - x, p.z - z) / REACH), force = Math.max(0.2, 1 + 1.7 * wind.gust(p.x, p.z, t));
      this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(v.z, v.x));
      this.m.compose(new THREE.Vector3(p.x, p.y, p.z), this.q, new THREE.Vector3((0.4 + speed * 0.17) * life * force, 1, 0.028 * life * Math.min(2.4, force) * Math.min(1, near * 3) + 1e-4));
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}
