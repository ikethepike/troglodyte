// The line poles (world/linepoles.js): one can be aimed at, notched, cut from behind and felled to the notched side; its
// wires go down with it; it splits for wood; and it is still down after a save and a load.
//   PORT=5199 SEED=9009 [OUT=dir: photos] node tools/poletest.mjs
import { open, ok, failed } from './_page.mjs';
const OUT = process.env.OUT, { browser, page, logs } = await open('seed=' + (process.env.SEED || 9009) + '&season=summer', { frames: !!OUT, w: OUT ? 960 : 480, h: OUT ? 600 : 300 });
const r = await page.evaluate(() => {
  game.newGame(); game.godMode = true; game.inv.add('hatchet', 1);
  const L = game.poles.list, p = L.find((q) => q.id > 2 && game.poles.spans.filter((s) => s.a === q || s.b === q).length === 2 && !q.down) || L[0];
  if (!p) return null; window.__p = p;
  window.stand = (sd) => { const p = window.__p, P = game.player, a = Math.atan2(p.tx, p.tz) + (sd < 0 ? Math.PI : 0), x = p.x + Math.sin(a) * 1.2, z = p.z + Math.cos(a) * 1.2; P.spawn(x, z, 0); P.yaw = Math.atan2(x - p.x, z - p.z); P.pitch = -0.35; game.camera.position.set(x, P.pos.y + 1.65, z); game.camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ'); game.camera.updateMatrixWorld(); game.tools.hintT = 0; game.hotbar.select('hatchet', true); return [Math.sin(a), Math.cos(a)]; };
  const f = stand(1), hint = game.tools.hint(), sticks = game.inv.count('sticks'); let n = 0;
  for (; n < 4; n++) game.tools.strike(); stand(-1); const h2 = game.tools.hint(); while (!p.down && n < 30) { game.tools.strike(); n++; }
  return { n: L.length, spans: game.poles.spans.length, hint, h2, strokes: n, toFace: p.down ? p.down.fx * f[0] + p.down.fz * f[1] : -2, sticks };
});
ok('there are poles, strung', r && r.n > 5 && r.spans > 3, JSON.stringify(r && { n: r.n, spans: r.spans }));
ok('aimed at, the prompt says so', /pole/.test(r.hint) && /back of the pole/.test(r.h2), r.hint + ' | ' + r.h2);
ok('cut through, it falls to the notch', r.toFace > 0.95, JSON.stringify([r.strokes, r.toFace]));
if (OUT) {
  await page.addStyleTag({ content: 'body > *:not(#c) { display: none !important; }' });
  const shot = async (n, d, a, y, pitch = -0.12) => { await page.evaluate(([d, a, y, pitch]) => { const p = __p, b = Math.atan2(p.tx, p.tz) + a, x = p.x + Math.sin(b) * d, z = p.z + Math.cos(b) * d; game.player.spawn(x, z, 0); game.hotbar.select('hands', true); game.env.time = 0.45; game.chunks.pool.without = /./; game.chunks.pool.touch(); game.debugCam = { x, y: WG.groundAt(x, z) + y, z, yaw: Math.atan2(x - p.x, z - p.z), pitch }; }, [d, a, y, pitch]); await page.waitForTimeout(1800); await page.screenshot({ path: `${OUT}/pole_${n}.png` }); };
  await page.evaluate(() => { for (let k = 0; k < 600 && game.poles.anim.length; k++) game.poles.update(1 / 60); });
  await shot('down', 12, 1.2, 4, -0.25); await shot('stump', 2.2, 0.8, 1.6, -0.35);
  await page.evaluate(() => { window.__p0 = __p; window.__p = game.poles.spans.find((s) => !s.a.down && !s.b.down).a; });
  await shot('up', 9, 0.5, 2.5, 0.35);
  await page.evaluate(() => { stand(1); for (let k = 0; k < 4; k++) game.tools.strike(); stand(-1); for (let k = 0; k < 3; k++) game.tools.strike(); });
  await shot('cut', 1.6, 1.5, 1.4, -0.2); await page.evaluate(() => { __p = window.__p0; });
}
const d = await page.evaluate(() => {
  const p = __p, G = game.poles; for (let k = 0; k < 600 && G.anim.length; k++) G.update(1 / 60);
  const tip = G.where(p, new THREE.Vector3(0, p.h, 0)), s = G.spans.find((q) => q.a === p || q.b === p), A = G.wires.geometry.attributes.position.array; let low = 1e9; for (let i = s.o; i < s.o + 60; i += 3) low = Math.min(low, A[i + 1] - WG.groundAt(A[i], A[i + 2]));
  let solid = 0; game.colliders.query(p.x, p.z, 0.3, (c) => { if (c === p.col) solid = c.y1 - p.y; });
  const e = G.where(p, new THREE.Vector3(0, 4, 0)), P = game.player, o = [p.down.fz, -p.down.fx]; P.spawn(e.x + o[0] * 1.3, e.z + o[1] * 1.3, 0); const dx = e.x - P.pos.x, dz = e.z - P.pos.z, dy = e.y - P.pos.y - 1.65; P.yaw = Math.atan2(-dx, -dz); P.pitch = Math.atan2(dy, Math.hypot(dx, dz)); game.camera.position.set(P.pos.x, P.pos.y + 1.65, P.pos.z); game.camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ'); game.camera.updateMatrixWorld(); game.tools.hintT = 0;
  const hint = game.tools.hint(), s0 = game.inv.count('sticks'); for (let k = 0; k < 4; k++) game.tools.strike();
  game.save(true); return { tip: +(tip.y - WG.groundAt(tip.x, tip.z)).toFixed(2), low: +low.toFixed(2), solid, hint, got: game.inv.count('sticks') - s0, wood: p.wood, id: p.id };
});
ok('it lies on the ground, its wires with it', Math.abs(d.tip) < 0.6 && d.low < 0.5, JSON.stringify([d.tip, d.low])); ok('the stump stands, and no more', d.solid > 0.3 && d.solid < 1.2, d.solid); ok('it splits for the fire', d.got > 0, JSON.stringify([d.hint, d.got, d.wood]));
await page.reload(); await page.waitForFunction(() => window.game && game.state === 'title', null, { timeout: 110000 });
const k = await page.evaluate((id) => { game.loadGame(); const p = game.poles.list[id]; return { down: !!p.down, wood: p.wood, mesh: !!p.mesh }; }, d.id);
ok('still down after a load', k.down && k.wood === d.wood, JSON.stringify(k));
console.log(logs.join('\n') || 'no errors'); await browser.close(); process.exit(failed() || logs.length ? 1 : 0);
