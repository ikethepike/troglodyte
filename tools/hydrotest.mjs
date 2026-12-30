// The water on its way down the country (game/hydrology.js, game/rainfield.js), with no browser: the same rain everywhere
// moves every stream as the range's own flood does; a cloudburst on one hollow brings up that creek and not its neighbour,
// its crest goes down the valley and flattens; a dam's worth of water let go is all there further down; a long step is safe.
//   SEED=7 node tools/hydrotest.mjs
import { world, WG, ok, done } from './_world.mjs';
import { Hydrology } from '../src/game/hydrology.js';
import { RainField, RN } from '../src/game/rainfield.js';
const { W, recv, runoff: R } = world(+(process.env.SEED || 7)), { GRID, CELL, HALF } = WG;
const t0 = performance.now(), mk = () => new Hydrology(W, GRID, CELL, recv, R.order, R.n), H = mk();
console.log(`${W.rivers.length} streams, ${H.nodes.length} reaches, ${H.nb.length} pieces of ground; set up in ${(performance.now() - t0).toFixed(0)} ms`);
ok('every reach is reached from the top down', H.ord.length === H.nodes.length, `${H.ord.length} of ${H.nodes.length}`);
const outs = H.nodes.filter((A) => A.down < 0), offE = outs.filter((A) => { const p = W.rivers[A.ri].at(-1); return Math.max(Math.abs(p.x), Math.abs(p.z)) < HALF - 60; });
ok('and runs on to the edge of the map', offE.length <= W.rivers.length * 0.05, `${outs.length} ends, ${offE.length} of them inside it`);
const field = new RainField(HALF, () => 0.5); field.fill();
// the range's own flood, as environment.js works it
const lump = (F, st, rain, dt) => { st.acc = st.acc * Math.exp(-dt / 700) + rain * dt / 60; const s = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }; F.fast += (rain * s(0.6, 3.5, st.acc) * 1.1 - F.fast) * dt / 110; F.bare = Math.max(F.fast, F.bare + (rain * s(0.05, 0.9, st.acc) * 1.9 - F.bare) * dt / 60); F.slow += (F.fast * 0.9 - F.slow) * dt / 1100; };
const go = (H, field, secs, rainOf, each, dt = 1) => { const F = { fast: 0, slow: 0, bare: 0 }, st = { acc: 3.5 }; for (let t = 0; t < secs; t += dt) { const rain = rainOf(t), mean = field.mean(); lump(F, st, rain * mean, dt); H.step(dt, { rain, mean, melt: 0, field, Fl: F, acc: st.acc, }); each?.(t, F); } return F; };
{ // the same rain on all of it, long enough for the water to come down
  const F = go(H, field, 1600, () => 0.6, null, 2), dev = [...H.F].map((v) => Math.abs(v - F.fast)).sort((a, b) => a - b);
  ok('an even rain moves every stream with the range', dev[dev.length * 0.9 | 0] < 0.04, `fast ${F.fast.toFixed(2)}, nine reaches in ten within ${dev[dev.length * 0.9 | 0].toFixed(3)}, the furthest out ${dev.at(-1).toFixed(2)}`); { const i = [...H.F].reduce((b, v, i) => Math.abs(v - F.fast) > Math.abs(H.F[b] - F.fast) ? i : b, 0), A = H.nodes[i]; ok('no reach left out', dev.at(-1) < 0.1, `reach ${i}: ${H.F[i].toFixed(2)}, own ${A.own.toFixed(2)} area ${A.area.toFixed(2)} says ${A.q.area} ext ${A.ext}`); }
}
{ // a cloudburst on one hollow
  const G = mk(), big = G.nodes.filter((A) => A.q.w > 1 && A.q.w < 3 && A.area > 50 && A.area < 130 && A.ext === 0 && Math.max(Math.abs(A.q.x), Math.abs(A.q.z)) < HALF * 0.6).sort((a, b) => b.area - a.area)[0], a = G.nodes.indexOf(big);
  const f2 = new RainField(HALF, () => 0.5); let cx = 0, cz = 0, n = 0; // (over its own ground)
  const up = new Set([a]); for (let q = G.ord.length - 1; q >= 0; q--) if (up.has(G.nodes[G.ord[q]].down)) up.add(G.ord[q]);
  for (const u of up) for (let i = G.n0[u]; i < G.n0[u + 1]; i++) { cx += (G.nb[i] % RN) * G.nw[i]; cz += ((G.nb[i] / RN) | 0) * G.nw[i]; n += G.nw[i]; } cx = (cx / n + 0.5) * f2.block - HALF; cz = (cz / n + 0.5) * f2.block - HALF;
  f2.patch = 1; f2.cells = [{ x: cx, z: cz, r: 420, k: 1.2 }]; f2.fill();
  const path = []; for (let q = a; q >= 0 && path.length < 200; q = G.nodes[q].down) path.push(q);
  const peak = path.map(() => [0, 0]), far = G.nodes.map((A, i) => [i, Math.hypot(A.q.x - cx, A.q.z - cz)]).filter(([i, d]) => d > 1500 && !path.includes(i) && G.nodes[i].area < 200); let farTop = 0;
  const t1 = performance.now(); go(G, f2, 1200, (t) => (t < 200 ? 0.9 : 0), (t) => { path.forEach((q, i) => { if (G.F[q] > peak[i][0]) peak[i] = [G.F[q], t]; }); for (const [i] of far) farTop = Math.max(farTop, G.F[i]); }); const ms = (performance.now() - t1) / 1200;
  ok('a cloudburst brings up its own creek', peak[0][0] > 0.25, `${big.area.toFixed(0)} ha at (${big.q.x | 0}, ${big.q.z | 0}): ${peak[0][0].toFixed(2)}`);
  ok('and none a mile off', farTop < 0.06, `the most of ${far.length} other reaches ${farTop.toFixed(3)}`);
  const near = peak.slice(0, 40), end = near.at(-1); let L = 0; for (const q of path.slice(0, near.length)) L += G.nodes[q].L;
  ok('its crest goes on down the valley', end[1] > near[0][1] + 10, `crest at ${near[0][1]} s, and ${L | 0} m on at ${end[1]} s (${(L / (end[1] - near[0][1])).toFixed(1)} m/s)`);
  ok('and flattens as it goes', end[0] < peak[0][0] * 0.8, `${peak[0][0].toFixed(2)} → ${end[0].toFixed(2)}`);
  ok('cheap enough', ms < 2, `${ms.toFixed(2)} ms a step`);
}
{ // a pond let go: all of it goes by a point further down
  const G = mk(); go(G, field, 5, () => 0); const A = G.nodes.find((q, i) => q.q.w > 1.2 && q.q.w < 3 && G.nodes[i + 12]?.ri === q.ri), a = G.nodes.indexOf(A), b = a + 10; let by = 0, top = 0, top0 = 0;
  const z = { fast: 0, slow: 0, bare: 0 }; for (let t = 0; t < 900; t++) { if (t < 20) G.pour(A.ri, A.i0, 200); G.step(1, { rain: 0, mean: 1, melt: 0, field, Fl: z, acc: 0 }); by += G.Q[b]; top = Math.max(top, G.e[G.base[A.ri] + G.nodes[b].m]); top0 = Math.max(top0, G.e[G.base[A.ri] + A.m]); }
  ok('a pond let go comes down whole', Math.abs(by - 4000) < 60, `${by.toFixed(0)} of 4000 m³ past a point ${G.nodes.slice(a, b).reduce((s, q) => s + q.L, 0) | 0} m on, ${top0.toFixed(2)} m high at the dam and ${top.toFixed(2)} there`);
  let end = 900; for (; G.busyE && end < 2400; end++) G.step(1, { rain: 0, mean: 1, melt: 0, field, Fl: z, acc: 0 }); // (until the last of it is off the map)
  ok('and then it is over', !G.busyE, `within ${end} s`);
}
{ // off bare ground alone: the woods still drink it, and the burn runs
  const G = mk(), was = G.W.burnMax; go(G, field, 5, () => 0); const z = { fast: 0, slow: 0, bare: 0 }; G.db.fill(0.8); G.W.burnMax = 0; G.step(20, { rain: 0, mean: 1, melt: 0, field, Fl: z, acc: 0 }); const a = G.active; G.W.burnMax = 0.9; G.write(z); ok('a flash off burnt ground alone counts as water up', G.active > 0.1 && a < 0.02, `${a.toFixed(3)} with no burn, ${G.active.toFixed(3)} with one`); G.W.burnMax = was;
}
{ // one long step against many short
  const a = mk(), b = mk(); go(a, field, 600, () => 0.5, null, 1); go(b, field, 600, () => 0.5, null, 4); let d = 0; for (let i = 0; i < a.F.length; i++) d = Math.max(d, Math.abs(a.F[i] - b.F[i]));
  ok('a night asleep comes to the same', d < 0.045, `four seconds a step against one: ${d.toFixed(3)} apart at most`);
}
done();
