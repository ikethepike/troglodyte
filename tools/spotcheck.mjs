// Drop the player (not a free camera) at random places, weighted toward where things meet — stream
// banks, roads, homeplaces — face a random way, and photograph what they'd see. Logs, per spot, where
// the player stands against the drawn ground and the water, to catch what a person would notice.
//   SEED=9009 N=8 SEASON=autumn TIME=0.4 OUT=dir node tools/spotcheck.mjs
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 9009, N = +(process.env.N || 8);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text()); });
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate((t) => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = +t; }, process.env.TIME || 0.4);
for (let k = 0; k < N; k++) {
  const s = await page.evaluate((k) => {
    const W = WG.W(); let rnd = 1000 + k * 7919; const R = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < k * 3; i++) R();
    let x, z; const pick = R();
    if (pick < 0.45) { const r = W.rivers[(R() * W.rivers.length) | 0], p = r[(R() * r.length) | 0]; const o = (p.w + 3 + R() * 25) * (R() < 0.5 ? -1 : 1); x = p.x + o * 0.7; z = p.z + o * 0.7; }
    else if (pick < 0.7 && W.roads?.length) { const r = W.roads[(R() * W.roads.length) | 0], p = r[(R() * r.length) | 0]; x = p.x + (R() - 0.5) * 6; z = p.z + (R() - 0.5) * 6; }
    else { const st = W.sites[(R() * W.sites.length) | 0]; x = st.x + (R() - 0.5) * 50; z = st.z + (R() - 0.5) * 50; }
    x = Math.max(-1990, Math.min(1990, x)); z = Math.max(-1990, Math.min(1990, z));
    game.debugCam = null; game.player.spawn(x, z, R() * 6.283); game.player.pitch = -0.05;
    return { x: x | 0, z: z | 0 };
  }, k);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const d = await page.evaluate(() => {
    const p = game.player.pos, w = WG.waterAt(p.x, p.z), g = WG.groundAt(p.x, p.z);
    const near = WG.W().sites.map((s) => [Math.hypot(s.x - p.x, s.z - p.z), s.kind]).sort((a, b) => a[0] - b[0])[0];
    return { feet: +(p.y - g).toFixed(2), water: w ? +(w.level - g).toFixed(2) : null, swim: !!game.player.swimming, near: `${near[1]}@${near[0] | 0}`, road: +WG.roadDist(p.x, p.z).toFixed(1), river: +WG.riverAt(p.x, p.z).d.toFixed(1) };
  });
  await page.screenshot({ path: `${OUT}/spot_${SEED}_${k}.png` });
  console.log(k, JSON.stringify({ ...s, ...d }));
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
