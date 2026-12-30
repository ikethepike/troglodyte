import { launch } from './_launch.mjs';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=4242&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await page.waitForTimeout(4000);
console.log(await page.evaluate(() => {
  const o = { chunks: game.chunks.chunks.size, sceneChildren: game.scene.children.length, pool: game.chunks.pool.stats };
  let inst = 0, tris = 0; const byType = {};
  game.scene.traverse((m) => { if (m.isInstancedMesh && m.visible) { inst++; const t = m.userData.type; byType[t] = (byType[t] || 0) + m.count; } });
  o.instancedMeshes = inst;
  o.instances = byType;
  return JSON.stringify(o);
}));
await browser.close();
