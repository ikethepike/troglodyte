// toggle layers and read the GPU timer to see what the frame costs
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: +(process.env.W || 1512), height: +(process.env.H || 900) }, deviceScaleFactor: +(process.env.DPR || 2) });
await page.goto(`http://localhost:5199/?seed=${process.env.SEED || 4242}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed && window.game.chunks.loadedFraction() > 0.9, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.player.yaw = 0.8; game.adaptResolution = () => {}; game.post.setScale(1); });
await page.waitForTimeout(3000);
const sample = async (label, code) => {
  await page.evaluate(code);
  await page.waitForTimeout(1800);
  const r = await page.evaluate(() => { game.post.gpuMs = -1; return null; });
  await page.waitForTimeout(1200);
  const g = await page.evaluate(() => [game.post.gpuMs.toFixed(2), game.post.stats.calls, (game.post.stats.tris / 1e6).toFixed(2), game.post.rt.width + 'x' + game.post.rt.height]);
  console.log(label.padEnd(28), 'gpu', g[0], 'ms  draws', g[1], ' tris', g[2] + 'M', g[3]);
};
const vis = (pred, v) => `game.scene.traverse((o) => { if (o.isInstancedMesh && (${pred})(o.userData.type || '')) o.visible = ${v}; })`;
await sample('baseline', '0');
await sample('scale 0.5 (quarter px)', 'game.post.setScale(0.5)');
await sample('scale 1, no point lights', 'game.post.setScale(1); game.lightPool.forEach((l) => l.visible = false); game.player.torchLight.visible = false;');
await sample('+ no alphaTest', "game.scene.traverse((o) => { if (o.isInstancedMesh && o.material.alphaTest) { o.material.alphaTest = 0; o.material.needsUpdate = true; } })");
await browser.close();
