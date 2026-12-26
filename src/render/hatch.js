// What comes off the water on a warm evening, and what comes after you.
//
//   the hatch – on a mild, still evening (and a little at dawn) mayflies come off the creeks and dance over the
//               pools, and the trout come up for them: rings spreading where a trout holds (the deep water under
//               a cut bank, a pond, any slow deep reach). No hatch in cold water or hot, in wind or hard rain, in
//               a muddy flood or below a mine. A rising pool fishes far better (hotbar.fish asks risingAt).
//   the bite  – mosquitoes by still water on summer evenings and nights, blackflies along the creeks in spring.
//               Wind, cold and rain put them down; so does smoke. They cost you rest.
//
// Everything drawn here is in the scene from the start (three small shaders, linked at the warm-up).
import * as THREE from 'three';
import { G } from './materials.js';
import { W, waterAt, height, riverAt, stainAt } from '../world/worldgen.js';
import { smoothstep, clamp } from '../util/noise.js';

const RINGS = 28, FLIES = 180, SPOTS = 8, SWARM = 4, BITERS = 46;

const RING_V = `
attribute vec3 aC; attribute vec2 aB; // centre; birth time, size
uniform float uTime; varying vec2 vUv; varying float vA;
void main() {
  float age = uTime - aB.x, life = 2.6;
  float r = aB.y * (0.15 + age * 0.7);
  vA = (age < 0.0 || age > life) ? 0.0 : (1.0 - age / life);
  vUv = position.xz;
  vec3 p = aC + vec3(position.x * r, 0.012, position.z * r);
  gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const RING_F = `
