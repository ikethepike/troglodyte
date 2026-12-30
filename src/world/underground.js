// What is under the ground: caves dissolved out of the limestone, and the workings of the drift mines. Both are one
// thing here, a net of passages laid out from a seed inside the hill as it really stands (never nearer the open air
// than a safe thickness of roof), and everything else is worked out from that net:
//   - a plan grid (CS metres to a cell): how far each place is inside the walls, its floor, its roof, how far in from
//     the daylight it is, the water in it. What you walk on, what stops you, what you wade in are this and nothing else;
//   - the rock, drawn from the same grid (surface nets over it), roughened by the beds, so what you see is what stops you;
//   - the water: a cave stream or the pool a passage goes down into, a mine's drowned side. It rises and falls with the
//     same flood the creeks do (worldgen riseK), so the way you came in at low water may be gone after a storm.
import * as THREE from 'three';
import { half, slim } from '../util/packed.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { W, GEO, HALF, CHUNK, SEG, height, groundAt, riseOf, floodAt, caveHole } from './worldgen.js';
import { BEDS } from './geology.js';
import { mulberry32, makeSimplex, clamp, lerp, smoothstep } from '../util/noise.js';

export const CS = 0.4;
const ROOF = 1.3; // (the least rock left over a passage)
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
const smin = (a, b, k) => -smax(-a, -b, k);

// The top of the hill for planning by: the ground itself, remembered on a 2 m lattice, the lowest of what is round
const roofs = () => { const M = new Map(); return (x, z) => { const i = Math.round(x / 2), j = Math.round(z / 2), k = i * 40009 + j; let v = M.get(k); if (v === undefined) M.set(k, (v = height(i * 2, j * 2))); return v; }; };

