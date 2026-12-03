// Find placed things of a kind and photograph them where they stand: for each type in TYPES, the player is
// moved about the world (the start, each homeplace and coal camp, beaver ponds, then random points) until
// a loaded chunk holds one; the camera then stands DIST m off it at eye height (or UP m above) looking at it.
//   TYPES=rub,claws,oldstump SEED=9009 SEASON=autumn OUT=dir node tools/findview.mjs   (N=2 shots of each)
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, TYPES = (E.TYPES || 'rub').split(','), N = +(E.N || 1);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +(E.W || 960), height: +(E.H || 600) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate((t) => {
  game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  game.godMode = true; game.env.time = +t; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  game.fauna.update = () => {};
}, E.TIME || 0.45);
if (E.CLEAN) await page.evaluate(() => { game.post.uniforms.uInk.value = 0.05; game.post.uniforms.uColorMix.value = 0.9; });
// per type: [distance, camera height over it, aim height]
const FRAME = { claws: [2.6, 2.2, 2.1], claws_o: [2.6, 2.2, 2.1], rub: [2.2, 1.3, 0.7], scrape: [3, 2.2, 0.2], scratching: [4, 2.8, 0.1], bvstump: [2, 1.3, 0.2], bvlog: [3.5, 1.8, 0.2], tornlog: [3.5, 2, 0.2], oldstump: [3.2, 1.8, 0.6], chestnut: [11, 2, 5], fencewire: [5, 1.6, 0.8], apple: [7, 1.8, 2], sumac: [4.5, 1.7, 1.2], cedar: [6, 1.7, 2.2], broomsedge: [3, 1.5, 0.4], logjam: [8, 3, 0.5], wrack: [3, 1.8, 0.1] };
const settle = async () => { await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {}); await page.waitForTimeout(600); };
for (const type of TYPES) {
  let shots = 0;
  const W = await page.evaluate(() => { const W = WG.W(); return [...W.sites.filter((s) => /homestead|ghosttown|shack|beaver|mill/.test(s.kind)).map((s) => [s.x, s.z]), ...(W.mines || []).map((m) => [m.x, m.z])]; });
  const spots = [...W];
  for (let i = 0; i < 30; i++) spots.push([(Math.sin(i * 12.9898) * 0.5) * 3400, (Math.sin(i * 78.233) * 0.5) * 3400]);
  for (const [sx, sz] of spots) {
    if (shots >= N) break;
    await page.evaluate(([x, z]) => { game.player.spawn(x, z, 0); game.debugCam = null; }, [sx, sz]);
    await settle();
    const hits = await page.evaluate((type) => {
      const out = [], P = game.player.pos;
      for (const c of game.chunks.chunks.values()) { const it = c.data?.inst?.[type]; if (!it) continue; for (let i = 0; i < it.m.length; i += 16) if (it.m[i + 15]) out.push({ x: it.m[i + 12], y: it.m[i + 13], z: it.m[i + 14], d: Math.hypot(it.m[i + 12] - P.x, it.m[i + 14] - P.z) }); }
      return out.sort((a, b) => a.d - b.d).slice(0, 8);
    }, type);
    for (const h of hits) {
      if (shots >= N) break;
      await page.evaluate(([h, D, UP, A, LY]) => {
        // the side with the most open ground between (fewest trunks in the way)
        let best = 0, bs = 1e9;
        for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283 + A; let n = 0; for (let t = 1; t < D; t += 0.8) game.colliders.query(h.x + Math.cos(a) * t, h.z + Math.sin(a) * t, 0.5, (c) => { if (c.kind === 0) n++; }); if (n < bs) { bs = n; best = a; } }
        const cx = h.x + Math.cos(best) * D, cz = h.z + Math.sin(best) * D, cy = Math.max(game.groundY(cx, cz) + 1.6, h.y + UP), ly = h.y + LY;
        game.player.spawn(cx, cz, 0);
        game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - h.x, cz - h.z), pitch: Math.atan2(ly - cy, D) };
      }, [h, +(E.DIST || FRAME[type]?.[0] || 4), +(E.UP || FRAME[type]?.[1] || 1.6), +(E.ANG || 0), +(E.LY || FRAME[type]?.[2] || 0.6)]);
      await settle(); await page.waitForTimeout(900);
      await page.screenshot({ path: `${E.OUT}/find_${type}_${shots}.png` });
      console.log(type, shots, Math.round(h.x), Math.round(h.z));
      shots++;
      break;
    }
  }
  if (!shots) console.log(type, 'none found');
}
console.log(logs.slice(0, 8).join('\n') || 'ok');
await browser.close();
