import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:5199/?seed=4242&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await page.waitForTimeout(4000);
console.log(await page.evaluate(() => {
  const o = { near: 0, mid: 0, far: 0, detail: 0, nearTypes: 0, chunks: game.chunks.chunks.size, sceneChildren: game.scene.children.length };
  for (const c of game.chunks.chunks.values()) { if (c.tier) o[c.tier] += c.trees.length; if (c.detail) o.detail += c.detail.length; }
  const cam = game.camera; const fr = new (game.camera.constructor.prototype.constructor === undefined ? Object : Object)();
  let inst = 0, tris = 0; const byType = {};
  game.scene.traverse((m) => { if (m.isInstancedMesh && m.visible) { inst++; const t = m.userData.type; byType[t] = (byType[t] || 0) + m.count; } });
  o.instancedMeshes = inst;
  o.instances = byType;
  return JSON.stringify(o);
}));
await browser.close();
