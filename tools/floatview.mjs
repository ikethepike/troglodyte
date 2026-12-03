// Stand where water most likely floats: the lowest ground behind a big river's banks (behind the
// levee, out past the bank, beside the next meander loop) and look toward the river at eye height,
// at normal flow and in flood. Also reports how many water samples float there (debug.waterMismatch).
//   SEED=9009 OUT=dir N=3 node tools/floatview.mjs
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 9009, N = +(process.env.N || 3);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const spots = await page.evaluate((N) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const W = WG.W(), cand = [];
  for (const r of W.rivers) for (let i = 4; i < r.length - 4; i += 3) {
    const p = r[i]; if (p.w < 6 || Math.abs(p.x) > 1800 || Math.abs(p.z) > 1800) continue;
    const a = r[i - 2], b = r[i + 2], tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / tl, nz = (b.x - a.x) / tl;
    for (const sd of [-1, 1]) for (let o = p.w + 6; o < p.reach; o += 3) {
      const x = p.x + nx * o * sd, z = p.z + nz * o * sd, h = WG.height(x, z);
      if (h < p.lvl - 0.3 && !WG.waterAt(x, z)) cand.push({ x, z, h, deficit: p.lvl - h, cx: p.x, cz: p.z, lvl: p.lvl });
    }
  }
  cand.sort((a, b) => b.deficit - a.deficit);
  const out = [];
  for (const c of cand) { if (out.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 300)) out.push(c); if (out.length >= N) break; }
  window.__spots = out;
  return out.map((c) => ({ x: c.x | 0, z: c.z | 0, groundBelowRiver: +c.deficit.toFixed(1) }));
}, N);
console.log(JSON.stringify(spots));
for (let k = 0; k < spots.length; k++) {
  for (const [label, F] of [['normal', { fast: 0, slow: 0 }], ['flood', { fast: 1.2, slow: 1.1 }]]) {
    await page.evaluate(([k, F]) => {
      const c = __spots[k]; window.__k = k; Object.assign(WG.W().flood, F, { surge: 0 }); game.env.rainAccum = 0;
      game.player.spawn(c.x, c.z, 0);
      game.debugCam = { x: c.x, y: c.h + 1.7, z: c.z, yaw: Math.atan2(-(c.cx - c.x), -(c.cz - c.z)) + Math.PI, pitch: 0.02 };
    }, [k, F]);
    await page.waitForTimeout(400);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2000);
    await page.evaluate((F) => {
      Object.assign(WG.W().flood, F);
      // now that the trees here exist: keep the camera out of trunks and brush (fan search)
      const c = __spots[window.__k], all = []; for (const a of game.colliders.map.values()) for (const q of a) if (Math.hypot(q.x - c.x, q.z - c.z) < 30) all.push(q);
      const clear = (x, z) => all.every((q) => Math.hypot(q.x - x, q.z - z) > (q.r || 0.5) + 1.8);
      if (!clear(c.x, c.z)) for (let r = 2; r < 16; r += 2) { let done = false; for (let a = 0; a < 12; a++) { const x = c.x + Math.cos(a / 12 * 6.283) * r, z = c.z + Math.sin(a / 12 * 6.283) * r; if (clear(x, z)) { c.x = x; c.z = z; c.h = WG.height(x, z); done = true; break; } } if (done) break; }
      game.debugCam = { x: c.x, y: c.h + 1.7, z: c.z, yaw: Math.atan2(-(c.cx - c.x), -(c.cz - c.z)) + Math.PI, pitch: 0.02 };
    }, F);
    await page.waitForTimeout(800);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/float_${SEED}_${k}_${label}.png` });
  }
}
console.log(logs.join('\n'));
await browser.close();
