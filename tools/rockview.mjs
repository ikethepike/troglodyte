// Photograph each kind of rock (world/geology.js KINDS) where it stands in a face, and the boulders lying on it, and
// say how the kinds divide up the bare rock of a world.
//   SEED=9009 KINDS=granite,limestone OUT=dir node tools/rockview.mjs      (all the kinds a world has, without KINDS)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT || '.';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 1500)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const found = await page.evaluate((only) => {
  game.newGame(); game.ui.hide(); game.godMode = true; document.head.insertAdjacentHTML('beforeend', '<style>body > *:not(#c), body > *:not(#c) * { visibility: hidden !important }</style>'); game.env.time = 0.45; game.env.setWeatherTarget?.('clear'); Object.assign(game.env.weather, game.env.target);
  const best = {}, share = {}; let s = 5, n = 0; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 30000; t++) {
    const x = (R() * 2 - 1) * (WG.HALF - 148), z = (R() * 2 - 1) * (WG.HALF - 148), h = WG.height(x, z), gx = (WG.height(x + 1.5, z) - h) / 1.5, gz = (WG.height(x, z + 1.5) - h) / 1.5, sl = Math.hypot(gx, gz);
    if (sl < 1.2 || WG.nearestWaterDist(x, z) < 30 || WG.W().sites.some((q) => Math.hypot(q.x - x, q.z - z) < 70)) continue;
    const k = WG.rockName(x, z, h); share[k] = (share[k] || 0) + 1; n++;
    if (!best[k] || sl > best[k].sl) best[k] = { x, z, h, sl, ux: gx / sl, uz: gz / sl };
  }
  for (const k in share) share[k] = +(100 * share[k] / n).toFixed(1);
  const b = {}; for (const t of ['slabrock', 'roundrock']) { const g = game.flora.near[t]; g.computeBoundingBox(); b[t] = [g.boundingBox.min.toArray().map((v) => +v.toFixed(2)), g.boundingBox.max.toArray().map((v) => +v.toFixed(2))]; }
  return { best: Object.fromEntries(Object.entries(best).filter(([k]) => !only || only.split(',').includes(k))), share, b };
}, E.KINDS);
console.log('share of the steep faces, %:', JSON.stringify(found.share), '\nmodels:', JSON.stringify(found.b));
for (const [k, p] of Object.entries(found.best)) {
  await page.evaluate((p) => {
    const d = 9, x = p.x - p.ux * d, z = p.z - p.uz * d; game.player.spawn(x, z, 0);
    const y = WG.height(x, z) + 2; game.debugCam = { x, y, z, yaw: Math.atan2(-p.ux, -p.uz), pitch: Math.atan2(p.h - y, d) };
  }, p);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.9 && game.chunks.pending === 0, null, { timeout: 25000 }).catch(() => {});
  await page.evaluate(() => new Promise((ok) => { const t = game.time + 1.6, f = () => (game.time > t ? ok() : setTimeout(f, 60)); f(); })); // (till the plants have inked in)
  await page.screenshot({ path: `${OUT}/rock_${SEED}_${k.replace(' ', '_')}.png` });
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
