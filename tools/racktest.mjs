// A wall stripped of its boards, and what the physics does with it (game/collapse.js): the studs on their pins
// should rack over as a frame and take what they carried with them. Frames through it from the side.
//   PORT=5311 SEED=9009 N=0 OUT=dir node tools/racktest.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT || '.';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=autumn&noage`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const info = await page.evaluate((N) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.44;
  const s = document.createElement('style'); s.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(s);
  const L = game.structures.list.filter((S) => S.members.some((m) => m.kind === 'stud') && S.members.length > 600 && S.members.length < 1100);
  const S = L[N % L.length]; S.prepare(); window.__S = S;
  // the front wall (the one at +z): its group
  const G = [...S.groups()].filter(([id, ms]) => id[0] === 'w' && ms.some((m) => m.kind === 'stud')).sort((a, b) => b[1].reduce((s, m) => s + m.obb.c.z, 0) / b[1].length - a[1].reduce((s, m) => s + m.obb.c.z, 0) / a[1].length)[0];
  window.__G = G;
  const c = S.center, p = S.toWorld(new THREE.Vector3(0, 0, 0)), f = S.toWorld(new THREE.Vector3(9, 2.5, 6));
  game.player.spawn(f.x + 30, f.z + 30, 0);
  game.debugCam = { x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.x - c.x, f.z - c.z), pitch: Math.atan2(c.y - f.y, Math.hypot(f.x - c.x, f.z - c.z)) };
  return { id: S.id, group: G[0], members: G[1].length };
}, +(E.N || 0));
console.log(JSON.stringify(info));
await page.waitForTimeout(3000);
await page.screenshot({ path: `${OUT}/rk_0.png` });
await page.evaluate(() => { const S = window.__S; for (const m of window.__G[1]) if (m.kind === 'siding' || m.kind === 'sheathing' || m.kind === 'batten' || m.kind === 'trim') S.remove(m, 'test'); S.remesh(); S.shock = new THREE.Vector3(0, 0, 1); S.settle('test'); });
const track = [];
for (let k = 1; k <= 10; k++) { await page.waitForTimeout(500); track.push(await page.evaluate(() => { const E = game.collapse.events.find((e) => e.S === window.__S); return E ? [E.bodies.size, E.joints.length] : [0, 0]; })); if (k % 2 === 0) await page.screenshot({ path: `${OUT}/rk_${k}.png` }); }
await page.waitForTimeout(6000); await page.screenshot({ path: `${OUT}/rk_after.png` });
console.log('bodies, joints', JSON.stringify(track));
console.log(logs.join('\n') || 'ok');
await browser.close();
