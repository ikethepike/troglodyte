// Where the browser's frame goes, not just the game's script: a Chrome trace of a walk at the display's own
// rate, the top-level slices on the page's main thread (script, style, layout, paint, commit) and the
// compositor and raster threads summed by name, per frame.   PORT=5331 SITE=ghosttown MS=8000 node tools/tracesum.mjs
import { launch } from './_launch.mjs';
import fs from 'fs';
const E = process.env, OUT = E.OUT || '/tmp/tracesum.json';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +(E.W || 1512), height: +(E.H || 900) }, deviceScaleFactor: +(E.DPR || 2) });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 });
await page.evaluate((site) => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; const s = WG.W().sites.find((q) => q.kind === site) || { x: 0, z: 0 }; game.player.spawn(s.x - 70, s.z - 70, 0); game.player.yaw = Math.atan2(70, 70) + Math.PI; }, E.SITE || 'ghosttown');
await page.waitForTimeout(4000);
await browser.startTracing(page, { path: OUT, categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'cc', 'gpu', 'viz', 'blink'] });
await page.keyboard.down('KeyW');
await page.waitForTimeout(+(E.MS || 8000));
await page.keyboard.up('KeyW');
await browser.stopTracing();
await browser.close();
const ev = JSON.parse(fs.readFileSync(OUT, 'utf8')).traceEvents;
const tname = {}; for (const e of ev) if (e.ph === 'M' && e.name === 'thread_name') tname[e.pid + ':' + e.tid] = e.args.name;
const frames = ev.filter((e) => e.name === 'AnimationFrame::Render' || e.name === 'BeginMainThreadFrame' || e.name === 'FireAnimationFrame').length || 1;
const sum = {};
// top-level complete slices only (nested ones are inside their parent's time)
const byThread = {};
for (const e of ev) if (e.ph === 'X' && e.dur) (byThread[e.pid + ':' + e.tid] ||= []).push(e);
for (const [k, list] of Object.entries(byThread)) {
  const tn = tname[k] || k; if (!/CrRendererMain|Compositor|Raster|VizCompositor|CrGpuMain|DrmThread|ThreadPool/.test(tn)) continue;
  list.sort((a, b) => a.ts - b.ts);
  let end = -1;
  for (const e of list) { if (e.ts < end) continue; end = e.ts + e.dur; const key = tn.replace(/\d+$/, '') + ' ' + e.name; sum[key] = (sum[key] || 0) + e.dur / 1000; }
}
const secs = +(E.MS || 8000) / 1000;
console.log('ms per second of walking (top-level slices):');
for (const [k, v] of Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 28)) console.log((v / secs).toFixed(1).padStart(8), k);
