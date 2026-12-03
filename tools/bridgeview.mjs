// photograph every road bridge on SEED: a 3/4 view from downstream-ish and one from the bank at eye height
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const n = await page.evaluate(() => { game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); return (WG.W().roadBridges || []).map((b) => [b.kind, b.span]); });
console.log(JSON.stringify(n));
const only = E.ONLY ? E.ONLY.split(',').map(Number) : null;
for (let i = 0; i < n.length; i++) {
  if (only && !only.includes(i)) continue;
  for (const v of (E.VIEWS || 'abc').split('')) {
    await page.evaluate(([i, v]) => {
      const B = WG.W().roadBridges[i], cx = B.cx, cz = B.cz, D = Math.max(12, B.span * 1.2);
      let x, z, y, lx = B.x, lz = B.z, ly = B.deck - 0.5;
      if (v === 'a') { x = B.x + cx * D + B.ux * D * 0.45; z = B.z + cz * D + B.uz * D * 0.45; y = Math.max(B.deck + 4, WG.groundAt(x, z) + 2); }      // 3/4, from above, downstream
      else if (v === 'b') { x = B.x - B.ux * (B.span / 2 + 14); z = B.z - B.uz * (B.span / 2 + 14); y = WG.groundAt(x, z) + 1.7; ly = B.deck + 1.2; } // on the road, coming to it
      else { x = B.x - cx * D * 0.8; z = B.z - cz * D * 0.8; y = Math.max(WG.groundAt(x, z) + 1.6, B.lvl + 1.4); }                           // from the creek, upstream, low
      if (v === 'c') { lx = B.x; lz = B.z; ly = B.lvl + 0.8; }
      game.player.spawn(x, z, 0);
      game.debugCam = { x, y, z, yaw: Math.atan2(x - lx, z - lz), pitch: Math.atan2(ly - y, Math.hypot(x - lx, z - lz)) };
    }, [i, v]);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${E.OUT}/br_${SEED}_${i}${v}.png` });
  }
}
console.log(logs.join('\n') || 'ok');
await browser.close();
