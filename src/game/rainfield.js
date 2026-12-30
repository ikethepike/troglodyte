// Where the rain falls. A front lays its rain over the whole range alike; a thunderstorm does not: it is a few cells,
// each half a kilometre or so across, that build, drift off down the wind and rain themselves out, so one hollow
// has a cloudburst while the next has a breeze and a rumble. at(x, z) is how much of the range's rain (environment.js
// region.rain) comes down there; mean() how much of it the whole range gets.
//   A pure model: no scene, no world queries (tools/hydrotest.mjs runs it in node).
import { GRID } from '../world/worldconst.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const RN = GRID / 8;               // the map in blocks this many a side (64 m each)
const MORE = (GRID / 512) ** 2;           // (a bigger country has more storms standing over it at once, each the size it was)
const PEAK = 1.3;                     // the most a cell's core gives, against the same storm spread evenly

export class RainField {
  constructor(half, rnd = Math.random) {
    this.half = half; this.rnd = rnd; this.cells = []; this.patch = 0; this.next = 0;
    this.lift = null;                 // (RN*RN: what the lie of the land adds or takes, mean 1: terrainwind.js)
    this.block = (half * 2) / RN; this.m = new Float32Array(RN * RN).fill(1); this._mean = 1; this.t = 0;
  }
  // patchy: 0 a front's even rain, 1 cells and nothing between them; storm: how hard; (wx, wz): which way it blows (unit)
  update(dt, patchy, storm, wx, wz, px, pz) {
    this.patch += (patchy - this.patch) * Math.min(1, dt * 0.05);
    const R = this.rnd;
    for (const c of this.cells) {
      c.t += dt; c.x += c.vx * dt; c.z += c.vz * dt;
      const f = c.t / c.life; c.k = c.k0 * clamp(f / 0.22, 0, 1) * clamp((1 - f) / 0.35, 0, 1);
    }
    this.cells = this.cells.filter((c) => c.t < c.life);
    if (patchy > 0.2 && storm > 0.1 && (this.next -= dt) <= 0 && this.cells.length < 5 * MORE) {
      this.next = 25 + R() * 45;
      for (let more = MORE; more > 0 && R() < more; more--) this.rise(R, wx, wz, px, pz, more === MORE ? 0.55 : 0);
    }
    if ((this.t -= dt) <= 0) { this.t = 1; this.fill(); }
  }
  // one more of them goes up; near: how likely it is to come over you
  rise(R, wx, wz, px, pz, near) {
    const v = 2 + R() * 2.5, life = 160 + R() * 140, r = 340 + R() * 280, H = this.half;
    // (better than half of the first come over where you are, some time in their life: the rest are weather you watch)
    let x = (R() * 2 - 1) * H * 0.95, z = (R() * 2 - 1) * H * 0.95;
    for (let q = 0; q < 3 && this.lift; q++) { const a = (R() * 2 - 1) * H * 0.95, b = (R() * 2 - 1) * H * 0.95; if (this.liftAt(a, b) > this.liftAt(x, z)) { x = a; z = b; } } // (they go up where the ground sends the air up)
    if (R() < near) { const back = v * life * (0.3 + R() * 0.3), side = (R() - 0.5) * r * 1.4; x = px - wx * back - wz * side; z = pz - wz * back + wx * side; }
    this.cells.push({ x, z, vx: wx * v + (R() - 0.5), vz: wz * v + (R() - 0.5), r, k0: 0.8 + R() * 0.5, k: 0, t: 0, life });
  }
  // what the cells make of a place: 0..PEAK
  cover(x, z) { let s = 0; for (const c of this.cells) { const dx = x - c.x, dz = z - c.z; s += c.k * Math.exp(-(dx * dx + dz * dz) / (c.r * c.r)); } return Math.min(PEAK, s); }
  liftAt(x, z) { return this.lift ? this.read(this.lift, x, z) : 1; }
  // a map in blocks (RN × RN), read smoothly at a place
  read(L, x, z) {
    const u = clamp((x + this.half) / this.block - 0.5, 0, RN - 1.001), v = clamp((z + this.half) / this.block - 0.5, 0, RN - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * RN + i;
    return (L[k] * (1 - a) + L[k + 1] * a) * (1 - b) + (L[k + RN] * (1 - a) + L[k + RN + 1] * a) * b;
  }
  at(x, z) { return ((1 - this.patch) + (this.patch > 0.001 ? this.patch * this.cover(x, z) : 0)) * this.liftAt(x, z); }
  fill() {
    let s = 0; const B = this.block, H = this.half;
    for (let j = 0, k = 0; j < RN; j++) for (let i = 0; i < RN; i++, k++) s += this.m[k] = this.at((i + 0.5) * B - H, (j + 0.5) * B - H);
    this._mean = s / (RN * RN);
  }
  mean() { return this._mean; }
}
