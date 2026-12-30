// Going up a tree and swimming, by your own hands (game/climbswim.js). The game's clock is stopped and stepped by hand
// at 60 a second, so it is the same on any machine. Climbs the nearest big conifer: the eye goes up it without a jerk,
// a hand that has a hold keeps it, one hand always has one, Q half way turns you back, and at the top and the bottom
// all is as it was. Then swims, in a lake and in the big river: the stroke, the hands at the water, what you carry put
// away and brought back. Photographs both if OUT is set.
//   PORT=5199 SEED=4242 ONLY=climb,swim OUT=dir node tools/climbswimtest.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT, ONLY = (E.ONLY || 'climb,swim').split(',');
const browser = await launch(), page = await browser.newPage({ viewport: { width: +(E.W || 800), height: +(E.H || 500) } });
const errs = []; page.on('pageerror', (e) => /Pointer Lock/.test(e.message) || errs.push(e.message + ' ' + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error' && !/Pointer Lock/.test(m.text())) errs.push(m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 240000 });
await page.evaluate(async () => {
  window.lean = (await import('/src/game/climbswim.js')).lean;
  const g = game; g.newGame(); g.ui.hide(); g.godMode = true; g.env.holdYear = true; g.env.time = 0.45; g.env.nextWeather = 1e9; g.eventT = 1e9;
  Object.assign(g.env.weather, { fog: 0, rain: 0, cloud: 0.2, wind: 0.3, storm: 0 }); g.locked = true; g.settings.glance = false;
  document.getElementById('hud')?.style.setProperty('display', 'none');
  window.realFrame = Object.getPrototypeOf(g).frame; g.frame = () => {}; // (the loop lets go; from here it is stepped)
  const raf = window.requestAnimationFrame.bind(window);
  // n steps of a sixtieth; the last of them drawn if asked
  window.step = (n, draw = false, each = null) => {
    const post = g.post.render;
    for (let i = 0; i < n; i++) {
      g.last = 0; window.requestAnimationFrame = () => 0; g.post.render = draw && i === n - 1 ? post : () => {};
      realFrame.call(g, 1000 / 60); if (each) each(i);
    }
    g.post.render = post; window.requestAnimationFrame = raf;
  };
  window.put = async (x, z, yaw) => { g.player.spawn(x, z, yaw); for (let i = 0; i < 400; i++) { step(1); await new Promise((r) => setTimeout(r, 25)); if (i > 20 && g.chunks.loadedFraction() > 0.95 && !g.chunks.pending) break; } g.player.spawn(x, z, yaw); step(30); };
  window.held = (codes) => { const k = g.input.key.bind(g.input); g.input.key = (c) => codes.includes(c) || (window.realKey || k)(c); window.realKey ||= k; };
});
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const shot = async (n) => { if (OUT) { await page.evaluate(() => step(1, true)); await page.screenshot({ path: `${OUT}/${n}.png` }); } };

if (ONLY.includes('climb')) {
  const T = await page.evaluate(async () => {
    const P = game.player.pos; let best = null, bd = 1e9;
    game.colliders.query(P.x, P.z, 600, (c) => { if (c.kind === 2 && c.climb && game.nav.topsWoods(c)) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd) { bd = d; best = c; } } });
    if (!best) return null;
    await put(best.x + 1.1, best.z + 0.5, 0.4); game.player.pitch = 0; game.hotbar.held = 'torch'; game.player.torchLit = true; step(5);
    return { t: best.t, h: best.h, yaw: game.player.yaw };
  });
  ok(!!T, 'a tree to climb' + (T ? `: ${T.t}, ${T.h.toFixed(0)} m` : ''));
  if (T) {
    // up, recorded every step
    const rec = () => page.evaluate((frames) => {
      const cs = game.climbswim, C = cs.climb, R = [], v = game.camera.position.clone();
      step(frames, false, () => { const c = game.camera.position; R.push({ up: game.look?.up ?? -1, y: c.y, x: c.x, z: c.z, stow: cs.stow, hands: [0, 1].map((s) => { const m = cs.grip[s].visible ? cs.grip[s] : cs.loose[s].visible ? cs.loose[s] : null; return m && { p: m.position.toArray(), grip: m === cs.grip[s], on: C && Math.min(...C.holds.map((h) => (lean(C.m, C.o, h.h, v), Math.hypot(h.p.x + v.x - m.position.x, h.p.y - m.position.y, h.p.z + v.z - m.position.z)))) }; }) }); });
      return { R, n: C?.n };
    }, 60);
    const start = await page.evaluate(() => { game.lookOut(); return game.camera.position.toArray(); });
    let R = [], n = 0, sec = 0;
    for (; sec < 25; sec++) {
      const q = await rec(); R.push(...q.R); n = q.n || n;
      if (OUT && sec === 2) for (let f = 0; f < 7; f++) { await shot(`climb_${f}`); await page.evaluate(() => step(7)); }
      if (await page.evaluate(() => game.look?.phase === 'top')) break;
    }
    ok(await page.evaluate(() => game.look?.phase === 'top'), `up it in ${sec + 1} s, ${n} pulls, ${(R[R.length - 1].y - start[1]).toFixed(1)} m`);
    let jerk = 0, back = 0; for (let i = 1; i < R.length; i++) { const a = R[i - 1], b = R[i]; if (OUT && Math.abs(b.up - a.up) > 0.02) continue; jerk = Math.max(jerk, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)); back = Math.max(back, a.y - b.y); }
    ok(jerk < 0.2, `the eye never moves more than ${(jerk * 100).toFixed(1)} cm in a frame`); ok(back < 0.03, 'nor back down on the way up');
    const mid = R.filter((q) => q.up > 0.12 && q.up < 0.85), none = mid.filter((q) => !q.hands.some((h) => h && h.on < 0.01)).length;
    ok(mid.length > 60 && !none, `a hand on a hold in every one of ${mid.length} frames (${none} without)`);
    let slip = 0; for (let i = 1; i < mid.length; i++) for (let s = 0; s < 2; s++) { if (Math.abs(mid[i].up - mid[i - 1].up) > 0.02) continue; const a = mid[i - 1].hands[s], b = mid[i].hands[s]; if (a && b && a.on < 0.001 && b.on < 0.001) slip = Math.max(slip, Math.hypot(...a.p.map((v, k) => v - b.p[k]))); }
    ok(slip < 0.03, `and it does not slip on it (${(slip * 1000).toFixed(1)} mm a frame, the tree's own sway in it)`);
    ok(mid.every((q) => q.stow === 1), 'what you were holding put away');
    await page.evaluate(() => step(60)); await shot('climb_top');
    const top = await page.evaluate(() => ({ stow: game.climbswim.stow, vm: game.player.vm.visible, hands: [...game.climbswim.grip, ...game.climbswim.loose].some((m) => m.visible) }));
    ok(top.stow === 0 && top.vm && !top.hands, 'at the top the torch is back in your hand');
    // down
    await page.evaluate(() => game.lookOut()); await page.evaluate(() => step(120)); await shot('climb_down');
    const down = await page.evaluate(() => { let i = 0; while (game.look && i++ < 1500) step(1); step(30); const c = game.camera.position, P = game.player; return { s: i / 60, off: Math.hypot(c.x - P.pos.x, c.z - P.pos.z), h: c.y - P.pos.y, climb: !!game.climbswim.climb, meshes: game.scene.children.filter((o) => o.isInstancedMesh && o.count === 1 && o.material === game.climbswim.climb?.mesh.material).length }; });
    ok(!down.climb && down.off < 0.1 && Math.abs(down.h - 1.65) < 0.15, `and down again, on your feet (${JSON.stringify(down)})`);
    // half way, and thinking better of it
    const half = await page.evaluate(() => { game.player.stats.energy = 90; game.lookOut(); step(150); const y0 = game.camera.position.y, u = game.look.up; game.lookOut(); step(1); const y1 = game.camera.position.y; let i = 0; while (game.look && i++ < 1500) step(1); return { u, d: Math.abs(y1 - y0), done: !game.look }; });
    ok(half.u > 0.1 && half.u < 0.9 && half.d < 0.2 && half.done, `Q half way turns you back from where you are (${JSON.stringify(half)})`);
    // a hand on the mouse
    const led = await page.evaluate(() => { game.player.stats.energy = 90; game.lookOut(); step(60); game.player.look(400, 0); const a = game.player.yaw; step(60); const r = Math.abs(game.player.yaw - a); game.endLook(); let i = 0; while (game.look && i++ < 1500) step(1); return r; });
    ok(led < 1e-6, 'the view is yours as soon as you move it');
    // what can cut a climb short
    const cut = await page.evaluate(() => {
      const g = game, P = g.player, out = {}, yaw = 0.4, T = g.nav.climbableTree(P.pos), x = P.pos.x, z = P.pos.z;
      const clear = () => !g.look && !g.climbswim.climb && !P.liftY && !P.swayX && Math.hypot(g.camera.position.x - P.pos.x, g.camera.position.z - P.pos.z) < 0.1;
      const up = (n = 150) => { P.stats.energy = 90; g.lookOut(); step(n); return !!g.climbswim.climb; };
      const finish = () => { g.endLook(); let i = 0; while (g.look && i++ < 1500) step(1); };
      // the glance the field note gives, still going when you start
      P.yaw = yaw; g.settings.glance = true; g.glanceAt({ x: T.x + 4, y: P.pos.y + 6, z: T.z }); step(20); const had = !!g.glance; up(60);
      out.glance = had && !g.glance && Math.abs(Math.sin(P.yaw - g.climbswim.climb.face)) < 0.05 && !g.glanceAt({ x: T.x + 30, y: P.pos.y + 6, z: T.z }); finish(); g.settings.glance = false;
      // started crouched, C held
      held(['KeyC']); step(40); up(1); let j = 0, y = g.camera.position.y; step(240, false, () => { j = Math.max(j, Math.abs(g.camera.position.y - y)); y = g.camera.position.y; }); held([]); out.crouch = j < 0.2 && !P.crouch; finish(); step(40);
      up(); P.spawn(x, z, yaw); step(2); out.spawn = clear();
      up(); g.setFly(true); step(5); out.fly = !g.climbswim.climb && !g.climbswim.grip.some((m) => m.visible); g.setFly(false); P.spawn(x, z, yaw); step(30);
      up(); const r = T.r; T.r = 0; step(2); out.felled = clear(); T.r = r;
      return out;
    });
    for (const [k, v] of Object.entries(cut)) ok(v, `cut short or crossed cleanly: ${k}`);
  }
}

