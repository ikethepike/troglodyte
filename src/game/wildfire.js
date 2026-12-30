import * as THREE from 'three';
import { W, GRID, CELL, HALF, cellIndex, forestDensity, height, nearestWaterDist, wetAtRest, roadDist } from '../world/worldgen.js';
import { smoothstep } from '../util/noise.js';
import { G } from '../render/materials.js';
import { Smoke } from '../render/fx.js';

// Cellular wildfire on the 8 m world grid. Fire spreads with the wind and uphill, into dry fuel;
// rain and snow damp it, rivers and lakes stop it, and what it burns stays burnt.
const FLAME_V = /* glsl */`
attribute vec4 aF; // x,z jitter, height scale, seed
uniform float uTime; uniform vec2 uWind;
varying vec2 vUv; varying float vS;
void main(){
  vUv = uv;
  vec3 p = position;
  float h = uv.y;
  p.x += sin(uTime * 9.0 + h * 5.0 + aF.w * 30.0) * 0.12 * h;
  vec4 wp = instanceMatrix * vec4(p, 1.0);
  // flames lean over with the wind, the taller the further
  float H = length(instanceMatrix[1].xyz);
  wp.xz += uWind * h * h * H * 0.22;
  vS = aF.w;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * wp;
}`;
const FLAME_F = /* glsl */`
uniform float uTime; varying vec2 vUv; varying float vS;
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec2 uv = vUv;
  // rising turbulence bends every tongue the same way at a given height, so they read as one body of fire
  float t = uTime;
  float bend = (vn(vec2(uv.y * 3.0 - t * 4.0, vS * 17.0)) - 0.5) * 0.35 * uv.y;
  float m = 0.0, hot = 0.0;
  // three to four forked tongues of different heights, each narrowing to a ragged point
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    float c = (h21(vec2(vS * 31.0, fk)) - 0.5) * 0.52;
    float hk = 0.35 + 0.65 * h21(vec2(fk, vS * 13.0)) * (0.75 + 0.25 * sin(t * (5.0 + fk) + vS * 40.0));
    float y = uv.y / hk;
    if (y > 1.25) continue;
    float wob = (vn(vec2(fk * 7.0 + vS * 5.0, uv.y * 6.0 - t * 7.0)) - 0.5) * 0.18 * uv.y;
    float d = abs(uv.x - 0.5 - c - bend - wob);
    float w = 0.17 * pow(max(0.0, 1.0 - y), 0.7) * (1.0 - 0.35 * fk / 3.0) + 0.004;
    float e = 1.0 - smoothstep(w * 0.55, w, d);
    m = max(m, e);
    hot = max(hot, e * (1.0 - smoothstep(0.1, 0.95, y)) * (1.0 - smoothstep(w * 0.15, w * 0.8, d)));
  }
  // licks breaking off the tips and riding up
  float lick = smoothstep(0.62, 0.8, vn(vec2(uv.x * 7.0 + vS * 3.0, uv.y * 4.0 - t * 6.0))) * smoothstep(0.25, 0.5, uv.y) * (1.0 - smoothstep(0.75, 1.0, uv.y)) * (1.0 - smoothstep(0.1, 0.3, abs(uv.x - 0.5 - bend)));
  m = max(m, lick * 0.8);
  // the ragged edge: the boundary is eaten by noise, so no silhouette is clean
  float edge = vn(vec2(uv.x * 14.0, uv.y * 10.0 - t * 9.0));
  float a = smoothstep(0.25, 0.6, m + (edge - 0.5) * 0.35);
  a *= smoothstep(0.0, 0.1, uv.y); // the base sinks into the litter, no cut edge
  if (a < 0.02) discard;
  // kept in the orange band so the ink pass draws flame, not white paper
  vec3 col = mix(vec3(0.8, 0.17, 0.02), vec3(1.5, 0.98, 0.34), hot);
  gl_FragColor = vec4(col, a * (0.65 + 0.35 * hot));
}`;

