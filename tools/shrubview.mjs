// The shrubs, one kind at a time: the nearest of each, from D metres off, as it stands in the woods or (ALONE=1) with
// everything else that grows left out.   PORT=5199 OUT=dir TYPES=rhodo,laurel D=1.5,4,12 SEASON=summer ALONE=1 TIME=0.45 node tools/shrubview.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT || '.', TAG = E.TAG || '';
const browser = await launch(), page = await browser.newPage({ viewport: { width: +(E.W || 800), height: +(E.H || 600) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 1500)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 300000 });
await page.evaluate((T) => {
  game.post.setScale(1); game.post.setScale = () => {}; // (drawn as a graphics card draws it, however slow this machine is)
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.holdYear = true; game.env.time = T; game.hideVM = true;
  Object.assign(game.env.target, { wind: 0.2, rain: 0, storm: 0, cloud: 0.1, fog: 0 }); Object.assign(game.env.weather, game.env.target);
  const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
}, +(E.TIME || 0.45));
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 120000 }).catch(() => logs.push('chunks never settled'));
for (const t of (E.TYPES || 'rhodo,laurel,blueberry,bramble').split(',')) for (const D of (E.D || '1.5,4,12').split(',').map(Number)) {
  const at = await page.evaluate(([t, D, alone]) => {
    const P = game.player.pos; let best = null;
    for (const c of game.chunks.chunks.values()) { const it = c.picks?.[t] || c.data?.inst?.[t]; if (!it) continue; for (let o = 0; o < it.m.length; o += 16) { if (!it.m[o + 15]) continue; const d = Math.hypot(it.m[o + 12] - P.x, it.m[o + 14] - P.z); if (!best || d < best.d) best = { d, x: it.m[o + 12], y: it.m[o + 13], z: it.m[o + 14] }; } }
    if (!best) return null;
    game.chunks.pool.without = alone ? new RegExp(`^(?!${t}$)`) : null; game.chunks.pool.touch();
    const cx = best.x + D * 0.8, cz = best.z + D * 0.6, y = WG.groundAt(cx, cz) + 1.65;
    game.debugCam = { x: cx, y, z: cz, yaw: Math.atan2(cx - best.x, cz - best.z), pitch: Math.atan2(best.y + 0.8 - y, D) }; return best;
  }, [t, D, !!E.ALONE]);
  if (!at) { console.log(t, 'none near'); continue; }
  await page.waitForTimeout(+(E.SETTLE || 1500)); await page.screenshot({ path: `${OUT}/${t}_${D}${TAG}.png` });
}
console.log(logs.slice(0, 5).join('\n') || 'no errors'); await browser.close();
