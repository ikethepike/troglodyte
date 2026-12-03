// Photograph the railroad's tunnels: each portal from 26 m down its approach cutting, from 14 m inside
// the bore looking out, and from the hill above it. Reports the cover over the bore and the face height.
//   SEED=2002 OUT=dir node tools/tunnelview.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 2002;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const portals = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget?.('clear'); Object.assign(game.env.weather, game.env.target);
  const W = WG.W(), out = [];
  for (const P of WG.tunnelPortals()) out.push({ ...P, face: WG.height(P.x + P.ux * 3, P.z + P.uz * 3) - P.h });
  let minCover = 1e9; for (const T of W.tunnels || []) for (let i = T.i0 + 2; i <= T.i1 - 2; i++) minCover = Math.min(minCover, WG.height(W.rail[i].x, W.rail[i].z) - W.rail[i].h);
  return { list: out, tunnels: (W.tunnels || []).map((t) => (t.i1 - t.i0) * 8), minCover };
});
console.log('tunnels', JSON.stringify(portals.tunnels), 'min cover over the rails', portals.minCover.toFixed(1), 'm');
let k = 0;
for (const P of portals.list) {
  for (const view of ['approach', 'inside', 'above']) {
    await page.evaluate(([P, view]) => {
      let cx, cz, cy, tx, tz, ty;
      if (view === 'approach') { cx = P.x - P.ux * 26; cz = P.z - P.uz * 26; cy = WG.groundAt(cx, cz) + 1.7; tx = P.x; tz = P.z; ty = P.h + 3.5; }
      else if (view === 'inside') { cx = P.x + P.ux * 14; cz = P.z + P.uz * 14; cy = P.h + 1.8; tx = P.x - P.ux * 30; tz = P.z - P.uz * 30; ty = P.h + 1.5; }
      else { cx = P.x + P.ux * 10 + P.uz * 14; cz = P.z + P.uz * 10 - P.ux * 14; cy = WG.groundAt(cx, cz) + 1.7; tx = P.x - P.ux * 4; tz = P.z - P.uz * 4; ty = P.h + 2; }
      game.player.spawn(view === 'inside' ? P.x + P.ux * 6 : cx, view === 'inside' ? P.z + P.uz * 6 : cz, 0); __G.uHideR.value = view === 'approach' ? 14 : 8;
      const d = Math.hypot(tx - cx, tz - cz);
      game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - tx, cz - tz), pitch: Math.atan2(ty - cy, d) };
    }, [P, view]);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
    await page.waitForTimeout(1500);
    if (E.OUT) await page.screenshot({ path: `${E.OUT}/tun_${SEED}_${k}_${view}.png` });
  }
  console.log('portal', k, JSON.stringify({ at: `${P.x | 0},${P.z | 0}`, face: +P.face.toFixed(1) })); k++;
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