if (ONLY.includes('swim')) {
  const spots = await page.evaluate(() => {
    const W = WG.W(), out = {}, deep = (x, z, d) => { const w = WG.waterAt(x, z); return w && !(w.ice > 0) && w.level - WG.height(x, z) > d; };
    const room = (x, z, d) => { for (let r = 0; r <= 9; r += 3) for (let a = 0; a < 6.28; a += 0.7) if (!deep(x + Math.cos(a) * r, z + Math.sin(a) * r, d)) return false; return true; };
    for (const L of W.lakes || []) { for (const c of L.cells) { const x = -WG.HALF + ((c % WG.GRID) + 0.5) * 8, z = -WG.HALF + (((c / WG.GRID) | 0) + 0.5) * 8; if (room(x, z, 1.5)) { out.lake = { x, z }; break; } } if (out.lake) break; }
    for (const s of [...W.segs].sort((a, b) => b.wa - a.wa)) { const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2; if (Math.max(Math.abs(x), Math.abs(z)) < WG.HALF - 250 && room(x, z, 1.6)) { out.river = { x, z }; break; } }
    return out;
  });
  ok(spots.lake || spots.river, 'deep water: ' + JSON.stringify(spots));
  for (const [name, p] of Object.entries(spots)) {
    const a = await page.evaluate(async (p) => {
      held([]); await put(p.x, p.z, 0); const P = game.player; game.hotbar.held = 'torch'; P.pitch = -0.12; step(300); // (up off the bed, where you were set down)
     
      const w = WG.waterAt(P.pos.x, P.pos.z), t = { swim: P.swimming, eye: game.camera.position.y - w.level, stow: game.climbswim.stow, vm: P.vm.visible, open: game.climbswim.open.map((m) => m.visible && m.position.y - w.level) };
      return t;
    }, p);
    ok(a.swim && a.eye > 0.15 && a.eye < 0.5, `${name}: afloat, your eye ${a.eye.toFixed(2)} m over the water`);
    ok(a.stow === 1 && !a.vm && a.open.every((y) => y !== false && Math.abs(y) < 0.1), `${name}: treading water with both hands, at the surface (${a.open})`);
    await shot(`${name}_tread`);
    const b = await page.evaluate(() => { held(['KeyW']); step(120); const P = game.player, cs = game.climbswim, s = P.pos.clone(), R = []; step(186, false, () => { const w = WG.waterAt(P.pos.x, P.pos.z); if (P.swimming) R.push([cs.phase, cs.open[1].position.y - w.level, Math.hypot(cs.open[1].position.x - cs.open[0].position.x, cs.open[1].position.z - cs.open[0].position.z), game.camera.position.y - w.level]); }); let jump = 0; for (let i = 1; i < R.length; i++) jump = Math.max(jump, Math.abs(R[i][2] - R[i - 1][2]), Math.abs(R[i][1] - R[i - 1][1])); return { n: R.length, strokes: R.filter((q, i) => i && q[0] < R[i - 1][0]).length, wide: Math.max(...R.map((q) => q[2])), close: Math.min(...R.map((q) => q[2])), low: Math.min(...R.map((q) => q[1])), jump, v: s.distanceTo(P.pos) / 3.1, eye: Math.min(...R.map((q) => q[3])) }; });
    ok(b.strokes === 2 && b.wide > 0.7 && b.close < 0.3 && b.low < -0.15, `${name}: ${b.strokes} strokes in 3.1 s, hands together to ${b.wide.toFixed(2)} m apart and under (${b.low.toFixed(2)} m)`);
    ok(b.jump < 0.06 && b.eye > 0.12, `${name}: smoothly (${(b.jump * 100).toFixed(1)} cm a frame at most), your eye never under (${b.eye.toFixed(2)} m), ${b.v.toFixed(1)} m/s over the ground`);
    if (OUT) for (const q of [0.08, 0.3, 0.42, 0.6, 0.86]) { await page.evaluate((q) => { let i = 0; while (Math.abs(game.climbswim.phase - q) > 0.012 && i++ < 300) step(1); }, q); await shot(`${name}_swim_${q}`); }
  }
  const dead = await page.evaluate(() => { const g = game; held([]); step(60); const was = g.climbswim.open.some((m) => m.visible), od = g.ui.openDeath; g.ui.openDeath = () => {}; g.onDeath('cold'); const now = g.climbswim.open.some((m) => m.visible); g.state = 'playing'; return { was, now }; });
  ok(dead.was && !dead.now, 'dying in the water leaves no hands behind');
  const out = await page.evaluate(async () => { held([]); const s = WG.W().sites.find((q) => q.kind === 'start'); await put(s.x, s.z, 0); step(60); return { swim: game.player.swimming, stow: game.climbswim.stow, open: game.climbswim.open.some((m) => m.visible), vm: game.player.vm.visible }; });
  ok(!out.swim && out.stow === 0 && !out.open && out.vm, 'ashore, your hands are your own again');
}
ok(!errs.length, 'no page errors ' + [...new Set(errs)].slice(0, 4).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
