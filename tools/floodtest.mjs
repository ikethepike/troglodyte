// Is the water you see the water there is, in every stage of a flood? With no browser: a world's water laid out as the chunk
// workers lay it (world/waterlay.js), put where the water shader puts it, and held against what you would wade in (worldgen
// waterAt), both ways: water that is there and not drawn, and water drawn where there is none. Debug's own two measures
// (game.audit() 16), over several worlds and stages.
//   SEED=9009,7 V=1 node tools/floodtest.mjs     (V=1: where the worst places are; STAGE=low,flood: only those)
import { world, WG, ok, done } from './_world.mjs';
import { layWater, waterSections } from '../src/world/waterlay.js';
import { Debug } from '../src/game/debug.js';
const V = process.env.V, ALL = [['low', 0, 0], ['up a little', 0.3, 0.3], ['half', 0.6, 0.5], ['flood', 1, 1], ['the worst', 1.4, 1.2]], STAGES = process.env.STAGE ? ALL.filter(([n]) => process.env.STAGE.split(',').includes(n)) : ALL;
for (const seed of (process.env.SEED || '9009').split(',').map(Number)) {
  const { W } = world(seed), t0 = performance.now(), parts = layWater(0, waterSections(), true), ms = performance.now() - t0;
  // (what is drawn where nothing is: one triangle in eleven will do, there are two million)
  const A = (array) => ({ array }), some = (I) => I.filter((_, i) => Math.floor(i / 3) % 11 === 0), look = (all) => { const D = Object.create(Debug.prototype); D.game = { water: parts.map((t) => ({ geometry: { index: A(all ? t.idx : some(t.idx)), userData: { src: t.src }, attributes: { position: A(t.pos), aBank: A(t.bank), aRise: A(t.rise), aFlow: A(t.flow), aFlow2: A(t.flow2) } } })) }; return D; }, D = look(true), D1 = look(false);
  console.log(`world ${seed}: ${W.rivers.length} streams, ${waterSections()} sections laid in ${(ms / 1000).toFixed(1)} s`);
  for (const [name, fast, slow] of STAGES) {
    const T = performance.now(), F = { fast, slow }, a = [], b = [], hid = D.waterInvisible(F, a), out = D1.waterMismatch(F, b);
    ok(`${name}: what is there is drawn`, hid.bad <= hid.n * 0.002, `${hid.bad} of ${hid.n} not (${(100 * hid.bad / hid.n).toFixed(3)}%, worst ${hid.worst.toFixed(1)} m @${hid.at})`);
    ok(`${name}: what is drawn is there`, out.bad <= out.n * 0.001, `${out.bad} of ${out.n} not (${(100 * out.bad / out.n).toFixed(3)}%, worst ${out.worst.toFixed(1)} m @${out.at})`);
    if (V) console.log(`      ${((performance.now() - T) / 1000).toFixed(1)} s`);
    if (V) for (const [k, L] of [['hidden', a], ['afloat', b]]) { const C = []; for (const [x, z, d] of L) { let c = C.find((c) => Math.hypot(c.x - x, c.z - z) < 60); if (!c) C.push(c = { x, z, n: 0, d: 0 }); c.n++; c.d = Math.max(c.d, d); }
      const f0 = W.flood; W.flood = F; for (const c of C.sort((p, q) => q.n * q.d - p.n * p.d).slice(0, +V > 1 ? +V : 4)) { const q = { ...WG.riverRaw(c.x, c.z) }, w = WG.waterAt(c.x, c.z); console.log(`      ${k} ${c.x.toFixed(0)},${c.z.toFixed(0)}: ${c.n}, to ${c.d.toFixed(1)} m; nearest stream ${q.ri}/${q.i} of ${W.rivers[q.ri]?.length} (${q.d?.toFixed(0)} m, half-width ${q.w?.toFixed(1)}), water of ${w?.ri}/${w?.i}`); } W.flood = f0; }
  }
}
done();