const EMBER_V = /* glsl */`
attribute float aHeat; varying float vHeat; varying vec3 vW; varying vec2 vUv;
void main(){ vHeat = aHeat; vUv = uv; vec4 w = instanceMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * w; }`;
const EMBER_F = /* glsl */`
uniform float uTime; varying float vHeat; varying vec3 vW; varying vec2 vUv;
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
void main(){
  float n = vn(vW.xz * 1.6 + vec2(uTime * 0.3, -uTime * 0.2)) * 0.6 + vn(vW.xz * 5.0 - uTime * 0.7) * 0.4;
  // burning litter is mostly black: glowing spots and cracks crawl through it, brightest just behind the flames
  float crack = 1.0 - smoothstep(0.0, 0.06, abs(vn(vW.xz * 0.9 + 3.0) - 0.5));
  float glow = smoothstep(1.0 - vHeat * 0.55, 1.0, n + 0.05) + crack * vHeat * 0.6;
  // (the char itself is in the ground's colour: only the live glow is drawn here)
  float r = length(vUv - 0.5) * 2.0;
  glow *= 1.0 - smoothstep(0.55, 0.95, r + (vn(vW.xz * 0.7) - 0.5) * 0.5);
  if (glow < 0.18) discard;
  gl_FragColor = vec4(mix(vec3(0.55, 0.12, 0.02), vec3(1.15, 0.45, 0.08), smoothstep(0.18, 0.8, glow)), 1.0);
}`;

const STEP = 0.5;       // the fire is worked out in steps of this many seconds, however long the frame (asleep, four)
const FLAME0 = 0.6;     // the flame (m) of a cell with nothing left round it to run into
const COOL = 60;        // ground that was warming, and is no longer heated, loses half its heat in this many seconds

export class Wildfire {
  constructor(game) {
    this.game = game;
    this.state = new Uint8Array(GRID * GRID);   // 0 fuel, 1 burning, 2 burnt
    this.ver = 0;                               // (counts every change to state: farland.js looks again only then)
    this.burning = new Map();                   // k -> { t, life, y, x, z }
    this.warm = new Map();                      // ground taking heat that has not caught: k -> the step it was last heated in
    this.bare = new Uint8Array(GRID * GRID);    // 1: raked to the earth, a firebreak (game/firefight.js)
    this.damp = new Map();                      // ground water has been thrown on: k -> the step it is dry again
    this.steps = 0; this.pass = null;           // the step being worked through (begin, work, finish)
    this.tick = 0;
    this.MAX = 1100;
    const g = new THREE.PlaneGeometry(1, 1, 1, 4);
    g.translate(0, 0.5, 0);
    const ig = g;
    this.aF = new THREE.InstancedBufferAttribute(new Float32Array(this.MAX * 4), 4);
    ig.setAttribute('aF', this.aF);
    this.mesh = new THREE.InstancedMesh(ig, new THREE.ShaderMaterial({ vertexShader: FLAME_V, fragmentShader: FLAME_F, uniforms: { uTime: G.uTime, uWind: G.uWind }, side: THREE.DoubleSide, transparent: true, depthWrite: false }), this.MAX);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.tongue = g;
    game.scene.add(this.mesh);
    // the ember bed: a glowing, crawling carpet under the flames that smoulders on after the front
    const eg = new THREE.PlaneGeometry(1, 1); eg.rotateX(-Math.PI / 2);
    this.embers = new THREE.InstancedMesh(eg, new THREE.ShaderMaterial({ uniforms: { uTime: G.uTime }, vertexShader: EMBER_V, fragmentShader: EMBER_F, side: THREE.DoubleSide, depthWrite: false }), 1600);
    this.emberA = new THREE.InstancedBufferAttribute(new Float32Array(1600), 1);
    eg.setAttribute('aHeat', this.emberA);
    this.embers.count = 0; this.embers.frustumCulled = false;
    game.scene.add(this.embers);
    this.smokes = [];
    this.renderT = 0;
    this.lights = [];
    this.nearest = 1e9;
  }

  reset() {
    this.state.fill(0);
    this.prog?.fill(0);
    this.burning.clear(); this.warm.clear(); this.damp.clear(); this.bare.fill(0); this.tick = 0; this.pass = null;
    this.nearest = 1e9; this.nearestCell = null;
    this.mesh.count = 0;
    for (const s of this.smokes) s.dispose(this.game.scene);
    this.smokes = [];
    if (this.game.post?.smoke) this.game.post.smoke.active = false;
  }

