// eye-level tour of natural features; each stop picks a spot from the world data
import { chromium } from 'playwright';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 90000 });
await page.evaluate((t) => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = +t; }, process.env.TIME || 0.42);
const stops = {
  river: `(() => { const W = WG.W(); const t = W.rivers.reduce((b, r) => Math.max(...r.map(p => p.area)) > (b ? Math.max(...b.map(p => p.area)) : 0) ? r : b); const p = t[Math.floor(t.length * 0.4)], q = t[Math.floor(t.length * 0.4) + 3]; const nx = -(q.z - p.z), nz = q.x - p.x, l = Math.hypot(nx, nz); return { x: p.x + nx / l * (p.w + 6), z: p.z + nz / l * (p.w + 6), lx: p.x - nx / l * 20, lz: p.z - nz / l * 20 }; })()`,
  meadow: `(() => { const W = WG.W(); for (let k = 0; k < W.open.length; k += 97) if (W.open[k] > 200) { const x = -2048 + (k % 512 + 0.5) * 8, z = -2048 + (Math.floor(k / 512) + 0.5) * 8; return { x: x - 25, z: z - 25, lx: x, lz: z }; } })()`,
  summit: `(() => { const W = WG.W(); let bk = 0; for (let k = 0; k < W.H.length; k++) if (W.H[k] > W.H[bk]) bk = k; const x = -2048 + (bk % 512 + 0.5) * 8, z = -2048 + (Math.floor(bk / 512) + 0.5) * 8; return { x, z, lx: x + 50, lz: z + 30 }; })()`,
  ghosttown: `(() => { const s = WG.W().sites.find(s => s.kind === 'ghosttown'); return { x: s.x + 3, z: s.z + 3, lx: s.x + 40, lz: s.z }; })()`,
  sink: `(() => { const k = WG.W().sinks.sort((a, b) => b.r - a.r)[0]; return { x: k.x - k.r * 1.6, z: k.z - k.r * 1.6, lx: k.x, lz: k.z }; })()`,
  bridge: `(() => { const b = WG.W().bridge; if (!b) return null; const ax = -b.dz, az = b.dx, sp = b.w * 1.15 + 12; return { x: b.x - ax * sp + b.dx * 14, z: b.z - az * sp + b.dz * 14, lx: b.x, lz: b.z }; })()`,
};
for (const name of (process.env.STOPS || Object.keys(stops).join(',')).split(',')) {
  const s = await page.evaluate(stops[name]);
  if (!s) { console.log('no', name); continue; }
  await page.evaluate((s) => { game.player.spawn(s.x, s.z, Math.atan2(-(s.lx - s.x), -(s.lz - s.z))); game.player.pitch = -0.02; game.debugCam = null; }, s);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2800);
  await page.screenshot({ path: `${OUT}/tour_${name}.png` });
  console.log(name, Math.round(s.x), Math.round(s.z));
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
