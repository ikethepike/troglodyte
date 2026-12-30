// What the page holds, as a phone: at the title, just after "Fly Through", and after flying to three far places. A
// phone's browser kills a page that holds too much (somewhere over a gigabyte) and loads it again, which looks like a
// button that reloads the page. Counts the script's own objects, its arrays and the buffers on the graphics card (not
// textures, nor the workers, some 45 MB each), after a collection; fails over LIMIT (MB), on an error or on a reload.
//   URL=http://localhost:5199/ SEED=9009 LIMIT=850 node tools/memtest.mjs
import { launch } from './_launch.mjs';
const E = process.env, LIMIT = +(E.LIMIT || 850), b = await launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page); let bad = 0, loads = 0;
page.on('pageerror', (e) => { bad++; console.log('PAGEERROR', e.message); }); page.on('load', () => loads++);
await page.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype, M = new Map(), cur = {}, vao = new Map(); let v = null;
  const w = (n, f) => { const o = P[n]; P[n] = function (...a) { f(a); return o.apply(this, a); }; };
  w('bindVertexArray', (a) => { v = a[0]; }); w('bindBuffer', (a) => { if (a[0] === 0x8893) vao.set(v, a[1]); else cur[a[0]] = a[1]; });
  w('bufferData', (a) => M.set(a[0] === 0x8893 ? vao.get(v) : cur[a[0]], typeof a[1] === 'number' ? a[1] : a[1].byteLength)); w('deleteBuffer', (a) => M.delete(a[0]));
  window.__gpu = () => { let s = 0; for (const x of M.values()) s += x; return s; };
});
const look = async (at) => {
  await cdp.send('HeapProfiler.collectGarbage'); const h = await cdp.send('Runtime.getHeapUsage'), g = await page.evaluate(() => __gpu()), t = (h.usedSize + h.backingStorageSize + g) / 1e6;
  if (t > LIMIT) bad++; console.log(t > LIMIT ? ' FAIL ' : '  ok  ', at.padEnd(12), `${t.toFixed(0)} MB: objects ${(h.usedSize / 1e6).toFixed(0)}, arrays ${(h.backingStorageSize / 1e6).toFixed(0)}, graphics card ${(g / 1e6).toFixed(0)}`);
};
await page.goto(`${E.URL || `http://localhost:${process.env.PORT || 5199}/`}?seed=${E.SEED || 9009}&season=summer`);
await page.waitForFunction(() => window.game?.warmed, null, { timeout: 120000 }); await look('title');
await page.tap('#btnFly'); await page.waitForTimeout(3000); await look('flying');
for (let i = 0; i < 3; i++) { await page.evaluate((i) => { const L = WG.W().sites, s = L[Math.floor((i + 0.5) * L.length / 3)]; game.fly.p.set(s.x, WG.groundAt(s.x, s.z) + 60, s.z); }, i); await page.waitForTimeout(4000); }
await look('far places');
if (loads !== 1 || !await page.evaluate(() => !!game.fly)) { bad++; console.log(' FAIL  the page loaded again, or is not flying'); }
await b.close(); process.exit(bad ? 1 : 0);
