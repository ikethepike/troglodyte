import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
await page.goto(`http://localhost:5199/?seed=31337&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; });
for (let lap = 0; lap < 4; lap++) {
  for (let i = 0; i < 8; i++) {
    await page.evaluate((i) => { const a = i * 0.8, r = 900; game.player.spawn(Math.cos(a) * r, Math.sin(a) * r, a); }, i);
    await page.waitForTimeout(1500);
  }
  const m = await page.evaluate(() => { gc(); return { heap: Math.round(performance.memory.usedJSHeapSize / 1e6), geos: game.renderer.info.memory.geometries, tex: game.renderer.info.memory.textures, chunks: game.chunks.chunks.size, blocks: game.chunks.blocks.size, colliders: game.colliders.map.size, inter: game.interactables.map.size, scene: game.scene.children.length }; });
  console.log('lap', lap, JSON.stringify(m));
}
await browser.close();
