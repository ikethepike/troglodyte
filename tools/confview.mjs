// Photograph stream mouths: for each stream index in RIS, a camera 40° up from the side, looking at
// where it ends (trees hidden), and one from straight above.   SEED=9009 RIS=13,75 OUT=dir node tools/confview.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, RIS = E.RIS.split(',').map(Number), D = +(E.DIST || 34);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); game.godMode = true; game.env.time = 0.5; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); });
const hideTrees = () => page.evaluate(() => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); for (const k of Object.keys(F.far || {})) tg.add(F.far[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry)) o.visible = false; }); });
for (const ri of RIS) {
  for (const view of ['side', 'top']) {
    const k = await page.evaluate(([ri, view, D, at]) => {
      const r = WG.W().rivers[ri], n = r.length; let e = r[n - 1];
      if (at) { const [x, z] = at.split(':').map(Number); e = { x, z, lvl: WG.groundAt(x, z) }; }
      const a = r[Math.max(0, n - 8)], l = Math.hypot(e.x - a.x, e.z - a.z) || 1, ux = (e.x - a.x) / l, uz = (e.z - a.z) / l;
      // (from beside and a little upstream of the mouth)
      const c = view === 'top' ? { x: e.x, y: e.lvl + D * 1.6, z: e.z + 0.01 } : { x: e.x - ux * D * 0.55 - uz * D * 0.75, y: e.lvl + D * 0.65, z: e.z - uz * D * 0.55 + ux * D * 0.75 };
      game.player.spawn(c.x, c.z, 0);
      game.debugCam = { x: c.x, y: c.y, z: c.z, yaw: Math.atan2(c.x - e.x, c.z - e.z), pitch: view === 'top' ? -Math.PI / 2 + 0.001 : Math.atan2(e.lvl - c.y, Math.hypot(e.x - c.x, e.z - c.z)) };
      return [e.x | 0, e.z | 0];
    }, [ri, view, D, E.AT || '']);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1800);
    await hideTrees(); await page.waitForTimeout(150);
    await page.screenshot({ path: `${E.OUT}/mouth_${SEED}_${ri}_${view}.png` });
    if (view === 'side') console.log(ri, k.join(','));
  }
}
console.log(logs.join('\n') || 'ok');
await browser.close();
