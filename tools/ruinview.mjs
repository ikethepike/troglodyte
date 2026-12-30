// look at the works people left behind (world/ruins.js) in one world, each from a few sides:
//   SEED=3 OUT=dir [ONLY=reservoir,cokeovens,tipple,out,cellar] [DIST=20] [UP=8] [ANG=0.6,2.6] [IN=1: from inside, eye height] node tools/ruinview.mjs
import { launch } from './_launch.mjs';
const { OUT, SEED = 3, SEASON = 'summer', ONLY = '' } = process.env;
const browser = await launch(), page = await browser.newPage({ viewport: { width: 1100, height: 640 } }), logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 5).join('\n')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('console: ' + m.text()); });
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=${SEASON}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 180000 }).catch((e) => logs.push(String(e).slice(0, 200)));
if (logs.length) { console.log(logs.slice(0, 5).join('\n')); }
await page.evaluate(() => { game.newGame(); game.ui.hide(); document.getElementById('hud').style.opacity = 0; game.godMode = true; game.env.time = 0.45; });
const list = await page.evaluate(() => {
  const W = WG.W(), K = ['reservoir', 'splashdam', 'cokeovens', 'schoolhouse', 'factory', 'tobaccobarn', 'carbank', 'fallenbridge', 'cablecar', 'homestead', 'ghosttown', 'shack', 'mill'], L = W.sites.filter((s) => K.includes(s.kind)).map((s) => ({ n: s.kind, x: s.x, z: s.z, yaw: s.yaw }));
  for (const M of W.mines || []) if (M.tipple) L.push({ n: 'tipple', x: M.tipple.x, z: M.tipple.z, yaw: 0 });
  for (const B of W.roadBridges || []) if (B.out) L.push({ n: 'out', x: B.x, z: B.z, yaw: Math.atan2(B.ux, B.uz) });
  for (const s of game.shelters) if (s.r === 1.3) L.push({ n: 'cellar', x: s.x, z: s.z, yaw: 0 });
  return L;
});
console.log('seed', SEED, list.map((l) => `${l.n}@${Math.round(l.x)},${Math.round(l.z)}`).join(' '));
const seen = {};
for (const s of list) {
  if (ONLY && !ONLY.split(',').includes(s.n)) continue; if (seen[s.n]) continue; seen[s.n] = 1;
  const big = { reservoir: 46, fallenbridge: 34, cablecar: 34, cokeovens: 22, factory: 30, out: 20, cellar: 9, carbank: 13, homestead: 17, shack: 12 }[s.n] || 19, D = +(process.env.DIST || big), up = +(process.env.UP || D * 0.42);
  for (const [i, a0] of (process.env.ANG || '0.5,2.4').split(',').entries()) {
    await page.evaluate(([s, D, up, a]) => {
      const x = s.x + Math.sin(s.yaw + a) * D, z = s.z + Math.cos(s.yaw + a) * D, W = WG.W(), h = s.n === 'reservoir' ? W.reservoir.level - 2 : WG.height(s.x, s.z) + 1.5, y = Math.max(WG.height(x, z) + 2, h + up);
      game.player.spawn(x, z, 0); game.debugCam = { x, y, z, yaw: Math.atan2(x - s.x, z - s.z), pitch: -Math.atan2(y - h, D) };
    }, [s, D, up, +a0]);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
    const gr = await page.evaluate(() => { const O = game.overgrowth, t = performance.now(); for (let k = 0; k < 4000; k++) { O.tick = 11; O.update(30); if (!O.job && O.tick === 12) { O.tick = 11; const n = O.grown.size; O.update(0); if (O.grown.size === n && !O.job) break; } } O.stale = true; O.update(1); return [O.count, O.grown.size, Math.round(performance.now() - t)]; });
    if (!i) console.log(s.n, 'growth (pieces, buildings, ms)', gr.join(' '));
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${OUT}/ruin_${SEED}_${s.n}_${i}.jpg`, type: 'jpeg', quality: 80 });
  }
}
console.log(logs.slice(0, 8).join('\n') || 'no errors');
await browser.close();
