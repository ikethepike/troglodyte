// tools/cliftest.mjs — no way up a rock face. Finds the steepest faces in a world (ground rising more than
// ~50° over several metres), stands at the foot of each, and tries every way up a player would: walking
// straight at it, strafing along it, zigzagging, and jumping at it over and over. Reports the height each
// gained, on ground of about 50° and over: the scramble beside a face, that leads round it, is fair. PORT=5199 SEED=4242 node tools/cliftest.mjs
import { launch } from './_launch.mjs';
const browser = await launch(), page = await browser.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); }); await page.waitForTimeout(1500);
const R = await page.evaluate(() => {
  const g = game, P = g.player, inp = g.input, env = g.env; env.holdYear = true; env.nextWeather = 1e9; g.eventT = 1e9; window.__G.uWet.value = 0;
  const gA = (x, z) => g.surfaceInfo(x, z).ground;
  // faces: the ground climbs > 1.3 per metre over 6 m, and keeps climbing to a top at least 6 m up
  const faces = []; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 60000 && faces.length < 14; n++) {
    const x = (rnd() - 0.5) * 3800, z = (rnd() - 0.5) * 3800, e = 1.5;
    const gx = (gA(x + e, z) - gA(x - e, z)) / (2 * e), gz = (gA(x, z + e) - gA(x, z - e)) / (2 * e), sl = Math.hypot(gx, gz);
    if (sl < 1.6 || WG.waterAt(x, z)) continue;
    const ux = gx / sl, uz = gz / sl, fx = x - ux * 6, fz = z - uz * 6, tx = x + ux * 6, tz = z + uz * 6;
    if (gA(tx, tz) - gA(fx, fz) < 7 || WG.waterAt(fx, fz) || faces.some((f) => Math.hypot(f.x - fx, f.z - fz) < 150)) continue;
    faces.push({ x: fx, z: fz, ux, uz, top: gA(tx, tz), foot: gA(fx, fz) });
  }
  const tries = {
    straight: (i) => ['KeyW'],
    strafe: (i) => ['KeyW', 'KeyD'],
    zigzag: (i) => ['KeyW', (i / 24 | 0) % 2 ? 'KeyA' : 'KeyD'],
    jumping: (i) => ['KeyW', ...((i % 20) === 0 ? ['Space'] : [])],
    'jump+strafe': (i) => ['KeyW', 'KeyA', ...((i % 20) === 0 ? ['Space'] : [])],
  };
  const out = [];
  for (const F of faces) {
    const row = { at: `${F.x.toFixed(0)},${F.z.toFixed(0)}`, rise: +(F.top - F.foot).toFixed(1) };
    for (const [name, keys] of Object.entries(tries)) {
      P.spawn(F.x, F.z, Math.atan2(-F.ux, -F.uz)); P.onGround = true; const y0 = P.pos.y; let gain = 0, stood = 0, on = 0, held = y0, best = 0;
      for (let i = 0; i < 360; i++) {
        P.stats.health = 100; P.stats.stamina = 100; P.stats.energy = 90;
        inp.down.clear(); inp.hit.clear(); for (const k of keys(i)) { inp.down.add(k); if (k === 'Space') inp.hit.add(k); }
        P.update(1 / 60, inp); inp.hit.clear();
        if (P.onGround && !P.slide) { if (P.groundSlope > 1.15) gain += P.pos.y - held; held = P.pos.y; } else if (P.slide) { gain = Math.max(0, gain + Math.min(0, P.pos.y - held)); held = P.pos.y; } // (what a slide takes back is not gained)
        best = Math.max(best, gain);
        // the steepest ground you stood on for a third of a second together
        const fall = () => { const e = 0.45, x = P.pos.x, z = P.pos.z, hx = (gA(x + e, z) - gA(x - e, z)) / (2 * e), hz = (gA(x, z + e) - gA(x, z - e)) / (2 * e), l = Math.hypot(hx, hz) || 1; return gA(x, z) - gA(x - hx / l * 1.6, z - hz / l * 1.6); };
        if (P.onGround && !P.slide && P.groundSlope > 1.25 && fall() > 1.5) { /* (on it, the ground falling away under you: not at its foot) */ if ((on += 1 / 60) > 0.33) stood = Math.max(stood, P.groundSlope); } else on = 0;
      }
      row[name] = +best.toFixed(1); row.stood = Math.max(row.stood || 0, +stood.toFixed(2));
    }
    inp.down.clear();
    out.push(row);
  }
  return out;
});
let bad = 0;
for (const r of R) {
  const worst = Math.max(r.straight, r.strafe, r.zigzag, r.jumping, r['jump+strafe']);
  const ok = worst < r.rise * 0.45 && !r.stood; // (the scree under a face is a scramble, and fair; the face is not)
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} face at ${r.at} rising ${r.rise} m: gained straight ${r.straight}, strafe ${r.strafe}, zigzag ${r.zigzag}, jumping ${r.jumping}, jump+strafe ${r['jump+strafe']}${r.stood ? `; STOOD on a ${(Math.atan(r.stood) * 57.3).toFixed(0)}° face` : ''}`);
}
console.log(`${R.length} faces, ${bad} climbed`);
if (errs.length) console.log('PAGE ERRORS', errs.slice(0, 5).join('\n'));
await browser.close(); process.exit(bad || errs.length ? 1 : 0);
