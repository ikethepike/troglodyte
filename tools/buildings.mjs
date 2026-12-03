// A look at every kind of building in a world: one photograph per site (trees left out), so a roof
// on upside down or a wall in the air shows at a glance.   SEED=9009 OUT=dir node tools/buildings.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const sites = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const seen = {}, out = [];
  for (const s of WG.W().sites) { const k = s.kind; if (!['homestead', 'ghosttown', 'town', 'shack', 'still', 'camp', 'mill', 'lookout', 'start', 'quarry'].includes(k)) continue; seen[k] = (seen[k] || 0) + 1; if (seen[k] <= (k === 'homestead' ? 3 : 1)) out.push({ k: k + seen[k], x: s.x, z: s.z, r: k === 'ghosttown' ? 40 : k === 'town' ? 34 : 20 }); }
  return out;
});
for (const s of sites) {
  await page.evaluate((s) => {
    const a = 0.8, cx = s.x + Math.cos(a) * s.r, cz = s.z + Math.sin(a) * s.r;
    game.player.spawn(cx, cz, 0);
    const gy = WG.groundAt(s.x, s.z), cy = Math.max(WG.groundAt(cx, cz), gy) + s.r * 0.45;
    game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - s.x, cz - s.z), pitch: Math.atan2(gy + 2 - cy, s.r) };
  }, s);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry)) o.visible = false; }); document.getElementById('hud')?.classList.add('hidden'); });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${E.OUT}/bld_${s.k}.png` });
}
console.log(sites.map((s) => s.k).join(' '));
await browser.close();