uniform float uAmb; varying vec2 vUv; varying float vA;
void main() {
  float d = length(vUv);
  float ring = smoothstep(0.62, 0.8, d) * (1.0 - smoothstep(0.86, 1.0, d)) + 0.5 * smoothstep(0.2, 0.32, d) * (1.0 - smoothstep(0.36, 0.5, d));
  float a = ring * vA * 0.8;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(0.9, 0.93, 0.95) * (0.25 + 0.75 * min(1.0, uAmb)), a);
}`;
// mayflies: each belongs to one pool, and rises and falls over it (the spinners' dance)
const FLY_V = `
attribute vec3 aSeed;
uniform float uTime, uAmb; uniform vec4 uSpot[${SWARM}]; varying float vA;
void main() {
  int k = int(floor(aSeed.x * ${SWARM}.0));
  vec4 s = uSpot[0];
  ${Array.from({ length: SWARM - 1 }, (_, i) => `if (k == ${i + 1}) s = uSpot[${i + 1}];`).join(' ')}
  float f = fract(aSeed.x * ${SWARM}.0);
  float a = f * 6.283 + uTime * (0.15 + aSeed.y * 0.2) * (aSeed.z > 0.5 ? 1.0 : -1.0), r = 0.4 + aSeed.z * 3.2;
  float bob = abs(sin(uTime * (0.9 + aSeed.y * 0.9) + aSeed.z * 40.0));
  vec3 p = s.xyz + vec3(cos(a) * r, 0.25 + bob * (0.8 + aSeed.y * 1.6), sin(a) * r);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vA = s.w * step(aSeed.y, s.w * 1.2) * min(1.0, 0.35 + uAmb);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.01 ? 1.5 + 34.0 / max(1.0, -mv.z) : 0.0;
}`;
const FLY_F = `
varying float vA;
void main() {
  vec2 q = gl_PointCoord - 0.5; float d = dot(q, q);
  if (d > 0.25 || vA < 0.01) discard;
  gl_FragColor = vec4(vec3(0.95, 0.92, 0.78) * vA, vA * (1.0 - d * 3.0));
}`;
// the biters: dark specks that hang about your head
const BITE_V = `
attribute vec3 aSeed;
uniform float uTime, uBite; uniform vec3 uHead; varying float vA;
void main() {
  float t = uTime * (1.3 + aSeed.x * 1.7) + aSeed.z * 50.0;
  vec3 o = vec3(sin(t * 1.3 + aSeed.y * 9.0) + 0.4 * sin(t * 3.1), 0.5 * sin(t * 1.7 + aSeed.x * 7.0), cos(t * 1.1 + aSeed.z * 5.0) + 0.4 * cos(t * 2.7));
  vec3 p = uHead + o * (0.35 + aSeed.y * 0.9);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vA = step(aSeed.x, uBite);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vA > 0.0 ? clamp(5.0 / max(0.15, -mv.z), 1.5, 7.0) : 0.0;
}`;
const BITE_F = `
uniform float uAmb; varying float vA;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  if (dot(q, q) > 0.25 || vA < 0.5) discard;
  gl_FragColor = vec4(vec3(0.06, 0.05, 0.04) * min(1.0, uAmb + 0.2), 0.8);
}`;

export class Hatch {
  constructor(game) {
    this.game = game;
    this.level = 0;   // how much of a hatch is on, 0..1
    this.bite = 0;    // how bad the biting insects are where you stand, 0..1
    this.biter = '';  // 'mosquitoes' | 'blackflies'
    this.spots = [];  // where trout are rising: { x, y, z, k (how good a lie), next, born }
    this.ringI = 0; this.t1 = 0; this.t2 = 0; this.whineT = 3; this.toldT = 0;
    const sc = game.scene;
    // rings: a pool of flat quads on the water
    const pos = new Float32Array(RINGS * 18), aC = new Float32Array(RINGS * 18), aB = new Float32Array(RINGS * 12);
    const Q = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
    for (let i = 0; i < RINGS; i++) for (let v = 0; v < 6; v++) { pos[i * 18 + v * 3] = Q[v * 2]; pos[i * 18 + v * 3 + 2] = Q[v * 2 + 1]; aB[i * 12 + v * 2] = -1e6; }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rg.setAttribute('aC', this.aC = new THREE.BufferAttribute(aC, 3)); rg.setAttribute('aB', this.aB = new THREE.BufferAttribute(aB, 2));
    this.rings = new THREE.Mesh(rg, new THREE.ShaderMaterial({ vertexShader: RING_V, fragmentShader: RING_F, uniforms: { uTime: G.uTime, uAmb: G.uAmb }, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.rings.frustumCulled = false; this.rings.renderOrder = 3; sc.add(this.rings);
    const seeds = (n) => { const a = new Float32Array(n * 3); for (let i = 0; i < a.length; i++) a[i] = Math.random(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(a, 3)); return g; };
    this.flyU = { uTime: G.uTime, uAmb: G.uAmb, uSpot: { value: Array.from({ length: SWARM }, () => new THREE.Vector4()) } };
    this.flies = new THREE.Points(seeds(FLIES), new THREE.ShaderMaterial({ vertexShader: FLY_V, fragmentShader: FLY_F, uniforms: this.flyU, transparent: true, depthWrite: false }));
    this.flies.frustumCulled = false; sc.add(this.flies);
    this.biteU = { uTime: G.uTime, uAmb: G.uAmb, uBite: { value: 0 }, uHead: { value: new THREE.Vector3() } };
    this.biters = new THREE.Points(seeds(BITERS), new THREE.ShaderMaterial({ vertexShader: BITE_V, fragmentShader: BITE_F, uniforms: this.biteU, transparent: true, depthWrite: false }));
    this.biters.frustumCulled = false; sc.add(this.biters);
  }

  // a ring on the water (a rise; a skipped stone)
  ring(x, y, z, size) {
    const i = this.ringI = (this.ringI + 1) % RINGS, C = this.aC.array, B = this.aB.array, t = G.uTime.value;
    for (let v = 0; v < 6; v++) { C[i * 18 + v * 3] = x; C[i * 18 + v * 3 + 1] = y; C[i * 18 + v * 3 + 2] = z; B[i * 12 + v * 2] = t; B[i * 12 + v * 2 + 1] = size; }
    this.aC.needsUpdate = true; this.aB.needsUpdate = true;
  }
  // are trout rising at this water? 0..1
  risingAt(x, z) {
    let best = 0;
    for (const s of this.spots) { const d = Math.hypot(s.x - x, s.z - z); if (d < 14) best = Math.max(best, s.k * this.level * (1 - d / 20)); }
    return best;
  }

  // how much of a hatch the hour, the season and the weather allow (not where)
  hatchLevel() {
    const env = this.game.env, wx = env.weather;
    const season = { spring: 1, summer: 0.85, autumn: 0.5, winter: 0 }[env.season] ?? 0;
    if (!season) return 0;
    const t = env.time, eve = Math.exp(-Math.pow((t - (env.sunset - 0.02)) / 0.035, 2)), dawn = 0.35 * Math.exp(-Math.pow((t - (env.sunrise + 0.015)) / 0.025, 2));
    // the water runs a little behind the air: mild is right, cold or hot is not
    const T = env.valleyTemp, warm = smoothstep(7, 12, T) * (1 - smoothstep(24, 29, T));
    const P = this.game.player.pos, flood = this.game.runoff.near(P.x, P.z).up;
    const calm = (1 - smoothstep(0.35, 0.7, wx.wind)) * (1 - smoothstep(0.2, 0.55, wx.rain)) * (1 - smoothstep(0.2, 0.5, flood));
    // some evenings it comes off thick and some hardly at all
    const d = env.day * 12.9898, day = 0.55 + 0.45 * Math.abs(Math.sin(d) * 43758.5453 % 1);
    return clamp(Math.max(eve, dawn) * season * warm * calm * day * 1.25, 0, 1);
  }
  // look for water near you where a trout would hold
  seek() {
    const g = this.game, P = g.player.pos, now = G.uTime.value;
    for (let i = this.spots.length - 1; i >= 0; i--) { const s = this.spots[i]; if (now - s.born > 60 || Math.hypot(s.x - P.x, s.z - P.z) > 75) this.spots.splice(i, 1); }
    for (let n = 0; n < 6 && this.spots.length < SPOTS; n++) {
      const a = Math.random() * 6.283, d = 4 + Math.random() * 50, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
      const w = waterAt(x, z); if (!w || w.quarry || w.flood || w.ice > 1) continue;
      const depth = w.level - height(x, z); if (depth < 0.3) continue;
      if (stainAt(x, z) > 0.2) continue;
      const r = riverAt(x, z); if (Math.random() > g.creek.thick(x, z) * 1.6) continue; // (none there, none rise)
      // the same water the pole finds them in: under the cut bank on the outside of a bend first
      const k = w.lake || r.pool ? 0.6 : r.curv * r.side < -0.15 ? 1 : depth > 0.6 ? 0.45 : 0.2;
      if (Math.random() > k) continue;
      let near = false; for (const s of this.spots) if (Math.hypot(s.x - x, s.z - z) < 5) near = true;
      if (near) continue;
      this.spots.push({ x, y: w.level, z, k, next: now + Math.random() * 3, born: now });
    }
  }
  biteLevel() {
    const g = this.game, env = g.env, P = g.player, wx = env.weather;
    this.biter = '';
    if (env.indoor || g.inCave || P.swimming) return 0;
    const T = env.tempAt(P.pos.y);
    if (T < 11) return 0;
    const t = env.time, edge = Math.max(Math.exp(-Math.pow((t - env.sunset) / 0.045, 2)), Math.exp(-Math.pow((t - env.sunrise) / 0.035, 2)));
    let lv = 0;
    if (env.season === 'summer' || env.season === 'spring') {
      // mosquitoes breed in still water, and fly at dusk and through a warm night
      const still = g.stillWaterDist(P.pos.x, P.pos.z), m = (1 - smoothstep(30, 140, still)) * (env.season === 'summer' ? 1 : 0.4) * Math.max(edge, env.isNight ? 0.55 : 0.08) * smoothstep(11, 17, T);
      // blackflies breed in running water, and fly by day in spring, worst at its edges
      const run = g.nearRiver(P.pos.x, P.pos.z), b = env.season === 'spring' ? (1 - smoothstep(15, 70, run)) * (env.isNight ? 0 : Math.max(edge, 0.35)) : 0;
      lv = Math.max(m, b); this.biter = m >= b ? 'mosquitoes' : 'blackflies';
    }
    // a breeze takes them off you; so does rain; so does smoke
    lv *= 1 - smoothstep(0.28, 0.55, wx.wind * (g.terrainWind || 1));
    lv *= 1 - smoothstep(0.15, 0.4, wx.rain);
    if (g.nearFire(6)) lv *= 0.1; else if (P.torchLit) lv *= 0.45;
    return lv;
  }

  // every frame, and in 4 s steps through a night's sleep
  update(dt) {
    const g = this.game, P = g.player, st = P.stats, now = G.uTime.value;
    if ((this.t1 -= dt) <= 0) {
      this.t1 = 1.5;
      this.level = this.hatchLevel();
      this.bite = this.biteLevel();
      if (!g.sleeping) {
        if (this.level > 0.05) this.seek(); else if (this.spots.length) this.spots.length = 0;
        // the swarms hang over the nearest rising pools
        const U = this.flyU.uSpot.value;
        for (let i = 0; i < SWARM; i++) { const s = this.spots[i]; if (s) U[i].set(s.x, s.y, s.z, this.level * (0.4 + 0.6 * s.k)); else U[i].w = 0; }
        this.flies.visible = this.level > 0.05 && this.spots.length > 0;
        this.biters.visible = this.bite > 0.12;
        this.biteU.uBite.value = this.bite;
        if (this.level > 0.35 && this.spots.length) { let d = 99, n = null; for (const s of this.spots) { const e = Math.hypot(s.x - P.pos.x, s.z - P.pos.z); if (e < d) { d = e; n = s; } } if (d < 22) g.learn('hatch', n && { x: n.x, y: (n.y ?? P.pos.y) + 0.3, z: n.z }); }
      }
    }
    // what the biters cost you: they wear you down awake, and they will not let you sleep
    if (this.bite > 0.2) {
      st.energy = Math.max(0, st.energy - dt * this.bite * (g.sleeping ? 0.13 : 0.03));
      if (g.sleeping) this.badNight = Math.max(this.badNight || 0, this.bite);
    }
    if (g.sleeping) return;
    if (this.badNight) { const b = this.biter || 'mosquitoes'; this.badNight = 0; g.later(5, () => g.toast(`The ${b} had you all night. You slept in snatches. Smoke would have kept them off, or a breezy ridge.`)); g.learn('bugs'); }
    if (this.biters.visible) this.biteU.uHead.value.copy(g.camera.position);
    if (this.bite > 0.25) {
      if ((this.toldT -= dt) <= 0) {
        this.toldT = 150;
        g.toast(this.biter === 'blackflies' ? 'Blackflies. They get in your eyes, your ears, under your collar.' : 'Mosquitoes find you. A whine at your ear, then another.');
        g.learn('bugs');
      }
      if ((this.whineT -= dt) <= 0) {
        this.whineT = 1.2 + Math.random() * 4 * (1.2 - this.bite);
        const a = g.audio;
        if (a && a.ready && a.ctx) {
          // a mosquito is a wingbeat near 600 Hz, sliding as she comes past your ear; a blackfly lower and duller
          const f = this.biter === 'blackflies' ? 240 + Math.random() * 60 : 560 + Math.random() * 140, pan = Math.random() < 0.5 ? -0.9 : 0.9;
          const o = a.out(0.5, pan, 0.02);
          a.tone(f, f * (0.9 + Math.random() * 0.25), 0.5 + Math.random() * 0.9, 'sawtooth', 0.012 + 0.02 * this.bite, o, 0.2, 0, 0.02);
        }
      }
    } else this.toldT = Math.max(0, this.toldT - dt * 3);
    // the rises
    if (this.level > 0.05) for (const s of this.spots) {
      if (now < s.next) continue;
      s.next = now + (1.5 + Math.random() * 7) / (0.25 + this.level * s.k);
      const x = s.x + (Math.random() - 0.5) * 3, z = s.z + (Math.random() - 0.5) * 3, w = waterAt(x, z);
      if (!w || w.level < height(x, z) + 0.2) continue;
      this.ring(x, w.level, z, 0.55 + Math.random() * 0.35);
      const d = Math.hypot(x - P.pos.x, z - P.pos.z), a = g.audio;
      if (d < 26 && a && a.ready && a.ctx) { const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw); a.bubble(300 + Math.random() * 160, 0.22, a.out(0.6 / (1 + d * 0.12), ((x - P.pos.x) * rx + (z - P.pos.z) * rz) / Math.max(1, d) * 0.8, 0.25, d), 0, 0.045); }
    }
  }
}
