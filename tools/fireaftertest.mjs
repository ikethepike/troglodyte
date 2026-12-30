// What a fire leaves behind it: a tree felled while it burns is gone; timber killed once stays dead through a lighter fire and a save; a house
// heats the one beside it with no wildfire going, awake or asleep; a road stops a low fire even where it runs between the middles of two
// cells; a pole burnt on the ground takes its wires; what was alight as you
// saved is alight again; what is up in a fire tower burns with the tower, not with the leaves under it; and a smoky room smokes at its chimney.   node tools/fireaftertest.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open('seed=4242&season=autumn', { w: 200, h: 120 });
const r = await page.evaluate(async () => {
  const g = game, F = g.fire, B = g.burns, HF = g.houseFire, P = g.player, H = WG.groundAt, out = {}; g.newGame(); g.ui.hide(); g.godMode = true; F.fuel(0);
  const clear = () => { F.reset(); B.reset(); HF.burning.clear(); HF.hot.length = 0; };
  // a pine, going up like a torch, and swept away halfway
  { clear(); const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; m[7] = 0; const c = { data: { inst: { hemlock: { m, c: new Float32Array(3) } } } };
    m[12] = P.pos.x + 20; m[14] = P.pos.z; m[13] = H(m[12], m[14]); B.catch(c, 'hemlock', c.data.inst.hemlock, 0, { top: 8, flame: 8 }, true); const lit = B.items.length; for (let t = 0; t < 5; t += 0.5) B.update(0.5); const mid = m[15]; m.fill(0); for (let t = 0; t < 3; t += 0.5) B.update(0.5); out.tree = { lit, mid, left: m[15], items: B.items.length }; }
  // burnt hard, greened, burnt lightly
  { clear(); let k = WG.GRID * 256 + 256; while (F.fuel(k) !== 2) k++; const b = F.kindle(k, 2); b.top = 7; F.dead(k, b); const hard = F.sev[k]; F.greenUp(); const b2 = F.kindle(k, 1); b2.top = 0.5; const d = JSON.parse(JSON.stringify(F.toJSON())); F.dead(k, b2); const after = F.sev[k]; F.reset(); F.fromJSON(d); out.scar = { hard, after, loaded: F.sev[k] }; }
  // two buildings side by side
  { clear(); const L = g.structures.list.filter((S) => S.members.length > 25), pairs = []; for (const S of L) for (const T of L) if (S !== T) { const d = Math.hypot(S.center.x - T.center.x, S.center.z - T.center.z) - S.radius - T.radius; if (d < 3) pairs.push([d, S, T]); } pairs.sort((a, b) => a[0] - b[0]);
    out.pair = { n: pairs.length, heated: 0, asleep: 0 };
    for (const [, S, T] of pairs.slice(0, 8)) for (const how of ['heated', 'asleep']) { clear(); for (const q of [S, T]) { q.prepare(); for (const m of q.members) { m.burn = 0; m.heat = 0; m.wet = 0; } } g.env.weather.rain = 0; P.pos.set(S.center.x + 150, S.center.y, S.center.z);
      for (const m of S.members) if (m.state === 0) { HF.ignite(S, m); m.burnT = 15; } const real = F.ignite; F.ignite = () => false; // (nothing takes in the grass)
      for (let t = 0; t < 12; t += 2) { if (how === 'asleep') HF.sleepTick(2); else HF.update(2); B.update(2); } F.ignite = real; if (T.members.some((m) => m.heat > 0 || m.burn > 0)) out.pair[how]++; }
    clear(); HF.hot.push({ S: pairs[0][1], p: P.pos.clone(), kW: 100 }); HF.sleepTick(1); out.stale = HF.hot.length; }
  // a road or a creek between two cells' middles: low flames stop at it, high ones go over
  { clear(); g.env.weather.rain = 0; const N = WG.GRID, rnd = Math.random; Math.random = () => 0.999; const L = []; for (let k = N * 80 + 80; k < N * (N - 82) && L.length < 24; k++) { if (k % N < 60 || k % N > N - 62) continue; for (const [d, q] of [[0, k + 1], [2, k + N], [1, k + N + 1]]) if (F.fuel(k) && F.fuel(q)) { const o = F.kindle(k, F.fuel(k)); let over = false; for (let i = 1; i < 16; i++) { const a = i / 16, X = o.x + (d === 2 ? 0 : 8) * a, Z = o.z + (d === 0 ? 0 : 8) * a; if (WG.roadDist(X, Z) < 0.4) over = true; } F.reset(); if (over) L.push([k, d, q]); } }
    const weigh = F.weigh, tries = (h) => L.reduce((n, [k, d, q]) => { F.reset(); F.weigh = (c, b) => { b.rl.fill(0); b.rl[d] = 0.2; b.hl.fill(h); b.flame = h; b.U = 0; }; F.kindle(k, F.fuel(k)); for (let t = 0; t < 70; t += 0.5) F.update(0.5); return n + (F.state[q] !== 0); }, 0);
    out.over = { of: L.length, low: tries(0.8), high: tries(4) }; F.weigh = weigh; Math.random = rnd; clear(); }
  // warmed, and left to cool
  { clear(); const S = g.structures.list.find((q) => q.members.length > 25); S.prepare(); const m = S.members.find((q) => q.state === 0 && q.mat === 'board') || S.members[0]; m.burn = 0; m.heat = 0; m.wet = 0; g.env.weather.rain = 0; const t = g.time; B.warm(S, m, 20, 1, 'wildfire'); const one = m.heat; g.time = t + 1200; B.warm(S, m, 20, 1, 'wildfire'); out.cool = { one, two: m.heat }; g.time = t; m.heat = 0; }
  // a pole down in the grass
  { clear(); const p = g.poles.list.find((q) => !q.down && q.wood > 0 && g.poles.spans.some((s) => (s.a === q || s.b === q) && s.ks.length) && F.fuel(WG.cellIndex(q.x, q.z)) > 0); g.poles.snap(p, 1, 0); B.again = [[p.x, p.z]]; B.st = 0; for (let t = 0; t < 210; t += 2) B.update(2); out.pole = { wood: p.wood, wires: g.poles.spans.filter((s) => (s.a === p || s.b === p) && s.ks.length).length }; }
  // a lean-to alight, saved, and come back to on ground gone black
  { clear(); const x = P.pos.x + 30, z = P.pos.z; g.buildLeanTo(x, z, 0, true); const L = g.leanBuilt.at(-1), k = WG.cellIndex(x, z); B.light({ key: L, x, y: L.y, z, h: 3, w: 1, life: 45, kW: 900 }); const d = JSON.parse(JSON.stringify(B.toJSON?.() || [])); clear(); F.state[k] = 2; B.fromJSON?.(d); for (let t = 0; t < 60; t += 1) B.update(1); out.lean = { saved: d.length, left: g.leanBuilt.includes(L) }; }
  // a woodpile up in a fire tower, a fire in the leaves at its foot; and then the boards under it afire
  { clear(); const s = WG.site('lookout'), S = g.structures.list.find((q) => q.members.length > 60 && Math.hypot(q.x - s.x, q.z - s.z) < 1), f = g.floors.find((q) => q.high && Math.hypot(q.x - s.x, q.z - s.z) < 1); g.work.placePile(f.x + 0.9, f.z + 0.3, 6, 0, f.y); const p = g.work.piles.at(-1), k = WG.cellIndex(p.x, p.z), b = F.kindle(k, 2);
    F.burntAt = () => true; b.flame = b.top = 0.6; B.things(); const low = B.busy.has(p); delete F.burntAt; S.prepare(); clear(); for (const m of S.members) if (m.state === 0) { HF.ignite(S, m); m.burnT = 15; } HF.look(); B.things(); out.cab = { up: +(p.y - WG.groundAt(p.x, p.z)).toFixed(1), low, boards: B.busy.has(p) }; }
  // the heat of a fire outside: in the open, in a tower's cab, in a house
  { clear(); const x = P.pos.x, y = P.pos.y + 1, z = P.pos.z, cab = g.indoors.find((q) => q.open), room = g.indoors.find((q) => !q.open); B.light({ x: x + 6, y, z, h: 6, w: 1, life: 100, kW: 2500 }); B.items[0].t = 30; out.walls = [null, cab, room].map((R) => +B.heat(x, y, z, R).toFixed(3)); out.walls.push(!!cab); }
  // smoke in a room, and no boards alight
  { clear(); for (const s of HF.smokes) s.dispose(g.scene); HF.smokes = []; HF.rooms.clear(); HF.rooms.set({}, { level: 0.6, y1: 5, R: { f: { x: P.pos.x, z: P.pos.z } }, column: null }); HF.draw(0.1); out.room = HF.smokes.filter((s) => s.rate > 0).length; HF.rooms.clear(); HF.draw(0.1); }
  return out;
});
if (process.env.V) console.log(JSON.stringify(r));
ok('a tree gone while it burned stays gone, and its flames with it', r.tree.lit === 1 && r.tree.mid > 1 && r.tree.left === 0 && r.tree.items === 0, JSON.stringify(r.tree));
ok('killed timber stays dead through a lighter fire, and a save', r.scar.after === r.scar.hard && r.scar.loaded === r.scar.hard, JSON.stringify(r.scar));
ok('a house heats the one beside it with no wildfire going', r.pair.heated > 0, JSON.stringify(r.pair)); ok('asleep too', r.pair.asleep > 0); ok('and is cold once it is out', r.stale === 0, `${r.stale}`);
ok('low flames stop at a road between two cells, high ones go over', r.over.of > 8 && r.over.low === 0 && r.over.high === r.over.of, JSON.stringify(r.over)); ok('boards warmed and left are cold again', r.cool.one > 0 && r.cool.two < r.cool.one * 1.1, JSON.stringify(r.cool));
ok('a pole burnt on the ground takes its wires', r.pole.wood === 0 && !r.pole.wires, JSON.stringify(r.pole)); ok('what was alight as you saved burns on', r.lean.saved === 1 && !r.lean.left, JSON.stringify(r.lean));
ok('a woodpile up a fire tower is over the heads of a fire in the leaves, and goes with the boards under it', r.cab.up > 8 && !r.cab.low && r.cab.boards, JSON.stringify(r.cab)); ok('walls keep the heat of a fire outside off you, the open sides of a tower do not', r.walls[3] && r.walls[1] > r.walls[0] * 0.5 && r.walls[2] < r.walls[0] * 0.2, JSON.stringify(r.walls)); ok('a smoky room smokes at its chimney', r.room > 0, `${r.room}`); ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); await browser.close(); process.exit(failed() ? 1 : 0);
