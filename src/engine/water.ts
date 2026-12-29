import * as THREE from 'three';
import { PATCH_EDGE, type WaveField } from '../sim/waves.ts';
import { GUST, GUST_WAVES, type WindField } from '../sim/wind.ts';

const MAX = 5, PATCHES = 4;
/** Metres between the arrows on a gust. */
const ARROWS = 11;
/** Bottom of the cutaway: below the lower edge of a tall phone screen. */
const DEEP = -40;
/** Colour of the water in the cutaway at a height. Shared with what swims in it. */
export const DEEP_COLOR = /* glsl */ `
  vec3 deepColor(float y) { return mix(vec3(0.06, 0.44, 0.50), vec3(0.008, 0.10, 0.17), pow(clamp(-y / 3.2, 0.0, 1.0), 0.65)); }`;
const WAVES = /* glsl */ `
  uniform int uN; uniform vec4 uA[${MAX}]; uniform vec3 uB[${MAX}]; uniform float uT;
  uniform int uPN; uniform vec3 uP[${PATCHES}]; // rough patches: from, to, strength
  varying float vR;
  // uA: amplitude, wavenumber, frequency, phase. uB: direction x, direction z, velocity factor.
  vec4 sea(vec2 p) { // height, slope x, slope z, vertical water speed
    vec4 r = vec4(0.0);
    for (int i = 0; i < ${MAX}; i++) {
      if (i >= uN) break;
      float a = uA[i].y * dot(uB[i].xy, p) - uA[i].z * uT + uA[i].w;
      float s = sin(a);
      r.x += uA[i].x * cos(a);
      r.yz -= uA[i].x * uA[i].y * uB[i].xy * s;
      r.w += uA[i].x * uA[i].z * s;
    }
    vR = 0.0;
    if (uPN > 0) {
      float e = 0.0, d = 0.0;
      for (int i = 0; i < ${PATCHES}; i++) {
        if (i >= uPN) break;
        float a = clamp((p.x - uP[i].x) / ${PATCH_EDGE.toFixed(1)}, 0.0, 1.0), b = clamp((uP[i].y - p.x) / ${PATCH_EDGE.toFixed(1)}, 0.0, 1.0);
        float f = a * a * (3.0 - 2.0 * a), g = b * b * (3.0 - 2.0 * b);
        e += uP[i].z * f * g;
        d += uP[i].z * (6.0 * a * (1.0 - a) * g - 6.0 * b * (1.0 - b) * f) / ${PATCH_EDGE.toFixed(1)};
      }
      r.y = r.y * e + r.x * d;
      r.x *= e; r.z *= e; r.w *= e; vR = clamp(e, 0.0, 1.0);
    }
    return r;
  }`;

/** Water surface drawn from the same wave trains the simulation uses, plus a cutaway for the side view. */
export class Water {
  readonly group = new THREE.Group();
  private readonly surface: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly face: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly back: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private static readonly SEG = 260;
  private static readonly HALF = 46;

