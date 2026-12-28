import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SeaLife } from '../src/engine/sealife.ts';
import { WaveField } from '../src/sim/waves.ts';

/** Rides past the side camera for some minutes and looks at every frame in which something swims. */
function ride(aspect: number, speed: number, heading: number, waves: WaveField, seconds = 400) {
  const life = new SeaLife(), camera = new THREE.PerspectiveCamera(42, aspect, 0.05, 1200), dir = Math.cos(heading);
  camera.updateProjectionMatrix();
  const seen = new Set<THREE.Object3D>(), box = new THREE.Box3(), dt = 1 / 30;
  let busy = 0, most = 0, shallowest = Infinity, nearest = -Infinity, farthest = Infinity, backwards = 0, before: number | null = null;
  for (let i = 0; i < seconds / dt; i++) {
    const t = i * dt, x = dir * speed * t;
    camera.position.set(x + 0.15, 0.62, 5.4);
    camera.lookAt(x + 0.35, 0.42, 0);
    life.update(camera, waves, t, dt, t, x, 0, heading);
    const out = life.group.children.filter((c) => c.visible);
    most = Math.max(most, out.length);
    const c = out[0];
    if (!c) { before = null; continue; }
    busy++;
    seen.add(c);
    const at = c.position.x - x;
    if (before !== null && (at - before) * dir > 0) backwards++;
    before = at;
    if (i % 10) continue;
    box.setFromObject(c);
    shallowest = Math.min(shallowest, waves.height(c.position.x, c.position.z, t) - box.max.y);
    nearest = Math.max(nearest, box.max.z);
    farthest = Math.min(farthest, box.min.z);
  }
  return { life, seen: seen.size, busy: (busy * dt) / seconds, most, shallowest, nearest, farthest, backwards };
}

describe('sea life', () => {
  const swell = new WaveField([{ height: 1, period: 5, dir: 0, phase: 0 }]);
  it.each([
    ['a computer', 1.6, 5, 0, new WaveField()], ['a phone', 0.46, 5, 0, new WaveField()],
    ['a rider going back', 1.6, 5, Math.PI, new WaveField()], ['a rider standing still', 1.6, 0, 0, new WaveField()], ['swell', 1.6, 6, 0, swell],
  ] as const)('stays in the background: %s', (_, aspect, speed, heading, waves) => {
    const r = ride(aspect, speed, heading, waves);
    expect(r.most).toBe(1);
    expect(r.seen).toBeGreaterThan(2);
    // More empty water than visitors, except when nothing else is going on.
    if (speed) expect(r.busy).toBeLessThan(0.5);
    expect(r.shallowest).toBeGreaterThan(0.6);
    // Behind the wing tips and in front of the back wall.
    expect(r.nearest).toBeLessThan(-1.2);
    expect(r.farthest).toBeGreaterThan(-3);
    expect(r.backwards).toBe(0);
  });

  it('is gone after a jump', () => {
    const { life } = ride(1.6, 5, 0, new WaveField(), 9);
    life.clear();
    expect(life.group.children.some((c) => c.visible)).toBe(false);
  });
});
