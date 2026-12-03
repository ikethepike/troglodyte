// Screenshot a set of eye-level forest views for a given seed and season.
// URL=http://localhost:5199/ OUT=dir SEED=1234 SEASON=summer node tools/views.mjs
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242, SEASON = process.env.SEASON || 'summer';
const TIME = +(process.env.TIME || 0.42);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error') logs.push('console: ' + m.text()); });
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
await page.goto(`${process.env.URL || 'http://localhost:5199/'}?seed=${SEED}&season=${SEASON}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 90000 });
await page.evaluate((t) => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = t; game.events && (game.events.paused = true); }, TIME);
await page.waitForTimeout(1000);
// pick viewpoints: dense forest, a creek, a ridge, a meadow edge
const spots = await page.evaluate(() => {
  const { W, height, waterAt } = window.WG;
  const out = [];
  const S = game.player.pos;
  let rng = 7;
  const r = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
  const want = { forest: 2, creek: 1, ridge: 1 };
  for (let n = 0; n < 4000 && Object.values(want).some((v) => v > 0); n++) {
    const x = S.x + (r() - 0.5) * 900, z = S.z + (r() - 0.5) * 900;
    if (Math.abs(x) > 1900 || Math.abs(z) > 1900) continue;
    const info = {}; game.sampleInfo?.(x, z, info);
    const k = ((Math.floor((z + 2048) / 8)) * 512 + Math.floor((x + 2048) / 8));
    const tpi = W().tpi[k], m = W().moist[k];
    const wd = waterAt(x, z);
    const near = waterAt(x + 9, z) || waterAt(x - 9, z) || waterAt(x, z + 9);
    if (want.creek > 0 && !wd && near && near.w < 6) { want.creek--; out.push({ kind: 'creek', x, z }); continue; }
    if (wd || near) continue;
    if (want.ridge > 0 && tpi > 9) { want.ridge--; out.push({ kind: 'ridge', x, z }); continue; }
    if (want.forest > 0 && tpi < -2 && m > 0.45) { want.forest--; out.push({ kind: 'forest', x, z }); continue; }
  }
  return out;
});
console.log(JSON.stringify(spots.map((s) => [s.kind, Math.round(s.x), Math.round(s.z)])));
let i = 0;
for (const s of spots) {
  await page.evaluate((s) => { game.player.spawn(s.x, s.z, 0); }, s);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2200);
  for (const yaw of [0, 2.1]) {
    await page.evaluate((y) => { game.player.yaw = y; game.player.pitch = 0.02; }, yaw);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/v${i}_${s.kind}_${yaw}.png` });
  }
  const info = await page.evaluate(() => ({ gpu: game.post.gpuMs?.toFixed(2), calls: game.post.stats?.calls, tris: game.post.stats?.tris }));
  console.log(s.kind, JSON.stringify(info));
  i++;
}
console.log(logs.slice(0, 20).join('\n') || 'no errors');
await browser.close();
