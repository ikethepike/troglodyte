// Where one rock meets another: finds, in the steep ground of a world, the best place to see each kind of contact and
// photographs it. PAIRS: which (thrust, granite, green, lime, coal, mud); D: how far off to stand.
//   SEED=9009 PAIRS=thrust,lime OUT=dir node tools/contactview.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT || '.', D = +(E.D || 8);
const browser = await launch(), page = await browser.newPage({ viewport: { width: 720, height: 405 } });
let bad = 0; const say = (t) => { if (bad++ < 5) console.log(t.slice(0, 1200)); }; page.on('pageerror', (e) => say('PAGEERROR ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') say(m.text()); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const found = await page.evaluate((only) => {
  game.newGame(); game.ui.hide(); game.godMode = true; document.head.insertAdjacentHTML('beforeend', '<style>body > *:not(#c), body > *:not(#c) * { visibility: hidden !important }</style>'); game.env.time = 0.45; game.env.setWeatherTarget?.('clear'); Object.assign(game.env.weather, game.env.target);
  const G = WG.GEO(), near = { thrust: (x, z, h, c) => Math.abs(c), granite: (x, z, h, c) => (c < -8 ? Math.abs(G.coreAt(x, z, h) + 0.18) * 400 : 99), green: (x, z, h, c) => (c < -8 ? Math.abs(G.coreAt(x, z, h) - 0.3) * 400 : 99),
    lime: (x, z, h, c) => (c > 8 ? Math.abs(G.bedAt(x, z, h, c) - 12) : 99), coal: (x, z, h, c) => (c > 8 ? Math.abs(G.bedAt(x, z, h, c) - 45.5) : 99), mud: (x, z, h, c) => (c > 8 && G.bedAt(x, z, h, c) < 11 ? Math.abs(G.mudAt(x, z) - 0.05) * 60 : 99) };
  const best = {}; let s = 5; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 45000; t++) {
    const x = (R() * 2 - 1) * (WG.HALF - 148), z = (R() * 2 - 1) * (WG.HALF - 148), h = WG.height(x, z), gx = (WG.height(x + 1.5, z) - h) / 1.5, gz = (WG.height(x, z + 1.5) - h) / 1.5, sl = Math.hypot(gx, gz);
    if (sl < 1.3 || WG.nearestWaterDist(x, z) < 16 || WG.W().sites.some((q) => Math.hypot(q.x - x, q.z - z) < 45)) continue;
    const c = G.contact(x, z, h); for (const k in near) { const d = near[k](x, z, h, c); if (d > 3) continue; const sc = Math.min(sl, 2.5) - d * 0.5; if (!best[k] || sc > best[k].sc) best[k] = { sc, x, z, h, d, ux: gx / sl, uz: gz / sl }; }
  }
  return Object.fromEntries(Object.entries(best).filter(([k]) => !only || only.split(',').includes(k)));
}, E.PAIRS);
for (const [k, p] of Object.entries(found)) {
  await page.evaluate(([p, d]) => {
    const x = p.x - p.ux * d, z = p.z - p.uz * d; game.player.spawn(x, z, 0); window.chunksFor = p;
    const y = Math.max(WG.groundAt(x, z) + 2, p.h - 1); game.debugCam = { x, y, z, yaw: Math.atan2(-p.ux, -p.uz), pitch: Math.atan2(p.h - y, d) }; game.flora && (game.chunks.pool ? 0 : 0);
  }, [p, D]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.9 && game.chunks.pending === 0, null, { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => new Promise((ok) => { const t = game.time + 1.4, f = () => (game.time > t ? ok() : setTimeout(f, 60)); f(); }));
  await page.screenshot({ path: `${OUT}/contact_${SEED}_${k}.png` }); console.log(k, `${p.x | 0},${p.z | 0}`, 'off by', p.d.toFixed(2));
}
console.log(bad ? `${bad} errors` : 'no errors'); await browser.close();
