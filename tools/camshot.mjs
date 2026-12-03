// A camera anywhere: CAM is a function body run in the page that returns {x,y,z,lx,ly,lz} (camera and
// the point it looks at; WG and game are in scope). AB=water also takes the same frame with the water
// hidden, to see what is drawn water and what is ground.
//   SEED=9009 CAM='const s=WG.W().sites[0]; return {x:s.x+20,y:s.h+12,z:s.z,lx:s.x,ly:s.h,lz:s.z}' OUT=dir NAME=x node tools/camshot.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +(E.W || 960), height: +(E.H || 540) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}${E.NOAGE ? '&noage' : ''}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const k = await page.evaluate(([body, t]) => {
  game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); game.godMode = true; game.env.time = +t; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const k = new Function(body)();
  game.player.spawn(k.x, k.z, 0);
  game.debugCam = { x: k.x, y: k.y, z: k.z, yaw: Math.atan2(k.x - k.lx, k.z - k.lz), pitch: Math.atan2(k.ly - k.y, Math.hypot(k.lx - k.x, k.lz - k.z)) };
  return k;
}, [E.CAM, E.TIME || 0.45]);
console.log(JSON.stringify(k));
if (E.CLEAN) await page.evaluate(() => { game.post.uniforms.uInk.value = 0.05; game.post.uniforms.uColorMix.value = 0.9; });
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(2500);
if (E.NOTREES === '1') await page.evaluate(() => { const F = game.chunks.flora, tg = new Set(Object.keys(F.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|rhodo|laurel/.test(k)).map((k) => F.near[k])); for (const k of Object.keys(F.lod1 || {})) tg.add(F.lod1[k]); for (const k of Object.keys(F.far || {})) tg.add(F.far[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry)) o.visible = false; }); });
await page.waitForTimeout(200);
await page.screenshot({ path: `${E.OUT}/cam_${E.NAME || 'x'}.png` });
if (E.AB === 'water') {
  await page.evaluate(() => { for (const m of game.water) m.visible = false; });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${E.OUT}/cam_${E.NAME || 'x'}_nowater.png` });
}
console.log(logs.join('\n') || 'ok');
await browser.close();
