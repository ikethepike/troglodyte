// Footing (player.js): running down a steep hillside on wet autumn leaves, on glaze, in the dry and at a
// walk, a few hundred metres of each with the frame stepped by hand; counts the falls, and the
// warning (from the first skid) before each.
// PORT=5199 node tools/sliptest.mjs
import { launch } from './_launch.mjs';
const browser = await launch(), page = await browser.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); }); await page.waitForTimeout(4000);
const R = await page.evaluate(async () => {
  const { slickHow } = await import('/src/world/slick.js');
  const g = game, P = g.player, env = g.env, inp = g.input; env.holdYear = true; env.nextWeather = 1e9; g.eventT = 1e9;
  // a wooded slope of about 1 in 2, the nearest to the start: as steep all the way down the run (26 m of it), under
  // leaves thick enough to matter, and slick more than not (the wet lies in patches: world/slick.js)
  const steady = (x, z, ux, uz) => { let slick = 0, n = 0; for (let d = 12; d > -14; d -= 2) { const px = x + ux * d, pz = z + uz * d, u = (WG.height(px, pz) - WG.height(px - ux * 4, pz - uz * 4)) / 4; if (u < 0.46 || u > 0.72 || WG.forestDensity(px, pz) < 0.7 || WG.waterAt(px, pz)) return false; slick += slickHow(px, pz); n++; } return slick / n > 0.75; };
  let S = null; const s0 = WG.site('start');
  for (let r = 40; r < 3000 && !S; r += 20) for (let a = 0; a < 6.28 && !S; a += 0.2) {
    const x = s0.x + Math.cos(a) * r, z = s0.z + Math.sin(a) * r, h = WG.height(x, z), gx = (WG.height(x + 4, z) - WG.height(x - 4, z)) / 8, gz = (WG.height(x, z + 4) - WG.height(x, z - 4)) / 8, sl = Math.hypot(gx, gz);
    if (Math.max(Math.abs(x), Math.abs(z)) < g.bound - 60 && sl > 0.48 && sl < 0.58 && steady(x, z, gx / sl, gz / sl) && !WG.waterAt(x, z)) S = { x, z, gx: gx / sl, gz: gz / sl, sl };
  }
  if (!S) return { err: 'no slope' };
  const run = (name, setup, keys, heed = false) => {
    setup(); let skids = 0, warn = 1e9, sinceSkid = -1, falls = 0, sprains = 0, dist = 0, slid = 0, vmax = 0; const t0 = g.toast, sk0 = P.skid, ss0 = P.startSlide; P.skid = function (...a) { skids++; if (sinceSkid < 0) sinceSkid = 0; return sk0.apply(this, a); };
    P.startSlide = function (o) { if (!this.slide && o.how !== 'steep') { falls++; warn = Math.min(warn, sinceSkid < 0 ? 0 : sinceSkid); } return ss0.call(this, o); };
    g.toast = (m) => { if (/ankle/.test(m)) sprains++; };
    for (let lap = 0; lap < 40; lap++) {
      P.spawn(S.x + S.gx * 12, S.z + S.gz * 12, 0); P.yaw = Math.atan2(S.gx, S.gz); P.sprain = 0; P.slipT = 0; P.stats.health = 100; P.stats.stamina = 100; P.vel.set(0, 0, 0); P.onGround = true; P.footing = 1; P.steepT = 0; P.slide = null; sinceSkid = -1;
      inp.down.clear(); keys.forEach((k) => inp.down.add(k));
      for (let i = 0; i < 240 || (P.slide && i < 900); i++) { const x = P.pos.x, z = P.pos.z, sl = !!P.slide; if (sinceSkid >= 0) sinceSkid += 1 / 60;
        // (someone who takes the hint: half a second after a skid they are walking, for a second)
        if (heed) { if (sinceSkid > 0.5 && sinceSkid < 1.5) inp.down.delete('ShiftLeft'); else inp.down.add('ShiftLeft'); } if (sinceSkid > 1.5 && (heed || P.footing > 0.95)) sinceSkid = -1;
        P.update(1 / 60, inp); const d = Math.hypot(P.pos.x - x, P.pos.z - z); dist += d; if (sl) { slid += d; vmax = Math.max(vmax, d * 60); } }
    }
    inp.down.clear(); g.toast = t0; delete P.skid; delete P.startSlide; return { name, falls, skids, warn: falls ? +warn.toFixed(2) : null, sprains, m: Math.round(dist), slidPerFall: falls ? +(slid / falls).toFixed(1) : 0, vmax: +vmax.toFixed(1) };
  };
  const G = window.__G, base = () => { G.uWet.value = 0; env.glaze = 0; env.setSeason('summer', 0.5); env.turnYear?.(0); env.snowCover = 0; };
  return { slope: +S.sl.toFixed(2), runs: [
    run('summer, dry, running down', base, ['KeyW', 'ShiftLeft']),
    run('autumn, wet leaves, running down', () => { base(); env.setSeason('autumn', 0.9); env.turnYear?.(0); G.uWet.value = 0.9; }, ['KeyW', 'ShiftLeft']),
    run('autumn, wet leaves, walking down', () => { base(); env.setSeason('autumn', 0.9); env.turnYear?.(0); G.uWet.value = 0.9; }, ['KeyW']),
    run('autumn, wet leaves, crouched', () => { base(); env.setSeason('autumn', 0.9); env.turnYear?.(0); G.uWet.value = 0.9; }, ['KeyW', 'KeyC']),
    run('autumn, wet leaves, running down and easing off when the boots skid', () => { base(); env.setSeason('autumn', 0.9); env.turnYear?.(0); G.uWet.value = 0.9; }, ['KeyW', 'ShiftLeft'], true),
    run('glaze, running down', () => { base(); env.glaze = 0.6; }, ['KeyW', 'ShiftLeft']),
  ] };
});
// a trunk to catch hold of: sent down the hill towards one with E held, and without
R.grab = await page.evaluate(async () => {
  const g = game, P = g.player, inp = g.input, G = window.__G; g.env.glaze = 0; G.uWet.value = 0.9;
  let best = null; g.godMode = true;
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); if (i > 4 && g.chunks.loadedFraction() > 0.9) break; } // (the woods round the slope the runs were on)
  g.godMode = false; G.uWet.value = 0.9;
  for (const c of g.chunks.chunks.values()) for (const o of c.colliders || []) {
    if (o.kind || !o.nat || o.rock || o.box || o.r > 0.6 || o.r < 0.1 || (o.y1 !== undefined && o.y1 < WG.groundAt(o.x, o.z) + 1.5)) continue;
    const gx = (WG.groundAt(o.x + 1.5, o.z) - WG.groundAt(o.x - 1.5, o.z)) / 3, gz = (WG.groundAt(o.x, o.z + 1.5) - WG.groundAt(o.x, o.z - 1.5)) / 3, sl = Math.hypot(gx, gz);
    if (sl > 0.3 && sl < 0.75 && (!best || Math.abs(sl - 0.5) < Math.abs(best.sl - 0.5))) best = { o, ux: -gx / sl, uz: -gz / sl, sl };
  }
  if (!best) { const cs = [...g.chunks.chunks.values()], all = cs.flatMap((c) => c.colliders || []); return { err: 'no tree on a slope here', chunks: cs.length, n: all.length, kinds: all.reduce((a, o) => { const k = `${o.kind}${o.rock ? 'r' : ''}${o.nat ? 'n' : ''}${o.y1 !== undefined ? 'y' : ''}`; a[k] = (a[k] || 0) + 1; return a; }, {}), at: [P.pos.x, P.pos.z] }; }
  const go = (hold) => {
    const { o, ux, uz } = best, off = o.r + 1.0; // (passing it at arm's length)
    P.spawn(o.x - ux * 3 - uz * off, o.z - uz * 3 + ux * off, 0); P.yaw = Math.atan2(-ux, -uz); P.stats.health = 100; P.stats.stamina = 100; P.onGround = true; P.slide = null; P.slipT = 0; P.grabT = 0; P.sprain = 0; P.getupT = 0;
    P.vel.set(ux * 4, 0, uz * 4); P.startSlide({ how: 'on the wet leaves' }); const h0 = P.stats.health;
    inp.down.clear(); if (hold) inp.down.add('KeyE');
    const x0 = P.pos.x, z0 = P.pos.z; let t = 0; while (P.slide && t < 8) { P.update(1 / 60, inp); t += 1 / 60; }
    inp.down.clear(); return { t: +t.toFixed(2), m: +Math.hypot(P.pos.x - x0, P.pos.z - z0).toFixed(1), hurt: +(h0 - P.stats.health).toFixed(1) };
  };
  return { slope: +best.sl.toFixed(2), held: go(true), not: go(false) };
});
// the ground: slick where it shines, hardly at all on a trail
R.trail = await page.evaluate(() => { const T = WG.W().trails || []; return { n: T.length, km: +(T.reduce((a, t) => a + t.slice(1).reduce((b, p, i) => b + Math.hypot(p.x - t[i].x, p.z - t[i].z), 0), 0) / 1000).toFixed(1) }; });
console.log(JSON.stringify(R, null, 1));
const r = R.runs || []; let bad = 0; const chk = (n, ok) => { console.log(ok ? 'ok  ' : 'FAIL', n); if (!ok) bad++; };
chk('dry summer ground holds', r[0]?.falls === 0);
chk('wet leaves put a runner down', r[1]?.falls >= 2);
chk('walking, you keep your feet', r[2]?.falls === 0);
chk('easing off at the skid, you keep them too', r[4]?.falls === 0 && r[4]?.skids > 0);
chk('no fall without half a second of warning', r.every((q) => q.warn === null || q.warn > 0.5));
chk('crouched, you keep your feet', r[3]?.falls === 0);
chk('glaze puts a runner down', r[5]?.falls >= 2);
chk('a fall takes you down the hill (metres slid per fall on wet leaves)', r[1]?.slidPerFall > 2);
chk('…and not to the bottom of it', r[1]?.slidPerFall < 40);
chk('a tree caught hold of stops you (E held)', R.grab?.held && R.grab.held.m < 4.5 && R.grab.held.t < R.grab.not.t);
chk('the country has its trails', R.trail.n > 40);
chk('no page errors', !errs.length); if (errs.length) console.log(errs.slice(0, 5).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
