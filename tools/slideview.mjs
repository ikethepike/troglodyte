// The world's landslides: each from the head of its chute looking down it, from its toe looking back up,
// from below the toe in the woods, and from across the hollow (and, asked for, from the crown and above). Prints each slide's age and size.
//   SEED=9009 K=0,1,2 OUT=dir node tools/slideview.mjs      (K=all for every one; VIEWS=chute,toe,below,across,crown,above,far;
//   BARE=1 hides the trees, to see the ground's shape)
import { launch } from './_launch.mjs';
const OUT = process.env.OUT || '.', SEED = process.env.SEED || 9009, VIEWS = (process.env.VIEWS || 'chute,toe,below,across').split(',');
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=${process.env.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate((bare) => {
  game.newGame(); game.ui.hide();
  const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  window.__bare = bare; game.godMode = true; game.env.time = 0.42; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); }, !!process.env.BARE);
const list = await page.evaluate(() => WG.slidesAll().map((S, i) => ({ i, x: Math.round(S.x), z: Math.round(S.z), age: +S.age.toFixed(1), Ls: Math.round(S.Ls), Ld: Math.round(S.Ld), w: Math.round(S.w), D: +S.D.toFixed(1) })));
for (const S of list) console.log(JSON.stringify(S));
const KS = !process.env.K || process.env.K === 'all' ? list.map((s) => s.i) : process.env.K.split(',').map(Number);
for (const K of KS) for (const view of VIEWS) {
  await page.evaluate(([K, view]) => {
    const S = WG.slidesAll()[K], vx = -S.uz, vz = S.ux, mid = (S.Ls + S.Ld) * 0.5;
    const cx = S.x + S.ux * mid, cz = S.z + S.uz * mid;
    let x, z, y, tx = cx, tz = cz, ty;
    if (view === 'below') { const d = S.Ls + S.Ld + 22; x = S.x + S.ux * d + vx * 6; z = S.z + S.uz * d + vz * 6; tx = S.x + S.ux * S.Ls * 0.4; tz = S.z + S.uz * S.Ls * 0.4; }
    else if (view === 'across') { x = cx + vx * (mid + 45); z = cz + vz * (mid + 45); }
    else if (view === 'chute') { x = S.x + S.ux * 3; z = S.z + S.uz * 3; tx = S.x + S.ux * (S.Ls + S.Ld * 0.7); tz = S.z + S.uz * (S.Ls + S.Ld * 0.7); }
    else if (view === 'toe') { x = S.x + S.ux * (S.Ls + S.Ld * 0.75) + vx * 3; z = S.z + S.uz * (S.Ls + S.Ld * 0.75) + vz * 3; tx = S.x + S.ux * 4; tz = S.z + S.uz * 4; }
    else if (view === 'far') { x = cx + S.ux * 480; z = cz + S.uz * 480; } // (across the valley, which it faces: the far country's stripe)
    else if (view === 'above') { x = cx - S.ux * 25 + vx * 20; z = cz - S.uz * 25 + vz * 20; }
    else { x = S.x - S.ux * 6; z = S.z - S.uz * 6; tx = S.x + S.ux * (S.Ls + S.Ld * 0.6); tz = S.z + S.uz * (S.Ls + S.Ld * 0.6); }
    game.player.spawn(x, z, 0);
    y = Math.max(WG.height(x, z), view === 'far' ? WG.height(cx, cz) - 20 : -1e9) + (view === 'far' ? 45 : view === 'above' ? 75 : view === 'across' ? 14 : view === 'crown' ? 4 : view === 'chute' ? 2.2 : view === 'toe' ? 1.8 : 2.5);
    ty = WG.height(tx, tz) + 1;
    game.debugCam = { x, y, z, yaw: Math.atan2(-(tx - x), -(tz - z)), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)) };
  }, [K, view]);
  await page.waitForTimeout(400);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  // BARE=1: the trees and shrubs hidden, to see the ground's shape
  await page.evaluate(() => { if (!window.__bare) return; game.scene.traverse((o) => { if (o.isInstancedMesh && /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel|chestnut|sapling|far/.test(o.userData?.type || o.name || '')) o.visible = false; }); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/slide_${SEED}_${K}_${view}.png` });
  console.log('shot', K, view);
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
