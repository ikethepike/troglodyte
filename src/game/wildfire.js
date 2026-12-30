import * as THREE from 'three';
import { W, GRID, CELL, HALF, cellIndex, forestDensity, height, wetAtRest, roadDist } from '../world/worldgen.js';
import { clamp, smoothstep } from '../util/noise.js';
import { G } from '../render/materials.js';
import { Smoke } from '../render/fx.js';
import { MS, clearOf } from '../render/flames.js';
import { FUELS, still, windK, slopeK, windOf, squeeze, flank, intensity, flameLen, crownLen, lightsCrown, crownRate } from './rothermel.js';

// Wildfire over the world's 8 m grid. It goes at the rate a fire really goes (rothermel.js: the fuel, how dry it is, the wind at
// the height of the flames, the slope), so leaves on a still day creep a metre or two a minute and can be walked round and
// beaten out, and dry grass, laurel or a pine ridge with a gale behind them can outrun you.
//   A burning cell carries the fire out from its middle to each of its eight neighbours, each way at that way's own rate (an
// ellipse, long down the wind and up the hill), and each catches when the first fire to get there does. The line of the fire
// is where it has got to between them (squares()): that is what is drawn, what blackens the ground and lights the brush as it
// passes, and what you feel the heat of. Behind it a cell burns down and goes out. Rain and snow damp it, rivers, roads and
// raked ground stop it, and what it burns stays burnt.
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
  gl_FragColor = vec4(mix(vec3(0.55, 0.12, 0.02), vec3(1.15, 0.45, 0.08), smoothstep(0.18, 0.8, glow)), 1.0 + 0.55 * smoothstep(0.18, 0.9, glow)); // (alpha: how hot, for the ink)
}`;

const STEP = 0.5;       // the fire is worked out in steps of this many seconds, however long the frame (asleep, four)
const FLAME0 = 0.3;     // the flame (m) of a cell with nothing left round it to run into
const COOL = 60;        // ground that was warming, and is no longer heated, loses half its heat in this many seconds
const PACE = 1;         // against the clock you play by: 1, a fire takes as long to cross a clearing as a real one does
const LOOK = 4;         // steps between one look at the wind and the damp, and the next, in each cell
const DX = [1, 1, 0, -1, -1, -1, 0, 1], DZ = [0, 1, 1, 1, 0, -1, -1, -1], OFF = DX.map((x, d) => x + DZ[d] * GRID), LEN = DX.map((x, d) => Math.hypot(x, DZ[d]) * CELL);
const mid = (k) => [-HALF + ((k % GRID) + 0.5) * CELL, -HALF + (((k / GRID) | 0) + 0.5) * CELL];
const inTri = (x, z, a, b, c, d, e, f) => { const p = (c - a) * (z - b) - (d - b) * (x - a), q = (e - c) * (z - d) - (f - d) * (x - c), r = (a - e) * (z - f) - (b - f) * (x - e); return (p >= 0 && q >= 0 && r >= 0) || (p <= 0 && q <= 0 && r <= 0); };

const JUMP = 2.5;       // flames this long (m) lick over a road or a creek; lower ones stop at its edge
// how far along the way from one cell's middle to another's a road or a water first lies across it, 0: nothing does
function barrier(a, b) {
  const [ax, az] = mid(a), [bx, bz] = mid(b);
  for (let i = 1; i < 8; i++) { const x = ax + (bx - ax) * i / 8, z = az + (bz - az) * i / 8; if (roadDist(x, z) < 1.2 || wetAtRest(x, z)) return i / 8; }
  return 0;
}
const WEEDS = new Set(['homestead', 'shack', 'lookout', 'mill', 'schoolhouse', 'tobaccobarn', 'still', 'bridge', 'factory']);
export class Wildfire {
  constructor(game) {
    this.game = game;
    this.state = new Uint8Array(GRID * GRID);   // 0 fuel, 1 burning, 2 burnt, 3 burnt and green again
    this.ver = 0;                               // (counts every change to state: farland.js looks again only then)
    this.burning = new Map();                   // k -> what is alight there (kindle)
    this.warm = new Map();                      // ground taking heat that has not caught: k -> the step it was last heated in
    this.bare = new Uint8Array(GRID * GRID);    // 1: raked to the earth, a firebreak (game/firefight.js)
    this.damp = new Map();                      // ground water has been thrown on: k -> the step it is dry again
    this.steps = 0; this.pass = null;           // the step being worked through (begin, work, finish)
    this.tick = 0;
    this.sev = new Uint8Array(GRID * GRID);     // how hard each burnt cell burned: 1 (the leaves only) .. 255 (up into the crowns)
    this.line = [];                             // the fire's front as it lies: { x0, z0, x1, z1, h0, h1 } (h: the flames, m), nearest first
    this.glow = [];                             // cells gone out, still red underfoot
    this.brands = [];                           // embers on the wind that have come down, for what they came down on (firetouch.js)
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
    this.nearest = 1e9; this.part = 4;
  }

  reset() {
    this.state.fill(0); this.sev.fill(0); this.line.length = this.glow.length = this.brands.length = 0; this.embers.count = 0;
    this.prog?.fill(0);
    this.burning.clear(); this.warm.clear(); this.damp.clear(); this.bare.fill(0); this.tick = 0; this.pass = null;
    this.nearest = 1e9; this.nearestCell = null; this.part = 4; this.list = [];
    this.game.burns?.reset();
    for (const s of this.smokes) s.dispose(this.game.scene);
    this.smokes = [];
    if (this.game.post?.smoke) this.game.post.smoke.active = false;
  }

  // ---------------------------------------------------------------- fuels
  // Fuel models from the land: 0 none, 1 grass (balds, meadows, old fields), 2 hardwood leaf litter,
  // 3 oak/pine litter on dry ridges, 4 laurel/rhododendron thicket, 5 damp cove (hemlock, rhododendron)
  // per model: the fuel it burns as (rothermel.js), load (relative: smoke, and how hard it is to beat out), residence time (s), moisture
  // of extinction (a wet country's), how much of the wood over it is evergreen, and how high its lowest needles hang (m)
  static MODELS = [null, { F: FUELS.grass, load: 0.35, res: 14, Mx: 0.25, ever: 0, base: 9 }, { F: FUELS.litter, load: 1.0, res: 55, Mx: 0.3, ever: 0.1, base: 6 },
    { F: FUELS.under, load: 1.25, res: 60, Mx: 0.35, ever: 0.6, base: 3 }, { F: FUELS.brush, load: 2.4, res: 95, Mx: 0.4, ever: 0.5, base: 2.5 }, { F: FUELS.closed, load: 1.5, res: 70, Mx: 0.22, ever: 0.5, base: 4 }];
  // a cured blowdown (game/blowdown.js): tops, limbs and trunks heaped a man's height deep, open to sun and wind
  static SLASH = { F: FUELS.slash, load: 5.5, res: 190, Mx: 0.36 };
  // the model a cell burns by: its own fuel, and whatever has been blown down on it. (one object, written over each call)
  model(k, t = this.fuel(k)) {
    const M = Wildfire.MODELS[t || 2], B = this.game.blowdown, d = B ? B.left(k) : 0, O = this._M || (this._M = {});
    O.F = M.F; O.load = M.load; O.res = M.res; O.Mx = M.Mx; O.ever = M.ever; O.base = M.base; O.w = 0; O.g = 0;
    if (d <= 0) return O;
    // (green, it holds a fire back; cured, it carries one)
    const S = Wildfire.SLASH, w = d * B.cured(k);
    O.w = w; O.g = d - w; O.load += (S.load - M.load) * w; O.res += (S.res - M.res) * w; O.Mx += (S.Mx - M.Mx) * w;
    return O;
  }
  // how it would burn there now on the level in still air: { R0 m/s, Ir kW/m², tr s, F the fuel, M its model }; R0 0 where it won't
  bed(k, t = this.fuel(k), o = {}) {
    o.R0 = 0; o.Ir = 0; o.tr = 0; o.F = FUELS.litter; o.M = null; if (!t || this.damp.has(k)) return o;
    const M = this.model(k, t), mf = this.moisture(k), live = 1.25 - 0.35 * this.game.env.drynessAt(...mid(k));
    still(M.F, mf, live, M.Mx, o); o.M = M;
    if (M.w > 0) { const S = still(FUELS.slash, mf, live, M.Mx, this._S || (this._S = {})); o.R0 += (S.R0 - o.R0) * M.w; o.Ir += (S.Ir - o.Ir) * M.w; o.tr += (S.tr - o.tr) * M.w; if (M.w > 0.5) o.F = S.F; }
    o.R0 *= (1 - M.g * 0.6) * PACE; return o;
  }
  // what the wind and the hill do to it there, from a wind (shader units): { x, z, e, k, U }: which way it is driven, how long its ellipse is, how
  // many times faster than still, and the open wind in m/s
  drive(k, bed, wx, wz, o = {}) {
    const H = W.H, gx = (H[k + 1] - H[k - 1]) / (2 * CELL), gz = (H[k + GRID] - H[k - GRID]) / (2 * CELL), tan = Math.hypot(gx, gz), U = Math.hypot(wx, wz) * MS;
    // (at the flames the wind is what the woods leave of it: two fifths in the open, an eighth under leaf, twice that when they are down)
    const dens = this.canopy(k), waf = 0.4 + (0.12 + 0.1 * G.uBare.value - 0.4) * dens, pw = U > 0.05 ? windK(bed.F, U * waf) / U * MS : 0, ps = tan > 0.01 ? slopeK(bed.F, Math.min(1.2, tan)) / tan : 0;
    const x = wx * pw + gx * ps, z = wz * pw + gz * ps, p = Math.hypot(x, z);
    o.x = p > 1e-6 ? x / p : 1; o.z = p > 1e-6 ? z / p : 0; o.k = 1 + p; o.e = squeeze(windOf(bed.F, p)); o.U = U; o.tan = tan; o.dens = dens; return o;
  }
  // how much of the sky the woods shut out there (a blowdown is a hole in the canopy, and so is a burn that went up into it)
  canopy(k) { return forestDensity(...mid(k)) * (1 - (this.game.blowdown?.left(k) || 0) * 0.8); }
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
      for (const P of W.pads) if (P.flat && Math.abs(x - P.x) < P.r && Math.hypot(x - P.x, z - P.z) < P.r) { t = t && WEEDS.has(P.kind) ? 1 : 0; break; } // streets, trodden ground, stone; but the yard of a place left thirty years stands in dead weeds up to the sills
      if (t && roadDist(x, z) < 2.8) t = 0; // an old road's bare bed stops a creeping fire (embers can still jump it)
      this.fuelType[k] = t;
    }
  }
  // (a scar that has greened over, state 3, carries a light grass fire and nothing more till the woods come back)
  fuel(k) { if (!this.fuelType) this.buildFuels(); const s = this.state[k]; return this.bare[k] ? 0 : s === 0 ? this.fuelType[k] : s === 3 && this.fuelType[k] ? 1 : 0; }
  // The summer after a fire the black ground is green again: grass, fireweed and sprouts up through the
  // ash under the dead standing timber. Deer come to it (ecology counts it as the best of browse), and
  // it will burn again, fast and light. Returns how many cells turned.
  greenUp() { let n = 0; const st = this.state; for (let k = 0; k < st.length; k++) if (st[k] === 2) { st[k] = 3; n++; } if (n) this.ver++; for (const p of this.game.poles?.list || []) if (!p.down) p.burned = false; return n; } // (a pole the last one only blacked can go in the next)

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

  // a small flame of its own (tools.js: a torch held to something): laid by the caller's size k, in metres
  spot(x, y, z) {
    const o = { x, y, z, k: 0.2 }; (this.spots || (this.spots = new Set())).add(o);
    return { lay: (k) => { o.k = k; }, drop: () => this.spots.delete(o) };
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
  // a cell alight, burning by the model t; late: how long since the fire really got there (s: the step it came in was a long one)
  kindle(k, t, late = 0) {
    const M = this.model(k, t);
    this.state[k] = 1; this.ver++; if (this.prog) this.prog[k] = 0; this.warm.delete(k); // (what it took to catch is spent: a greened scar has to be lit afresh)
    const [cx, cz] = mid(k);
    const b = { t: 0, life: M.res * (0.7 + Math.random() * 0.6), x: cx, z: cz, y: height(cx, cz), f: Math.min(1.6, M.load / 2.4), model: t || 2, load: M.load, slash: M.load > 3, flame: FLAME0, crown: false,
      pr: new Float32Array(8), rl: new Float32Array(8), hl: new Float32Array(8).fill(FLAME0), done: 0, idle: 0, wet: 0, look: 0, late };
    this.burning.set(k, b);
    return b;
  }

  // out: black, and done. How hard it burned stays with it
  dead(k, b) {
    this.burning.delete(k); this.state[k] = 2; this.ver++; this.scar(k, b);
    if (b.em) { this.glow.push({ x: b.x, z: b.z, em: b.em, eh: b.eh, at: this.steps, t: b.t }); if (this.glow.length > 300) this.glow.shift(); }
    this.game.blowdown?.burn(k); this.game.chunks.charCell(k);
  }
  // (a light fire over an old burn doesn't bring back the timber the first one killed)
  scar(k, b) { this.sev[k] = Math.max(this.sev[k], clamp(Math.round((b.top || b.flame) / 8 * 255), 1, 255)); }
  // put out by hand, water or beating
  quell(k) { const b = this.burning.get(k); if (b) { b.em = null; this.dead(k, b); this.renderT = 0; } }
  // raked to bare earth: nothing to burn till the leaves come down again (leafFall)
  clear(k) { this.bare[k] = 1; this.ver++; this.warm.delete(k); if (this.prog) this.prog[k] = 0; }
  leafFall() { const n = this.bare.reduce((a, v) => a + v, 0); if (n) { this.bare.fill(0); this.ver++; } return n; }
  // a bucket thrown on a cell: it and what is round it won't take for two minutes
  wet(k) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = k + dy * GRID + dx; if (this.state[q] === undefined) continue; this.damp.set(q, this.steps + 120 / STEP); this.warm.delete(q); if (this.prog) this.prog[q] = 0; }
  }

  // what is alight and how far it has got, and the ground warming in front of it (the burnt and the greened are kept by main.js save)
  toJSON() {
    const r = (v) => +v.toFixed(2);
    return { b: [...this.burning].map(([k, b]) => [k, r(b.t), r(b.life), b.model, r(b.flame), [...b.pr].map(r), b.done, r(b.idle), r(b.top || 0), this.sev[k]]), w: [...this.warm.keys()].map((k) => [k, r(this.prog[k])]), c: [...this.bare.keys()].filter((k) => this.bare[k]) };
  }
  // (after the blowdowns are laid: they are part of what burns)
  fromJSON(d) {
    if (!d) return;
    if (!this.fuelType) this.buildFuels();
    for (const k of d.c || []) this.bare[k] = 1;
    for (const [k, t, life, model, flame, pr, done, idle, top, sev] of d.b || []) { this.sev[k] = sev || 0; const b = Object.assign(this.kindle(k, model), { t, life, flame }); if (pr) { b.pr.set(pr); Object.assign(b, { done, idle, top }); } }
    for (const [k, p] of d.w || []) { this.prog[k] = p; this.warm.set(k, this.steps); }
    this.renderT = 0;
  }

  get active() { return this.burning.size > 0; }

  update(dt) {
    // (with nothing alight or warm the clock stands: a fire that starts now is not as old as the quiet before it)
    if (this.burning.size || this.warm.size || this.damp.size || this.glow.length || this.pass) this.tick += dt; else this.tick = 0;
    while (this.tick >= STEP) { this.tick -= STEP; if (this.pass) this.work(Infinity); this.begin(); }
    if (this.pass) this.work(this.tick / STEP);
    this.renderT -= dt;
    // (laid out four times a second, a part of it a frame, so that a great fire never has all of it to do in one)
    if (dt > 0.1) { if (this.renderT <= 0) { this.renderT = 0.25; this.draw(); } }
    else { if (this.renderT <= 0) { this.renderT = 0.25; this.part = 0; } if (this.part < 4) this.draw(this.part++); }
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
    for (const [q, late] of lit) if (this.state[q] === 0 || this.state[q] === 3) { const t = this.fuel(q); if (t && !this.damp.has(q)) this.kindle(q, t, late); }
    // ground the fire has left off heating cools again
    const keep = Math.pow(0.5, STEP / COOL);
    for (const [k, till] of this.damp) if (till <= this.steps) this.damp.delete(k);
    for (const [k, last] of this.warm) if (last !== this.steps && (this.prog[k] *= keep) < 0.02) { this.prog[k] = 0; this.warm.delete(k); }
  }
  // how fast it goes each way from a cell, and how high it stands doing it: the wind, the damp and the lie of it looked at again
  weigh(k, b) {
    const g = this.game, env = g.env, wind = env.air ? env.air.at(b.x, b.z, this._w || (this._w = {})) : g.windVec || { x: 0, z: 0 };
    const own = this.bed(k, b.model, this._b || (this._b = {})), dr = this.drive(k, own, wind.x, wind.z, this._d || (this._d = {})), M = own.M, ever = M ? M.ever : 0, base = M ? M.base : 9;
    const live = 1.1 - 0.2 * env.drynessAt(b.x, b.z), crit = lightsCrown(base, live), run = ever * dr.dens > 0.15 && own.R0 > 0 ? crownRate(this.moisture(k), live, dr.U, dr.tan) * PACE : 0;
    let top = 0, crown = false;
    for (let d = 0; d < 8; d++) {
      const q = k + OFF[d]; let B = own, D = dr;
      // (past half way it burns what the next cell is)
      if (b.pr[d] >= 0.5) { const t = this.state[q] === 0 || this.state[q] === 3 ? this.fuel(q) : 0; if (!t) { b.rl[d] = 0; continue; } B = this.bed(q, t, this._q || (this._q = {})); D = B.R0 > 0 ? this.drive(k, B, wind.x, wind.z, this._e || (this._e = {})) : dr; }
      const way = flank(D.e, (DX[d] * D.x + DZ[d] * D.z) / LEN[d] * CELL), F = B.F;
      let R = B.R0 * D.k * way, I = intensity(B, R / PACE), h = flameLen(I);
      // hot enough under them, the needles go: a tree here and there, and with wind enough the fire runs in the crowns themselves
      if (I > crit && dr.dens > 0.3) { crown = true; const c = ever * smoothstep(1, 3, I / crit); R = Math.max(R, R + (run * way - R) * c); h = Math.max(h, crownLen(I + c * 9000 * R / PACE)); }
      b.rl[d] = R; b.hl[d] = Math.max(FLAME0, Math.min(30, h)); if (R > 0 && !(b.done & (1 << d))) top = Math.max(top, b.hl[d]);
    }
    b.flame = Math.max(FLAME0, top); b.crown = crown && top > 1; b.U = dr.U; b.wx = wind.x; b.wz = wind.z; b.f = Math.min(1.6, b.load / 2.4) * clamp(b.flame / 3, 0.12, 1); // (how hard it draws the air in: terrainwind.js)
    if (b.out) b.flame = Math.max(FLAME0, b.flame * (1 - b.out * 0.6)); // (beaten down)
    b.top = Math.max(b.top || 0, b.flame);
  }
  // the step's cells, up to this share of them (Infinity: all of them, and the end of the step)
  work(share) {
    const env = this.game.env, P = this.pass, to = Math.min(P.cells.length, Math.ceil(P.cells.length * share)), st = this.state;
    if (!this.fuelType) this.buildFuels();
    for (; P.i < to; P.i++) {
      const k = P.cells[P.i], b = this.burning.get(k); if (!b) continue; // (put out since)
      b.t += STEP;
      // rain drowns it, and snow lying on it
      b.wet = Math.max(0, b.wet + STEP * (env.rainAt(b.x, b.z) * (env.precipSnow ? 0.6 : 1) * 4 + env.snowAt(b.x, b.z) * 2 - 0.1));
      if (b.out) b.out = Math.max(0, b.out - STEP * 0.015); // (beaten down and left, it comes up again)
      if (--b.look < 0) { b.look = LOOK - 1; this.weigh(k, b); }
      const x = k % GRID, y = (k / GRID) | 0, dt = STEP + b.late; let going = false; b.late = 0;
      for (let d = 0; d < 8; d++) {
        if (b.done & (1 << d)) continue;
        const nx = x + DX[d], ny = y + DZ[d], q = k + OFF[d];
        if (nx < 1 || ny < 1 || nx >= GRID - 1 || ny >= GRID - 1 || st[q] === 1 || st[q] === 2) { b.done |= 1 << d; continue; }
        const past = b.pr[d] >= 0.5, bare = !this.fuel(q) || (DX[d] && DZ[d] && this.bare[k + DX[d]] && this.bare[k + DZ[d] * GRID]); // (a break raked cornerwise is a break: it can't slip between)
        if (bare && past) { b.pr[d] = 0.5; b.done |= 1 << d; continue; }
        const R = b.rl[d] * (1 - (b.out || 0)); if (!(R > 0) || (past && this.damp.has(q))) continue;
        const from = b.pr[d]; b.pr[d] += R * dt / LEN[d];
        // (a road or a creek can lie between two cells' middles and be in neither: low flames stop at it all the same)
        if (!b.cut) b.cut = new Float32Array(8).fill(-1); if (b.cut[d] < 0) b.cut[d] = barrier(k, q);
        if (b.cut[d] > 0 && from < b.cut[d] && b.pr[d] >= b.cut[d] && b.hl[d] < JUMP) { b.pr[d] = b.cut[d]; b.done |= 1 << d; continue; }
        going = true;
        if (!past && b.pr[d] >= 0.5) { b.pr[d] = Math.min(b.pr[d], 0.55); b.look = 0; } // (into the next one's fuel: weighed again)
        if (b.pr[d] >= 1) { b.done |= 1 << d; P.lit.push([q, Math.min(4, (b.pr[d] - 1) * LEN[d] / R)]); b.pr[d] = 1; }
        if (!bare) { this.prog[q] = Math.max(this.prog[q], b.pr[d]); this.warm.set(q, this.steps); }
      }
      // with nowhere left to go it burns down to coals, and out
      if (going) b.idle = 0; else { b.idle += STEP; b.flame = Math.max(FLAME0, b.flame * 0.93); b.crown = false; }
      if (b.idle > b.life || b.wet > b.life) { this.dead(k, b); continue; }
      // embers, off a high flame in a wind: into the woods ahead, or onto a roof (firetouch.js)
      if (going && b.flame > 2.5 && b.U > 3 && Math.random() < STEP * 0.0016 * Math.min(12, b.flame) * b.U) {
        const u = Math.hypot(b.wx, b.wz) || 1, r = 10 + Math.random() * Math.random() * b.U * 9 * b.flame / 4, ex = b.x + b.wx / u * r + (Math.random() - 0.5) * r * 0.4, ez = b.z + b.wz / u * r + (Math.random() - 0.5) * r * 0.4;
        this.brands.push([ex, ez]); this.ignite(ex, ez, false);
      }
    }
    if (share === Infinity) this.finish();
  }

  // ---------------------------------------------------------------- where the front lies
  // How far the fire has got from the burnt cell k toward its neighbour that way: out[0] the share of the way, [1] the flames there (m, 0: it has stopped)
  got(k, d, out) { const b = this.burning.get(k); if (!b || !b.pr) { out[0] = 0.5; out[1] = 0; } else { out[0] = clamp(b.pr[d], 0.04, 0.98); out[1] = b.done & (1 << d) || !(b.rl[d] > 0) ? 0 : b.hl[d] * (b.out ? 1 - b.out * 0.6 : 1); } return out; }
  // The front through the square between four cells' middles, (i, j) its low corner: lines of points [x, z, flame, ...], each with the corner
  // it runs round: { p, c: [x, z] } (c null: straight across). in: how many of the four have burned
  square(i, j) {
    const st = this.state, K = [j * GRID + i, j * GRID + i + 1, (j + 1) * GRID + i + 1, (j + 1) * GRID + i], X = [0, 1, 1, 0], Z = [0, 0, 1, 1], In = K.map((k) => st[k] === 1 || st[k] === 2);
    const n = In[0] + In[1] + In[2] + In[3], out = { n, L: [], In }; if (!n || n === 4) return out;
    const x0 = -HALF + (i + 0.5) * CELL, z0 = -HALF + (j + 0.5) * CELL, o = this._o || (this._o = [0, 0]);
    const cross = (a, c) => { const [u, v] = In[a] ? [a, c] : [c, a], dx = X[v] - X[u], dz = Z[v] - Z[u]; let d = 0; while (DX[d] !== dx || DZ[d] !== dz) d++; this.got(K[u], d, o); return [x0 + (X[u] + dx * o[0]) * CELL, z0 + (Z[u] + dz * o[0]) * CELL, o[1]]; };
    const round = (c, p) => { const m = cross(c, (c + 2) % 4), a = cross(c, (c + 3) % 4), b = cross(c, (c + 1) % 4); if (!p) m[0] = (a[0] + b[0]) / 2, m[1] = (a[1] + b[1]) / 2; out.L.push({ p: [...a, ...m, ...b], c: [x0 + X[c] * CELL, z0 + Z[c] * CELL] }); };
    if (n === 1 || n === 3) round(In.indexOf(n === 1), true);
    else if (In[0] === In[2]) { for (let c = 0; c < 4; c++) if (In[c]) round(c, false); }
    else { const E = []; for (let a = 0; a < 4; a++) if (In[a] !== In[(a + 1) % 4]) E.push(cross(a, (a + 1) % 4)); out.L.push({ p: [...E[0], ...E[1]], c: null }); }
    return out;
  }
  // has the fire been over this very spot?
  burntAt(x, z) {
    const u = (x + HALF) / CELL - 0.5, v = (z + HALF) / CELL - 0.5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= GRID - 1 || j >= GRID - 1) return false;
    const S = this.square(i, j); if (!S.n) return false; if (S.n === 4) return true;
    const L = S.L; if (!L[0].c) { // (straight across: which side of it)
      const [ax, az, , bx, bz] = L[0].p, a = S.In.findIndex((q) => q), cx = -HALF + (i + 0.5 + (a === 1 || a === 2)) * CELL, cz = -HALF + (j + 0.5 + (a > 1)) * CELL, side = (px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax); return side(x, z) * side(cx, cz) >= 0;
    }
    const near = L.some(({ p, c }) => inTri(x, z, c[0], c[1], p[0], p[1], p[3], p[4]) || inTri(x, z, c[0], c[1], p[3], p[4], p[6], p[7])); return S.n === 3 ? !near : near;
  }
  // the front, laid out afresh: every line of it within r of a point, nearest first
  trace(px, pz, r) {
    const L = this.line, seen = new Set(); L.length = 0; this.lx = px; this.lz = pz;
    for (const [k, b] of this.burning) {
      if (!b.pr || k < 0 || Math.abs(b.x - px) > r || Math.abs(b.z - pz) > r) continue;
      const i = k % GRID, j = (k / GRID) | 0; if (i < 1 || j < 1 || i > GRID - 3 || j > GRID - 3) continue;
      for (let a = -1; a <= 0; a++) for (let c = -1; c <= 0; c++) {
        const s = (j + c) * GRID + i + a; if (seen.has(s)) continue; seen.add(s);
        for (const { p } of this.square(i + a, j + c).L) for (let e = 0; e + 5 < p.length; e += 3) if (p[e + 2] > 0 || p[e + 5] > 0) L.push({ x0: p[e], z0: p[e + 1], h0: p[e + 2], x1: p[e + 3], z1: p[e + 4], h1: p[e + 5], d: Math.hypot((p[e] + p[e + 3]) / 2 - px, (p[e + 1] + p[e + 4]) / 2 - pz) });
      }
    }
    L.sort((a, b) => a.d - b.d); return L;
  }

  // the ground under a point (looked up once a half metre: the fire goes over the same ground many times)
  foot(x, z) { const M = this._f || (this._f = new Map()), i = Math.round(x * 2), j = Math.round(z * 2), k = i * 65536 + j; let y = M.get(k); if (y === undefined) { M.set(k, (y = height(i / 2, j / 2))); } return y; }

  // What the front throws at a point as heat, kW/m² (y: how high it is; the noonday sun is about 1, bare skin stands 2 or so for as long
  // as you like and 5 for a quarter of a minute, and boards take fire at about 12). The flames are a wall as long as the front and as high as they stand
  heatAt(x, z, y = null) {
    let q = 0; if (y === null) y = this.foot(x, z) + 1; const at = Math.hypot(x - (this.lx || 0), z - (this.lz || 0));
    for (const L of this.line) {
      if (L.d > at + 80) break; if (L.d < at - 80) continue; // (they lie nearest first, from where you were as they were laid out)
      const dx = L.x1 - L.x0, dz = L.z1 - L.z0, l = Math.hypot(dx, dz), t = l > 0.01 ? clamp(((x - L.x0) * dx + (z - L.z0) * dz) / (l * l), 0, 1) : 0, cx = L.x0 + dx * t, cz = L.z0 + dz * t, h = L.h0 + (L.h1 - L.h0) * t;
      const D2 = (cx - x) ** 2 + (cz - z) ** 2; if (D2 > 3600 || h <= 0) continue;
      const y0 = this.foot(cx, cz), up = y < y0 ? y0 - y : y > y0 + h ? y - y0 - h : 0;
      q += 55 * Math.min(1, h * 0.7) * Math.min(1, h * (l + 0.5) / (Math.PI * (D2 + up * up + 0.35 * h * Math.sqrt(h * (l + 0.5)) + 0.15)));
    }
    return Math.min(90, q);
  }

  // part: 0 where it lies, 1 the flames, 2 the coals and the light, 3 the smoke; all of them, if none is asked for
  draw(part = -1) {
    if (part < 0) { this.part = 4; for (let i = 0; i < 4; i++) this.draw(i); return; }
    const g = this.game, P = g.player.pos, list = part ? this.list || [] : this.list = [], line = this.line;
    if (part === 0) {
      let nearest = 1e9, nb = null;
      for (const b of this.burning.values()) {
        const d = Math.hypot(b.x - P.x, b.z - P.z);
        if (d < nearest) { nearest = d; nb = b; }
        if (d < 650) list.push([d, b]);
      }
      this.nearest = nearest; this.nearestCell = nb;
      list.sort((a, b) => a[0] - b[0]);
      this.trace(P.x, P.z, 700);
      if (line.length && line[0].d < nearest) this.nearest = Math.max(0, line[0].d - 1);
      if (this._f) { let n = Math.min(400, this._f.size >> 6); for (const k of this._f.keys()) { if (n-- <= 0) break; this._f.delete(k); } } // (floods and slides move the ground: the oldest looked up again, a few at a time)
    }
    // the flames: tongues all along the front, close set and each its own height near you, fewer and broader far off
    const F = g.flames, S = F?.sheet('wild');
    if (S && part === 1) {
      S.begin();
      for (const L of line) {
        if (S.n >= S.max) break;
        const l = Math.hypot(L.x1 - L.x0, L.z1 - L.z0), h = (L.h0 + L.h1) / 2 || FLAME0, far = Math.max(1, L.d / 45), n = Math.max(1, Math.min(24, Math.round(l / Math.max(0.3, h * 0.4) / far)));
        const nx = -(L.z1 - L.z0) / (l || 1), nz = (L.x1 - L.x0) / (l || 1);
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n, s = clearOf(Math.round((L.x0 + L.x1) * 0.5) * 1.31 + i * 0.37, Math.round((L.z0 + L.z1) * 0.5) * 2.17), s2 = (s * 7.31 + i * 0.618) % 1, a = (s - 0.5) * Math.min(1.6, 0.5 + h * 0.4), H = Math.max(0.25, (L.h0 + (L.h1 - L.h0) * t) * (0.55 + s2 * s2 * 0.95));
          const x = L.x0 + (L.x1 - L.x0) * t + nx * a, z = L.z0 + (L.z1 - L.z0) * t + nz * a;
          S.add(x, this.foot(x, z) - 0.05, z, H * 1.45, Math.max(l / n * 1.7, H * (0.75 + s * 0.4) * (h > 3 ? 0.35 + 1.95 / h : 1)), s, 1);
        }
      }
      for (const o of this.spots || []) for (let i = 0; i < 4; i++) { const a = i * 2.4, r = 0.3 * o.k * Math.sqrt(i / 4), h = o.k * (1 - 0.13 * i); S.add(o.x + Math.cos(a) * r, o.y - 0.04 * h, o.z + Math.sin(a) * r, h, h * 0.75, (i * 0.618 + 0.13) % 1, 1); }
      S.end();
      // sparks off it, the more the harder it burns
      for (const L of line) { if (L.d > 120) break; const h = Math.max(L.h0, L.h1); if (Math.random() < Math.min(0.4, 0.012 * h * h + 0.004) / (1 + L.d / 40)) F.spark(L.x0, this.foot(L.x0, L.z0) + h * 0.6, L.z0, h); }
    }
    if (part === 2) {
      this.bedOfCoals(list);
      // the light of it: two places on the front nearest you, brighter the higher it stands
      this.lights = []; for (const L of line) { if (this.lights.length > 1 || L.d > 220) break; const x = (L.x0 + L.x1) / 2, z = (L.z0 + L.z1) / 2, h = Math.max(L.h0, L.h1); if (this.lights.length && Math.hypot(this.lights[0].pos.x - x, this.lights[0].pos.z - z) < 14) continue; this.lights.push({ pos: new THREE.Vector3(x, this.foot(x, z) + 0.6 + h * 0.5, z), color: new THREE.Color(1, 0.45, 0.15), intensity: 9 + 14 * Math.min(6, h), flicker: 0.35, range: 24 + 8 * Math.min(6, h) }); }
    }
    if (part !== 3) return;
    // the smoke: one raymarched volume over the whole front (render/volsmoke.js), or, with that off,
    // a few particle columns over it
    const vs = g.post?.smoke;
    if (vs && vs.enabled) {
      const cells = []; for (const b of this.burning.values()) if (Math.abs(b.x - P.x) < 1800 && Math.abs(b.z - P.z) < 1800) cells.push(b);
      vs.setFire(cells, G.uWind.value, Math.min(1.2, 0.06 + (g.env.hemi?.intensity || 0) * 0.55));
      while (this.smokes.length) this.smokes.pop().dispose(g.scene);
    } else {
      const want = list.filter((_, i) => i % 40 === 0).slice(0, 6);
      while (this.smokes.length < want.length) this.smokes.push(new Smoke(g, new THREE.Vector3(), 5));
      while (this.smokes.length > want.length) this.smokes.pop().dispose(g.scene);
      want.forEach(([, b], i) => { this.smokes[i].points.position.set(b.x, b.y + 4, b.z); this.smokes[i].rate = 1; });
    }
  }
  // the ember bed: four tiles a cell, each laid on the slope of the ground under it, red from when the front went over it till it cools
  bedOfCoals(list) {
    let e = 0, made = 0; const P = this.game.player.pos, A = this.embers.instanceMatrix.array, m = new THREE.Matrix4(), s = new THREE.Vector3(CELL * 0.62, 1, CELL * 0.62), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3(), tq = new THREE.Quaternion();
    const put = (em, t, v) => { if (v < 0.12 || e >= 1600) return; for (let i = 0; i < 16; i++) A[e * 16 + i] = em[t * 16 + i]; this.emberA.array[e++] = v; }, cool = (since) => Math.exp(-since / 70);
    for (const [d, b] of list) {
      if (d > 220 || !b.pr) break;
      if (!b.em) {
        if (made++ > 40) continue; // (forty cells' worth a time, the nearest first)
        b.em = new Float32Array(64); b.eh = new Float32Array(4).fill(-1);
        for (let t = 0; t < 4; t++) {
          const ex = b.x + (t & 1 ? 2 : -2), ez = b.z + (t & 2 ? 2 : -2);
          nrm.set(height(ex - 1.5, ez) - height(ex + 1.5, ez), 3, height(ex, ez - 1.5) - height(ex, ez + 1.5)).normalize(); tq.setFromUnitVectors(up, nrm);
          m.compose(p.set(ex, height(ex, ez) + 0.06, ez), tq, s).toArray(b.em, t * 16);
        }
      }
      for (let t = 0; t < 4; t++) { if (b.eh[t] < 0 && this.burntAt(b.em[t * 16 + 12], b.em[t * 16 + 14])) b.eh[t] = b.t; if (b.eh[t] >= 0) put(b.em, t, cool(b.t - b.eh[t])); }
    }
    this.glow = this.glow.filter((c) => (this.steps - c.at) * STEP < 160 && this.state[cellIndex(c.x, c.z)] === 2);
    for (const c of this.glow) if (Math.abs(c.x - P.x) < 220 && Math.abs(c.z - P.z) < 220) for (let t = 0; t < 4; t++) put(c.em, t, cool(c.t + (this.steps - c.at) * STEP - Math.max(0, c.eh[t])));
    this.embers.count = e; this.embers.instanceMatrix.needsUpdate = true; this.emberA.needsUpdate = true;
  }
}
