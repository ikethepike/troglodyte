// The mill dams: what the water runs down, and what you can and can't walk through (landmarks.js buildMill, worldgen spillway()).
//   SEED=4242 node tools/milltest.mjs   (the seed's first mill; MILL=1, 2: the others; KIND=beaver: a beaver dam, the ones a world begins with and one raised since)
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 4242}&season=summer`, { w: 200, h: 120 }), t0 = Date.now();
if (process.env.KIND === 'beaver') {
  const at = await page.evaluate(() => { const g = game; g.newGame(); g.ui.hide(); g.env.nextWeather = 1e9; g.eventT = 1e9; g.settings.glance = false; g.glance = null; const D = WG.W().dams.filter((d) => d.kind === 'beaver').map((d) => ({ x: d.x, z: d.z, dx: d.dx, dz: d.dz, mid: -0.3, top: d.top + 0.2, wide: d.pw })); const B = g.beavers.dams.find((d) => d.S && d.up > 0.8); if (B) D.push({ x: B.x, z: B.z, dx: B.dx, dz: B.dz, mid: 0.4, top: B.cols[0].y1, wide: Math.min(...B.e), raised: true }); window.__B = [D[0], D.find((d) => d.raised)].filter(Boolean); return __B.length; });
  for (let n = 0; n < at; n++) {
    await page.evaluate((n) => { const D = __B[n]; game.player.spawn(D.x + D.dx * 9, D.z + D.dz * 9, 0); }, n);
    for (let k = 0; k < 40; k++) if (await page.evaluate(async () => { for (let i = 0; i < 3; i++) { game.last = 0; game.frame(performance.now()); await new Promise((r) => setTimeout(r, 20)); } return game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0; })) break;
    const r = await page.evaluate((n) => { const g = game, P = g.player, D = __B[n]; let deep = 0, tried = 0, near = 9; const at = (a, c) => [D.x + D.dx * a - D.dz * c, D.z + D.dz * a + D.dx * c];
      for (const c of [-0.6, -0.25, 0, 0.3, 0.6].map((k) => k * D.wide)) for (const sd of [-1, 1]) { const from = at(D.mid + sd * 3, c); if (WG.groundAt(...at(D.mid, c)) > D.top - 0.75) continue; tried++; P.spawn(...from, Math.atan2(D.dx * sd, D.dz * sd)); P.vel.set(0, 0, 0);
        for (let t = 0; t < 3; t += 1 / 30) { g.time += 1 / 30; P.stats.stamina = P.stats.health = 100; g.input.down.clear(); g.input.down.add('KeyW'); g.updatePlaying(1 / 30); if (g.ui.mode) g.closeMenus(); const a = (P.pos.x - D.x) * D.dx + (P.pos.z - D.z) * D.dz - D.mid; near = Math.min(near, Math.abs(a)); if (Math.abs(a) < 0.6 && P.pos.y < D.top - 0.55) deep++; } } g.input.down.clear(); return { deep, tried, near, raised: !!D.raised }; }, n);
    ok(`${r.raised ? 'one raised since' : 'one from the start'}: you do not go through it`, r.tried > 1 && r.deep === 0 && r.near < 2, `${r.deep} steps in it, ${r.tried} tries`);
    // the lodge: walked at from four sides, and never in it
    const l = await page.evaluate((n) => { const g = game, P = g.player, D = __B[n], C = []; g.colliders.query(D.x, D.z, 40, (o) => { if (o.lodge) C.push(o); }); if (!C[0]) return null; const c = C[0]; let near = 9;
      for (let a = 0; a < 6.28; a += Math.PI / 2) { P.spawn(c.x + Math.cos(a) * 4.5, c.z + Math.sin(a) * 4.5, Math.atan2(Math.cos(a), Math.sin(a))); P.vel.set(0, 0, 0); for (let t = 0; t < 4; t += 1 / 30) { g.time += 1 / 30; P.stats.stamina = P.stats.health = 100; g.input.down.clear(); g.input.down.add('KeyW'); g.updatePlaying(1 / 30); if (g.ui.mode) g.closeMenus(); if (P.pos.y < c.y1 - 0.5) near = Math.min(near, Math.hypot(P.pos.x - c.x, P.pos.z - c.z)); } } g.input.down.clear(); return { near, r: c.r }; }, n);
    if (l) ok('…nor through its lodge', l.near > l.r && l.near < l.r + 1.5, `${l.near.toFixed(2)} m from the middle of it, ${l.r} m across the half`); else console.log('  (no lodge at this one)');
  }
  ok('and none of that goes in the save', await page.evaluate(() => !/_cells|"cols"/.test(JSON.stringify(game.beavers.toJSON()))));
  ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); await browser.close(); process.exit(failed() ? 1 : 0);
}
const n = await page.evaluate(() => { game.newGame(); game.ui.hide(); game.env.nextWeather = 1e9; game.eventT = 1e9; game.settings.glance = false; game.glance = null; /* (it would turn you as you walk) */ return (window.__M = WG.W().dams.filter((d) => d.kind === 'mill')).length; });
const m = +(process.env.MILL || 0); if (m >= n) console.log('no such mill in this seed'); else {
  await page.evaluate((m) => { const D = (window.D = __M[m]); game.player.spawn(D.x + D.dx * 12, D.z + D.dz * 12, 0); }, m);
  for (let k = 0; k < 40; k++) { if (await page.evaluate(async () => { for (let i = 0; i < 3; i++) { game.last = 0; game.frame(performance.now()); await new Promise((r) => setTimeout(r, 20)); } return game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0; })) break; }
  const r = await page.evaluate(() => {
    const g = game, P = g.player, R = g.falls.list.find((q) => q.f.x === D.x && q.f.z === D.z), Q = WG.spillway(R.f), o = {}, at = (a, c) => [D.x + D.dx * a - D.dz * c, D.z + D.dz * a + D.dx * c];
    const along = () => (P.pos.x - D.x) * D.dx + (P.pos.z - D.z) * D.dz, across = () => -(P.pos.x - D.x) * D.dz + (P.pos.z - D.z) * D.dx, over = () => P.pos.y - D.bottom, yaw = (da, dc) => Math.atan2(-(D.dx * da - D.dz * dc), -(D.dz * da + D.dx * dc));
    const go = (a, c, da, dc, secs, fn, y) => { P.spawn(...at(a, c), yaw(da, dc)); if (y != null) P.pos.y = D.bottom + y; Object.assign(P.stats, { health: 100, stamina: 100, warmth: 100 }); P.vel.set(0, 0, 0);
      for (let t = 0; t < secs; t += 1 / 30) { g.time += 1 / 30; P.stats.stamina = 100; P.yaw = yaw(da, dc); g.input.down.clear(); g.input.down.add('KeyW'); g.updatePlaying(1 / 30); if (g.ui.mode) g.closeMenus(); if (fn?.()) break; } g.input.down.clear(); };
    // the sheet: over the planks all the way down, over the ground, and into the creek at its foot
    const V = R.veil.geometry.attributes.position; let gap = 9, bank = 9; for (let i = 0; i < V.count; i++) { const x = V.getX(i), z = V.getZ(i), a = (x - D.x) * D.dx + (z - D.z) * D.dz, y = V.getY(i) - D.bottom; gap = Math.min(gap, y - Q.at(a)); if (y > 0.1) bank = Math.min(bank, y - (WG.groundAt(x, z) - D.bottom)); }
    const w = WG.waterAt(...at(Q.foot + 0.2, 0)); o.gap = gap; o.bank = bank; o.foot = V.getY(V.count - 3) - (w ? w.level : 1e9); o.creek = !!w; o.lip = V.getY(2) - D.top;
    // in the dam: inside its timber (0.95 m back to 0.15 m on, from the notch to the abutment), and not up on it
    let deep = 0; const inIt = () => { const a = along(), c = Math.abs(across()); if (a > -0.9 && a < 0.12 && c > Q.sw + 0.05 && c < D.pw + 4 && over() < Q.drop + 0.3 && WG.groundAt(P.pos.x, P.pos.z) - D.bottom < Q.drop) deep++; };
    for (const c of [-12, -8, -Q.sw - 1.6, Q.sw + 1.6, 8, 12]) if (WG.groundAt(...at(1.6, c)) - D.bottom < Q.drop - 0.8) go(1.6, c, -1, 0, 3, inIt);
    for (const c of [-9, 9]) go(-6, c, 1, 0, 6, inIt); o.deep = deep;
    // the walls of the spillway, from the apron and from outside
    let wall = 0; const z = Q.foot * 0.45, inWall = () => { const c = Math.abs(across()), a = along(); if (c > Q.sw + 0.1 && c < Q.sw + 0.44 && a > 0.2 && a < Q.foot && over() < Q.at(a) + 0.35) wall++; };
    for (const sd of [-1, 1]) { go(z, sd * (Q.sw + 1.4), 0, -sd, 2, inWall); go(z, 0, 0, sd, 2, inWall, Q.at(z)); } o.wall = wall;
    // on the apron: up it from the creek (as far as the water lets you), and set down at places on it: on the planks, never in them
    let off = -9, on = 0; const planks = () => { const a = along(); if (Math.abs(across()) < Q.sw - 0.05 && a > 0.25 && a < Q.foot - 0.25) { on++; off = Math.max(off, Q.at(a) - over()); } };
    go(Q.foot + 1.2, 0, -1, 0, 6, planks); for (const k of [0.25, 0.5, 0.75]) for (const da of [-1, 1]) go(Q.foot * k, 0, da, 0, 1.5, planks, Q.at(Q.foot * k) + 0.1); o.off = off; o.on = on;
    // over it dry-shod, end to end
    let low = 9; const s = D.pw + 2; go(-0.41, -s, 0, 1, 40, () => { low = Math.min(low, over()); return across() > s; }, Q.drop + 0.4); o.low = low - Q.drop; o.across = across() / s;
    // out of the pond by the notch
    let best = -9; go(-5, 0, 1, 0, 12, () => { best = Math.max(best, over() - Q.drop); return best > 0.2; }); o.out = best;
    return o;
  });
  const f = (v) => v.toFixed(2), N = `mill ${m + 1}: `;
  ok(N + 'the water runs on the planks', r.gap > 0.02 && r.bank > 0.05, `${f(r.gap)} m over them at least, ${f(r.bank)} over the ground`);
  ok(N + 'from the pond into the creek', r.creek && Math.abs(r.foot) < 0.35 && Math.abs(r.lip) < 0.05, `${f(r.lip)} m from the pond's level, ${f(r.foot)} from the creek's`);
  ok(N + 'you do not go through it', r.deep === 0 && r.wall === 0, `${r.deep} steps in the dam, ${r.wall} in the walls`);
  ok(N + 'on the apron you are on its planks', r.on > 20 && r.off < 0.12, `${f(r.off)} m into them at most, ${r.on} steps`);
  ok(N + 'a dry way across', r.across >= 1 && r.low > 0.25, `${(r.across * 100).toFixed(0)}% of it, ${f(r.low)} m over the pond at the least`);
  ok(N + 'and a way out of the pond', r.out > 0.2, `${f(r.out)} m`);
}
ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`); await browser.close(); process.exit(failed() ? 1 : 0);
