// On the ice, played: over a pond's ice from the bank and back, never through it; chopping a hole leaves you dry; fallen in,
// you come out onto the ice and not under it; animals' feet are on it; open water doesn't ask you to break ice. (Stepped by hand.)
//   PORT=5199 SEED=4242 node tools/iceplay.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 4242}&season=winter`);
const r = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.settings.glance = false; game.state = 'paused';
  const W = WG.W(), P = game.player, out = {}, dt = 1 / 30; W.flood.fast = W.flood.slow = 0; W.ice = game.env.ice = 14; game.fauna.thrust = () => {}; game.tools.strike = () => false;
  const keys = new Set(), input = { key: (k) => keys.has(k), pressed: () => false, mouse: { x: 0, y: 0 } }, step = () => { game.time += dt; P.update(dt, new Proxy(input, { get: (o, k) => k in o ? o[k] : 0 })); };
  // the middle of the biggest lake, and its shore
  const L = [...W.lakes].sort((a, b) => b.cells.length - a.cells.length)[0], N = Math.sqrt(W.lakeId.length), at = (c) => [-WG.HALF + (c % N + 0.5) * 8, -WG.HALF + (((c / N) | 0) + 0.5) * 8];
  let best = null; for (const c of L.cells) { const [x, z] = at(c); let near = 0; for (let a = 0; a < 6.28; a += 0.3) for (let d = 2; d < 40; d += 2) if (game.iceTop(x + Math.cos(a) * d, z + Math.sin(a) * d) !== null) near++; const dep = L.level - WG.groundAt(x, z); if (dep > 1.6 && (!best || near > best.near)) best = { x, z, near, dep }; }
  out.dep = best.dep; const put = (x, z, y) => { P.spawn(x, z, 0); if (y !== undefined) P.pos.y = y; P.vel.set(0, 0, 0); P.swimming = false; };
  const top = game.iceTop(best.x, best.z); out.top = top;
  // out from the middle every way to the bank, on foot
  let low = 0, wet = 0, gone = 0; for (let a = 0; a < 6.2; a += 0.9) { put(best.x, best.z, top); P.yaw = a; keys.add('KeyW'); let far = 0; for (let i = 0; i < 260; i++) { step(); const t = game.iceTop(P.pos.x, P.pos.z); if (t !== null) { low = Math.min(low, P.pos.y - t); if (P.inWater || P.swimming) wet++; } } far = Math.hypot(P.pos.x - best.x, P.pos.z - best.z); gone = Math.max(gone, far); keys.clear(); }
  out.walk = { low, wet, gone };
  // a hole chopped at your feet, looking down
  put(best.x, best.z, top); P.pitch = -0.9; P.yaw = 0; for (let i = 0; i < 10; i++) step(); game.camera.position.set(P.pos.x, P.pos.y + 1.62, P.pos.z); game.camera.rotation.set(-0.9, 0, 0, 'YXZ'); game.camera.updateMatrixWorld(); game.iceHole = null; game.iceChops = 0;
  for (let i = 0; i < 12 && !game.iceHole; i++) game.hotbar.land(); for (let i = 0; i < 30; i++) step(); const h = game.iceHole; out.chop = { r: h?.r, d: h && Math.hypot(h.x - P.pos.x, h.z - P.pos.z), y: P.pos.y - top, swim: P.swimming };
  // in through the ice: down in the water, then out over the edge
  game.iceHole = { x: best.x, z: best.z, r: 2.2, until: game.time + 60 }; put(best.x, best.z, top - 0.5); for (let i = 0; i < 60; i++) step(); out.fell = { swim: P.swimming, y: P.pos.y - top }; P.pitch = 0; P.yaw = 0; keys.add('KeyW'); let under = 0; for (let i = 0; i < 200; i++) { step(); const t = game.iceTop(P.pos.x, P.pos.z); if (t !== null && P.pos.y < t - 0.05) under++; } keys.clear(); out.outOf = { y: P.pos.y - (game.iceTop(P.pos.x, P.pos.z) ?? P.pos.y), under, d: Math.hypot(P.pos.x - best.x, P.pos.z - best.z), swim: P.swimming }; game.iceHole = null;
  out.foot = game.footY(best.x, best.z) - top;
  // open water in winter
  let q = null; for (const v of W.rivers) for (let i = 10; i < v.length - 10 && !q; i += 5) { const p = v[i], w = WG.waterAt(p.x, p.z); if (w && !(w.ice > 0) && !p.fall && w.level > WG.height(p.x, p.z) + 0.2) q = p; } put(q.x, q.z + 1.8); P.yaw = 0; P.pitch = -0.2; P.swimming = false; const said = []; const pr = game.ui.prompt.bind(game.ui); game.ui.prompt = (...a) => { said.push(a[0]); return pr(...a); }; const F = Object.getOwnPropertyNames(Object.getPrototypeOf(game)).find((n) => n !== 'constructor' && /waterFocus = 'water'/.test(game[n]?.toString?.() || '')); game.fly = null; game[F](dt); out.open = [F, said.at(-1), game.waterFocus, game.waterIce];
  return out;
});
ok('the lake is iced, over your head', r.top !== null && r.dep > 1.6, r.dep.toFixed(2));
ok('you walk it to the bank and are never through it', r.walk.low > -0.05 && r.walk.wet === 0 && r.walk.gone > 15, JSON.stringify(r.walk));
ok('a hole chopped in front of you leaves you on the ice', r.chop.r === 0.7 && r.chop.d > r.chop.r && Math.abs(r.chop.y) < 0.05 && !r.chop.swim, JSON.stringify(r.chop));
ok('through it, you are in the water', r.fell.swim, JSON.stringify(r.fell));
ok('and come out on top, never under', r.outOf.under === 0 && !r.outOf.swim && r.outOf.d > 2.2, JSON.stringify(r.outOf));
ok('animals stand on it', Math.abs(r.foot) < 1e-6, r.foot);
ok('open water has no ice to break', r.open[2] !== 'water' || !/ice/i.test(r.open[1] || ''), JSON.stringify(r.open));
ok('no errors', !logs.length, logs.join(' | '));
await browser.close(); process.exit(failed() ? 1 : 0);