  constructor(sun: THREE.Vector3, horizon: THREE.Color) {
    const n = 220, half = 420, pos: number[] = [], idx: number[] = [];
    const warp = (i: number) => { const u = (i / n) * 2 - 1; return Math.sign(u) * (Math.abs(u) * 14 + Math.abs(u) ** 4 * (half - 14)); };
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(warp(i), 0, warp(j));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const uniforms = {
      uN: { value: 0 }, uT: { value: 0 }, uTime: { value: 0 },
      uA: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) },
      uB: { value: Array.from({ length: MAX }, () => new THREE.Vector3()) },
      uPN: { value: 0 }, uP: { value: Array.from({ length: PATCHES }, () => new THREE.Vector3()) },
      uC: { value: new THREE.Vector2() }, uCut: { value: 0 }, uLift: { value: 0 },
      uGust: { value: new THREE.Vector4() }, uGusty: { value: 0 }, uDrift: { value: 0 },
      uSun: { value: sun }, uHorizon: { value: horizon },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms, transparent: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `${WAVES}
        uniform vec2 uC; varying vec3 vP; varying vec4 vS;
        void main() {
          vec3 p = position; p.xz += uC;
          vS = sea(p.xz); p.y = vS.x; vP = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec2 uC; uniform float uCut, uTime, uLift; uniform vec3 uSun, uHorizon;
        uniform vec4 uGust; uniform float uGusty, uDrift; // towards the wind x and z, its speed, the gusts' clock
        varying vec3 vP; varying vec4 vS; varying float vR;
        float gust(vec2 w) { // w: metres towards the wind, and across it
          float a = uGust.w + w.x / uGust.z;
          return ${GUST_WAVES.map(([s, a, b, p]) => `${s.toFixed(3)} * sin(${a.toFixed(3)} * a + ${b.toFixed(3)} * w.y + ${p.toFixed(3)})`).join(' + ').replaceAll('+ -', '- ')};
        }
        float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          vec4 h = fract(sin(vec4(dot(i, vec2(12.99, 78.23)), dot(i + vec2(1.0, 0.0), vec2(12.99, 78.23)), dot(i + vec2(0.0, 1.0), vec2(12.99, 78.23)), dot(i + 1.0, vec2(12.99, 78.23)))) * 43758.5);
          return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
        vec2 ripple(vec2 p, float t) {
          vec2 d = vec2(0.0); float f = 1.7, a = 0.05; vec2 k = vec2(0.8, 0.6);
          for (int i = 0; i < 5; i++) {
            d += k * a * cos(dot(k, p) * f + t * sqrt(f) * 2.1);
            k = vec2(k.x * 0.36 - k.y * 0.93, k.x * 0.93 + k.y * 0.36); f *= 1.7; a *= 0.86;
          }
          return d;
        }
        void main() {
          if (uCut > 0.5 && vP.z > uC.y + 0.001) discard;
          vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
          float near = exp(-dist * 0.03);
          vec2 wind = vec2(dot(vP.xz, uGust.xy), dot(vP.xz, vec2(-uGust.y, uGust.x)));
          float g = uGusty > 0.0 ? gust(wind) : 0.0, puff = uGusty * smoothstep(${(GUST - 0.08).toFixed(3)}, ${(GUST + 0.12).toFixed(3)}, g);
          vec2 r = ripple(vP.xz, uTime) * (0.25 + 0.75 * near) * (1.0 + 1.3 * vR + 0.9 * puff);
          vec3 N = normalize(vec3(-vS.y - r.x, 1.0, -vS.z - r.y));
          if (dot(N, V) < 0.0) N = reflect(N, V);
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 sky = mix(uHorizon, vec3(0.23, 0.50, 0.72), smoothstep(0.0, 0.55, R.y));
          vec3 body = mix(vec3(0.012, 0.16, 0.22), vec3(0.03, 0.36, 0.38), clamp(0.45 + vS.x * 0.9, 0.0, 1.0));
          vec3 c = mix(body, sky, clamp(fres, 0.0, 0.85));
          float up = smoothstep(0.08, 0.45, vS.w);
          c = mix(c, vec3(0.16, 0.86, 0.36) * (0.8 + 0.4 * fres), uLift * up * 0.55 * exp(-dist * 0.014));
          c += vec3(1.0, 0.92, 0.75) * pow(max(dot(R, uSun), 0.0), 240.0) * 1.4;
          float steep = length(vS.yz);
          c = mix(c, vec3(0.93, 0.97, 0.98), smoothstep(0.24, 0.42, steep) * smoothstep(0.0, 0.3, vS.x) * 0.35);
          // Rough patches look darker, with broken white crests, so they show from a distance.
          c = mix(c, body * 0.75, vR * 0.4);
          c = mix(c, vec3(0.95, 0.98, 0.99), vR * smoothstep(0.05, 0.16, vS.x + r.x * 0.5) * 0.6);
          if (puff > 0.0) {
            // A gust is a dark, ruffled patch, with streaks and arrows that run with the wind.
            c = mix(c, vec3(0.008, 0.085, 0.15), puff * 0.62);
            vec2 run = vec2(wind.x + uDrift, wind.y);
            float streak = smoothstep(0.62, 0.9, grain(vec2(run.x * 0.2, run.y * 4.5))) * exp(-dist * 0.03);
            vec2 q = vec2(run.x / ${ARROWS.toFixed(1)}, run.y / ${ARROWS.toFixed(1)}); q.x += 0.5 * mod(floor(q.y), 2.0); q = (fract(q) - 0.5) * ${ARROWS.toFixed(1)};
            float tip = q.x + 1.3 - abs(q.y) * 1.15, soft = 0.04 + dist * 0.006;
            float arrow = smoothstep(-soft, soft, tip) * smoothstep(-soft, soft, 0.85 - tip) * smoothstep(-soft, soft, 1.9 - abs(q.y));
            c = mix(c, vec3(0.90, 0.98, 1.0), puff * max(streak * 0.38, arrow * 0.8) * exp(-dist * 0.012));
          }
          c = mix(c, uHorizon, 1.0 - exp(-dist * 0.0048));
          gl_FragColor = vec4(c, uCut > 0.5 ? 1.0 : mix(0.84, 1.0, smoothstep(4.0, 26.0, dist)));
          #include <colorspace_fragment>
        }`,
    });
    this.surface = new THREE.Mesh(g, mat);
    this.surface.frustumCulled = false;
    this.surface.renderOrder = 2;

    const strip = () => {
      const s = new THREE.BufferGeometry(), S = Water.SEG;
      s.setAttribute('position', new THREE.BufferAttribute(new Float32Array((S + 1) * 6), 3));
      const ix: number[] = [];
      for (let i = 0; i < S; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
      s.setIndex(ix);
      return s;
    };
    const depthMat = (alphaTop: number, alphaLow: number) => new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: alphaTop === 1,
      uniforms: { uTime: uniforms.uTime, uTop: { value: alphaTop }, uLow: { value: alphaLow } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uTop, uLow; varying vec3 vP;
        ${DEEP_COLOR}
        void main() {
          float d = clamp(-vP.y / 3.2, 0.0, 1.0);
          vec3 c = deepColor(vP.y);
          float rays = sin(vP.x * 1.1 + vP.y * 0.7 + uTime * 0.4) * sin(vP.x * 0.43 - uTime * 0.23);
          c += vec3(0.05, 0.10, 0.10) * max(rays, 0.0) * (1.0 - d);
          gl_FragColor = vec4(c, mix(uTop, uLow, d));
          #include <colorspace_fragment>
        }`,
    });
    this.back = new THREE.Mesh(strip(), depthMat(1, 1));
    this.face = new THREE.Mesh(strip(), depthMat(0.2, 0.42));
    this.line = new THREE.Mesh(strip(), new THREE.MeshBasicMaterial({ color: 0xd9fbff, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    this.back.renderOrder = 1; this.face.renderOrder = 5; this.line.renderOrder = 6;
    for (const m of [this.back, this.face, this.line]) { m.frustumCulled = false; this.group.add(m); }
    this.group.add(this.surface);
  }

  private fill(m: THREE.Mesh<THREE.BufferGeometry>, w: WaveField, t: number, cx: number, z: number, top: number, bottom: number | null): void {
    const a = m.geometry.getAttribute('position') as THREE.BufferAttribute, S = Water.SEG, H = Water.HALF;
    for (let i = 0; i <= S; i++) {
      const x = cx - H + (i / S) * H * 2, e = w.height(x, z, t) + top;
      a.setXYZ(i * 2, x, e, z);
      a.setXYZ(i * 2 + 1, x, bottom ?? e - 0.022, z);
    }
    a.needsUpdate = true;
  }

  /** `cut` opens the water at the rider so the foil can be seen from the side. */
  update(w: WaveField, t: number, realTime: number, x: number, z: number, cut: boolean, lift: number, wind: WindField | null): void {
    const u = this.surface.material.uniforms;
    u.uGusty.value = wind?.gusts ? 1 : 0;
    if (wind) {
      (u.uGust.value as THREE.Vector4).set(Math.cos(wind.from), Math.sin(wind.from), wind.drift, wind.clock(t));
      // A whole number of arrows, so they never jump and the numbers stay small.
      u.uDrift.value = (wind.clock(t) * wind.drift) % (ARROWS * 100);
    }
    u.uN.value = Math.min(MAX, w.trains.length);
    w.trains.slice(0, MAX).forEach((c, i) => {
      (u.uA.value as THREE.Vector4[])[i].set(c.a * w.size, c.k, c.w, c.phase);
      (u.uB.value as THREE.Vector3[])[i].set(c.dx, c.dz, 1);
    });
    u.uPN.value = Math.min(PATCHES, w.patches.length);
    w.patches.slice(0, PATCHES).forEach((p, i) => (u.uP.value as THREE.Vector3[])[i].set(p.from, p.to, p.strength));
    u.uT.value = w.clock(t);
    u.uTime.value = realTime;
    (u.uC.value as THREE.Vector2).set(x, z);
    u.uCut.value = cut ? 1 : 0;
    u.uLift.value = lift;
    this.face.visible = this.back.visible = this.line.visible = cut;
    if (cut) {
      this.fill(this.back, w, t, x, z - 3, -0.01, DEEP);
      this.fill(this.face, w, t, x, z + 0.004, 0, DEEP);
      this.fill(this.line, w, t, x, z + 0.008, 0.008, null);
    }
  }
}
