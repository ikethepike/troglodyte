// The tools, each used the way a player does (hotbar.use, on the crosshair) and measured: the hatchet fells a tree,
// cuts it up, lops a limb, clears brush, and all of it is still so when the chunk comes back; the torch lights dry
// leaves and not wet ones, an old house's boards and a cold fire; the lantern lights the torch; an empty hand takes
// hold. PASS/FAIL per check; photographs if OUT is set.   PORT=5199 SEED=4242 OUT=dir node tools/tooltest.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT, browser = await launch(), page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = []; page.on('pageerror', (e) => /Pointer Lock/.test(e.message) || errs.push(e.message + ' ' + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 300000 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); const g = game, e = g.env; g.godMode = true; g.settings.glance = false; g.glance = null; e.time = 0.45; e.nextWeather = 1e9; e.holdYear = true; g.eventT = 1e9; g.audio.ready = false; e.setWeatherTarget('clear'); Object.assign(e.weather, e.target);
  g.inv.add('hatchet', 1); g.toasts = []; const t = g.toast.bind(g); g.toast = (m, b) => { g.toasts.push(m); t(m, b); };
  window.__dry = (d) => { e.dryness = d ? 1 : 0; e.rainAccum = d ? 0 : 60; e.weather.rain = 0; e.snowCover = 0; };
  // step the parts of the frame that matter, without waiting on the renderer
  window.__run = (s) => { for (let t = 0; t < s; t += 1 / 30) { g.hotbar.update(1 / 30); g.tools.update(1 / 30); g.aftermath.update(1 / 30); g.player.thrustT = Math.max(0, g.player.thrustT - 1 / 30); } };
  window.__look = (x, y, z, d = 1.6, a = null) => { // stand d off a point, eye on it
    const P = g.player; let best = null;
    for (let q = 0; q < 6.28; q += 0.4) { const w = a ?? q, X = x + Math.cos(w) * d, Z = z + Math.sin(w) * d; if (!WG.waterAt(X, Z)) { const h = Math.abs(WG.groundAt(X, Z) + 1.6 - y); if (!best || h < best.h) best = { X, Z, h }; } }
    P.pos.set(best.X, WG.groundAt(best.X, best.Z), best.Z); P.vel.set(0, 0, 0); const ey = P.pos.y + 1.6, dx = x - best.X, dz = z - best.Z;
    P.yaw = Math.atan2(-dx, -dz); P.pitch = Math.atan2(y - ey, Math.hypot(dx, dz)); g.camera.position.set(best.X, ey, best.Z); g.camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ'); g.camera.updateMatrixWorld(true);
  };
  window.__swing = () => { g.player.stats.stamina = 100; g.focus = null; g.hotbar.use(); __run(0.7); };
});
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 240000 }).catch(() => errs.push('chunks never settled'));
let fails = 0; const check = (n, ok, d) => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', n, d === undefined ? '' : JSON.stringify(d)); };
const shot = async (n) => { if (OUT) { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/tool_${n}.png` }); } };

// ---- the hatchet
const A = await page.evaluate(() => {
  const g = game, P = g.player; g.hotbar.select('hatchet', true); __run(0.4);
  // a middling tree in the open near where you start
  let T = null, bd = 1e9; const list = []; for (const q of g.tools.things(['oak', 'maple', 'birch', 'poplar', 'beech', 'hemlock', 'whitepine', 'oak_o', 'maple_o', 'pitchpine'], 60)) list.push(q);
  for (const q of list) { const r = g.tools.trunkR(q), d = Math.hypot(q.x - P.pos.x, q.z - P.pos.z) + Math.abs(r - 0.35) * 60; if (d < bd && r > 0.28 && /* (in a thin one the roughness of the cut is as deep as the cut) */ !list.some((w) => w !== q && Math.hypot(w.x - q.x, w.z - q.z) < 3)) { bd = d; T = q; } }
  const r = g.tools.trunkR(T); window.__T = { x: T.x, y: T.y, z: T.z, t: T.t, i: T.i, cx: T.c.cx, cz: T.c.cz, r };
  __look(T.x, T.y + 0.8, T.z, r + 1.3);
  const h = g.tools.aim(), need = g.tools.need(T, r);
  const hint = (g.tools.hintT = 0, g.tools.hint()); window.__A = Math.atan2(P.pos.z - T.z, P.pos.x - T.x); // (the side it is notched on)
  for (let i = 0; i < Math.floor(need / 2); i++) __swing();
  // how much wood is gone, felt through the drawn trunk at the height of the cut: from the side notched, and from behind
  const c = [...g.tools.cuts.values()][0], K = c?.K; let open = null;
  if (K) { const ms = [K.log.children[1], K.stump.children[1]]; const depth = (s) => { const v = new THREE.Vector3(); let u = -1e9; for (const m of ms) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(K.M); if (Math.abs(v.y - K.y) < 0.01) u = Math.max(u, ((v.x - K.x) * c.dx + (v.z - K.z) * c.dz) * s); } } return u; }; open = { front: +depth(1).toFixed(2), back: +depth(-1).toFixed(2), want: +K.uF.toFixed(2) }; }
  return { t: T.t, r, need, aim: h?.kind, hint, notch: !!K, open, aside: g.chunks.pool.aside.get(T.m)?.has(T.o) };
});
check('the hatchet knows a trunk under the crosshair', A.aim === 'trunk', A); check('a cut is opened in it: the wood is gone on that side and not the other', A.notch && A.aside && A.open.front < A.open.want + 0.03 && A.open.back > 0.8 * A.open.want, A.open); check('the prompt says which way it will go', /toward you/.test(A.hint));
await shot('cut');
const B = await page.evaluate(() => {
  const g = game, n0 = g.aftermath.fallen.length; __look(__T.x, __T.y + 0.8, __T.z, __T.r + 1.3, __A + Math.PI); g.tools.hintT = 0; const hint = g.tools.hint(); let s = 0; while (g.aftermath.fallen.length === n0 && s < 40) { __swing(); s++; }
  const ev = g.aftermath.fallen.at(-1), P = g.player.pos, a0 = g.aftermath.anim.length; __run(1.2); const mid = g.aftermath.anim[0]?.th; __run(8);
  const L = [...g.aftermath.live.values()].find((l) => l.ev === ev);
  const v = new THREE.Vector3(0, 8, 0).applyMatrix4(new THREE.Matrix4().multiplyMatrices(L.cut.log.children[2].matrix, L.cut.M)); // (8 m up its trunk, where that lies now)
  return { s, hint, off: +Math.abs(Math.atan2(Math.sin(Math.atan2(v.z - __T.z, v.x - __T.x) - __A), Math.cos(Math.atan2(v.z - __T.z, v.x - __T.x) - __A))).toFixed(2), low: +(v.y - WG.groundAt(v.x, v.z)).toFixed(2), stump: L.foot && g.colliders ? 1 : 0, freed: g.chunks.pool.aside.size, cut: ev?.cut, anim: a0, mid, away: ev && (ev.x - P.x) * ev.fx + (ev.z - P.z) * ev.fz > 0, cols: L?.cols.length, still: [...g.tools.things([__T.t], 6)].some((q) => Math.hypot(q.x - __T.x, q.z - __T.z) < 0.1) };
});
check('cut from behind, it falls to the side that was notched', B.cut > 0 && B.away && B.anim > 0 && B.off < 0.3 && /away from you/.test(B.hint), B); check('its stump stands, and it is drawn once', B.stump === 1 && B.freed === 0); check('it lies there to climb over, and no longer stands', B.cols > 0 && !B.still);
await page.evaluate(() => { const ev = game.aftermath.fallen.at(-1); __look(ev.x + ev.fx * 1.5, ev.y + 0.2, ev.z + ev.fz * 1.5, 4.5); }); await shot('felled');
const C = await page.evaluate(() => {
  const g = game, ev = g.aftermath.fallen.at(-1), s0 = g.inv.count('sticks'); __look(ev.x + ev.fx * 3, WG.groundAt(ev.x + ev.fx * 3, ev.z + ev.fz * 3) + 0.3, ev.z + ev.fz * 3, 1.5, Math.atan2(ev.fx, -ev.fz));
  const aim = g.tools.aim()?.kind; let n = 0; while (!ev.gone && n < 60) { __swing(); n++; }
  return { aim, n, sticks: g.inv.count('sticks') - s0, gone: ev.gone };
});
check('a trunk that is down cuts up into firewood', C.gone === 1 && C.sticks >= 6, C);
const D = await page.evaluate(() => {
  const g = game, P = g.player; let out = null;
  for (const q of [...g.tools.things(['sapling', 'rhodo', 'laurel', 'bramble', 'sumac', 'cedar'], 60)]) {
    __look(q.x, q.y + 0.7, q.z, 1.3); const h = g.tools.aim(); if (h?.kind !== 'brush' || h.T.i !== q.i || h.T.t !== q.t) continue;
    for (let i = 0; i < 4 && q.m[q.o + 15] !== 0; i++) __swing(); out = { t: q.t, gone: q.m[q.o + 15] === 0, kept: g.aftermath.cleared.length, cx: q.c.cx, cz: q.c.cz, i: q.i }; break;
  }
  return (window.__B = out);
});
check('brush is cut out of the way', D?.gone && D.kept === 1, D);
const D2 = await page.evaluate(() => {
  const g = game, F = g.chunks.flora, out = []; let tried = 0; window.__L = [];
  const tris = (T) => g.limbCuts.geo(T.c, T.t, T.i).index.count / 3, held = () => ['sticks', 'boughs'].reduce((s, k) => s + g.inv.count(k), 0);
  for (const c of g.chunks.chunks.values()) for (const col of c.limbCols || []) {
    if (out.length >= 6 || tried > 600) break; if (!col.r || col.mat[col.mo + 15] === 0 || out.some((q) => q.t === col.t)) continue;
    const M = new THREE.Matrix4().fromArray(col.mat, col.mo), e = M.elements; e[3] = e[7] = e[11] = 0; e[15] = 1;
    for (const w of F.wood[col.t]) {
      const p = w.pts[1].clone().lerp(w.pts[2], 0.7).applyMatrix4(M), gy = WG.groundAt(p.x, p.z); if (p.y - gy < 0.8 || p.y - gy > 2.6) continue;
      tried++; __look(p.x, p.y, p.z, 1.4); const h = g.tools.aim(); if (h?.kind !== 'limb' || h.T.m !== col.mat || h.T.o !== col.mo || h.limb !== w) continue;
      const n0 = tris(h.T), s0 = held(), need = g.tools.limbNeed(h), caps0 = col.limbs.length; let s = 0; while (!g.limbCuts.gone(h.T.c, h.T.t, h.T.i, [w.names[0]]) && s < 12) { __swing(); s++; }
      const h2 = g.tools.aim(), N = F.near[col.t], A = N.attributes.aLimb1.array, B = N.attributes.aLimb2.array, J = w.names[0].split(',').map(Number), at = (a, v) => J.every((q, k) => a[v * 4 + k] === q);
      // (nothing that hung from it is left, and all that is gone hung from it)
      let mine = 0; for (let i = 0; i < N.index.count; i += 3) { const v = N.index.array[i]; if (at(A, v) || at(B, v)) mine++; }
      out.push({ t: col.t, need, s, mine, went: n0 - tris(h.T), got: held() - s0, still: h2?.limb === w && h2.T.o === h.T.o, caps: caps0 - col.limbs.length }); __L.push({ t: col.t, i: h.T.i, cx: h.T.c.cx, cz: h.T.c.cz, n: w.names[0], left: tris(h.T) }); break;
    }
  }
  __run(4); return { tried, out };
});
check('the limb you hit is the one that comes off, all of it and nothing else', D2.out.length > 1 && D2.out.every((q) => q.s === q.need && q.mine > 0 && q.went === q.mine && !q.still && q.got > 0), D2);
// (and off a trunk with a notch in it already, which is drawn by treecut.js)
const D3 = await page.evaluate(() => {
  const g = game, F = g.chunks.flora;
  for (const q of g.tools.things(['maple_o', 'beech_o', 'oak_o', 'hemlock_o', 'whitepine_o', 'maple', 'beech'], 90)) {
    __look(q.x, q.y + 0.8, q.z, g.tools.trunkR(q) + 1.3); if (g.tools.aim()?.kind !== 'trunk' || g.tools.aim().T.m !== q.m || g.tools.aim().T.o !== q.o) continue;
    __swing(); const k = g.tools.key(q), c = g.tools.cuts.get(k); if (!c) continue;
    const n = () => c.K.log.children[0].geometry.index.count / 3, n0 = n(), w = F.wood[q.t].find((w) => !g.limbCuts.gone(q.c, q.t, q.i, w.names) && w.pts[1].y > 2), h = { kind: 'limb', T: q, limb: w, size: w.radii[1] };
    for (let i = 0; i < 9 && !g.limbCuts.gone(q.c, q.t, q.i, w.names); i++) g.tools.lop(h);
    const r = { t: q.t, was: n0, now: n(), n: c.n, open: c.K.stump.children[2].visible }; g.tools.heal(k); return r;
  }
  return null;
});
check('and off a trunk half cut through, which keeps its notch', D3 && D3.now < D3.was && D3.n === 1 && D3.open, D3);
// ---- kept: the chunks thrown away and fetched again, from the save's own words
const K = await page.evaluate(async () => {
  const g = game, saved = JSON.parse(JSON.stringify(g.aftermath.toJSON())); for (const q of __L) { const c = g.chunks.chunks.get(g.chunks.key(q.cx, q.cz)); q.left = g.limbCuts.geo(c, q.t, q.i).index.count / 3; } /* (one of them may have lost another limb since) */ __look(__T.x, __T.y + 1, __T.z, 3); g.aftermath.fromJSON(saved); g.limbCuts.fromJSON(JSON.parse(JSON.stringify(g.limbCuts.toJSON()))); g.chunks.reset(); return saved.fallen.length;
});
await page.waitForTimeout(1500); await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 200000 }).catch(() => errs.push('chunks never came back'));
const K3 = await page.evaluate(() => __L.map((q) => { const g = game, c = g.chunks.chunks.get(g.chunks.key(q.cx, q.cz)), m = c?.data?.inst[q.t].m; return !!m && !!g.chunks.pool.trimmed.get(m)?.has(q.i * 16) && g.limbCuts.geo(c, q.t, q.i).index.count / 3 === q.left; }));
check('and lopped limbs stay off', K3.length > 0 && K3.every(Boolean), K3);
const K2 = await page.evaluate(() => { const g = game, c = g.chunks.chunks.get(g.chunks.key(__T.cx, __T.cz)), b = g.chunks.chunks.get(g.chunks.key(__B.cx, __B.cz)); return { tree: c.data.inst[__T.t].m[__T.i * 16 + 15], brush: b?.data?.inst[__B.t].m[__B.i * 16 + 15], stump: [...g.aftermath.live.values()].some((l) => l.ev.gone && !l.mesh.visible && !l.cols.length) }; });
check('and it is all still so when the country is loaded again', K === 1 && K2.tree === 0 && K2.brush === 0 && K2.stump, K2);

// ---- in the water your hands are not free; and a cut does not outlive its tree
const N = await page.evaluate(() => {
  const g = game, P = g.player; P.swimming = true; P.torchLit = false; P.useLantern = true; P.stats.oil = 80; P.stats.fuel = 60; g.hotbar.held = 'torch'; g.toggleTorch(); const wetLit = P.torchLit;
  g.hotbar.held = 'hatchet'; g.hotbar.chopT = 0; g.hotbar.use(); const swung = g.hotbar.chopT > 0; P.swimming = false; P.useLantern = false;
  __look(__T.x, __T.y + 1, __T.z, 3); let cut = 0, left = -1; for (const q of [...g.tools.things(['oak', 'maple', 'birch', 'poplar', 'beech', 'hemlock', 'whitepine', 'oak_o', 'maple_o', 'pitchpine'], 40)]) {
    for (const k of [...g.tools.cuts.keys()]) g.tools.heal(k); __look(q.x, q.y + 0.8, q.z, g.tools.trunkR(q) + 1.3); if (g.tools.aim()?.T?.i !== q.i) continue; __swing(); cut = [...g.tools.cuts.values()].filter((c) => c.K).length; if (!cut) continue;
    const n = [...g.tools.cuts.values()][0].K.log, was = q.m.slice(q.o, q.o + 16); q.m.fill(0, q.o, q.o + 16); __run(1); left = g.tools.cuts.size + g.chunks.pool.aside.size + (n.parent ? 1 : 0); q.m.set(was, q.o); break;
  }
  return { wetLit, swung, cut, left };
});
check('swimming, you neither chop nor light the torch', !N.wetLit && !N.swung, N); check('a cut goes when its tree does', N.cut === 1 && N.left === 0);
// ---- cut from one side only, it comes down on that side, and on you if you stay there
const O = await page.evaluate(() => {
  const g = game, P = g.player; g.hotbar.held = 'hatchet'; __look(__T.x, __T.y + 1, __T.z, 3);
  for (const q of [...g.tools.things(['oak', 'maple', 'birch', 'poplar', 'beech', 'hemlock', 'whitepine', 'oak_o', 'maple_o', 'pitchpine'], 60)]) {
    if (q.m[q.o + 15] === 0) continue; const r = g.tools.trunkR(q); __look(q.x, q.y + 0.8, q.z, r + 1.3); if (g.tools.aim()?.T?.i !== q.i || g.tools.aim().T.t !== q.t || g.structures.list.some((S) => Math.hypot(S.x - q.x, S.z - q.z) < 40)) continue;
    const at = P.pos.clone(), n0 = g.aftermath.fallen.length; let s = 0; while (g.aftermath.fallen.length === n0 && s < 40) { __swing(); s++; } const ev = g.aftermath.fallen.at(-1);
    P.pos.copy(at); P.stats.health = 100; g.godMode = false; __run(6); g.godMode = true; const health = P.stats.health, dead = P.dead; P.dead = false; P.stats.health = 100;
    return { t: q.t, s, toward: +(((at.x - q.x) * ev.fx + (at.z - q.z) * ev.fz) / Math.hypot(at.x - q.x, at.z - q.z)).toFixed(2), health, dead };
  }
  return null;
});
check('cut from one side only, it comes down on that side, and on you', O && O.toward > 0.95 && O.health < 70 && !O.dead, O);
// ---- the torch
const F = await page.evaluate(() => {
  const g = game, P = g.player, W = g.fire; g.hotbar.select('torch', true); P.torchLit = true; P.stats.fuel = 100;
  __dry(true); let at = null; if (!W.fuelType) W.buildFuels();
  for (let r = 6; r < 60 && !at; r += 3) for (let a = 0; a < 6.28; a += 0.5) { const x = __T.x + Math.cos(a) * r, z = __T.z + Math.sin(a) * r, k = WG.cellIndex(x, z); if (W.fuel(k) && W.moisture(k) < 0.15) { __look(x, WG.groundAt(x, z), z, 1.5); if (g.tools.torchAim()?.ground) { at = { x, z, k }; break; } } }
  if (!at) return { err: 'no dry ground found' };
  const put = () => { g.focus = null; g.tools.touch(); };
  __dry(false); const wet = W.moisture(at.k); put(); const spots = g.tools.spots.length; __run(4); const wetBurn = W.burning.size;
  __dry(true); g.toasts.length = 0; put(); window.__f = at;
  return { wet, dry: W.moisture(at.k), spots, wetBurn, now: g.tools.spots.length, say: g.toasts.at(-1) };
});
check('wet leaves only smoulder', F.spots === 1 && F.wetBurn === 0, F); check('dry leaves take', F.now === 1); await shot('spot');
const F2 = await page.evaluate(() => { __dry(true); __run(8); const n = game.fire.burning.size, st = game.fire.state[__f.k]; game.fire.reset(); return { n, st }; });
check('and after a few seconds the woods have it', F2.n >= 1 && F2.st > 0, F2);
const swing = await page.evaluate(async () => { const g = game, P = g.player; P.pitch = 0; g.camera.rotation.x = 0; g.camera.updateMatrixWorld(true); const a = g.tools.torchAim(); return !a || !a.ground; });
check('swung level at an animal it lights nothing', swing);
const H = await page.evaluate(() => {
  const g = game; __dry(true);
  for (const S of g.structures.list) { if (!S.age) continue; S.prepare(); for (const m of S.members) {
    if (m.state !== 0 || m.layer !== 'outer' || m.mat !== 'board') continue; const p = S.toWorld(m.obb.c.clone()); if (Math.abs(p.y - WG.groundAt(p.x, p.z) - 1.3) > 0.6) continue;
    __look(p.x, p.y, p.z, 1.5); const b = g.tools.torchAim(); if (!b?.m) continue; g.focus = null; g.tools.touch(); const once = b.m.burn; g.tools.touch(); g.tools.touch(); const r = { once, burn: b.m.burn, wet: b.m.wet, id: S.id }; const B = g.houseFire.burning.get(S); if (B) { for (const q of B.set) q.burn = 0; B.set.clear(); } return r; } }
  return null;
});
check('an old house takes light from it, not at the first touch', H && !(H.once > 0) && H.burn > 0, H);
const Q = await page.evaluate(() => {
  const g = game, P = g.player, st = P.stats; P.torchLit = false; g.inv.add('lantern', 1); st.oil = 80; st.fuel = 60; P.useLantern = true; const ign = g.ignition(); g.hotbar.held = 'torch'; g.toggleTorch(); const lit = P.torchLit && !P.useLantern;
  g.inv.remove('stone', 99); g.hotbar.held = 'hands'; let took = null; const old = g.interact; g.interact = (o) => { took = o; }; g.focus = { kind: 'x' }; P.thrustT = 0; g.hotbar.use(); g.interact = old; g.focus = null;
  return { ign, lit, took: !!took };
});
check('a lit lantern lights a fire, and the torch', Q.ign === 'torch' && Q.lit, Q); check('an empty hand takes hold of what is in front of it', Q.took);
// ---- the save itself, and the page loaded afresh
await page.evaluate(() => { __look(__T.x, __T.y + 1, __T.z, 3); game.state = 'playing'; game.save(true); window.__old = 1; sessionStorage.setItem('tt', JSON.stringify([__T, __B, __L])); game.state = 'paused'; game.loadGame(); });
await page.waitForFunction(() => !window.__old && window.game && game.state === 'playing', null, { timeout: 200000 }).catch(() => errs.push('the save never loaded'));
await page.waitForFunction(() => { const [T, B] = JSON.parse(sessionStorage.getItem('tt')), g = game, c = (q) => g.chunks.chunks.get(g.chunks.key(q.cx, q.cz))?.state === 'ready'; return c(T) && c(B); }, null, { timeout: 200000 }).catch(() => errs.push('the country never loaded'));
const R2 = await page.evaluate(() => { const L = JSON.parse(sessionStorage.getItem('tt'))[2]; return L.length > 0 && L.every((q) => game.limbCuts.trees.get(`${q.cx},${q.cz},${q.t},${q.i}`)?.includes(q.n)); });
check('and the lopped limbs', R2);
const R = await page.evaluate(() => { const [T, B] = JSON.parse(sessionStorage.getItem('tt')), g = game, at = (q) => g.chunks.chunks.get(g.chunks.key(q.cx, q.cz))?.data?.inst[q.t]?.m[q.i * 16 + 15]; return { tree: at(T), brush: at(B), fallen: g.aftermath.fallen.length, gone: g.aftermath.fallen[0]?.gone, stump: [...g.aftermath.live.values()].some((l) => l.cut && l.ev.gone && l.cut.stump.visible) }; });
check('a save and a fresh page keep the felled tree and the cut brush', R.tree === 0 && R.brush === 0 && R.gone === 1 && R.stump, R);
if (errs.length) { fails++; console.log('ERRORS\n' + [...new Set(errs)].slice(0, 6).join('\n')); }
console.log(fails ? `${fails} failed` : 'all passed'); await browser.close(); process.exit(fails ? 1 : 0);
