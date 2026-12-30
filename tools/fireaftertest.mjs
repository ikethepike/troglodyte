// What a fire leaves behind it: a tree felled while it burns is gone; timber killed once stays dead through a lighter fire and a save; a house
// heats the one beside it with no wildfire going, awake or asleep; a pole burnt on the ground takes its wires; what was alight as you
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
  // a pole down in the grass
  { clear(); const p = g.poles.list.find((q) => !q.down && q.wood > 0 && g.poles.spans.some((s) => (s.a === q || s.b === q) && s.ks.length) && F.fuel(WG.cellIndex(q.x, q.z)) > 0); g.poles.snap(p, 1, 0); B.again = [[p.x, p.z]]; B.st = 0; for (let t = 0; t < 210; t += 2) B.update(2); out.pole = { wood: p.wood, wires: g.poles.spans.filter((s) => (s.a === p || s.b === p) && s.ks.length).length }; }
  // a lean-to alight, saved, and come back to on ground gone black
  { clear(); const x = P.pos.x + 30, z = P.pos.z; g.buildLeanTo(x, z, 0, true); const L = g.leanBuilt.at(-1), k = WG.cellIndex(x, z); B.light({ key: L, x, y: L.y, z, h: 3, w: 1, life: 45, kW: 900 }); const d = JSON.parse(JSON.stringify(B.toJSON?.() || [])); clear(); F.state[k] = 2; B.fromJSON?.(d); for (let t = 0; t < 60; t += 1) B.update(1); out.lean = { saved: d.length, left: g.leanBuilt.includes(L) }; }
  // a woodpile up in a fire tower, a fire in the leaves at its foot; and then the boards under it afire
  { clear(); const s = WG.site('lookout'), S = g.structures.list.find((q) => q.members.length > 60 && Math.hypot(q.x - s.x, q.z - s.z) < 1), f = g.floors.find((q) => q.high && Math.hypot(q.x - s.x, q.z - s.z) < 1); g.work.placePile(f.x + 0.9, f.z + 0.3, 6, 0, f.y); const p = g.work.piles.at(-1), k = WG.cellIndex(p.x, p.z), b = F.kindle(k, 2);
    F.burntAt = () => true; b.flame = b.top = 0.6; B.things(); const low = B.busy.has(p); delete F.burntAt; S.prepare(); clear(); for (const m of S.members) if (m.state === 0) { HF.ignite(S, m); m.burnT = 15; } HF.look(); B.things(); out.cab = { up: +(p.y - WG.groundAt(p.x, p.z)).toFixed(1), low, boards: B.busy.has(p) }; }
  // smoke in a room, and no boards alight
  { clear(); for (const s of HF.smokes) s.dispose(g.scene); HF.smokes = []; HF.rooms.clear(); HF.rooms.set({}, { level: 0.6, y1: 5, R: { f: { x: P.pos.x, z: P.pos.z } }, column: null }); HF.draw(0.1); out.room = HF.smokes.filter((s) => s.rate > 0).length; HF.rooms.clear(); HF.draw(0.1); }
  return out;
});
if (process.env.V) console.log(JSON.stringify(r));
ok('a tree gone while it burned stays gone, and its flames with it', r.tree.lit === 1 && r.tree.mid > 1 && r.tree.left === 0 && r.tree.items === 0, JSON.stringify(r.tree));
ok('killed timber stays dead through a lighter fire, and a save', r.scar.after === r.scar.hard && r.scar.loaded === r.scar.hard, JSON.stringify(r.scar));
ok('a house heats the one beside it with no wildfire going', r.pair.heated > 0, JSON.stringify(r.pair)); ok('asleep too', r.pair.asleep > 0); ok('and is cold once it is out', r.stale === 0, `${r.stale}`);
ok('a pole burnt on the ground takes its wires', r.pole.wood === 0 && !r.pole.wires, JSON.stringify(r.pole)); ok('what was alight as you saved burns on', r.lean.saved === 1 && !r.lean.left, JSON.stringify(r.lean));
ok('a woodpile up a fire tower is over the heads of a fire in the leaves, and goes with the boards under it', r.cab.up > 8 && !r.cab.low && r.cab.boards, JSON.stringify(r.cab)); ok('a smoky room smokes at its chimney', r.room > 0, `${r.room}`); ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); await browser.close(); process.exit(failed() ? 1 : 0);
