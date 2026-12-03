// Photograph a place: a camera at eye height DIST m away (from BEARING degrees), looking at X,Z.
//   SEED=9009 X=1483 Z=1757 DIST=12 BEARING=0 TIME=0.45 OUT=dir NAME=shed node tools/lookat.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, X = +E.X, Z = +E.Z, D = +(E.DIST || 12), B = +(E.BEARING || 0) * Math.PI / 180;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(([x, z, d, b, t, h]) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = +t; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const cx = x + Math.sin(b) * d, cz = z + Math.cos(b) * d;
  game.player.spawn(cx, cz, 0);
  const gy = WG.groundAt(cx, cz) + (+h), ty = WG.groundAt(x, z) + 1;
  game.debugCam = { x: cx, y: gy, z: cz, yaw: Math.atan2(cx - x, cz - z), pitch: Math.atan2(ty - gy, d) };
}, [X, Z, D, B, E.TIME || 0.45, E.H || 1.7]);
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2500);
if (E.NOTREES === '1') await page.evaluate(() => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry)) o.visible = false; }); });
await page.waitForTimeout(150);
await page.screenshot({ path: `${E.OUT}/look_${E.NAME || 'x'}.png` });
console.log(logs.join('\n') || 'ok');
await browser.close();
