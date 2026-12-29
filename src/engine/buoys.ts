import * as THREE from 'three';

/** Buoys to pass in order. The next one is orange and moves, the ones behind you fade. */
export class Buoys {
  private readonly all: THREE.Mesh<THREE.ConeGeometry, THREE.MeshStandardMaterial>[];
  /** `props` disposes of them with the rest of the scenery. */
  constructor(gates: { x: number; z: number }[], props: THREE.Group, size = 1) {
    this.all = gates.map((g) => {
      const b = new THREE.Mesh(new THREE.ConeGeometry(0.55 * size, 1.7 * size, 20), new THREE.MeshStandardMaterial({ color: 0xff6a2b, roughness: 0.5 }));
      b.position.set(g.x, 0.6 * size, g.z);
      props.add(b);
      return b;
    });
  }
  update(next: number, now: number): void {
    this.all.forEach((b, i) => {
      const on = i === next;
      b.scale.setScalar(on ? 1.25 + Math.sin(now * 5) * 0.08 : 0.8);
      b.material.color.set(on ? 0xff6a2b : i < next ? 0x6fc7c2 : 0xf4f7f5);
      b.material.emissive.set(on ? 0x6a2000 : 0);
    });
  }
}