export class Under {
  // at: { x, z, floor, ux, uz (into the hill) }
  constructor(kind, at, seed) {
    Object.assign(this, { kind, x: at.x, z: at.z, y: at.floor, ux: at.ux, uz: at.uz, vx: -at.uz, vz: at.ux, seed, rise: 0, stream: false });
    this.rnd = mulberry32(seed >>> 0); this.noise = makeSimplex(seed % 65521 + 11); this.top = roofs();
    // (a cave that comes to nothing in this hill is tried again another way, and the longest kept)
    const lay = (k) => { this.rnd = mulberry32((seed + k * 7919) >>> 0); this.segs = []; this.main = []; this.ends = []; if (kind === 'mine') this.layMine(at); else this.layCave(at); return this.len; };
    let b = 0, bl = lay(0), k = 0; if (kind !== 'mine') { while (bl < 38 && k < 8) { const l = lay(++k); if (l > bl) { bl = l; b = k; } } if (b !== k) lay(b); }
    this.grid(); this.reach();
    // (nor is one kept whose own way in is shut before its end: laid out again, the first that goes through)
    if (kind !== 'mine' && !this.through) { const was = b; for (let t = 9; t < 21 && !this.through; t++) { if (lay(t) < 38) continue; this.grid(); this.reach(); } if (!this.through) { lay(was); this.grid(); this.reach(); } }
    this.update();
  }
  // which of the ends can be got to from the mouth (some are past a fall): nothing worth finding is put in the others
  reach() {
    const g = this.g, seen = new Uint8Array(g.wd.length), cell = (p) => Math.round((p.z - g.z0) / CS) * g.nx + Math.round((p.x - g.x0) / CS), q = [cell(this.at(2))]; seen[q[0]] = 1;
    for (let h = 0; h < q.length; h++) for (const d of [1, -1, g.nx, -g.nx]) { const b = q[h] + d; if (!seen[b] && Math.abs(g.F[b] - g.F[q[h]]) < 0.45 && g.wd[b] > 0.5 && g.C[b] - g.F[b] > 1.25 && !(g.lv[b] > g.C[b] - 0.45)) { seen[b] = 1; q.push(b); } }
    for (const e of this.ends) e.shut = !seen[cell(e)];
    this.through = !this.stream || !!seen[cell(this.at(this.len - 1))];
  }
  P(u, v = 0) { return [this.x + this.ux * u + this.vx * v, this.z + this.uz * u + this.vz * v]; }
  // rock enough over a passage of this size here, and nothing else dug near it
  clear(x, z, f, w, h, from = null) {
    if (Math.abs(x) > HALF - 40 || Math.abs(z) > HALF - 40) return false;
    for (let a = -1; a < 8; a++) { const r = a < 0 ? 0 : w + 1.2, c = a * 0.785; if (this.top(x + Math.cos(c) * r, z + Math.sin(c) * r) < f + h + ROOF) return false; }
    for (const s of this.segs) {
      if (from !== null && s.id === from) continue;
      if (Math.hypot(s.bx - x, s.bz - z) < w + s.bw + 1.6) return false;
    }
    return true;
  }
  // limestone, floor to roof (nothing else here dissolves: a passage goes along the bed, whichever way that bends)
  lime(x, z, f, h) { const t = (((f + GEO.fold(x, z)) % BEDS.period) + BEDS.period) % BEDS.period; return t > BEDS.lime + 0.2 - (this.slack || 0) && t + h < BEDS.upper + 0.4; }
  // a passage through points { x, z, f, w, h, al, lv }: floor, half-width, height, metres in from the mouth, water level
  lay(pts, o = {}) {
    const id = o.id ?? this.segs.length + 1;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      this.segs.push({ id, ax: a.x, az: a.z, af: a.f, aw: a.w, ah: a.h, al: a.al, alv: a.lv ?? NaN, bx: b.x, bz: b.z, bf: b.f, bw: b.w, bh: b.h, bl: b.al, blv: b.lv ?? NaN, main: !!o.main, bad: o.bad || 0 });
    }
    return id;
  }

  // ---------------------------------------------------------------- a cave
  // One passage wandering in along the beds, opening here and there into a room, with lesser ways off it. A spring cave
  // climbs gently, its stream coming down it out of the pool it rises in. A dry one goes down, to where it meets the
  // standing water and goes under; past that shallows the side ways climb out of it again.
  layCave(at) {
    const R = this.rnd, spring = this.stream = !!at.spring, y = at.floor;
    // the reach of the creek at the mouth: the stream in here rises as it does
    if (spring) { let bd = 60; for (const r of W.rivers) { const d = Math.hypot(r[0].x - at.x, r[0].z - at.z); if (r[0].spring && d < bd) { bd = d; this.creek = r[Math.min(6, r.length - 1)]; } } }
    const want = 46 + R() * 34, dip = spring ? 0.035 + R() * 0.015 : -(0.055 + R() * 0.03), pts = [], nz = this.noise;
    const outer = (u) => Math.min(groundAt(...this.P(u)), y + 0.3) - 0.06;
    pts.push({ x: 0, z: 0, f: outer(-4), w: 2.6, h: 6, al: -4 }, { x: 0, z: 0, f: outer(-1.8), w: 2.1, h: 3.1, al: -1.8 });
    pts.forEach((p) => { [p.x, p.z] = this.P(p.al); });
    // The floor goes with the bed as near as water lets it: a stream's up into the hill, never flat; a dry one's down
    // (a spring comes out where the limestone sits on the shale that stopped the water: its floor may be cut down into that)
    { const t = (((y + GEO.fold(this.x, this.z)) % BEDS.period) + BEDS.period) % BEDS.period; this.slack = t < BEDS.lime + 1.5 ? clamp(BEDS.lime + 1.6 - t, 0, 3.4) : 0; }
    let ang = 0, x, z, al = 0, turn = (R() - 0.5) * 0.12, fb = y + 0.02, sl = dip;
    for (; al <= want; al++) {
      if (al > 2 && al < 7) fb += dip;
      const wob = al > 6 ? nz(al * 0.13, 7) * 0.12 : 0, w = 1.45 + 0.4 * nz(al * 0.11, 1) + 0.25 * (al < 3), h0 = 2.45 + 0.4 * nz(al * 0.14, 3);
      if (al < 7) { [x, z] = this.P(al); pts.push({ x, z, f: fb + wob, fb, w, h: h0, al }); continue; }
      // on, by whichever way keeps the most rock overhead without doubling back
      turn = clamp(turn + (R() - 0.5) * 0.16, -0.2, 0.2);
      let best = null, bs = -1e9;
      for (let wide = 1; wide < 4 && !best; wide++) for (let k = -3; k <= 3; k++) for (const g of wide < 2 ? [dip * 0.4, dip, dip * 2.4] : [dip * 0.4, dip, dip * 2.4, 0.13, 0.2]) {
        const h = h0 - (wide > 2 ? 0.7 : 0); // (at the last, lower: where there is little rock over it)
        const a = ang + turn + k * 0.13 * wide, c = Math.cos(a), s = Math.sin(a), ax = this.ux * c + this.vx * s, az = this.uz * c + this.vz * s, nx = x + ax, nzz = z + az, f = fb + g + wob;
        if (Math.abs(a) > 2.1) continue;
        if (!this.lime(nx, nzz, f, h) || !this.lime(nx + ax * 6, nzz + az * 6, f + g * 6, h)) continue;
        if (!(this.clear(nx, nzz, f, w, h) && this.clear(nx + ax * 5, nzz + az * 5, f + g * 5, w, h))) continue;
        if (pts.some((p) => p.al < al - 9 && Math.hypot(p.x - nx, p.z - nzz) < 6.5)) continue;
        const sc = Math.min(12, this.top(nx, nzz) - f) * 0.05 - Math.abs(k) * 0.12 * wide - Math.abs(g - sl) * 5 - Math.abs(g - dip) * 1.5 + R() * 0.05;
        if (sc > bs) { bs = sc; best = [nx, nzz, a, g, h]; }
      }
      if (!best) break;
      let h; [x, z, ang, sl, h] = best; fb += sl; pts.push({ x, z, f: fb + wob, fb, w, h, al });
    }
    const L = this.len = pts[pts.length - 1].al, at_ = (a) => pts[clamp(Math.round(a) + 2, 0, pts.length - 1)];
    // rooms: where there is the rock to hold them up
    this.rooms = [];
    for (let c = 15 + R() * 6; c < L - 7; c += 13 + R() * 12) {
      const p = at_(c), g = 1 + R(), W2 = 2.0 * g, H2 = 1.7 * g;
      if (!this.clear(p.x, p.z, p.f, p.w + W2 + 0.5, p.h + H2)) continue;
      for (const q of pts) { const k = Math.exp(-(((q.al - p.al) / (3.2 + g)) ** 2)); q.w += W2 * k; q.h += H2 * k; }
      this.rooms.push(p);
    }
    // a squeeze: a few metres where the roof comes down and you go on bent double
    if (L > 34 && R() < 0.6) { const c = L * (0.42 + R() * 0.2); if (!this.rooms.some((p) => Math.abs(p.al - c) < 8)) for (const q of pts) { const k = Math.exp(-(((q.al - c) / 1.7) ** 2)); q.h = lerp(q.h, 1.5, k); } }
    // the water
    if (spring) {
      for (const p of pts) { p.lv = p.al < -1 ? NaN : (p.fb ?? y) + 0.06; p.f = p.al < 0 ? p.f : p.lv + 0.1 + (p.al > 6 ? nz(p.al * 0.13, 7) * 0.04 : 0); }
      const e = pts[pts.length - 1]; for (const p of pts) { const k = smoothstep(L - 8, L - 3, p.al); p.f -= k * 1.5; p.w += k * 0.7; if (k > 0) p.lv = Math.min(p.lv, at_(L - 10).lv); } // (the pool it wells up in, under the end wall)
      this.pool = { x: e.x, z: e.z };
    } else {
      const s = L * (0.62 + R() * 0.1), lv = at_(s).f + 0.03; this.level = lv;
      for (const p of pts) { p.lv = lv; if (p.al > s) p.f -= (p.al - s) * 0.05; }
      this.pool = { x: at_(s + 5).x, z: at_(s + 5).z };
    }
    this.main = pts; const mid = this.lay(pts, { main: true });
    // ways off it, climbing a little, ending in a hollow
    const n = 2 + Math.floor(R() * 3); let side = R() < 0.5 ? 1 : -1;
    for (let t = 0, got = 0; t < 26 && got < n; t++) {
      const i0 = 14 + Math.floor(R() * Math.max(1, pts.length - 17)), p = pts[i0]; if (!p || p.al < 11) continue;
      if (this.ends.some((e) => Math.abs(e.from - p.al) < 6)) continue;
      const q = pts[Math.min(i0 + 1, pts.length - 1)], b = pts[i0 - 1], dx = q.x - b.x, dz = q.z - b.z, base = Math.atan2(dz, dx) + side * (0.9 + R() * 0.7), len = 8 + R() * 17, w0 = 0.95 + R() * 0.4, low = R() < 0.45 ? 3 + R() * (len - 6) : -9;
      const br = [{ x: p.x, z: p.z, f: p.f, w: w0, h: Math.min(p.h, 2.3), al: p.al, lv: p.lv }]; let a = base, xx = p.x, zz = p.z, tw = 0;
      for (let d = 1; d <= len; d++) {
        tw = clamp(tw + (R() - 0.5) * 0.25, -0.25, 0.25); a += tw; xx += Math.cos(a); zz += Math.sin(a);
        const end = smoothstep(len - 4, len, d), w = w0 + end * 0.8, h = lerp(2.15, 1.45, Math.exp(-(((d - low) / 1.6) ** 2))) + end * 0.4, f = p.f + Math.max(0, d - p.w) * (0.03 + 0.05 * (p.lv > p.f));
        if (d > p.w + 2 && (!this.clear(xx, zz, f, w, h, d < p.w + 5 ? mid : null) || !this.lime(xx, zz, f, h))) break;
        br.push({ x: xx, z: zz, f, w, h, al: p.al + d, lv: p.lv });
      }
      if (br.length < 7) continue;
      this.lay(br); const e = br[br.length - 1]; this.ends.push({ x: e.x, z: e.z, f: e.f, al: e.al, from: p.al, past: p.al > (this.level ? L * 0.7 : L) }); got++; side = -side;
    }
    // where a stream runs, it has cut itself a trench along one side of the floor and then the other
    this.trench = spring ? 0.42 : 0;
  }

  // ---------------------------------------------------------------- a mine
  // Room and pillar, as the seam was got: in from the portal till there is good roof, then a heading turned to run along the
  // seam where it lies nearest level (a hair uphill, so it drains and the full cars come down), another beside it for the
  // air, crosscuts between, rooms turned off to either side; then half of it lost to falls. The floor is the seam's own
  // floor, wherever the folds take it: up the rise till the hill runs out over it, down the dip till the water stands to the
  // roof, which is as high as it can run out at the portal.
  layMine(at) {
    const R = this.rnd, y = at.floor, DU = 11 + R() * 2, DV = 9 + R() * 2, NJ = 3, w = 1.45, h = 1.98, IN = 13;
    this.level = y - 0.1;
    const seam = GEO.seamAt(at.x, at.z, y + 0.6), off = GEO.fold(at.x, at.z);
    const F = (x, z) => lerp(y, seam - 0.25 + off - GEO.fold(x, z), smoothstep(1.5, IN, Math.hypot(x - at.x, z - at.z)));
    const Fi = (x, z) => Math.max(F(x, z), this.level - 1.2); // (the way in, where the seam dips from the portal: held up off it, or the water would stand to the roof there and shut the whole mine)
    let ca = 1, sa = 0; // (which way the heading turns)
    const Q = (u, v) => (u <= IN && !v ? this.P(u) : this.P(IN + (u - IN) * ca - v * sa, (u - IN) * sa + v * ca));
    const node = (i, j) => { const u = i * DU + IN, v = j * DV, [x, z] = Q(u, v); return { i, j, u, v, x, z, f: i || j ? F(x, z) : Fi(x, z), w, h, al: Math.abs(u) + Math.abs(v), lv: this.level }; };
    const ok = (a, b) => {
      if (b.f < this.level - (a.j || b.j ? 2.2 : 1.2)) return false; // (drowned: they would have had to pump it. The main way is never under to the roof)
      for (let t = 0; t <= 1.001; t += 0.2) {
        const x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t); if (Math.abs(x) > HALF - 40 || Math.abs(z) > HALF - 40) return false;
        if ((x - this.x) * this.ux + (z - this.z) * this.uz < 9) return false; // (nor back out under the face)
        for (const o of [[0, 0], [2.6, 0], [-2.6, 0], [0, 2.6], [0, -2.6]]) if (this.top(x + o[0], z + o[1]) < lerp(a.f, b.f, t) + h + ROOF) return false;
      }
      return true;
    };
    { let bs = -1e9, best = 0; for (let k = -9; k <= 9; k++) {
      const a = k * 0.15; ca = Math.cos(a); sa = Math.sin(a); let n = 0, p = node(0, 0), pay = 0;
      for (let i = 1; i < 8; i++) { const q = node(i, 0); if (!ok(p, q)) break; n++; const g = (q.f - p.f) / DU; pay -= Math.abs(g - 0.02) * 9; p = q; }
      const sc = (n ? 0 : -99) + n + pay - Math.abs(k) * 0.05; // (steep going is better than no mine)
      if (sc > bs) { bs = sc; best = a; }
    } ca = Math.cos(best); sa = Math.sin(best); }
    // the heading
    const N = []; let last = { ...node(0, 0), u: 0 };
    [last.x, last.z] = this.P(0); last.f = y; last.al = 0;
    const out0 = [-4.5, -1.5].map((u) => { const [x, z] = this.P(u); return { x, z, f: Math.min(groundAt(x, z), y + 0.1) - 0.05, w: 1.5, h: u < -3 ? 5 : 2.3, al: u, lv: NaN }; });
    const head = [...out0, last];
    for (let i = 0; i < 8; i++) { const n = node(i, 0); n.w = i === 1 ? 2.3 : 1.6; /* (the first crossing is the parting, where one car waited for another: room to get by) */ if (i && !ok(N[i - 1], n)) break; if (!i) for (const u of [4.5, 8.5]) { const [x, z] = this.P(u); head.push({ ...n, x, z, f: Fi(x, z), al: u, lv: this.level }); } N.push(n); head.push(n); }
    this.len = N[N.length - 1].u; this.main = head; this.parting = N[1] ? N[1].u : 0;
    this.lay(head, { main: true });
    // the net each side of it: every link that has the roof, thinned out, and only what can still be reached
    const key = (i, j) => i * 100 + j, nodes = new Map(N.map((n) => [key(n.i, 0), n])), links = [];
    const link = (a, b) => links.push({ a, b, d: Math.hypot(a.x - b.x, a.z - b.z) });
    const q = [...N]; const seen = new Set(N.map((n) => key(n.i, 0)));
    for (const n of q) for (const [di, dj] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const i = n.i + di, j = n.j + dj; if (i < -3 || i > N.length || Math.abs(j) > NJ || (j === 0 && n.j === 0) || (i === 0 && j !== 0 && n.j === 0 && di === 0)) continue;
      const k = key(i, j), b = nodes.get(k) || node(i, j);
      if (links.some((l) => (l.a === n && l.b === b) || (l.a === b && l.b === n))) continue;
      if (R() < (seen.has(k) ? 0.6 : 0.2) + (b.f < this.level - 0.3 ? 0.35 : 0) || !ok(n, b)) continue; // (they left the wet side alone where they could)
      link(n, b); if (!seen.has(k)) { seen.add(k); nodes.set(k, b); q.push(b); }
    }
    // how far each is from the daylight by the way you would walk it
    for (const n of nodes.values()) n.al = N.includes(n) ? n.u : 1e9;
    for (let k = 0, ch = true; k < 60 && ch; k++) { ch = false; for (const l of links) for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) if (a.al + l.d < b.al - 1e-3) { b.al = a.al + l.d; ch = true; } }
    const deg = new Map(); for (const l of links) for (const n of [l.a, l.b]) deg.set(n, (deg.get(n) || 0) + 1);
    this.falls = [];
    for (const l of links) {
      const fell = R() < 0.14 && l.a.j && l.b.j; // (fallen in half-way along: a way that goes nowhere from either end)
      if (fell) { const m = { x: (l.a.x + l.b.x) / 2, z: (l.a.z + l.b.z) / 2, f: (l.a.f + l.b.f) / 2 }; this.falls.push({ ...m, ang: Math.atan2(l.b.z - l.a.z, l.b.x - l.a.x) }); }
      this.lay([l.a, l.b]);
    }
    // rooms worked out off the ends, wide, and the air in the low ones never changes (blackdamp lies in them)
    for (const n of nodes.values()) {
      if (!n.j || (deg.get(n) || 0) > 1) continue;
      const s = Math.sign(n.j), len = 7 + R() * 5, [x, z] = Q(n.u, n.v + s * len), b = { ...n, x, z, v: n.v + s * len, f: F(x, z), w: 2.5, al: n.al + len }; if (!ok(n, b)) { this.ends.push(n); continue; }
      const deep = n.al > 38 || b.f < this.level - 0.3, bad = deep && R() < 0.7 ? 1 : 0;
      this.lay([{ ...n, w: 1.5 }, { ...b, x: lerp(n.x, x, 0.35), z: lerp(n.z, z, 0.35), f: lerp(n.f, b.f, 0.35), al: n.al + len * 0.35 }, b], { bad });
      this.ends.push({ ...b, bad });
    }
    this.nodes = [...nodes.values()]; this.links = links; this.trench = 0;
  }

  // ---------------------------------------------------------------- the plan
  grid() {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
    const PAD = 10.5; for (const [u, v] of [[-5, -PAD], [-5, PAD], [9, -PAD], [9, PAD]]) { const [x, z] = this.P(u, v); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (const s of this.segs) { const r = Math.max(s.aw, s.bw) + 2; x0 = Math.min(x0, s.ax - r, s.bx - r); x1 = Math.max(x1, s.ax + r, s.bx + r); z0 = Math.min(z0, s.az - r, s.bz - r); z1 = Math.max(z1, s.az + r, s.bz + r); y0 = Math.min(y0, s.af, s.bf); y1 = Math.max(y1, s.af + s.ah, s.bf + s.bh); }
    x0 = Math.floor(x0 / CS) * CS; z0 = Math.floor(z0 / CS) * CS;
    const nx = Math.ceil((x1 - x0) / CS) + 1, nz = Math.ceil((z1 - z0) / CS) + 1, n = nx * nz, mine = this.kind === 'mine';
    const wd = new Float32Array(n).fill(-9), F = new Float32Array(n), C = new Float32Array(n), S = new Float32Array(n), al = new Float32Array(n), lv = new Float32Array(n).fill(NaN), bad = new Float32Array(n), best = new Float32Array(n).fill(-9), fx = new Float32Array(n), fz = new Float32Array(n);
    for (const s of this.segs) {
      const r = Math.max(s.aw, s.bw) + 1.6, vx = s.bx - s.ax, vz = s.bz - s.az, L2 = vx * vx + vz * vz || 1, L = Math.sqrt(L2);
      const i0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - r - x0) / CS)), i1 = Math.min(nx - 1, Math.ceil((Math.max(s.ax, s.bx) + r - x0) / CS)), j0 = Math.max(0, Math.floor((Math.min(s.az, s.bz) - r - z0) / CS)), j1 = Math.min(nz - 1, Math.ceil((Math.max(s.az, s.bz) + r - z0) / CS));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = x0 + i * CS - s.ax, pz = z0 + j * CS - s.az, tr = (px * vx + pz * vz) / L2, t = clamp(tr, 0, 1), dx = px - vx * t, dz = pz - vz * t;
        const d = mine ? Math.max(Math.abs((-px * vz + pz * vx) / L), Math.max(-tr, tr - 1, 0) * L + (tr < 0 || tr > 1 ? s.aw * 0 : 0)) : Math.hypot(dx, dz);
        const w = lerp(s.aw, s.bw, t), q = w - d; if (q < -1.6) continue;
        const k = j * nx + i, g = Math.max(1e-4, q + 1.7) ** 4;
        let f = lerp(s.af, s.bf, t);
        if (this.trench && s.main && s.bl > -1) { const a = lerp(s.al, s.bl, t), o = Math.sin(a * 0.21 + this.seed % 7) * w * 0.45, sd = (-px * vz + pz * vx) / L; f -= this.trench * (1 - smoothstep(0.3, 0.72, Math.abs(sd - o))) * smoothstep(-1, 1.5, a); }
        F[k] += f * g; C[k] += lerp(s.af + s.ah, s.bf + s.bh, t) * g; S[k] += g;
        wd[k] = wd[k] < -8 ? q : mine ? Math.max(wd[k], q) : smax(wd[k], q, 0.9);
        if (q > best[k]) { best[k] = q; al[k] = lerp(s.al, s.bl, t); lv[k] = Number.isNaN(s.alv) ? s.blv : Number.isNaN(s.blv) ? s.alv : lerp(s.alv, s.blv, t); bad[k] = s.bad; fx[k] = -vx / L; fz[k] = -vz / L; }
      }
    }
    for (let k = 0; k < n; k++) if (S[k]) { F[k] /= S[k]; C[k] /= S[k]; }
    // roof fall: the way stopped with it
    for (const f of this.falls || []) for (let j = 0; j < nz; j++) { const z = z0 + j * CS; if (Math.abs(z - f.z) > 3) continue; for (let i = 0; i < nx; i++) { const x = x0 + i * CS, d = Math.abs((x - f.x) * Math.cos(f.ang) + (z - f.z) * Math.sin(f.ang)), e = Math.hypot(x - f.x, z - f.z); if (e < 3 && d < 1.3) { const k = j * nx + i; wd[k] = Math.min(wd[k], d - 1.3); } } }
    this.g = { x0, z0, nx, nz, wd, F, C, al, lv, bad, fx, fz, y0, y1 };
    this.br = Math.hypot((nx - 1) * CS, (nz - 1) * CS) / 2; this.cx = x0 + (nx - 1) * CS / 2; this.cz = z0 + (nz - 1) * CS / 2;
  }
  // one of the plan's fields at a point, smoothly
  read(A, x, z) {
    const g = this.g, gx = (x - g.x0) / CS, gz = (z - g.z0) / CS, i = Math.floor(gx), j = Math.floor(gz); if (i < 0 || j < 0 || i >= g.nx - 1 || j >= g.nz - 1) return A === g.wd ? -9 : 0;
    const k = j * g.nx + i, a = gx - i, b = gz - j; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + g.nx] * (1 - a) + A[k + g.nx + 1] * a) * b;
  }
  near(A, x, z) { const g = this.g, i = Math.round((x - g.x0) / CS), j = Math.round((z - g.z0) / CS); return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? NaN : A[j * g.nx + i]; }
  // in here, at this height? { cave, floor, ceil, u: metres in from the mouth }
  query(x, z, y = 1e9) {
    if (Math.abs(x - this.cx) > this.br || Math.abs(z - this.cz) > this.br) return null;
    const g = this.g, w = this.read(g.wd, x, z); if (w < -0.05) return null;
    const u = this.near(g.al, x, z);
    // (outside, as far as the hill's own mesh is left open for the mouth, square by square: past that the ground is the ground)
    if (u < -1.1) { const s = CHUNK / SEG; if (u < -3 || !caveHole((Math.floor(x / s) + 0.5) * s, (Math.floor(z / s) + 0.5) * s)) return null; }
    const floor = this.read(g.F, x, z), ceil = this.read(g.C, x, z);
    if (y > ceil + 0.4 || y < floor - 3) return null;
    return { cave: this, floor, ceil, u, wall: w, bad: this.near(g.bad, x, z) };
  }
  // kept off the walls (they are rough: a little further off than the plan has them)
  resolve(x, z, r) {
    const g = this.g, m = r + (this.kind === 'mine' ? 0.12 : 0.22);
    for (let k = 0; k < 8; k++) {
      const w = this.read(g.wd, x, z); if (w >= m) break;
      const e = 0.3; let dx = this.read(g.wd, x + e, z) - this.read(g.wd, x - e, z), dz = this.read(g.wd, x, z + e) - this.read(g.wd, x, z - e); const l = Math.hypot(dx, dz); if (l < 1e-5) break;
      x += dx / l * (m - w); z += dz / l * (m - w);
    }
    return { x, z };
  }
  // how much of the day gets this far in
  dayAt(u) { return u <= 0.5 ? 1 : Math.exp(-(u - 0.5) / 5.5); }
  // ---------------------------------------------------------------- the water
  // up with the creek at the mouth (a spring cave), with the water in the hills (a pool), hardly at all in a mine,
  // which spills out at its own door. A stream backs up in the hill higher than it stands at the mouth, where it is only
  // as high as its creek (rise0): a whole hillside's sinkholes come down one pipe
  update() {
    const F = W.flood || {}, c = this.creek, own = c ? floodAt(c.ri, c.ix, F) : F;
    this.rise = this.kind === 'mine' ? (F.slow || 0) * 0.22 : this.stream ? clamp(Math.max(c ? riseOf(c, F) : 0, (own.fast || 0) * 1.0 + (own.slow || 0) * 0.35) - (W.drought || 0) * 0.05, -0.1, 1.35) : clamp((F.slow || 0) * 1.5 + (F.fast || 0) * 0.35 - (W.drought || 0) * 0.45, -0.5, 1.7);
    this.rise0 = this.stream && c ? Math.min(this.rise, riseOf(c, F)) : this.rise;
    return this.rise;
  }
  riseAt(u) { return this.rise + (this.rise0 - this.rise) * this.dayAt(u); }
  water(x, z) {
    const g = this.g, l = this.near(g.lv, x, z); if (!Number.isFinite(l)) return null;
    const level = l + this.riseAt(this.near(g.al, x, z)), f = this.read(g.F, x, z); if (f >= level) return null;
    const up = Math.max(0, this.rise), run = this.stream ? 0.35 + up * 1.5 : 0, deep = level - f;
    return { level, fx: this.near(g.fx, x, z), fz: this.near(g.fz, x, z), speed: this.stream ? 0.6 + up * 1.8 : 0, vel: this.stream ? (deep > 0.9 && up < 0.3 ? 0.05 : run) : 0, lake: !this.stream, cave: true, mine: this.kind === 'mine', w: 1, ice: 0, flood: up > 0.25 };
  }
  // a place on the way in, u metres from the mouth: { x, z, f }
  at(u) { const p = this.main; for (let i = 1; i < p.length; i++) if (p[i].al >= u) { const a = p[i - 1], b = p[i], t = clamp((u - a.al) / (b.al - a.al || 1), 0, 1); return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), f: lerp(a.f, b.f, t) }; } const e = p[p.length - 1]; return { x: e.x, z: e.z, f: e.f }; }

  // ================================================================ the rock
  // the outside of it: the bluff a cave opens from, or the face a mine was driven into. > 0 in the rock.
  outside(u, v, y, x, z, k) {
    const nz = this.noise;
    if (this.kind === 'mine') {
      const e = Math.max(smoothstep(2.6, 4, Math.abs(v)), smoothstep(4, 6.5, u), smoothstep(-2, -3.5, u));
      return (groundAt(x, z) + lerp(0.16, -0.9, e) + nz(x * 0.9, z * 0.9 + y) * 0.08 * (1 - e) - y) * 0.6;
    }
    // beds, each standing out or worn back by its own amount, the one over the mouth furthest out; its sides turn back
    // into the hill and its top goes in under the turf
    const h = y - this.y, dipd = this.folds[k] - (this.fold0 ??= GEO.fold(this.x, this.z)), bed = (h + dipd + 0.35 * nz(v * 0.09, 3)) / 0.85, r = Math.floor(bed), fr = bed - r, av = Math.abs(v + nz(h * 0.4, 9) * 0.5);
    const out = nz(r * 3.7, 11) * 0.34, back = smoothstep(0.0, 0.16, Math.min(fr, 1 - fr)); // (weathered in along the parting)
    let face = -0.35 - out * back + (1 - back) * 0.32 + nz(v * 0.35, h * 0.5) * 0.4 + nz(v * 1.1, h * 1.3 + 4) * 0.13 + Math.max(0, h - 4) * 0.35 - Math.exp(-(((h - 3.3) / 0.7) ** 2)) * 0.55 * (1 - smoothstep(3, 6, av));
    face += (Math.max(0, av - 3.6) / 3.2) ** 2 * 4;
    const top = groundAt(x, z) + 0.75 + nz(v * 0.3, u * 0.3 + 20) * 0.5 - smoothstep(3.0, 7.0, u) * 1.9 - smoothstep(5, 9, av) * 1.2;
    const bluff = Math.min((u - face) * 0.8, (Math.max(top, this.y + (u > 0 ? 4.2 - av * 0.25 : 0)) - y) * 0.8, 9.6 - av);
    // the ground at its foot, where the hill's own mesh is left open for the mouth
    const e = Math.max(smoothstep(3.4, 5, Math.abs(v)), smoothstep(-2.2, -3.8, u)), foot = (Math.min(groundAt(x, z), this.y + 0.1) + 0.03 - e * 0.5 + nz(x * 0.7, z * 0.7) * 0.05 - y) * 0.8;
    return Math.max(bluff, foot);
  }
  // the air in the passage. > 0 in the open
  air(k, x, y, z) {
    const g = this.g, nz = this.noise, wd = g.wd[k], f = g.F[k], c = g.C[k];
    if (this.kind === 'mine') return smin(smin(wd + nz(x * 0.55 + y * 0.8, z * 0.55 - y * 0.5) * 0.12, c - y + nz(x * 0.5, z * 0.5) * 0.12 + Math.max(0, nz(x * 0.13 + 9, z * 0.13) - 0.55) * 1.6, 0.12), y - f + nz(x * 1.1, z * 1.1) * 0.05, 0.1);
    const s = y + this.folds[k], bed = s / 0.62 + nz(x * 0.05, z * 0.05) * 0.6, r = Math.floor(bed), fr = bed - r;
    const ledge = nz(r * 5.3, 2) * 0.2 * smoothstep(0, 0.2, Math.min(fr, 1 - fr)), rough = nz(x * 0.33 + y * 0.41, z * 0.33 - y * 0.29) * 0.2 + nz(x * 1.2 - y, z * 1.2 + y * 0.7) * 0.07;
    return smin(smin(wd + ledge + rough, (c - y) * 0.85 + nz(x * 0.4, z * 0.4) * 0.28, 1.1), y - f + nz(x * 0.9, z * 0.9) * 0.05, 0.25);
  }
  // Surface nets: a corner in every cell the surface goes through, set at the middle of where it crosses the cell's edges
  mesh() {
    { const g = this.g, P = new Float32Array(g.wd.length * 3); for (let k = 0; k < g.wd.length; k++) { P[k * 3] = g.x0 + (k % g.nx) * CS; P[k * 3 + 2] = g.z0 + ((k / g.nx) | 0) * CS; } const B = this.beds(P).array; this.folds = new Float32Array(g.wd.length); for (let k = 0; k < g.wd.length; k++) this.folds[k] = B[k * 3]; }
    const g = this.g, { nx, nz } = g, mine = this.kind === 'mine', yb = Math.min(g.y0, this.y - 1.4) - 0.9, yt = Math.max(g.y1, this.y + (mine ? 9 : 10)) + 0.8, ny = Math.ceil((yt - yb) / CS) + 1, NXZ = nx * nz;
    const D = new Float32Array(NXZ * ny).fill(NaN), day = new Float32Array(NXZ);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = g.x0 + i * CS, z = g.z0 + j * CS, u = (x - this.x) * this.ux + (z - this.z) * this.uz, v = (x - this.x) * this.vx + (z - this.z) * this.vz;
      const inP = g.wd[k] > -1.3, patch = mine ? u > -3.6 && u < 6.6 && Math.abs(v) < 4.2 : u > -4 && u < 8 && Math.abs(v) < 10;
      day[k] = g.al[k] > 0 && inP && u > 0.2 ? this.dayAt(g.al[k]) : 1;
      if (!inP && !patch || !patch && g.al[k] < 0.5) continue; // (the way goes on out into the open: no rock round it there to draw)
      // (as far up and down as the cells round it go: a roof that steps down must still be met by the wall under the step)
      let lo = 1e9, hi = -1e9; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const b = k + dj * nx + di; if (i + di < 0 || j + dj < 0 || i + di >= nx || j + dj >= nz || !(g.wd[b] > -1.3)) continue; lo = Math.min(lo, g.F[b] - 1); hi = Math.max(hi, g.C[b] + 1.3); }
      for (let q = 0; q < ny; q++) {
        const y = yb + q * CS, tube = y > lo && y < hi; if (!tube && !patch) continue;
        const a = inP ? this.air(k, x, y, z) : -1.2, o = patch ? -this.outside(u, v, y, x, z, k) : -1.2;
        D[q * NXZ + k] = clamp(Math.max(a, o), -1.2, 1.2);
      }
    }
    const id = new Int32Array(NXZ * ny).fill(-1), pos = [], att = [], idx = [], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], d = new Float32Array(8), O = [0, 1, nx, nx + 1, NXZ, NXZ + 1, NXZ + nx, NXZ + nx + 1];
    for (let q = 0; q < ny - 1; q++) for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const b = q * NXZ + j * nx + i; let m = 0, bad = false;
      for (let c = 0; c < 8; c++) { const s = D[b + O[c]]; if (s !== s) { bad = true; break; } d[c] = s; if (s > 0) m |= 1 << c; }
      if (bad || m === 0 || m === 255) continue;
      let X = 0, Y = 0, Z = 0, n = 0;
      for (const [a, c] of E) if ((d[a] > 0) !== (d[c] > 0)) { const t = d[a] / (d[a] - d[c]); X += (a & 1) + ((c & 1) - (a & 1)) * t; Z += ((a >> 1) & 1) + (((c >> 1) & 1) - ((a >> 1) & 1)) * t; Y += (a >> 2) + ((c >> 2) - (a >> 2)) * t; n++; }
      id[b] = pos.length / 3; X /= n; Y /= n; Z /= n;
      const k = j * nx + i, y = yb + (q + Y) * CS, f = g.F[k];
      pos.push(g.x0 + (i + X) * CS, y, g.z0 + (j + Z) * CS);
      att.push(y > g.C[k] + 0.7 ? 1 : day[k], mine ? 1 : 0, y - f, clamp(1 - (y - f) / 1.2, 0, 1) * (Number.isFinite(g.lv[k]) ? 1 : 0.3));
    }
    const quad = (a, b, c, e, flip) => { if (a < 0 || b < 0 || c < 0 || e < 0) return; if (flip) idx.push(a, c, b, b, c, e); else idx.push(a, b, c, b, e, c); };
    for (let q = 1; q < ny - 1; q++) for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const b = q * NXZ + j * nx + i, s = D[b]; if (s !== s) continue; const p = s > 0;
      let t = D[b + 1]; if (t === t && (t > 0) !== p) quad(id[b - nx - NXZ], id[b - NXZ], id[b - nx], id[b], !p);
      t = D[b + nx]; if (t === t && (t > 0) !== p) quad(id[b - 1 - NXZ], id[b - NXZ], id[b - 1], id[b], p);
      t = D[b + NXZ]; if (t === t && (t > 0) !== p) quad(id[b - 1 - nx], id[b - nx], id[b - 1], id[b], !p);
    }
    this.D = { D, yb, ny, NXZ };
    const G3 = new THREE.BufferGeometry();
    G3.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    G3.setAttribute('aIn', new THREE.Float32BufferAttribute(att, 4));
    G3.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
    G3.setAttribute('aBed', this.beds(pos));
    G3.setIndex(idx); G3.computeVertexNormals();
    return G3;
  }
  // where each of these corners is in the rock (rockface.js): the fold, how far under the thrust, the muds' colour. All broad:
  // taken every 4 m and drawn between. (Caves and seams are in the beds, well clear of the break, whatever is over them)
  beds(pos) {
    const L = (this.lat ||= new Map()), S = 4, at = (i, j) => { const k = i * 1e5 + j; let v = L.get(k); if (!v) { const x = i * S, z = j * S; L.set(k, (v = [GEO.fold(x, z), Math.max(14, GEO.contact(x, z, this.y)), GEO.mudAt(x, z)])); } return v; };
    const out = new Float32Array(pos.length);
    for (let q = 0; q < pos.length; q += 3) {
      const x = pos[q] / S, z = pos[q + 2] / S, i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, A = at(i, j), B = at(i + 1, j), C = at(i, j + 1), D = at(i + 1, j + 1);
      for (let k = 0; k < 3; k++) out[q + k] = (A[k] * (1 - a) + B[k] * a) * (1 - b) + (C[k] * (1 - a) + D[k] * a) * b;
    }
    return new THREE.BufferAttribute(out, 3);
  }
  // the roof as it was drawn, over a place (or the floor under it): where a thing hangs from, or stands
  surf(x, z, up) {
    const g = this.g, i = Math.round((x - g.x0) / CS), j = Math.round((z - g.z0) / CS), k = j * g.nx + i, { D, yb, ny, NXZ } = this.D;
    let q = Math.round((g.F[k] + Math.min(1, (g.C[k] - g.F[k]) / 2) - yb) / CS), a = D[q * NXZ + k]; if (!(a > 0)) return NaN;
    for (const s = up ? 1 : -1; q > 0 && q < ny; q += s) { const b = D[(q + s) * NXZ + k]; if (!(b > 0)) return b !== b ? NaN : yb + (q + s * a / (a - b)) * CS; a = b; }
    return NaN;
  }
  // the water's sheet: over every place it could ever stand, set at its ordinary level (the shader raises it); what is
  // above it, floor and wall, hides the rest
  sheet() {
    const g = this.g, { nx, nz } = g, pos = [], att = [], flow = [], idx = [], id = new Int32Array(nx * nz).fill(-1);
    const wet = (k) => g.wd[k] > -0.75 && Number.isFinite(g.lv[k]) && g.F[k] < g.lv[k] + 1.8 && g.al[k] > -0.6;
    const at = (k) => { if (id[k] < 0) { id[k] = pos.length / 3; const i = k % nx, j = (k / nx) | 0; pos.push(g.x0 + i * CS, g.lv[k], g.z0 + j * CS); att.push(this.dayAt(g.al[k]), g.F[k], g.wd[k]); flow.push(g.fx[k], g.fz[k]); } return id[k]; };
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = j * nx + i; if (wet(k) && wet(k + 1) && wet(k + nx) && wet(k + nx + 1)) idx.push(at(k), at(k + nx), at(k + 1), at(k + 1), at(k + nx), at(k + nx + 1)); }
    if (!idx.length) return null;
    const G3 = new THREE.BufferGeometry();
    G3.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G3.setAttribute('aIn', new THREE.Float32BufferAttribute(att, 3)); G3.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
    const n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;
    G3.setAttribute('normal', new THREE.BufferAttribute(n, 3)); G3.setIndex(idx);
    return G3;
  }
}
// things in there (drip-stone, timber, iron), gathered into one mesh with the rock: kind 2 drip-stone, 3 wood, 4 iron, 5 loose rock, 6 anything plain
export function dress(U, geo, m, col, kind, vary = 0.1) {
  let g = geo.index ? geo.toNonIndexed() : geo; for (const a of Object.keys(g.attributes)) if (a !== 'position') g.deleteAttribute(a);
  g.applyMatrix4(m); const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3), a = new Float32Array(n * 4);
  const u = U.near(U.g.al, m.elements[12], m.elements[14]), day = U.dayAt(Number.isFinite(u) ? u : 0);
  for (let i = 0; i < n; i++) { const v = 1 + (((i / 3 | 0) * 0.618 + U.rnd() * 0.01) % 1 - 0.5) * 2 * vary; c[i * 3] = col[0] * v; c[i * 3 + 1] = col[1] * v; c[i * 3 + 2] = col[2] * v; a[i * 4] = day; a[i * 4 + 1] = kind; a[i * 4 + 2] = p.getY(i) - m.elements[13]; a[i * 4 + 3] = 0; }
  g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aIn', new THREE.BufferAttribute(a, 4)); g.setAttribute('aBed', U.beds(p.array));
  return g;
}
// (then packed: util/packed.js. Its corners stay whole, and the lie of the beds)
export function gather(rock, parts) {
  const G = slim(mergeGeometries([rock, ...parts.map((g) => { const n = g.attributes.position.count, i = new Uint32Array(n); for (let k = 0; k < n; k++) i[k] = k; g.setIndex(new THREE.BufferAttribute(i, 1)); return g; })], false));
  G.setAttribute('aIn', half(G.attributes.aIn.array, 4));
  return G;
}
// What can be seen from outside (all of a cave; a mine's heading, straight in from the portal) put first in the index: from out there only that much need be drawn. Returns how much.
export function mouthFirst(U, g) {
  const I = g.index.array, P = g.attributes.position.array, out = new Uint32Array(I.length); let a = 0, b = I.length;
  for (let i = 0; i < I.length; i += 3) { const v = I[i] * 3, x = P[v] - U.x, z = P[v + 2] - U.z, near = U.kind !== 'mine' || Math.hypot(x, z) < 20 || Math.abs(x * U.vx + z * U.vz) < 6; if (near) { out[a] = I[i]; out[a + 1] = I[i + 1]; out[a + 2] = I[i + 2]; a += 3; } else { b -= 3; out[b] = I[i]; out[b + 1] = I[i + 1]; out[b + 2] = I[i + 2]; } }
  g.setIndex(new THREE.BufferAttribute(out, 1)); return a;
}
