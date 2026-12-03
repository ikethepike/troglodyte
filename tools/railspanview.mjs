// Photograph the railroad's bridges (W.railSpans: trusses over the river, plate girders over creeks), from the side.
//   SEED=2002 OUT=dir [ONLY=0,1] node tools/railspanview.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 2002;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const n = await page.evaluate(() => { game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); return (WG.W().railSpans || []).map((q) => q.kind + ' ' + Math.round(q.s1 - q.s0)); });
console.log(JSON.stringify(n));
const only = E.ONLY ? E.ONLY.split(',').map(Number) : null;
for (let i = 0; i < n.length; i++) {
  if (only && !only.includes(i)) continue;
  await page.evaluate((i) => {
    const Q = WG.W().railSpans[i], mx = (Q.A.x + Q.B.x) / 2, mz = (Q.A.z + Q.B.z) / 2, L = Math.hypot(Q.B.x - Q.A.x, Q.B.z - Q.A.z), ux = (Q.B.x - Q.A.x) / L, uz = (Q.B.z - Q.A.z) / L;
    const D = Math.max(16, L * 1.1), x = mx - uz * D + ux * D * 0.35, z = mz + ux * D + uz * D * 0.35, y = Math.max(WG.groundAt(x, z) + 1.7, (Q.A.h + Q.B.h) / 2 - 2);
    game.player.spawn(x, z, 0);
    game.debugCam = { x, y, z, yaw: Math.atan2(x - mx, z - mz), pitch: Math.atan2((Q.A.h + Q.B.h) / 2 - 1 - y, Math.hypot(x - mx, z - mz)) };
  }, i);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (E.NOTREES) await page.evaluate(() => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); for (const k of Object.keys(F.far || {})) tg.add(F.far[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry)) o.visible = false; }); });
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${E.OUT}/rs_${SEED}_${i}.png` });
}
console.log(logs.join('\n') || 'ok');
await browser.close();
