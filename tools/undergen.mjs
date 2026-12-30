// The caves and mines of a run of worlds, laid out and checked with no browser: how long, how many ways, how wet; that
// there is rock over every passage, that every way that is not beyond a fall can be walked to from the mouth, that the find is
// one of them, and that the drawn rock keeps out of the space you walk in.
//   node tools/undergen.mjs 9009 4242 777 ...
import { generateWorld } from '../src/world/terrainGen.js';
import * as WG from '../src/world/worldgen.js';
import { BEDS } from '../src/world/geology.js';
import { Under, CS } from '../src/world/underground.js';
let bad = 0;
for (const seed of process.argv.slice(2).map(Number)) {
  const t0 = Date.now(); WG.initWorld(generateWorld(seed)); const t1 = Date.now(), W = WG.W;
  const list = [...W.caves.map((c) => ['cave', c, Math.floor(c.x * 3 + c.z * 5) ^ (W.seed * 31)]), ...W.mines.map((m) => ['mine', { x: m.x, z: m.z, floor: m.y - 0.12, ux: -m.ux, uz: -m.uz }, Math.floor(m.x * 7 + m.z * 13) ^ (W.seed * 17)])];
  console.log(`seed ${seed}: world ${t1 - t0} ms, ${W.caves.length} caves, ${W.mines.length} mines`);
  for (const [kind, at, s] of list) {
    const t2 = Date.now(), U = new Under(kind, at, s), t3 = Date.now(), G = U.mesh(), t4 = Date.now(), g = U.g, N = g.wd.length, iss = []; let rocks = '';
    // walked: a flood fill over the cells you can stand in
    const free = (k) => g.wd[k] > 0.36 && g.C[k] - g.F[k] > 1.25 && !(g.lv[k] > g.C[k] - 0.45), seen = new Uint8Array(N), q = []; let area = 0, wet = 0, swim = 0, thin = 1e9;
    const cell = (x, z) => Math.round((z - g.z0) / CS) * g.nx + Math.round((x - g.x0) / CS);
    { const p = U.at(2), k = cell(p.x, p.z); if (free(k)) { q.push(k); seen[k] = 1; } }
    for (let h = 0; h < q.length; h++) { const k = q[h]; for (const d of [1, -1, g.nx, -g.nx]) { const b = k + d; if (!seen[b] && free(b) && Math.abs(g.F[b] - g.F[k]) < 0.45) { seen[b] = 1; q.push(b); } } }
    for (let k = 0; k < N; k++) if (g.wd[k] > 0.3 && g.al[k] > 1) { area += CS * CS; const d = g.lv[k] - g.F[k]; if (d > 0.05) wet += CS * CS; if (d > 1.3) swim += CS * CS; if (g.al[k] > 4) { const x = g.x0 + (k % g.nx) * CS, z = g.z0 + ((k / g.nx) | 0) * CS, t = WG.groundAt(x, z) - g.C[k]; if (t < thin) thin = t; } }
    const lost = U.ends.filter((e) => !seen[cell(e.x, e.z)]).length, e = U.at(U.len - 1);
    if (!q.length) iss.push('the mouth is shut'); if (!seen[cell(e.x, e.z)] && (kind === 'mine' || U.stream)) iss.push('the end of the main way cannot be walked to');
    if (U.ends.some((e) => !e.shut && !seen[cell(e.x, e.z)])) iss.push('an end taken for open that is not');
    if (U.len < 30) iss.push('comes to nothing');
    if (thin < 0.6) iss.push(`roof ${thin.toFixed(2)} m thick`);
    if (kind === 'cave' && U.stream && lost) iss.push(`${lost} side ways shut`);
    // the drawn rock against the plan: no corner of it well inside the space you can stand in
    const P = G.attributes.position.array; let intr = 0; for (let i = 0; i < P.length; i += 3) { const w = U.read(g.wd, P[i], P[i + 2]); if (w < 0.6) continue; const f = U.read(g.F, P[i], P[i + 2]), c = U.read(g.C, P[i], P[i + 2]); if (U.near(g.al, P[i], P[i + 2]) > 1 && P[i + 1] > f + 0.3 && P[i + 1] < Math.min(f + 1.75, c - 0.5)) intr++; }
    if (intr > 3) iss.push(`${intr} corners of rock in the way`);
    // no hole in the rock past the mouth: every edge has a triangle on each side of it
    { const E = new Map(), I = G.index.array; for (let i = 0; i < I.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const p = I[i + a], q = I[i + b], key = p < q ? p * 2e6 + q : q * 2e6 + p; E.set(key, (E.get(key) || 0) + 1); }
      let holes = 0; for (const [key, n] of E) { if (n > 1) continue; const p = Math.floor(key / 2e6) * 3, u = (P[p] - U.x) * U.ux + (P[p + 2] - U.z) * U.uz; if (U.read(g.wd, P[p], P[p + 2]) > -1 && (u > 9 || Math.hypot(P[p] - U.x, P[p + 2] - U.z) > 14)) holes++; }
      if (holes) iss.push(`${holes} open edges in the rock`); }
    // in the right rock: a cave in limestone from floor to roof, a mine with the seam in its walls
    { let n = 0, off = 0, worst = 0, steep = 0; const T = WG.GEO, B = BEDS; for (let k = 0; k < N; k += 5) { if (g.wd[k] < 0.3 || g.al[k] < (kind === 'mine' ? U.parting + 1 : 3)) continue; /* (a mine's way in, to its first crossing, is held up off a seam that dips, or it would drown) */ const x = g.x0 + (k % g.nx) * CS, z = g.z0 + ((k / g.nx) | 0) * CS; n++;
        if (kind === 'mine') { const d = Math.abs(g.F[k] - (T.seamAt(x, z, g.F[k] + 0.6) - 0.25)); if (d > 0.6) off++; worst = Math.max(worst, d); } else { const t = (((g.F[k] + T.fold(x, z)) % B.period) + B.period) % B.period, d = Math.max(B.lime - 1.8 - t, t + 2 - B.upper); if (d > 1.8) off++; worst = Math.max(worst, d); } }
      for (const s of U.segs) if (s.al > 1) steep = Math.max(steep, Math.abs(s.bf - s.af) / Math.hypot(s.bx - s.ax, s.bz - s.az));
      rocks = `, ${kind === 'mine' ? 'off the seam' : 'out of the limestone'} ${(off / n * 100).toFixed(0)}% (worst ${worst.toFixed(1)} m), steepest ${(steep * 100).toFixed(0)}%`; if (off / n > 0.02) iss.push('in the wrong rock'); }
    // the hill's own mesh, as it is drawn (a height every step, the mouth's squares left out): none of it through the
    // open passage, and none of what was left out beyond the rock that is there to fill it
    const st = WG.CHUNK / WG.SEG, hm = new Map(), H = (i, j) => { const q = i * 1e5 + j; let v = hm.get(q); if (v === undefined) hm.set(q, (v = WG.height(i * st, j * st))); return v; };
    let thru = 0, tu = '', open = 0;
    for (let k = 0; k < N; k++) {
      const x = g.x0 + (k % g.nx) * CS, z = g.z0 + ((k / g.nx) | 0) * CS, i = Math.floor(x / st), j = Math.floor(z / st), a = x / st - i, b = z / st - j, u = (x - U.x) * U.ux + (z - U.z) * U.uz, v = (x - U.x) * U.vx + (z - U.z) * U.vz;
      if (WG.caveHole((i + 0.5) * st, (j + 0.5) * st)) { if (Math.abs(v) > (kind === 'mine' ? 4.2 : 10) || u < -4 || u > (kind === 'mine' ? 6.6 : 8)) open++; continue; }
      if (g.wd[k] < 0.1 || u < 0.2) continue;
      const y = (H(i, j) * (1 - a) + H(i + 1, j) * a) * (1 - b) + (H(i, j + 1) * (1 - a) + H(i + 1, j + 1) * a) * b;
      if (y > g.F[k] + 0.12 && y < g.C[k] + 0.3) { thru++; if (tu.length < 60) tu += ` ${u.toFixed(1)},${v.toFixed(1)}`; }
    }
    if (thru) iss.push(`the hill's mesh through it at ${thru} (u,v${tu})`); if (open) iss.push(`${open} cells left open with no rock in them`);
    bad += iss.length;
    console.log(`  ${kind}${U.stream ? ' (spring)' : ''} len ${U.len.toFixed(0)} ways ${U.ends.length}${lost ? ' (' + lost + ' past a fall)' : ''} rooms ${U.rooms?.length ?? '-'} floor ${area.toFixed(0)} m² wet ${wet.toFixed(0)} deep ${swim.toFixed(0)} roof ${thin.toFixed(1)} m, ${(G.index.count / 3 / 1000).toFixed(0)}k tris, plan ${t3 - t2} rock ${t4 - t3} ms${rocks} ${iss.length ? '  ** ' + iss.join('; ') : ''}`);
  }
}
console.log(bad ? `${bad} problems` : 'all sound'); process.exitCode = bad ? 1 : 0;
