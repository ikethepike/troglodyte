import { chromium } from 'playwright';
const OUT = process.env.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(`http://localhost:5199/?seed=${process.env.SEED || 4242}&season=winter`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
const r = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.ice = 12;
  // a quarry pond or a lake
  const W = WG.W(); const q = (W.quarries || []).find((q) => q.level !== null);
  const L = q ? { x: q.x, z: q.z, level: q.level } : null;
  if (!L) return 'no pond';
  game.player.spawn(L.x + 12, L.z + 12, Math.atan2(1, 1));
  game.player.pos.y = L.level + 0.1;
  return { ...L, ice: game.env.ice };
});
console.log(JSON.stringify(r));
await page.waitForTimeout(3000);
const st = await page.evaluate(() => { const P = game.player; const s = game.surfaceInfo(P.pos.x, P.pos.z, P.pos.y); return { y: P.pos.y.toFixed(2), ground: s.ground.toFixed(2), ice: s.ice, wet: P.wet, swim: P.swimming }; });
console.log('on ice', JSON.stringify(st));
await page.screenshot({ path: `${OUT}/ice.png` });
console.log(logs.join('\n') || 'no errors');
await browser.close();
