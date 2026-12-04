// tools/rockwalk.mjs — the stony ground: walks in real time along the foot of cliff bands (talus, blocks jutting
// from the face), up and across bouldery creek beds, and past rock shelters, where a walker is most likely to
// be pinned. Counts how long you were held by things (not by the face itself) and the game's unsticks, and
// photographs the worst spots. PORT=5199 SEED=4242 N=10 OUT=dir node tools/rockwalk.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT, N = +(process.env.N || 10);
const browser = await launch(), page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.env.time = 0.45; game.locked = true; game.env.holdYear = true; game.env.nextWeather = 1e9; game.eventT = 1e9;
  window.__hurt = 0; game.player.hurt = (a, c) => { window.__hurt += a; game.player.lastCause = c; }; }); // (what it would have cost, but you walk on)
// places: the feet of faces (along the contour), and bouldery creek beds (up the creek), shelters (past them)
const places = await page.evaluate((N) => {
  const g = game, W = WG.W(), gA = (x, z) => g.surfaceInfo(x, z).ground; const out = [];
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 60000 && out.filter((p) => p.kind === 'cliff foot').length < N; n++) {
    const x = (rnd() - 0.5) * 3800, z = (rnd() - 0.5) * 3800, e = 1.5;
    const gx = (gA(x + e, z) - gA(x - e, z)) / 3, gz = (gA(x, z + e) - gA(x, z - e)) / 3, sl = Math.hypot(gx, gz);
    if (sl < 1.4 || WG.waterAt(x, z)) continue;
    const ux = gx / sl, uz = gz / sl, fx = x - ux * 5, fz = z - uz * 5;
    if (WG.waterAt(fx, fz) || out.some((p) => Math.hypot(p.x - fx, p.z - fz) < 200)) continue;
    out.push({ kind: 'cliff foot', x: fx, z: fz, yaw: Math.atan2(-uz, ux) }); // (along the face: its contour)
  }
  for (let n = 0; n < 40000 && out.filter((p) => p.kind === 'boulder bed').length < N; n++) {
    const sg = W.segs[Math.floor(rnd() * W.segs.length)]; if (!sg || (sg.wa || 0) > 8) continue;
    const slope = Math.abs(gA(sg.ax, sg.az) - gA(sg.bx, sg.bz)) / (Math.hypot(sg.bx - sg.ax, sg.bz - sg.az) || 1);
    if (slope < 0.05 || out.some((p) => Math.hypot(p.x - sg.ax, p.z - sg.az) < 200)) continue;
    out.push({ kind: 'boulder bed', x: sg.ax, z: sg.az, yaw: Math.atan2(-(sg.ax - sg.bx), -(sg.az - sg.bz)) }); // (upstream)
  }
  for (const s of W.sites.filter((s) => s.kind === 'shelter').slice(0, N)) out.push({ kind: 'rock shelter', x: s.x + 14, z: s.z + 14, yaw: Math.atan2(14, 14) });
  return out;
}, N);
const tally = {}; const worst = [];
for (const p of places) {
  await page.evaluate((p) => { const P = game.player; P.spawn(p.x, p.z, p.yaw); game.chunks.update(p.x, p.z); }, p);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(600);
  const u0 = await page.evaluate(() => { window.__hurt = 0; return (game.stuckLog || []).length; });
  let held = 0, dead = false;
  await page.keyboard.down('KeyW');
  for (let s = 0; s < 24; s++) {
    await page.waitForTimeout(250);
    const r = await page.evaluate(() => { const g = game, P = g.player, f = [-Math.sin(P.yaw), -Math.cos(P.yaw)], gA = (x, z) => g.surfaceInfo(x, z, P.pos.y).ground;
      const st = P.stats; if (P.dead || g.state === 'dead') return -1; st.health = 100; st.stamina = 100;
      const v = Math.hypot(P.vel.x, P.vel.z); if (v > 0.5 || P.slide || P.buried > 0 || P.swimming || P.wading > 0.3) return 0;
      return (gA(P.pos.x + f[0] * 0.8, P.pos.z + f[1] * 0.8) - gA(P.pos.x, P.pos.z)) / 0.8 > 1.1 ? 0 : 1; });
    if (r < 0) { dead = true; break; }
    held += r * 0.25;
  }
  await page.keyboard.up('KeyW');
  const u = await page.evaluate((u0) => (game.stuckLog || []).slice(u0), u0);
  const T = (tally[p.kind] ||= { n: 0, held: 0, unstick: 0 }); T.n++; T.held += held; T.unstick += u.length;
  const hurt = await page.evaluate(() => window.__hurt);
  if (hurt > 20) console.log(`  hurt ${hurt.toFixed(0)} at ${p.kind} @${p.x.toFixed(0)},${p.z.toFixed(0)} (${await page.evaluate(() => game.player.lastCause)})`);
  if (held > 1 || u.length) worst.push({ ...p, held, u });
  if (OUT && (held > 1 || u.length)) await page.screenshot({ path: `${OUT}/${p.kind.replace(' ', '')}_${p.x.toFixed(0)}_${p.z.toFixed(0)}.png` });
}
for (const [k, T] of Object.entries(tally)) console.log(`${k.padEnd(13)} ${T.n} walks of 6 s: held ${T.held.toFixed(1)} s in all, ${T.unstick} unsticks`);
for (const w of worst.slice(0, 12)) console.log(`  ${w.kind} @${w.x.toFixed(0)},${w.z.toFixed(0)}: held ${w.held.toFixed(1)} s${w.u.length ? '; unstuck from ' + w.u.map((q) => q.near).join(' | ') : ''}`);
if (errs.length) console.log('PAGE ERRORS', errs.slice(0, 3).join(' | '));
await browser.close();