  // ---------------------------------------------------------------- fuels
  // Fuel models from the land: 0 none, 1 grass (balds, meadows, old fields), 2 hardwood leaf litter,
  // 3 oak/pine litter on dry ridges, 4 laurel/rhododendron thicket, 5 damp cove (hemlock, rhododendron)
  // per model: base spread rate R0 (m/s, game-scaled), load (relative), residence time (s), moisture of extinction
  static MODELS = [null, { R0: 1.1, load: 0.35, res: 14, Mx: 0.25 }, { R0: 0.3, load: 1.0, res: 55, Mx: 0.3 },
    { R0: 0.45, load: 1.25, res: 60, Mx: 0.35 }, { R0: 0.5, load: 2.4, res: 95, Mx: 0.4 }, { R0: 0.16, load: 1.5, res: 70, Mx: 0.22 }];
  // a cured blowdown (game/blowdown.js): tops, limbs and trunks heaped a man's height deep, open to sun and wind
  static SLASH = { R0: 0.8, load: 5.5, res: 190, Mx: 0.36 };
  // the model a cell burns by: its own fuel, and whatever has been blown down on it. (one object, written over each call)
  model(k, t = this.fuel(k)) {
    const M = Wildfire.MODELS[t || 2], B = this.game.blowdown, d = B ? B.left(k) : 0, O = this._M || (this._M = {});
    if (d <= 0) { O.R0 = M.R0; O.load = M.load; O.res = M.res; O.Mx = M.Mx; return O; }
    // (green, it holds a fire back; cured, it carries one)
    const S = Wildfire.SLASH, c = B.cured(k), w = d * c, g = d * (1 - c);
    O.R0 = (M.R0 + (S.R0 - M.R0) * w) * (1 - g * 0.6); O.load = M.load + (S.load - M.load) * w; O.res = M.res + (S.res - M.res) * w; O.Mx = M.Mx + (S.Mx - M.Mx) * w;
    return O;
  }
  buildFuels() {
    const N = GRID, H = W.H;
    this.fuelType = new Uint8Array(N * N);
    this.north = new Float32Array(N * N);
    this.prog = new Float32Array(N * N);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const k = j * N + i, x = -HALF + (i + 0.5) * CELL, z = -HALF + (j + 0.5) * CELL;
      const gx = (H[k + 1] - H[k - 1]) / (2 * CELL), gz = (H[k + N] - H[k - N]) / (2 * CELL), sl = Math.hypot(gx, gz);
      this.north[k] = gz / Math.sqrt(1 + sl * sl);
      let t = 2;
      if (sl > 1.1 || wetAtRest(x, z)) t = 0;          // water (channels, ponds, backwaters, quarry ponds), bare rock
      else {
        const d = forestDensity(x, z), m = W.moist[k], tp = W.tpi[k];
        if (d < 0.3) t = 1;
        else if (m > 0.62 && tp < 0) t = 5;
        else if (tp > 4 && m < 0.45) t = 3;
        if (t >= 2 && t !== 5 && d > 0.5 && ((tp > 3 && m < 0.5) || (m > 0.55 && tp < -2)) && Math.sin(x * 0.03) * Math.cos(z * 0.027) > 0.3) t = 4; // thickets
      }
      for (const P of W.pads) if (P.flat && Math.abs(x - P.x) < P.r && Math.hypot(x - P.x, z - P.z) < P.r) { t = 0; break; } // yards, streets
      if (t && roadDist(x, z) < 2.8) t = 0; // an old road's bare bed stops a creeping fire (embers can still jump it)
      this.fuelType[k] = t;
    }
  }
  // (a scar that has greened over, state 3, carries a light grass fire and nothing more till the woods come back)
  fuel(k) { if (!this.fuelType) this.buildFuels(); const s = this.state[k]; return this.bare[k] ? 0 : s === 0 ? this.fuelType[k] : s === 3 && this.fuelType[k] ? 1 : 0; }
  // The summer after a fire the black ground is green again: grass, fireweed and sprouts up through the
  // ash under the dead standing timber. Deer come to it (ecology counts it as the best of browse), and
  // it will burn again, fast and light. Returns how many cells turned.
  greenUp() { let n = 0; const st = this.state; for (let k = 0; k < st.length; k++) if (st[k] === 2) { st[k] = 3; n++; } if (n) this.ver++; return n; }

  // dead-fuel moisture now (fraction): drought, rain, snow, night, slope aspect, cove damp
  moisture(k) {
    const env = this.game.env, x = -HALF + ((k % GRID) + 0.5) * CELL, z = -HALF + (((k / GRID) | 0) + 0.5) * CELL;
    const base = 0.05 + (1 - env.drynessAt(x, z)) * 0.24 + env.rainAt(x, z) * 0.25 + env.snowAt(x, z) * 0.35 + (env.dayFactor < 0.3 ? 0.04 : 0) + env.weather.fog * 0.06;
    // the sun itself: litter the light is on dries through the day, and what lies in a ridge's shadow keeps
    // its damp, so a fire works round a mountain with the sun; with the leaves down nothing shades the
    // floor at all, which is why the fire seasons here are the fall and the early spring
    const sun = (env.sunField?.ready ? env.sunField.data[k * 4] / 255 : 1) * env.dayFactor * (1 - env.weather.cloud * 0.7);
    // (blown down: green tops hold their sap a season; cured, up off the wet ground with nothing over them, they
    // are the first thing in the woods to dry)
    const B = this.game.blowdown, d = B ? B.left(k) : 0, c = d ? B.cured(k) : 0;
    return Math.max(0.02, base + W.moist[k] * 0.08 * (1 - d * c) + this.north[k] * 0.05 - sun * (0.02 + 0.035 * Math.max(G.uBare.value, d * c)) + d * (1 - c) * 0.09 - d * c * 0.02);
  }

  // a small flame of its own, in the same fire as the front's: n tongues round a point, laid by the caller's size k
  spot(x, y, z, n = 6) {
    const g = this.tongue.clone(), f = new Float32Array(n * 4); for (let i = 0; i < n; i++) f.set([0, 0, 1, (i * 0.618 + 0.13) % 1], i * 4);
    g.setAttribute('aF', new THREE.InstancedBufferAttribute(f, 4));
    const mesh = new THREE.InstancedMesh(g, this.mesh.material, n); mesh.frustumCulled = false; this.game.scene.add(mesh);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const lay = (k) => {
      this.game.camera.getWorldDirection(dir); q.setFromAxisAngle(up, Math.atan2(-dir.x, -dir.z));
      for (let i = 0; i < n; i++) {
        const a = i * 2.4, r = 0.3 * k * Math.sqrt(i / n), h = k * (1 - 0.55 * i / n);
        m.compose(p.set(x + Math.cos(a) * r, y - 0.06 * h, z + Math.sin(a) * r), q, s.set(h * 0.75, h, 1)); mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    lay(0.2);
    return { lay, drop: () => { this.game.scene.remove(mesh); mesh.dispose(); g.dispose(); } };
  }
  ignite(x, z, force = false) {
    const k = cellIndex(x, z);
    if (this.bare[k] || this.damp.has(k) || (this.state[k] !== 0 && this.state[k] !== 3)) return false;
    const t = this.fuel(k);
    if (!t && !force) return false;
    if (!force && this.moisture(k) > this.model(k, t).Mx * 1.05) return false;
    this.kindle(k, t);
    return true;
  }
  // a cell alight, burning by the model t
  kindle(k, t) {
    const M = this.model(k, t);
    this.state[k] = 1; this.ver++; if (this.prog) this.prog[k] = 0; this.warm.delete(k); // (what it took to catch is spent: a greened scar has to be lit afresh)
    const cx = -HALF + ((k % GRID) + 0.5) * CELL, cz = -HALF + (((k / GRID) | 0) + 0.5) * CELL;
    const b = { t: 0, life: M.res * (0.7 + Math.random() * 0.6), x: cx, z: cz, y: height(cx, cz), f: Math.min(1.6, M.load / 2.4), model: t || 2, load: M.load, slash: M.load > 3, flame: 1 };
    this.burning.set(k, b);
    return b;
  }

  // put out by hand, water or beating: black, and done
  quell(k) {
    if (!this.burning.delete(k)) return;
    this.state[k] = 2; this.ver++; this.game.blowdown?.burn(k); this.game.chunks.charCell(k); this.renderT = 0;
  }
  // raked to bare earth: nothing to burn till the leaves come down again (leafFall)
  clear(k) { this.bare[k] = 1; this.ver++; this.warm.delete(k); if (this.prog) this.prog[k] = 0; }
  leafFall() { const n = this.bare.reduce((a, v) => a + v, 0); if (n) { this.bare.fill(0); this.ver++; } return n; }
  // a bucket thrown on a cell: it and what is round it won't take for two minutes
  wet(k) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = k + dy * GRID + dx; if (this.state[q] === undefined) continue; this.damp.set(q, this.steps + 120 / STEP); this.warm.delete(q); if (this.prog) this.prog[q] = 0; }
  }

  // what is alight, and the ground warming in front of it (the burnt and the greened are kept by main.js save)
  toJSON() {
    const r = (v) => +v.toFixed(2);
    return { b: [...this.burning].map(([k, b]) => [k, r(b.t), r(b.life), b.model, r(b.flame)]), w: [...this.warm.keys()].map((k) => [k, r(this.prog[k])]), c: [...this.bare.keys()].filter((k) => this.bare[k]) };
  }
  // (after the blowdowns are laid: they are part of what burns)
  fromJSON(d) {
    if (!d) return;
    if (!this.fuelType) this.buildFuels();
    for (const k of d.c || []) this.bare[k] = 1;
    for (const [k, t, life, model, flame] of d.b || []) Object.assign(this.kindle(k, model), { t, life, flame });
    for (const [k, p] of d.w || []) { this.prog[k] = p; this.warm.set(k, this.steps); }
    this.renderT = 0;
  }

  get active() { return this.burning.size > 0; }

  update(dt) {
    // (with nothing alight or warm the clock stands: a fire that starts now is not as old as the quiet before it)
    if (this.burning.size || this.warm.size || this.damp.size || this.pass) this.tick += dt; else this.tick = 0;
    while (this.tick >= STEP) { this.tick -= STEP; if (this.pass) this.work(Infinity); this.begin(); }
    if (this.pass) this.work(this.tick / STEP);
    this.renderT -= dt;
    if (this.renderT <= 0) { this.renderT = 0.25; this.draw(); }
  }

  // A step of the fire over the ground, begun on the half second and worked through over the frames before the next: however
  // much is alight, no one frame has it all to do
  begin() {
    if (this.pass) this.finish();
    this.steps++;
    this.pass = { cells: [...this.burning.keys()], i: 0, lit: [] }; // (lit: what catches in this step burns from the next, so fire can't run on through several cells in one)
  }
  finish() {
    const { lit } = this.pass; this.pass = null;
    for (const [x, z, force] of lit) this.ignite(x, z, force);
    // ground the fire has left off heating cools again
    const keep = Math.pow(0.5, STEP / COOL);
    for (const [k, till] of this.damp) if (till <= this.steps) this.damp.delete(k);
    for (const [k, last] of this.warm) if (last !== this.steps && (this.prog[k] *= keep) < 0.02) { this.prog[k] = 0; this.warm.delete(k); }
  }
  // the base rate of spread into a cell in this step, before wind and slope (several burning cells ask it of the same one)
  rate(q) {
    if (!this.rateAt) { this.rateAt = new Uint32Array(GRID * GRID); this.rates = new Float32Array(GRID * GRID); }
    if (this.rateAt[q] !== this.steps) {
      this.rateAt[q] = this.steps;
      const t = this.damp.has(q) ? 0 : this.fuel(q), M = t ? this.model(q, t) : null, R0 = M ? M.R0 : 0, mf = M ? Math.max(0, 1 - this.moisture(q) / M.Mx) : 0;
      this.rates[q] = R0 * mf * mf;
    }
    return this.rates[q];
  }
  // the step's cells, up to this share of them (Infinity: all of them, and the end of the step)
  work(share) {
    const env = this.game.env, P = this.pass, to = Math.min(P.cells.length, Math.ceil(P.cells.length * share));
    const all = this.game.windVec || { x: 0, z: 0 }, air = env.air, own = { x: 0, z: 0, k: 1 };
    for (; P.i < to; P.i++) {
      const k = P.cells[P.i], b = this.burning.get(k); if (!b) continue; // (put out since)
      // rain shortens the burn and finally drowns it
      b.t += STEP * (1 + env.rainAt(b.x, b.z) * (env.precipSnow ? 0.6 : 1) * 4 + env.snowAt(b.x, b.z));
      if (b.t > b.life) {
        this.burning.delete(k); this.state[k] = 2; this.ver++; this.game.blowdown?.burn(k);
        this.game.chunks.charCell(k);
        continue;
      }
      if (b.out) b.out = Math.max(0, b.out - STEP * 0.015); // (beaten down and left, it comes up again)
      // what there is round it to burn (behind the front nothing, and it only burns down)
      const x = k % GRID, y = (k / GRID) | 0, next = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, q = ny * GRID + nx;
        if (!dx && !dy || nx < 1 || ny < 1 || nx >= GRID - 1 || ny >= GRID - 1 || (this.state[q] !== 0 && this.state[q] !== 3)) continue;
        if (dx && dy && this.bare[k + dx] && this.bare[k + dy * GRID]) continue; // (a break raked cornerwise is a break: it can't slip between)
        if (this.rate(q) > 0) next.push(q);
      }
      if (!next.length) { b.flame = FLAME0; b.crown = false; continue; }
      const dens = forestDensity(b.x, b.z) * (1 - (this.game.blowdown?.left(k) || 0) * 0.8); // (a blowdown is a hole in the canopy)
      // the wind where it burns (terrainwind.js: over the ridges, along the hollows, in to the fire itself), slowed by the canopy
      const wind = air ? air.at(b.x, b.z, own) : all, U = Math.hypot(wind.x, wind.z), Umid = U * (1 - dens * 0.55) * (air ? 1 : 0.6 + 0.8 * smoothstep(-6, 12, W.tpi[k]));
      let maxR = 0;
      for (const q of next) {
        const nx = q % GRID, ny = (q / GRID) | 0, dx = nx - x, dy = ny - y;
        const dl = Math.hypot(dx, dy), dist = dl * CELL;
        // wind: heading fire runs, backing fire creeps
        const along = U > 0.01 ? (dx * wind.x + dy * wind.z) / (dl * U) * Umid : 0;
        const phiW = along > 0 ? 0.9 * Math.pow(along * 2.2, 1.4) : -0.5 * Math.min(1, -along);
        // slope: Rothermel's tan² upslope; downhill slows
        const tanT = (W.H[q] - W.H[k]) / dist;
        const phiS = tanT > 0 ? 5.3 * tanT * tanT : -Math.min(0.6, -tanT * 1.5);
        const R = this.rate(q) * Math.max(0.12, 1 + phiW + phiS) * (1 - (b.out || 0));
        maxR = Math.max(maxR, R);
        this.prog[q] += R * STEP / dist; this.warm.set(q, this.steps);
        if (this.prog[q] >= 1) P.lit.push([-HALF + (nx + 0.5) * CELL, -HALF + (ny + 0.5) * CELL, true]);
      }
      // fireline intensity (Byram) -> flame length; hot runs torch into the crowns and throw embers
      const I = b.load * maxR * 900;
      b.flame = Math.min(16, FLAME0 + 0.0775 * Math.pow(I, 0.46) * 2.2);
      b.crown = b.flame > 6 && Umid > 0.8 && (b.slash || b.model === 3 || b.model === 4 || dens > 0.75);
      if (b.crown) b.flame = Math.min(22, b.flame * 1.6);
      if (b.out) b.flame = Math.max(FLAME0, b.flame * (1 - b.out * 0.6)); // (beaten down)
      if (b.flame > 4 && U > 0.6 && Math.random() < STEP * 0.012 * b.flame * U) {
        const d = 15 + Math.random() * U * 30 * b.flame / 4;
        P.lit.push([b.x + wind.x / U * d + (Math.random() - 0.5) * d * 0.4, b.z + wind.z / U * d + (Math.random() - 0.5) * d * 0.4, false]);
      }
    }
    if (share === Infinity) this.finish();
  }

  // radiant heat at a point (0..), from the burning cells nearby
  heatAt(x, z) {
    let h = 0;
    for (const b of this.burning.values()) {
      const d2 = (b.x - x) ** 2 + (b.z - z) ** 2;
      if (d2 < 900) h += (b.flame * b.flame) / (4 + d2);
    }
    return h;
  }

  draw() {
    const P = this.game.player.pos;
    const list = [];
    let nearest = 1e9, nb = null;
    for (const b of this.burning.values()) {
      const d = Math.hypot(b.x - P.x, b.z - P.z);
      if (d < nearest) { nearest = d; nb = b; }
      if (d < 650) list.push([d, b]);
    }
    this.nearest = nearest;
    this.nearestCell = nb;
    list.sort((a, b) => a[0] - b[0]);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    // the flames are cards turned to the camera (whatever is looking: you, or a free camera)
    const dir = this.game.camera.getWorldDirection(new THREE.Vector3());
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-dir.x, -dir.z));
    let n = 0;
    for (const [d, b] of list) {
      const per = d < 70 ? 8 : d < 150 ? 5 : d < 300 ? 3 : 1;
      const life = 1 - Math.abs(b.t / b.life - 0.4) * 1.3;
      const fy = b.fy || (b.fy = new Float32Array(8).fill(NaN)); // (each tongue's footing, looked up the first time it is drawn: the ground under a burning cell doesn't move)
      for (let i = 0; i < per && n < this.MAX; i++) {
        const seed = ((b.x * 13.1 + b.z * 7.7 + i * 3.3) % 1 + 1) % 1, s2 = ((seed * 7.31 + i * 0.37) % 1);
        // a fire front is many tongues: a few tall, most short, set across the cell on its own ground
        const hgt = Math.max(1.2, (b.flame || 2) * 1.35) * Math.max(0.3, life) * (0.45 + Math.pow(s2, 2) * 1.2) * (d > 250 ? 1.4 : 1);
        const fx = b.x + (seed - 0.5) * 7, fz = b.z + (s2 - 0.5) * 7;
        if (fy[i] !== fy[i]) fy[i] = height(fx, fz) - 0.2;
        p.set(fx, fy[i], fz);
        s.set(hgt * (0.6 + seed * 0.35), hgt * 1.15, 1);
        m.compose(p, q, s);
        this.mesh.setMatrixAt(n, m);
        this.aF.setXYZW(n, 0, 0, 1, seed);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    // the ember bed: four tiles a cell, each laid on the slope of the ground under it (not a flat plate
    // floating over a hillside or sunk into it)
    let e = 0;
    const up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), tq = new THREE.Quaternion();
    for (const [d, b] of list) {
      if (e >= 1596 || d > 300) break;
      const u = b.t / b.life;
      if (!b.em) { // (the four tiles, laid once on the cell's ground: five looks at the ground each)
        b.em = new Float32Array(64); let o = 0;
        for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
          const ex = b.x + ox, ez = b.z + oz, hy = height(ex, ez);
          nrm.set(height(ex - 1.5, ez) - height(ex + 1.5, ez), 3, height(ex, ez - 1.5) - height(ex, ez + 1.5)).normalize();
          tq.setFromUnitVectors(up, nrm);
          p.set(ex, hy + 0.06, ez); s.set(CELL * 0.62, 1, CELL * 0.62); m.compose(p, tq, s);
          m.toArray(b.em, o); o += 16;
        }
      }
      for (let t = 0; t < 4; t++) {
        m.fromArray(b.em, t * 16);
        this.embers.setMatrixAt(e, m);
        this.emberA.setX(e, Math.min(1, u * 3) * (1 - u * 0.6));
        e++;
      }
    }
    this.embers.count = e; this.embers.instanceMatrix.needsUpdate = true; this.emberA.needsUpdate = true;
    this.aF.needsUpdate = true;
    // dynamic lights: the closest burning cells
    this.lights = list.slice(0, 2).map(([d, b]) => ({ pos: new THREE.Vector3(b.x, b.y + 4, b.z), color: new THREE.Color(1, 0.45, 0.15), intensity: 40 * b.f + 10, flicker: 0.4, range: 60 }));
    // the smoke: one raymarched volume over the whole front (render/volsmoke.js), or, with that off,
    // a few particle columns over it
    const vs = this.game.post?.smoke;
    if (vs && vs.enabled) {
      const cells = []; for (const b of this.burning.values()) if (Math.abs(b.x - P.x) < 1800 && Math.abs(b.z - P.z) < 1800) cells.push(b);
      vs.setFire(cells, G.uWind.value, Math.min(1.2, 0.06 + (this.game.env.hemi?.intensity || 0) * 0.55));
      while (this.smokes.length) this.smokes.pop().dispose(this.game.scene);
    } else {
      const want = list.filter((_, i) => i % 40 === 0).slice(0, 6);
      while (this.smokes.length < want.length) this.smokes.push(new Smoke(this.game, new THREE.Vector3(), 5));
      while (this.smokes.length > want.length) this.smokes.pop().dispose(this.game.scene);
      want.forEach(([, b], i) => { this.smokes[i].points.position.set(b.x, b.y + 4, b.z); this.smokes[i].rate = 1; });
    }
  }
}
