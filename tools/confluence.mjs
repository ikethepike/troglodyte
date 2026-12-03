// Confluences from straight above (trees left out): how tributaries meet the bigger river.
//   SEED=9009 N=3 OUT=dir node tools/confluence.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, N = +(E.N || 3);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const list = await page.evaluate((N) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.5; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const W = WG.W(), out = [];
  W.rivers.forEach((r, ri) => {
    const e = r[r.length - 1], q = WG.riverAt(e.x + 0.01, e.z + 0.01);
    if (r.length < 30 || Math.abs(e.x) > 1800 || Math.abs(e.z) > 1800) return;
    // the receiving river at the mouth
    let rv = null, bd = 1e9; W.rivers.forEach((r2, rj) => { if (rj === ri) return; for (const p of r2) { const d = Math.hypot(p.x - e.x, p.z - e.z); if (d < bd) { bd = d; rv = p; } } });
    if (!rv || bd > rv.w + 10) return;
    out.push({ ri, x: e.x, z: e.z, wT: +r[r.length - 5].w.toFixed(1), wR: +rv.w.toFixed(1), lvlT: +r[r.length - 5].lvl.toFixed(2), lvlR: +rv.lvl.toFixed(2) });
  });
  out.sort((a, b) => b.wR * b.wT - a.wR * a.wT);
  return out.slice(0, N);
}, N);
console.log(JSON.stringify(list));
for (const [k, c] of list.entries()) {
  await page.evaluate((c) => { game.player.spawn(c.x + 30, c.z + 30, 0); game.debugCam = { x: c.x, y: c.lvlR + 75, z: c.z + 0.01, yaw: 0, pitch: -Math.PI / 2 + 0.001 }; }, c);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); for (const k of Object.keys(F.far || {})) tg.add(F.far[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry)) o.visible = false; }); game.ui.hide(); });
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${E.OUT}/conf_${SEED}_${k}.png` });
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
