// Water loose on the country: what a dam lets go, what a jam turns out of its bed, spreading over the ground it finds. The
// streams' own water is drawn and waded by reach (worldgen waterAt); this is what comes over and above that, and it goes where the
// ground lets it: down the channel, over a bank, across a meadow, round behind a house, into a hollow and out again.
//
// The shallow-water equations, whole: depth and momentum by finite volumes, the flow between each two cells by Harten, Lax and
// van Leer's solver over a bed taken in steps (Audusse and others 2004), so a pool lies still over any ground, a bore
// keeps its front, a torrent faster than its own waves is no trouble, and no cell goes below dry. On the very lattice the ground is drawn on
// (a chunk's 48 × 48, 1.67 m), a chunk's square at a time and only where there is water. Its bed is the ground, or a stream's or
// lake's own surface where that stands higher: so with nothing let loose it is nothing, and what leaves its squares goes
// back to the streams (out()) to the last litre.
//
// It carries what it can: fast water takes up the bed, slack water lets it fall (z: how far the ground has gone up or down since).
// A river in flood holds it up as well (heads: places in a channel, each with the level the river stands at there): what the channel can't
// hold goes out over the country till the land about stands level with it, and comes back in as it falls (game/freshet.js).
//   Pure: no scene, no world queries (tools/shallowtest.mjs runs it in node). load(cx, cz) gives a square's ground and bed.
const N = 48, M = N + 2, C = 80 / 48, G = 9.8, DRY = 0.004, VMAX = 9;
export const SN = N, SM = M, SC = C;
const DIG = 1.4;             // (as deep as it can dig: past that is the rock)
const XH = new Float64Array(M * M), XA = XH.slice(), XB = XH.slice(), XT = XH.slice(), ZH = XH.slice(), ZA = XH.slice(), ZB = XH.slice(), ZT = XH.slice();
const PORO = 1.6;            // (a metre of stone in the water lies down as so much of a bar)
export class Shallow {
  constructor({ load, out = () => {}, max = 48, sediment = true }) { this.load = load; this.out = out; this.max = max; this.sed = sediment; this.tiles = new Map(); this.list = []; this.t = 0; this.acc = 0; this.lost = 0; this.vmax = 0; this.sources = []; this.heads = []; this.wash = 1; this.free = 0; this.made = 0; }
  key(cx, cz) { return (cx + 512) * 1024 + (cz + 512); }
  // a square, if there is ground for it (made the first time water comes to it; make 1: one to an update, and false till its turn comes: each
  // is some milliseconds' work, and a river coming up wants a dozen at once)
  tile(cx, cz, make = false) {
    const k = this.key(cx, cz); let T = this.tiles.get(k); if (T || !make) return T;
    if (make === 1 && this.heads.length && this.free <= 0) { if (this.made > 0) return false; this.made++; }
    if (this.list.length >= this.max) return null;
    const L = this.load(cx, cz); if (!L) return null;
    const f = () => new Float32Array(M * M);
    T = { cx, cz, k, L, g: L.g, b: f(), w: L.w, h: f(), hu: f(), hv: f(), s: f(), c: f(), z: f(), hard: L.hard, top: f(), flux: [0, 0], wet: 0, act: 0, dry: 0, ver: 0, vol: 0, nb: null };
    this.bed(T); this.tiles.set(k, T); this.list.push(T); this.link(); return T;
  }
  // (g: the ground, w: a stream's or lake's surface over it or -1e4, both M × M with the row beyond each edge)
  bed(T) { for (let i = 0; i < M * M; i++) T.b[i] = Math.max(T.g[i] + T.z[i], T.w[i]); }
  link() { for (const T of this.list) T.nb = [this.tile(T.cx - 1, T.cz), this.tile(T.cx + 1, T.cz), this.tile(T.cx, T.cz - 1), this.tile(T.cx, T.cz + 1)]; }
  // water let in over a disc (m³ over secs): a cut dam, the creek above a jam
  source(x, z, r, m3, secs = 0) { if (secs > 0) this.sources.push({ x, z, r, rate: m3 / secs, t: secs }); else this.drop(x, z, r, m3); }
  drop(x, z, r, m3) {
    const i0 = Math.ceil((x - r) / C), i1 = Math.floor((x + r) / C), j0 = Math.ceil((z - r) / C), j1 = Math.floor((z + r) / C), at = [];
    // (the low ground of it: water let go does not begin on top of a bank)
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if ((i * C - x) ** 2 + (j * C - z) ** 2 <= r * r) { const T = this.tile(Math.floor(i / N), Math.floor(j / N), true); if (T) at.push([T, (j - T.cz * N + 1) * M + i - T.cx * N + 1]); }
    if (!at.length) { this.out(x, z, m3); return false; }
    let lo = 1e9; for (const [T, k] of at) lo = Math.min(lo, T.b[k] + T.h[k]); const low = at.filter(([T, k]) => T.b[k] + T.h[k] < lo + 0.6), d = m3 / (low.length * C * C); for (const [T, k] of low) { T.h[k] += d; T.wet = 1; T.dry = 0; }
    return true;
  }
  // the river at its channel: water let in as fast as rate (m/s) till it stands at the head, and taken off again, slower, when it stands over it
  hold(dt) {
    for (const H of this.heads) {
      let T = H.T; if (!T || T.dead) { const i = Math.round(H.x / C), j = Math.round(H.z / C), cx = Math.floor(i / N), cz = Math.floor(j / N); T = this.tile(cx, cz); if (!T) { if (!(H.over > 0.03)) continue; T = this.tile(cx, cz, 1); if (!T) continue; } H.T = T; H.k = (j - cz * N + 1) * M + i - cx * N + 1; }
      const k = H.k, up = H.level - T.b[k] - T.h[k];
      if (up > 0) { const d = Math.min(up, H.rate * dt); T.h[k] += d; T.hu[k] += d * H.u; T.hv[k] += d * H.v; if (T.h[k] > DRY) { T.wet = 1; T.dry = 0; } }
      else if (T.h[k] > 0 && this.free <= 0) { // (not a dam's wave on its way through: free, how long that is still about)
        const d = Math.min(T.h[k], -up * 0.25 * dt), q = 1 - d / T.h[k]; T.h[k] -= d; T.hu[k] *= q; T.hv[k] *= q; }
    }
  }
  // a square given up, whatever is on it (left far behind)
  forget(T) { if (T.vol > 0) this.out(...this.mid(T), T.vol + T.flux[0] * C * C); T.flux[0] = 0; T.vol = 0; T.h.fill(0); T.hu.fill(0); T.hv.fill(0); T.wet = 0; T.dry = 99; }
  update(dt) {
    this.t += dt; if (!this.list.length && !this.sources.length && !this.heads.length) return false;
    this.made = 0; this.free = Math.max(0, this.free - dt); this.acc = Math.min(this.acc + dt, 0.6); // (a long frame loses time here, not water)
    // (the step by the deepest and fastest water there is)
    // (and no shorter: what is left over waits for the next frame, so a flood that stands for an hour is not worked sixty times a second)
    let did = false; for (;;) { const s = Math.min(0.07, 0.42 * C / Math.max(3, this.vmax * 1.1)); if (this.acc < s - 1e-6) break; this.step(s); this.acc -= s; did = true; }
    return did;
  }
  step(dt) {
    for (const S of this.sources) { const s = Math.min(dt, S.t); this.drop(S.x, S.z, S.r, S.rate * s); S.t -= s; } if (this.sources.length) this.sources = this.sources.filter((S) => S.t > 1e-4);
    if (this.heads.length) this.hold(dt);
    const L = this.list, sed = this.sed, wash = this.wash, f = dt / C; let vm = 0;
    // the row beyond each edge: the neighbour's, or a wall till there is one
    for (const T of L) this.ghosts(T);
    for (const T of L) {
      if (!T.act) { T.vol = 0; T.dry += dt; continue; }
      const { h, hu, hv, s, b, z, g, w, hard, c, top } = T, e = T.flux; let vol = 0, any = false;
      // what crosses each face: water (FH), its push on the cell before and the cell after (FA, FB), the momentum along the face (FT)
      this.faces(T, 1, hu, hv, XH, XA, XB, XT); this.faces(T, M, hv, hu, ZH, ZA, ZB, ZT);
      for (let j = 1; j <= N; j++) for (let i = 1, k = j * M + 1; i <= N; i++, k++) {
        const qw = XH[k - 1], qe = XH[k], qn = ZH[k - M], qs = ZH[k]; if (!qw && !qe && !qn && !qs && h[k] <= 0) continue;
        let nh = h[k] + (qw - qe + qn - qs) * f; if (nh < 0) { this.lost -= nh * C * C; nh = 0; }
        let u = 0, v = 0, sp = 0;
        if (nh > DRY) {
          u = (hu[k] + (XB[k - 1] - XA[k] + ZT[k - M] - ZT[k]) * f) / nh; v = (hv[k] + (ZB[k - M] - ZA[k] + XT[k - 1] - XT[k]) * f) / nh;
          const n = w[k] > -1e3 ? 0.035 : 0.055, q = Math.sqrt(u * u + v * v), r = 1 / (1 + dt * G * n * n * q / (nh * Math.cbrt(nh))); u *= r; v *= r; sp = q * r;
          if (sp > VMAX) { const t = VMAX / sp; u *= t; v *= t; sp = VMAX; }
          const wave = sp + Math.sqrt(G * nh); if (wave > vm) vm = wave;
        }
        if (sed) {
          // (upwind: what comes in brings its neighbour's load)
          let m = s[k] + (qw * (qw > 0 ? c[k - 1] : c[k]) - qe * (qe > 0 ? c[k] : c[k + 1]) + qn * (qn > 0 ? c[k - M] : c[k]) - qs * (qs > 0 ? c[k] : c[k + M])) * f; if (m < 0) m = 0;
          // what so fast a water can hold (m of stone to each square metre), and how soon it takes it up or lets it fall
          const can = sp > 1.2 ? nh * 0.005 * (sp - 1.2) * (sp - 1.2) * (sp > 4 ? 4 / sp : 1) : 0;
          if (nh <= DRY) { z[k] += m * PORO; m = 0; }
          else if (m > can) { const d = (m - can) * Math.min(1, dt * 0.35); m -= d; z[k] += d * PORO; }
          else if (nh > 0.05) { const d = Math.max(0, Math.min((can - m) * Math.min(1, dt * 0.35) * (1 - hard[k]) * wash, (z[k] + DIG) / PORO * 0.1)); m += d; z[k] -= d * PORO; }
          s[k] = m; const nb = g[k] + z[k]; b[k] = nb > w[k] ? nb : w[k];
        }
        if (nh > top[k] && nh > 0.05) top[k] = nh;
        // it soaks in (a stranded pool in a few hours of the game's day), and the last of it on a stream is the stream's
        if (nh > 0) { const on = w[k] > -1e3, sink = Math.min(nh, dt * (on && nh < 0.05 ? 0.01 : sp < 0.15 ? 0.003 : 0.0003)); nh -= sink; e[on ? 0 : 1] += sink; }
        h[k] = nh; hu[k] = u * nh; hv[k] = v * nh; if (nh > DRY) { any = true; vol += nh; }
      }
      T.vol = vol * C * C; T.ver++; T.wet = any ? 1 : 0; T.dry = any ? 0 : T.dry + dt;
      if (e[0] * C * C > 20) { this.out(...this.mid(T), e[0] * C * C); e[0] = 0; }
    }
    this.vmax = vm;
    for (const T of [...L]) if (T.wet) this.reach(T);
    this.sweep();
  }
  // the faces of a square between each cell and the next (st: 1 east, M south); mn, mt: the momentum across them and along them
  faces(T, st, mn, mt, H, A, B, Tn) {
    const { h, b } = T;
    for (let j = st === 1 ? 1 : 0; j <= N; j++) for (let i = st === 1 ? 0 : 1, k = j * M + i; i <= N; i++, k++) {
      const q = k + st, h0 = h[k], h1 = h[q]; if (h0 < DRY && h1 < DRY) { H[k] = A[k] = B[k] = Tn[k] = 0; continue; }
      const b0 = b[k], b1 = b[q], bs = b0 > b1 ? b0 : b1; let l = h0 + b0 - bs, r = h1 + b1 - bs; if (l < 0) l = 0; if (r < 0) r = 0;
      const ul = h0 > DRY ? mn[k] / h0 : 0, ur = h1 > DRY ? mn[q] / h1 : 0, cl = Math.sqrt(G * l), cr = Math.sqrt(G * r);
      let sl = l > 0 ? Math.min(ul - cl, r > 0 ? ur - cr : ul - cl) : ur - 2 * cr, sr = r > 0 ? Math.max(ur + cr, l > 0 ? ul + cl : ur + cr) : ul + 2 * cl; if (l <= 0 && r <= 0) sl = sr = 0;
      const fl = l * ul, fr = r * ur, pl = fl * ul + 0.5 * G * l * l, pr = fr * ur + 0.5 * G * r * r; let m, p;
      if (sl >= 0) { m = fl; p = pl; } else if (sr <= 0) { m = fr; p = pr; } else { const d = 1 / (sr - sl); m = (sr * fl - sl * fr + sl * sr * (r - l)) * d; p = (sr * pl - sl * pr + sl * sr * (fr - fl)) * d; }
      H[k] = m; A[k] = p - 0.5 * G * l * l; B[k] = p - 0.5 * G * r * r; Tn[k] = m > 0 ? (h0 > DRY ? m * mt[k] / h0 : 0) : (h1 > DRY ? m * mt[q] / h1 : 0);
    }
  }
  mid(T) { return [(T.cx + 0.5) * 80, (T.cz + 0.5) * 80]; }
  ghosts(T) {
    const { h, b, s, hu, hv, c } = T, nb = T.nb; let act = T.wet;
    if (this.sed) { if (T.wet) for (let k = 0; k < M * M; k++) c[k] = h[k] > DRY ? s[k] / Math.max(h[k], 0.03) : 0; else c.fill(0); }
    for (let d = 0; d < 4; d++) {
      const O = nb[d]; for (let i = 1; i <= N; i++) {
        const me = d === 0 ? i * M : d === 1 ? i * M + N + 1 : d === 2 ? i : (N + 1) * M + i, his = d === 0 ? i * M + N : d === 1 ? i * M + 1 : d === 2 ? N * M + i : M + i;
        if (O) { const q = h[me] = O.h[his]; b[me] = O.b[his]; hu[me] = O.hu[his]; hv[me] = O.hv[his]; T.z[me] = O.z[his]; if (q > DRY) { act = 1; if (this.sed) c[me] = O.s[his] / Math.max(q, 0.03); } else if (this.sed) c[me] = 0; } else { h[me] = hu[me] = hv[me] = 0; b[me] = 1e4; }
      }
    }
    T.act = act;
  }
  // water at an edge with no square beyond it: one is made; where there is none to be had, it goes back to the streams
  reach(T) {
    for (let d = 0; d < 4; d++) {
      if (T.nb[d]) continue; let v = 0; for (let i = 1; i <= N; i++) { const k = d === 0 ? i * M + 1 : d === 1 ? i * M + N : d === 2 ? M + i : N * M + i; if (T.h[k] > 0.02) v += T.h[k]; }
      if (!v) continue; const cx = T.cx + (d === 0 ? -1 : d === 1 ? 1 : 0), cz = T.cz + (d === 2 ? -1 : d === 3 ? 1 : 0), O = this.tile(cx, cz, 1); if (O || O === false) continue; // (false: its turn will come; a wall till then)
      let m = 0; for (let i = 1; i <= N; i++) for (let u = 0; u < 3; u++) { const k = d === 0 ? i * M + 1 + u : d === 1 ? i * M + N - u : d === 2 ? (1 + u) * M + i : (N - u) * M + i; const q = T.h[k] * 0.5; m += q; T.h[k] -= q; T.hu[k] *= 0.5; T.hv[k] *= 0.5; T.z[k] += T.s[k] * 0.5 * PORO; T.s[k] *= 0.5; }
      const [x, z] = this.mid(T); this.out(x + (d === 0 ? -40 : d === 1 ? 40 : 0), z + (d === 2 ? -40 : d === 3 ? 40 : 0), m * C * C);
    }
  }
  // a square gone dry a while is done with (settled(T): what it did to the ground)
  sweep() {
    let gone = false; for (const T of this.list) if (!T.wet && T.dry > 6) { gone = true; this.tiles.delete(T.k); T.dead = true; const e = T.flux; if (e && e[0] > 0) this.out(...this.mid(T), e[0] * C * C); for (let k = 0; k < M * M; k++) if (T.s[k]) { T.z[k] += T.s[k] * PORO; T.s[k] = 0; } this.settled?.(T); }
    if (gone) { this.list = this.list.filter((T) => !T.dead); this.link(); }
  }
  volume() { let v = 0; for (const T of this.list) v += T.vol; return v; }
  // the loose water at a point: { level, h, vx, vz } between the lattice's corners, or null
  at(x, z) {
    if (!this.list.length) return null; const gx = x / C, gz = z / C, i = Math.floor(gx), j = Math.floor(gz), cx = Math.floor(i / N), cz = Math.floor(j / N), T = this.tile(cx, cz); if (!T || !T.wet) return null;
    const k = (j - cz * N + 1) * M + i - cx * N + 1, fx = gx - i, fz = gz - j; let e = 0, W = 0, h = 0, vx = 0, vz = 0;
    for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) { const q = k + v * M + u, w = (u ? fx : 1 - fx) * (v ? fz : 1 - fz), hq = T.h[q]; if (hq < 0.02 || w < 1e-4) continue; W += w; e += w * (T.b[q] + hq); h += w * hq; vx += w * T.hu[q] / Math.max(hq, 0.08); vz += w * T.hv[q] / Math.max(hq, 0.08); }
    return W < 0.05 ? null : { level: e / W, h: h / W, vx: vx / W, vz: vz / W };
  }
}
