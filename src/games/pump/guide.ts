import * as THREE from 'three';
import { MAST, type SimState } from '../../sim/sim.ts';

/** Pieces the route is drawn with. */
const ROUTE = 96;
const ORANGE = 0xff7a3d, GREEN = 0x86e3a2;
type Look = 'idle' | 'want' | 'down';
const LOOKS: Record<Look, [string, string, string]> = {
  idle: ['rgb(10 39 48 / .82)', '#9be7e4', '#f1f8f7'], want: ['#ff7a3d', '#ffffff', '#1d0c02'], down: ['#f1f8f7', '#ff7a3d', '#0a2730'],
};

function label(key: string, name: string, look: Look): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 288; c.height = 176;
  const g = c.getContext('2d')!, [fill, edge, ink] = LOOKS[look], font = getComputedStyle(document.body).fontFamily;
  g.fillStyle = fill; g.strokeStyle = edge; g.lineWidth = 8;
  g.beginPath(); g.roundRect(6, 6, 276, 164, 26); g.fill(); g.stroke();
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (key) { g.font = `700 84px ${font}`; g.fillText(key, 144, 66); }
  g.font = `600 ${key ? 40 : 50}px ${font}`;
  g.fillText(name, 144, key ? 134 : 90);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Shows what the feet do: how hard each one pushes, which key it is, and where the wing should be. */
export class FootGuide {
  readonly group = new THREE.Group();
  private readonly feet: { x: number; side: 1 | -1; shaft: THREE.Mesh; tip: THREE.Mesh; tag: THREE.Sprite; looks: Record<Look, THREE.CanvasTexture> }[];
  private readonly band: THREE.Group;
  /** The band drawn along the route, with its two edges. */
  private readonly route: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];

  constructor(touch: boolean) {
    // Drawn on top of everything, so neither water nor legs hide it.
    const on = { depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false };
    const foot = (x: number, side: 1 | -1, key: string, name: string) => {
      const m = new THREE.MeshBasicMaterial({ color: ORANGE, ...on });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1, 12).translate(0, -0.5, 0), m);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.11, 16).rotateX(Math.PI).translate(0, -0.055, 0), m);
      const looks = { idle: label(key, name, 'idle'), want: label(key, name, 'want'), down: label(key, name, 'down') };
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: looks.idle, ...on }));
      for (const o of [shaft, tip, tag]) { o.renderOrder = 21; this.group.add(o); }
      return { x, side, shaft, tip, tag, looks };
    };
    this.feet = [foot(-0.24, -1, touch ? '' : 'A', 'Back foot'), foot(0.24, 1, touch ? '' : 'D', 'Front foot')];
    this.band = new THREE.Group();
    const strip = (h: number, y: number, opacity: number) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(3.4, h), new THREE.MeshBasicMaterial({ color: GREEN, opacity, side: THREE.DoubleSide, ...on }));
      p.position.y = y; p.renderOrder = 20;
      this.band.add(p);
    };
    strip(1, 0, 0.24); strip(0.05, 0.5, 0.95); strip(0.05, -0.5, 0.95);
    this.group.add(this.band);
    this.route = [0.2, 0.9, 0.9].map((opacity) => {
      const g = new THREE.BufferGeometry(), ix: number[] = [];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ROUTE + 1) * 6), 3));
      for (let i = 0; i < ROUTE; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
      g.setIndex(ix);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: GREEN, opacity, side: THREE.DoubleSide, ...on }));
      m.frustumCulled = false; m.renderOrder = 20;
      this.group.add(m);
      return m;
    });
  }

  private drawRoute(s: SimState, path: (x: number) => [number, number]): void {
    const at = this.route.map((m) => m.geometry.getAttribute('position') as THREE.BufferAttribute);
    for (let i = 0; i <= ROUTE; i++) {
      const x = s.x - 8 + (i / ROUTE) * 24, [lo, hi] = path(x);
      const pairs = [[hi, lo], [hi + 0.008, hi - 0.008], [lo + 0.008, lo - 0.008]];
      at.forEach((a, k) => { a.setXYZ(i * 2, x, pairs[k][0], s.z); a.setXYZ(i * 2 + 1, x, pairs[k][1], s.z); });
    }
    for (const a of at) a.needsUpdate = true;
  }

  /** `want`: the foot to use now, +1 front, -1 back. `reach`: metres in view behind the rider. */
  update(s: SimState, now: number, want: number, band: [number, number] | undefined, side: boolean, pixels: number, reach: number, path?: (x: number) => [number, number]): void {
    // Readable on a phone too: never much under 66 pixels wide.
    const big = Math.min(2.2, Math.max(1, 66 / (0.46 * pixels)));
    const c = Math.cos(s.heading), n = Math.sin(s.heading), tilt = s.pitch * 0.9 - 0.06;
    for (const f of this.feet) {
      const share = 0.5 + 0.38 * s.foot * f.side, len = 0.03 + 0.42 * Math.max(0, s.load) * share;
      const deck = s.y + MAST - 0.03, x = (k: number) => s.x + c * k, z = (k: number) => s.z + n * k;
      f.shaft.position.set(x(f.x), deck + f.x * tilt, z(f.x));
      f.shaft.scale.y = len;
      f.tip.position.set(x(f.x), deck + f.x * tilt - len, z(f.x));
      const look: Look = s.foot * f.side > 0.4 ? 'down' : want === f.side ? 'want' : 'idle';
      // Kept inside a narrow screen.
      const at = f.side * Math.max(0.5, Math.min(0.98 + 0.23 * (big - 1), side ? reach - 0.25 * big : Infinity)), grow = big * (look === 'want' ? 1 + 0.08 * Math.sin(now * 8) : 1);
      f.tag.material.map = f.looks[look];
      f.tag.position.set(x(at), s.y + MAST + 0.06, z(at));
      f.tag.scale.set(0.46 * grow, 0.281 * grow, 1);
    }
    this.band.visible = !!band && side && !path;
    for (const m of this.route) m.visible = !!path && side;
    if (path && side) this.drawRoute(s, path);
    if (band) {
      this.band.position.set(s.x, s.water.eta + (band[0] + band[1]) / 2, s.z);
      this.band.scale.y = band[1] - band[0];
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const f of this.feet) for (const t of Object.values(f.looks)) t.dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) (o.material as THREE.Material).dispose();
    });
  }
}
