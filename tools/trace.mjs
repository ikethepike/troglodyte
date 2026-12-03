// capture a Chrome trace while walking and list the longest slices
import { chromium } from 'playwright';
import fs from 'fs';
const OUT = process.env.OUT || '/tmp/trace.json';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const page = await browser.newPage({ viewport: { width: 1512, height: 900 }, deviceScaleFactor: 2 });
await page.goto(`http://localhost:5199/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed && window.game.chunks.loadedFraction() > 0.9, null, { timeout: 90000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.42; game.player.yaw = 0.8; });
await page.waitForTimeout(1500);
await browser.startTracing(page, { path: OUT, categories: ['devtools.timeline', 'gpu', 'disabled-by-default-v8.gc'] });
await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
await page.waitForTimeout(+(process.env.MS || 10000));
await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
await browser.stopTracing();
await browser.close();
const ev = JSON.parse(fs.readFileSync(OUT, 'utf8')).traceEvents;
const long = ev.filter((e) => e.ph === 'X' && e.dur > 40000).sort((a, b) => b.dur - a.dur).slice(0, 30);
for (const e of long) console.log((e.dur / 1000).toFixed(0) + 'ms', e.name, e.cat, e.tid, JSON.stringify(e.args?.data?.functionName || e.args?.data?.url || e.args?.data?.type || '').slice(0, 80));
