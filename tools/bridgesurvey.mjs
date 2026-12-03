// Every place a road, the railroad or a path meets water, and what carries it over: the stream's width,
// the bed's height over normal water and over a big flood, the span, and what is built there.
//   SEEDS=9009,1001 node tools/bridgesurvey.mjs
import { chromium } from 'playwright';
const E = process.env, SEEDS = (E.SEEDS || '9009,1001,2002,3003,4004,5005').split(',');
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const SEED of SEEDS) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:5199/?seed=${SEED}&season=summer`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  const R = await page.evaluate(() => {
    game.newGame();
    const W = WG.W(), big = { fast: 1, slow: 1 };
    const flooded = (x, z) => { const s = W.flood; W.flood = big; const w = WG.waterAt(x, z); W.flood = s; return w ? w.level : null; };
    // walk a line, find where it crosses stream channels (centre line within w of the line)
    const cross = (L, tag) => {
      const out = [];
      for (let i = 0; i < L.length - 1; i++) {
        const a = L[i], b = L[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z);
        for (let t = 0; t < len; t += 1) {
          const x = a.x + (b.x - a.x) * t / len, z = a.z + (b.z - a.z) * t / len, q = WG.riverAt(x, z);
          if (q.d > -q.w * 0.5 || q.pool) continue;
          const last = out[out.length - 1];
          if (last && last.ri === q.ri && Math.abs(last.i - q.i) < 12) continue;
          const h = (a.h ?? 0) + ((b.h ?? 0) - (a.h ?? 0)) * t / len, fl = flooded(x, z);
          out.push({ tag, ri: q.ri, i: q.i, x: x | 0, z: z | 0, w: +(q.w * 2).toFixed(1), over: +(h - q.lvl).toFixed(1), overFlood: fl ? +(h - fl).toFixed(1) : null, tun: a.tun || b.tun ? 1 : 0, ford: (W.fords || []).some((f) => Math.hypot(f.x - x, f.z - z) < 25) ? 1 : 0, bridge: W.bridge && Math.hypot(W.bridge.x - x, W.bridge.z - z) < 40 ? 1 : 0 });
        }
      }
      return out;
    };
    const roads = W.roads.flatMap((L) => cross(L, 'road'));
    const rail = W.rail ? cross(W.rail, 'rail') : [];
    // the rail's trestles: runs where the bed stands over 0.3 m above the drawn ground
    const tr = []; let run = null, along = 0;
    for (let i = 0; i < (W.rail || []).length - 1; i++) {
      const a = W.rail[i], b = W.rail[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), over = a.h - WG.groundAt(a.x, a.z);
      if (over > 0.3 && !a.tun) { if (!run) run = { x: a.x | 0, z: a.z | 0, len: 0, max: 0 }; run.len += L; run.max = Math.max(run.max, over); }
      else if (run) { if (run.len > 6) tr.push({ ...run, len: Math.round(run.len), max: +run.max.toFixed(1) }); run = null; }
      along += L;
    }
    const B = W.bridge ? { w: +(W.bridge.w * 2).toFixed(1), lvl: +W.bridge.lvl.toFixed(1), flood: +(flooded(W.bridge.x, W.bridge.z) - W.bridge.lvl).toFixed(1) } : null;
    const bigRiver = Math.max(...W.rivers.map((r) => Math.max(...r.map((p) => p.w)))) * 2;
    return { roads, rail, tr, B, bigRiver: +bigRiver.toFixed(1), crossings: (W.crossings || []).length, fords: (W.fords || []).length };
  });
  const hist = (L, f) => { const o = {}; for (const c of L) { const k = f(c); o[k] = (o[k] || 0) + 1; } return JSON.stringify(o); };
  const wb = (c) => (c.w < 2 ? '<2m' : c.w < 5 ? '2-5m' : c.w < 12 ? '5-12m' : '12m+');
  console.log(`== seed ${SEED}: big river ${R.bigRiver} m wide; ${R.fords} fords, ${R.crossings} log/stone crossings; swinging bridge ${JSON.stringify(R.B)}`);
  console.log(`  road crossings ${R.roads.length} by width ${hist(R.roads, wb)}; at a ford ${R.roads.filter((c) => c.ford).length}, at the bridge ${R.roads.filter((c) => c.bridge).length}`);
  console.log(`    ${R.roads.filter((c) => c.w >= 2).map((c) => `${c.w}m over ${c.over} (flood ${c.overFlood})${c.ford ? ' FORD' : ''}${c.bridge ? ' BRIDGE' : ''}`).join('; ')}`);
  console.log(`  rail crossings ${R.rail.length} by width ${hist(R.rail, wb)}: ${R.rail.map((c) => `${c.w}m over ${c.over} (flood ${c.overFlood})${c.tun ? ' tunnel' : ''}`).join('; ')}`);
  console.log(`  rail trestles ${R.tr.length}: ${R.tr.map((t) => `${t.len}m max ${t.max}m`).join('; ')}`);
  await page.close();
}
await browser.close();
