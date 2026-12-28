import * as THREE from 'three';

const N = 16, LENGTH = 16;

/** Tow rope from the rider's hands to a boat out of view. Straight when pulling, sagging when slack. */
export class Rope {
  readonly mesh: THREE.InstancedMesh;
  private tight = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 6), new THREE.MeshBasicMaterial({ color: 0xffcf5a }), N);
    this.mesh.frustumCulled = false;
  }
  update(from: THREE.Vector3, heading: number, pull: number, on: boolean, dt: number): void {
    this.mesh.visible = on;
    if (!on) return;
    this.tight += ((pull > 8 ? 1 : 0) - this.tight) * Math.min(1, dt * 6);
    const dir = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading)), sag = 0.05 + (1 - this.tight) * 0.75;
    const at = (i: number) => { const u = i / N, p = from.clone().addScaledVector(dir, u * LENGTH); p.y += u * 0.25 - 4 * u * (1 - u) * sag; return p; };
    for (let i = 0; i < N; i++) {
      const a = at(i), b = at(i + 1), d = b.clone().sub(a), len = d.length();
      this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(len));
      this.m.compose(a.add(b).multiplyScalar(0.5), this.q, new THREE.Vector3(1, len, 1));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
