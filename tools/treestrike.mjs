// A yard tree brought down across a house by the storm's own blowdown (world/aftermath.js): its angle and
// swing through the fall, what it broke, where it came to rest; frames from beyond the house, the tree coming
// toward the camera.   PORT=5311 SEED=9009 N=0 OUT=dir node tools/treestrike.mjs   (N: which house that has one)
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT || '.';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=autumn`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const st = document => 0;
const info = await page.evaluate(async (N) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.44;
  const s = document.createElement('style'); s.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(s);
  const hs = WG.W().sites.filter((q) => q.kind === 'homestead' || q.kind === 'shack'); const found = [];
  for (const q of hs) {
    let S = null; game.structures.near(q.x, q.z, 12, (X) => { X.prepare(); if (X.rooms.some((R) => R.on) && !X.burned && (!S || X.members.length > S.members.length)) S = X; });
    if (!S) continue; const c = S.center;
    game.player.spawn(c.x + 3, c.z + 3, 0); game.debugCam = { x: c.x, y: c.y + 30, z: c.z, yaw: 0, pitch: -1.2 };
    await new Promise((r) => setTimeout(r, 4500));
    let best = null;
    for (const ch of game.chunks.chunks.values()) { if (ch.state !== 'ready' || !ch.data?.inst) continue; for (const [t, it] of Object.entries(ch.data.inst)) { if (!/^(oak|maple|poplar)(_o)?$/.test(t) || !it.m) continue; for (let i = 0; i < it.m.length / 16; i++) { const o = i * 16; if (it.m[o + 15] === 0) continue; const x = it.m[o + 12], z = it.m[o + 14], d = Math.hypot(x - c.x, z - c.z), sc = Math.hypot(it.m[o], it.m[o + 2]); if (d < 5 || d > 14 * sc) continue; const sco = sc * 2 - d * 0.1; if (!best || sco > best.s) best = { s: sco, T: { c: ch, t, i, x, z, y: it.m[o + 13] }, d }; } } }
    if (best) found.push({ S, best });
    if (found.length > N) break;
  }
  const F = found[N] || found.at(-1); if (!F) return null;
  const { S, best } = F, c = S.center, dx = c.x - best.T.x, dz = c.z - best.T.z, l = Math.hypot(dx, dz), a = Math.atan2(dx, dz);
  window.__S = S; window.__T = best.T; window.__D = [dx / l, dz / l];
  const cx = c.x + Math.sin(a + 0.9) * 13, cz = c.z + Math.cos(a + 0.9) * 13, cy = Math.max(WG.groundAt(cx, cz) + 1.7, c.y + 6);
  game.player.spawn(cx + 30, cz + 30, 0);
  game.debugCam = { x: cx, y: cy, z: cz, yaw: Math.atan2(cx - c.x, cz - c.z), pitch: Math.atan2(c.y + 1 - cy, 13) };
  // (the other yard trees out of the way of the camera: only the one that falls is drawn)
  const F2 = game.chunks.flora, tg = new Set(Object.keys(F2.near).filter((k) => /oak|maple|poplar|sycamore|beech|birch|hemlock|pine|spruce|snag|dogwood|sapling|cedar|sumac/.test(k)).map((k) => F2.near[k])); for (const k of Object.keys(F2.lod1 || {})) tg.add(F2.lod1[k]); game.scene.traverse((o) => { if (o.isInstancedMesh && tg.has(o.geometry) && o.count > 1) o.visible = false; });
  return { id: S.id, tree: best.T.t, d: +best.d.toFixed(1), members: S.members.length };
}, +(E.N || 0));
console.log(JSON.stringify(info));
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/ts_0.png` });
await page.evaluate(() => { game.aftermath.blowDown(window.__T, window.__D); window.__A = game.aftermath.anim.at(-1); });
const track = [];
for (let k = 1; k <= 12; k++) {
  await page.waitForTimeout(450);
  track.push(await page.evaluate(() => { const A = window.__A, S = window.__S, E = game.collapse.events.find((e) => e.S === S); return [+A.th.toFixed(2), +(A.w || 0).toFixed(2), S.members.filter((m) => m.cause === 'tree').length, !!A.stopped, E ? E.bodies.size : 0, E ? E.joints.length : 0]; })); // (physics: bodies, joints)
  if (k % 2 === 0) await page.screenshot({ path: `${OUT}/ts_${k}.png` });
}
await page.waitForTimeout(9000);
await page.screenshot({ path: `${OUT}/ts_after.png` });
const end = await page.evaluate(() => { const A = window.__A, S = window.__S; return { th: +A.ev.th.toFixed(2), stopped: !!A.stopped, broke: S.members.filter((m) => m.cause === 'tree').length, fell: S.members.filter((m) => m.state !== 0).length, rooms: S.rooms.filter((r) => r.on).length }; });
console.log('track [th, w, broke, stopped, bodies, joints]', JSON.stringify(track));
console.log('end', JSON.stringify(end));
console.log(logs.join('\n') || 'ok');
await browser.close();
