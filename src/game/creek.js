// The trout. Every stream is cut into reaches of a hundred metres or so (and at every fall), and each holds so many
// brook trout: what its width, its pools and its water will feed. They need cold water. A shaded headwater runs
// near the temperature of the ground all summer; the lower creek, or one a fire has opened to the sun, comes up
// with the air, and in a hot spell the fish in it die or go up to the cold. A dry spell shrinks the creek round
// them, a flood scours out the fry, ash off a burn kills a creek in an afternoon, and nothing lives in mine water.
// What is emptied fills again from the water it joins, a reach at a time; but no fish goes up a fall, so a
// headwater killed out above one has only what comes down to it. The pole, the traps, the rise at evening, the
// shapes in the pools and the heron all go by how many are really there.
import { W, cellIndex, riverRaw, waterAt } from '../world/worldgen.js';
import { clamp, smoothstep } from '../util/noise.js';
import { DAY_SECONDS } from '../render/environment.js';

const LEN = 100, STEP = 6;
export class Creek {
  constructor(game) { this.game = game; this.reaches = []; this.by = []; this.t = 0; this.kills = []; this.shadeV = ''; }

  init() {
    const R = this.reaches = [], by = this.by = [];
    W.rivers.forEach((r, ri) => {
      const own = by[ri] = new Int32Array(r.length); let a = 0;
      const cut = (b, fall) => {
        let w = 0, d = 0, pool = 0, bend = 0, amd = 0, n = 0, len = 0;
        for (let i = a; i <= b; i++) { const p = r[i]; own[i] = R.length; w += p.w; d += p.depth; if (p.pool) pool++; if (Math.abs(p.curv || 0) > 0.012) bend++; amd = Math.max(amd, p.amd || 0); n++; if (i < b) len += Math.hypot(r[i + 1].x - p.x, r[i + 1].z - p.z); }
        const m = r[(a + b) >> 1]; w /= n; d /= n; len = Math.max(len, 10);
        // (a seep a hand across holds none; the deep of a bend and still water over a dam hold most)
        const area = len * 2 * w, q = 0.045 * smoothstep(0.35, 1.1, w) * smoothstep(0.1, 0.3, d) * (0.7 + 0.8 * bend / n + 1.2 * pool / n) * (1 - smoothstep(0.03, 0.2, amd)) * (w > 8 ? 0.35 : 1);
        R.push({ id: R.length, ri, a, b, m, x: m.x, z: m.z, y: m.lvl, w, len, kd: m.kd || 0, amd, base: area * q, n: 0, T: 12, shade: 0.6, dn: -1, up: [], fall: !!fall, dead: 0 }); a = b + 1;
      };
      let along = 0;
      for (let i = 1; i < r.length; i++) { along += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); const drop = r[i].fall && r[i + 1] && r[i].lvl - r[i + 1].lvl > 1; if (drop || along > LEN || i === r.length - 1) { cut(i, drop); along = 0; } }
      if (a < r.length) cut(r.length - 1);
    });
    const mouth = new Map((W.mouths || []).map((m) => [m.ri, m.to]));
    for (const q of R) {
      const nx = R[q.id + 1];
      if (nx && nx.ri === q.ri) q.dn = nx.id; else { const to = mouth.get(q.ri); if (to) q.dn = by[to[0]][to[1]]; }
      if (q.dn >= 0) R[q.dn].up.push(q.id);
    }
    this.shade();
    const S = this.game.env.S?.mean ?? 12;
    for (const q of R) { q.T = this.warm(q, S); q.n = this.cap(q) * 0.9; }
    this.df = new Float32Array(R.length);
  }
  // how much of the stream is in the shade: woods over it, still standing
  shade() {
    const C = this.game.env.sunField.data, F = this.game.fire.state;
    for (const q of this.reaches) { const r = W.rivers[q.ri]; let s = 0, n = 0; for (let i = q.a; i <= q.b; i += 3) { const k = cellIndex(r[i].x, r[i].z), st = F[k]; s += C[k * 4 + 1] / 255 * (st === 2 ? 0.1 : st === 3 ? 0.35 : 1) + 0.15; n++; } q.shade = clamp(s / n, 0, 1); }
  }
  // where the water is heading: the ground's own 11° at the springs, the day's air further down, more in the open
  // and more when there is little of it
  warm(q, air) { const k = clamp(0.16 + 0.3 * smoothstep(0.5, 4, q.w) + (1 - q.shade) * 0.42 + (W.drought || 0) * 0.15, 0, 0.95), a = air - (q.y - W.lo) * 0.012; return Math.max(0.5, 11 + (a - 11) * k * (a < 11 ? 1.1 : 1) + (a > 18 ? (1 - q.shade) * 2.5 : 0)); }
  cap(q) { return q.base * (1 - (W.drought || 0) * clamp(q.kd * 2.2, 0, 0.75)) * (1 - 0.85 * smoothstep(19.5, 23, q.T)); }

  update(dt) {
    if (!this.reaches.length || (this.t += dt) < STEP) return;
    const days = this.t / DAY_SECONDS; this.t = 0; this.step(days);
  }
  step(days) {
    const g = this.game, env = g.env, R = this.reaches, df = this.df, se = env.season, F = W.flood, slow = F.slow || 0;
    const key = g.fire.ver + ',' + env.day; if (key !== this.shadeV && !g.fire.active) { this.shadeV = key; this.shade(); }
    const air = (env.S?.mean ?? 12) + (env.front || 0) + (env.dayFactor - 0.5) * 3, breed = { spring: 0.55, summer: 0.16, autumn: 0.1, winter: 0 }[se], hot = 1 - Math.exp(-days / 0.35), flat = Math.min(1, days);
    df.fill(0);
    for (const q of R) {
      q.T += (this.warm(q, air) - q.T) * hot;
      if (q.base < 0.2) continue;
      const K = this.cap(q), p = q.m, A = g.runoff.at(q.ri, (q.a + q.b) >> 1);
      let n = q.n; const n0 = n;
      if (n > 0.02 && K > 0) n += breed * n * (1 - n / Math.max(K, 0.1)) * flat * (n < K ? 1 : 0);
      if (n > K) n -= (n - K) * (1 - Math.exp(-0.9 * days));                                        // no room, no food, no cold
      const heat = Math.max(0, q.T - 22) * 0.9, scour = Math.max(0, A.fast - 0.75) * 4 * (q.w < 5 ? 1 : 0.3) * (se === 'spring' ? 1.6 : 1), ash = (p.ash || 0) > 0.05 ? A.ash * 22 : 0;
      n *= Math.exp(-(heat + scour + ash + 0.02) * days);
      const lost = n0 - n; if (lost > 0) { q.lost = (q.lost || 0) * Math.exp(-days * 4) + lost; q.by = ash > scour && ash > heat ? 'ash' : heat > scour ? 'heat' : 'flood'; if (q.lost > 1 && q.lost > (q.n + q.lost) * 0.3 && (ash > 1 || heat > 0.8)) this.kill(q); }
      q.n = Math.max(0, n); q.dead *= Math.exp(-days * 1.5);
    }
    // the fish move: from crowded water to empty, down over a fall but never up it, and out of the warm into the cold
    for (const q of R) {
      if (q.dn < 0) continue; const d = R[q.dn]; if (q.base < 0.2 && d.base < 0.2) continue;
      const Kq = Math.max(this.cap(q), 0.3), Kd = Math.max(this.cap(d), 0.3), a = q.n / Kq, b = d.n / Kd, wq = Math.max(0, q.T - 19), wd = Math.max(0, d.T - 19);
      const m = Math.min(0.3, days * 1.4), sz = Math.min(Kq, Kd);
      if (a > b && q.n > 0) df_(df, q, d, Math.min(q.n * 0.4, (a - b) * sz * m * (wd > wq ? 0.2 : 1)));
      else if (b > a && !q.fall && q.base >= 0.2) df_(df, d, q, Math.min(d.n * 0.3, (b - a) * sz * m * (1 + Math.min(2, wd - wq > 0 ? wd - wq : 0))));
    }
    for (const q of R) if (df[q.id]) q.n = clamp(q.n + df[q.id], 0, Math.max(q.base * 1.5, 1));
  }
  // a fish kill: belly up along the margins, for whoever comes by in the next day or so
  kill(q) {
    if (q.dead > 0.5) return;
    q.dead = Math.min(8, q.lost); this.kills.push({ id: q.id, by: q.by, t: this.game.absTime() }); if (this.kills.length > 60) this.kills.shift();
  }

  reachAt(x, z) { const r = riverRaw(x, z); return r.d < 12 && r.ri >= 0 ? this.reaches[this.by[r.ri]?.[r.i]] : null; }
  // how full of trout the water here is, against what good water of its size holds: 0 none .. 1
  // (a lake or a pond off the streams has its own, and they don't fail)
  thick(x, z) { const q = this.reachAt(x, z); if (!q) return 0.8; return q.base < 0.2 ? (q.amd > 0.1 ? 0 : 0.25 * (q.shade > 0.4 ? 1 : 0.5)) : clamp(q.n / (q.base * 0.9), 0, 1.1); }
  take(x, z, n = 1) { const q = this.reachAt(x, z); if (q) q.n = Math.max(0, q.n - n); }
  // you, at the water: what there is to see of it
  look() {
    const g = this.game, P = g.player.pos, q = this.reachAt(P.x, P.z); if (!q || g.inCave) return;
    if (q.dead > 0.5 && !q.seen) {
      const w = waterAt(P.x, P.z); if (!w && riverRaw(P.x, P.z).d > 7) return;
      q.seen = true;
      g.toast(q.by === 'ash' ? 'Trout along the margin, belly up, their gills clogged grey. The ash came down on them.' : q.by === 'heat' ? 'Trout belly up in the warm shallows. The creek has got too hot for them.' : 'Dead trout left in the wrack where the flood dropped.');
      g.learn('fishkill'); g.tell?.(q.by === 'ash' ? 'ash off the burn killed the trout in the creek.' : 'the trout died in the warm creek.', 'fishkill');
    } else if (q.dead <= 0.5) q.seen = false;
  }
  census() { let n = 0, k = 0, e = 0; for (const q of this.reaches) { n += q.n; k += q.base; if (q.base > 1 && q.n < q.base * 0.1) e++; } return { trout: Math.round(n), room: Math.round(k), empty: e, reaches: this.reaches.length, kills: this.kills.length }; }
  toJSON() { return { n: this.reaches.map((q) => +q.n.toFixed(1)), T: this.reaches.map((q) => Math.round(q.T * 2)), kills: this.kills, dead: this.reaches.filter((q) => q.dead > 0.5).map((q) => [q.id, +q.dead.toFixed(1), q.by]) }; }
  fromJSON(d) {
    if (!d || d.n?.length !== this.reaches.length) return;
    this.reaches.forEach((q, i) => { q.n = d.n[i]; q.T = d.T[i] / 2; q.dead = 0; }); this.kills = d.kills || [];
    for (const [i, n, by] of d.dead || []) { this.reaches[i].dead = n; this.reaches[i].by = by; }
  }
}
function df_(df, from, to, f) { df[from.id] -= f; df[to.id] += f; }
