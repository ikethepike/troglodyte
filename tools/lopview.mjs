// A low limb before the hatchet and after, from the same place.   PORT=5199 OUT=dir TYPES=oak_o,spruce_o node tools/lopview.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT || '.', browser = await launch(), page = await browser.newPage({ viewport: { width: 560, height: 480 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.stack)); page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 1500)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 300000 });
await page.evaluate(() => { game.post.setScale(1); game.post.setScale = () => {}; game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.time = 0.45; game.env.holdYear = true; game.hideVM = true; Object.assign(game.env.target, { wind: 0.1, rain: 0, storm: 0, cloud: 0.1, fog: 0 }); Object.assign(game.env.weather, game.env.target); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); });
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 100000 }).catch(() => {});
for (const t of (E.TYPES || 'oak_o').split(',')) {
  const at = await page.evaluate((t) => {
    for (const c of game.chunks.chunks.values()) { const it = c.data?.inst?.[t]; if (!it || !c.detail) continue; for (let o = 0; o < it.m.length; o += 16) { if (!it.m[o + 15]) continue;
      const M = new THREE.Matrix4().fromArray(it.m, o), e = M.elements; e[3] = e[7] = e[11] = 0; e[15] = 1; const root = new THREE.Vector3(e[12], e[13], e[14]);
      let w = null; for (const q of game.chunks.flora.wood[t]) if (q.names.length === 1 && (!w || q.pts[1].y < w.pts[1].y)) w = q; if (!w) continue; // (the lowest limb)
      const p = w.pts[2].clone().applyMatrix4(M), d = p.clone().sub(root).setY(0).normalize(), D = 9, cx = p.x - d.z * D, cz = p.z + d.x * D, y = WG.groundAt(cx, cz) + 1.7;
      game.debugCam = { x: cx, y, z: cz, yaw: Math.atan2(cx - p.x, cz - p.z), pitch: Math.atan2(p.y - y, D) }; window.__c = [c, t, o / 16, w.names[0], w.pts[0].clone().applyMatrix4(M)]; return true; } }
  }, t);
  await page.evaluate((t) => { game.chunks.pool.without = new RegExp(`^(?!${t}$)`); game.chunks.pool.touch(); }, t); // (nothing else that grows)
  if (!at) { console.log(t, 'none'); continue; }
  await page.waitForTimeout(5000); await page.screenshot({ path: `${OUT}/${t}_0.png` });
  await page.evaluate(() => game.limbCuts.cut(...__c)); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${t}_1.png` });
  await page.waitForFunction(() => !game.limbCuts.falling.length, null, { timeout: 40000 }); await page.waitForTimeout(600); await page.screenshot({ path: `${OUT}/${t}_2.png` });
}
console.log(logs.slice(0, 4).join('\n') || 'no errors'); await browser.close();
