// What we build holds up, and can be used: the swinging bridge walked from the bank up its steps and over to the other
// (a floor all the way, no riser too high), its treads and planks lying across the way you walk, nothing falling of its
// own weight, and a lean-to whose roof comes down from the ridge to the ground behind and which is there after a load.
//   SEED=9009 node tools/creationtest.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 9009}&season=summer`);
const r = await page.evaluate(() => {
  game.newGame(); game.godMode = true;
  const W = WG.W(), B = W.bridge, out = { bridge: !!B, settled: {} };
  const top = (x, z) => { let y = WG.groundAt(x, z); for (const f of game.floors) if (f.y > y && game.inside([f], x, z)) y = f.y; return y; };
  if (B) {
    const ax = -B.dz, az = B.dx, half = B.w * 1.15 + 6; let last = null, riser = 0, low = 1e9;
    for (let u = -half - 9; u <= half + 9; u += 0.1) { const y = top(B.x + ax * u, B.z + az * u); if (last !== null) riser = Math.max(riser, Math.abs(y - last)); last = y; if (Math.abs(u) < half) low = Math.min(low, y - B.lvl); }
    out.riser = +riser.toFixed(2); out.low = +low.toFixed(2);
    const S = game.structures.list.find((q) => Math.hypot(q.x - B.x, q.z - B.z) < 0.5 && q.frail === 0.75); S.prepare();
    let across = 0, along = 0; for (const m of S.members) { const h = m.obb.h, k = h.indexOf(Math.max(...h)); if (h[k] < 0.55 || h[k] > 0.75 || Math.min(...h) > 0.06) continue; const a = m.obb.u[k]; if (Math.abs(a.x * ax + a.z * az) < 0.6) across++; else { along++; (out.odd ||= []).push([m.kind, ...h.map((v) => +(v * 2).toFixed(2)), +m.obb.c.y.toFixed(1)].join(' ')); } } // (boards 1.1 to 1.5 m long; the years twist one now and then)
    out.across = across; out.along = along;
  }
  for (const k of ['camp', 'lookout', 'bridge']) { const s = k === 'bridge' ? B : W.sites.find((q) => q.kind === k); if (!s) continue; const S = game.structures.list.find((q) => Math.hypot(q.x - s.x, q.z - s.z) < 0.5); if (!S) continue; S.prepare(); out.settled[k] = [S.settle('audit').length, S.members.length]; }
  const P = game.player.pos, x = P.x - 6, z = P.z + 5, n0 = game.scene.children.length; game.buildLeanTo(x, z, 0.6);
  const m = game.scene.children.slice(n0).find((o) => o.isMesh), p = m.geometry.attributes.position; let hf = -9, hb = -9;
  for (let i = 0; i < p.count; i++) { const Z = p.getZ(i), X = p.getX(i), y = p.getY(i) + m.position.y - WG.groundAt(x + X * Math.cos(0.6) + Z * Math.sin(0.6), z - X * Math.sin(0.6) + Z * Math.cos(0.6)); if (Z > 0.4) hf = Math.max(hf, y); if (Z < -1.4) hb = Math.max(hb, y); }
  out.front = +hf.toFixed(2); out.back = +hb.toFixed(2); out.lean = [x, z];
  game.save(true); return out;
});
if (r.bridge) {
  ok('bridge: a floor all the way, bank to bank', r.riser < 0.45 && r.low > 2, `highest riser ${r.riser} m, lowest ${r.low} m over the river`);
  ok('bridge: boards lie across the way you walk', r.across > 20 && r.along === 0, `${r.across} across, ${r.along} along ${(r.odd || []).slice(0, 3)}`);
}
for (const [k, [f, n]] of Object.entries(r.settled)) ok(`${k}: stands`, f === 0, `${f} of ${n} fell`);
ok('lean-to: high in front, low behind', r.front > 1.5 && r.back < 0.8, `${r.front} m, ${r.back} m`);
await page.reload(); await page.waitForFunction(() => window.game && game.state === 'title', null, { timeout: 110000 });
const back = await page.evaluate(([x, z]) => { window.__hold = true; game.loadGame(); return [game.leantos?.length || 0, game.shelterAt(x, z)]; }, r.lean);
ok('lean-to: still there after a load', back[0] === 1 && back[1] === 1, JSON.stringify(back));
console.log(logs.join('\n') || 'no errors'); await browser.close(); process.exit(failed() ? 1 : 0);
