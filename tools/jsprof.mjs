// Where the frame's JavaScript goes: every system's update() timed over a few hundred frames of play
// (CPU side only; the headless GPU says nothing true about drawing). PORT=5199 node tools/jsprof.mjs
import { launch } from './_launch.mjs';
const browser = await launch(), page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}`);
await page.waitForTimeout(9000);
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await page.waitForTimeout(6000);
const out = await page.evaluate(async () => {
  const T = {}, names = ['env', 'chunks', 'eco', 'birds', 'work', 'folk', 'far', 'beacons', 'forage', 'hatch', 'fire', 'fauna', 'creatures', 'nature', 'audio', 'nav', 'post', 'player', 'tracks', 'ui', 'hotbar'];
  for (const n of names) { const o = game[n]; if (!o) continue; for (const m of ['update', 'tick', 'render']) { if (typeof o[m] !== 'function') continue; const f = o[m].bind(o), k = n + '.' + m; T[k] = { ms: 0, max: 0, n: 0 }; o[m] = (...a) => { const t = performance.now(), r = f(...a), d = performance.now() - t; T[k].ms += d; T[k].n++; if (d > T[k].max) T[k].max = d; return r; }; } }
  let frames = 0; const t0 = performance.now();
  await new Promise((r) => { const step = () => { if (++frames >= 60) r(); else requestAnimationFrame(step); }; requestAnimationFrame(step); });
  const rows = Object.entries(T).filter(([, v]) => v.n).map(([k, v]) => [k, +(v.ms / frames).toFixed(3), +v.max.toFixed(1)]).sort((a, b) => b[1] - a[1]);
  return { frameMs: +((performance.now() - t0) / frames).toFixed(1), rows };
});
console.log(`frame ${out.frameMs} ms (headless)`); for (const [k, a, m] of out.rows) console.log(k.padEnd(18), String(a).padStart(8), 'ms/frame   worst', m);
await browser.close();
