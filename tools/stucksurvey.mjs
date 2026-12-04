// tools/stucksurvey.mjs — how often do the woods hold a walker, and by what? Walks long straight legs in
// real time across the world (a player heading somewhere), samples twice a second, and when the walker is
// barely moving with W down says why: a rock face (fair: you can see it), water, or a thing (a rock, a trunk,
// brush, a building). Also lists the game's own unsticks (game.stuckLog) with what was round them.
// PORT=5199 SEEDS="4242 77" LEGS=8 node tools/stucksurvey.mjs
import { launch } from './_launch.mjs';
const seeds = (process.env.SEEDS || '4242 77').split(' '), LEGS = +(process.env.LEGS || 8);
const browser = await launch();
let total = { samples: 0, face: 0, water: 0, thing: 0, unstick: 0, m: 0 };
for (const seed of seeds) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${seed}&season=summer`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
  await page.evaluate(() => { game.newGame(); game.ui.hide(); game.env.time = 0.45; game.locked = true; game.env.holdYear = true; game.env.nextWeather = 1e9; game.eventT = 1e9; });
  const things = new Map();
  for (let leg = 0; leg < LEGS; leg++) {
    await page.evaluate((l) => { const P = game.player; P.yaw = 0.8 + l * 2.4; }, leg);
    await page.keyboard.down('KeyW');
    for (let s = 0; s < 40; s++) {
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const g = game, P = g.player, st = P.stats; st.health = 100; st.hunger = 90; st.thirst = 90; st.warmth = 90; st.energy = 90;
        const v = Math.hypot(P.vel.x, P.vel.z), f = [-Math.sin(P.yaw), -Math.cos(P.yaw)], gA = (x, z) => g.surfaceInfo(x, z, P.pos.y).ground;
        if (v > 0.6 || P.slide || P.buried > 0) return { v };
        if (P.swimming || P.wading > 0.3) return { v, why: 'water' };
        if ((gA(P.pos.x + f[0] * 0.8, P.pos.z + f[1] * 0.8) - gA(P.pos.x, P.pos.z)) / 0.8 > 1.1) return { v, why: 'face' };
        const near = []; g.colliders.query(P.pos.x, P.pos.z, 3, (c) => { const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z); if (d < (c.r || 0) + 0.9) near.push(c.kind === 2 ? 'trunk' : c.rock ? 'rock' : c.box ? 'building' : c.kind === 1 ? 'brush' : c.y1 !== undefined ? 'low thing' : 'shrub core/log'); });
        return { v, why: 'thing', near: [...new Set(near)].join('+') || 'nothing?', at: `${P.pos.x.toFixed(0)},${P.pos.z.toFixed(0)}` };
      });
      total.samples++;
      if (r.why) { total[r.why]++; if (r.why === 'thing') things.set(r.near, (things.get(r.near) || 0) + 1); }
    }
    await page.keyboard.up('KeyW');
    // a player held by a face turns and goes round: start the next leg from where this one ended
  }
  const log = await page.evaluate(() => ({ log: game.stuckLog || [], m: game.distanceWalked }));
  total.unstick += log.log.length; total.m += log.m;
  console.log(`seed ${seed}: walked ${log.m.toFixed(0)} m; held by things: ${[...things].map(([k, n]) => `${k} ×${n}`).join(', ') || 'none'}; unsticks ${log.log.length}${log.log.length ? ': ' + log.log.slice(0, 8).map((u) => `${u.near || '?'} @${u.x},${u.z}`).join('; ') : ''}`);
  if (errs.length) console.log('PAGE ERRORS', errs.slice(0, 3).join(' | '));
  await page.close();
}
console.log(`\n${total.samples} samples over ${(total.m / 1000).toFixed(1)} km: held by a face ${total.face}, by water ${total.water}, by a thing ${total.thing} (${(total.thing / Math.max(0.1, total.m / 1000)).toFixed(1)} per km); unsticks ${total.unstick}`);
await browser.close();
