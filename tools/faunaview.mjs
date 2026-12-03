// The animals, posed in a clearing and photographed up close: AI is stopped and each animal is held in a
// state (walking, grazing, alert, running...) with its own animation running, so what is drawn is what the
// game draws.   SEED=9009 OUT=dir node tools/faunaview.mjs    (TIME=0.45, SEASON=summer, ONLY=deer,bear)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +(E.W || 960), height: +(E.H || 600) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text()); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
// a flat open spot near the start, away from water and trees
const spot = await page.evaluate((t) => {
  game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  game.godMode = true; game.env.time = +t; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const P = game.player.pos; let best = null, bs = 1e9;
  for (let i = 0; i < 4000; i++) {
    const a = i * 2.39996, d = 10 + Math.sqrt(i) * 9, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
    if (game.waterAt(x, z) || WG.nearestWaterDist(x, z) < 12) continue;
    let lo = 1e9, hi = -1e9; for (let k = 0; k < 16; k++) { const y = game.groundY(x + Math.cos(k) * 9 * (k % 2 + 1), z + Math.sin(k) * 9 * (k % 2 + 1)); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    let trees = 0; game.colliders.query(x, z, 14, (c) => { if (c.kind === 0) trees++; });
    const s = (hi - lo) * 3 + trees * 2 + WG.forestDensity(x, z) * 3;
    if (s < bs) { bs = s; best = { x, z }; }
  }
  return best;
}, E.TIME || 0.45);
await page.evaluate(([z, clean]) => { window.__zoom = z; if (clean) { game.post.uniforms.uInk.value = 0.05; game.post.uniforms.uColorMix.value = 0.9; } }, [+(E.ZOOM || 0.6), !!E.CLEAN]);
// the cast: [what, state, x offset, z offset, yaw]
const CAST = [
  ['buck', 'walk', 0, 0, 1.57], ['doe', 'graze', 0, 0, 1.57], ['doe', 'alert', 0, 0, 2.6], ['doe', 'flee', 0, 0, 1.57], ['doe', 'bedded', 0, 0, 1.2], ['fawn', 'walk', 0, 0, 2.0], ['buck', 'alert', 0, 0, 2.2],
  ['bear', 'walk', 0, 0, 1.57], ['bear', 'huff', 0, 0, 2.4], ['bear', 'run', 0, 0, 1.57], ['bear', 'den', 0, 0, 2.0],
  ['hen', 'feed', 0, 0, 1.57], ['hen', 'walk', 0, 0, 2.3], ['tom', 'strut', 0, 0, 2.0], ['tom', 'walk', 0, 0, 1.4], ['hen', 'fly', 0, 0, 1.57], ['hen', 'run', 0, 0, 1.57],
  ['coyote', 'trot', 0, 0, 1.57], ['coyote', 'stand', 0, 0, 2.2], ['coyote', 'howl', 0, 0, 1.9], ['coyote', 'feed', 0, 0, 1.57], ['coyote', 'run', 0, 0, 1.57], ['raccoon', 'walk', 0, 0, 1.57], ['raccoon', 'stand', 0, 0, 2.2], ['raccoon', 'paw', 0, 0, 1.57],
  ['squirrel', 'idle', 0, 0, 1.9], ['squirrel', 'run', 0, 0, 1.57], ['squirrel', 'climb', 0, 0, 1.57], ['rabbit', 'idle', 0, 0, 1.9], ['rabbit', 'run', 0, 0, 1.57],
].filter((c) => !E.ONLY || E.ONLY.split(',').some((o) => c[0].includes(o) || c[1] === o));
if (E.BIRDCLOSE) {
  // one of each, held a few metres in front of the camera: vulture, crow, songbird (flying), crow (folded)
  await page.evaluate((sp) => {
    const F = game.fauna, y = game.groundY(sp.x, sp.z) + 2.5, M = F.birdMesh, m4 = F.m4.constructor, e = new (game.camera.rotation.constructor)(0, 0, 0, 'YXZ');
    F.reset(); F.herdT = F.turkeyT = 1e9;
    const at = [[0, 1, 0, 0, -1.2, 0.25], [10, 0, 0, 0, 0.3, 0], [20, 2, 0, 0, 1.2, 0.25], [30, 0, 1, -0.6, 1.0, -0.4]];
    F.update = (dt) => {
      game.player.pos.set(sp.x, y - 2.5, sp.z);
      F.updateBirds(dt);
      const m = new m4(), q = game.camera.quaternion.clone();
      for (let i = 0; i < F.NB; i++) { M.getMatrixAt(i, m); m.makeScale(0, 0, 0); M.setMatrixAt(i, m); }
      for (const [i, kind, fold, dy, dx, yaw] of at) {
        e.set(0.25, yaw + Math.PI * 0.5, fold ? 0 : 0.15);
        m.makeRotationFromEuler(e).scale({ x: kind === 1 ? 1.45 : kind === 2 ? 0.32 * 2.5 : 0.9, y: kind === 1 ? 1.45 : kind === 2 ? 0.8 : 0.9, z: kind === 1 ? 1.45 : kind === 2 ? 0.8 : 0.9 }).setPosition(sp.x + 4, y + dy, sp.z + dx);
        M.setMatrixAt(i, m); M.userData.kind.array[i] = kind; M.userData.fold.array[i] = fold;
      }
      M.instanceMatrix.needsUpdate = M.userData.kind.needsUpdate = M.userData.fold.needsUpdate = true;
    };
    game.debugCam = { x: sp.x, y, z: sp.z, yaw: Math.atan2(-4, 0), pitch: -0.05 };
  }, spot);
  for (const k of [0, 1]) { await page.waitForTimeout(700 + k * 330); await page.screenshot({ path: `${E.OUT}/birdclose_${k}.png` }); }
}
if (E.BIRDS) {
  // the birds: a vulture kettle and a sky flock over a camera looking up, crows down in the field before it
  for (const [view, pitch] of [['sky', 0.5], ['ground', -0.12]]) {
    await page.evaluate(([sp, pitch, view]) => {
      const F = game.fauna, y = game.groundY(sp.x, sp.z);
      F.reset(); F.herdT = F.turkeyT = 1e9; F.update = (dt) => { game.player.pos.set(sp.x, y, sp.z); F.updateBirds(dt); };
      F.flocks[0].c.set(sp.x + 30, y + 26, sp.z + 6); F.flocks[0].r = 14;
      F.flocks[1].c.set(sp.x + 40, y + 18, sp.z - 20); F.flocks[1].r = 16;
      F.flocks[2].c.set(sp.x + 18, y + 7, sp.z + 4); F.flocks[2].r = 6;
      F.flocks[3].c.set(sp.x + 9, 1, sp.z); F.flocks[3].landed = true;
      for (const b of F.birds) b.p.set(0, -999, 0);
      game.player.spawn(sp.x - 2, sp.z, 0);
      const t = view === 'sky' ? { x: sp.x + 30, y: y + 22, z: sp.z } : { x: sp.x + 9, y: game.groundY(sp.x + 9, sp.z) + 0.3, z: sp.z }; const cy = y + 1.6;
      game.debugCam = { x: sp.x, y: cy, z: sp.z, yaw: Math.atan2(sp.x - t.x, sp.z - t.z), pitch: Math.atan2(t.y - cy, Math.hypot(t.x - sp.x, t.z - sp.z)) };
    }, [spot, pitch, view]);
    await page.waitForTimeout(2500);
    console.log(view, await page.evaluate(() => { const F = game.fauna, c = game.camera; return JSON.stringify({ P: game.player.pos.toArray().map((v) => v | 0), cam: c.position.toArray().map((v) => v | 0), dc: game.debugCam, f3: F.flocks[3].c.toArray().map((v) => v | 0), f0: F.flocks[0].c.toArray().map((v) => v | 0), b30: F.birds[30].p.toArray().map((v) => v | 0) }) + ' ' + F.birds.filter((b, i) => i % 5 === 0).map((b) => { const v = b.p.clone().project(c); return [b.flock, +v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(3)]; }).map(String).join(' '); }));
    await page.screenshot({ path: `${E.OUT}/birds_${view}.png` });
  }
}
for (const [what, state, , , yaw] of (E.BIRDS || E.BIRDCLOSE ? [] : CAST)) {
  await page.evaluate(([what, state, yaw, sp]) => {
    const F = game.fauna, x = sp.x, z = sp.z, y = game.groundY(x, z);
    F.reset(); F.herdT = F.turkeyT = 1e9;
    for (const b of F.birds) b.p.set(0, -999, 0);
    window.__stage = { what, state, x, z, y, yaw };
    if (!F.__orig) F.__orig = F.update.bind(F);
    // hold one animal in place, in its state, with its own animation running
    F.update = (dt) => F.stage ? F.stage(window.__stage, dt) : null;
    const s = window.__stage, size = (/bear/.test(what) ? 2.0 : /buck|doe/.test(what) ? 2.0 : /fawn|coyote/.test(what) ? 1.3 : /raccoon/.test(what) ? 0.7 : /hen|tom|poult/.test(what) ? 1.1 : 0.45) * +(window.__zoom || 1);
    const cam = { x: x + Math.sin(yaw + 1.57) * size * 2.2 + Math.sin(yaw) * size * 0.9, z: z + Math.cos(yaw + 1.57) * size * 2.2 + Math.cos(yaw) * size * 0.9 };
    if (state === 'climb') { const t = { x: x + Math.sin(yaw) * 0.6, z: z + Math.cos(yaw) * 0.6, r: 0.3, kind: 0 }; F.critters.forEach((c) => { c.tree = t; }); }
    const ly = y + (state === 'fly' ? 3.4 : state === 'climb' ? 1.6 : size * 0.32), cy = game.groundY(cam.x, cam.z) + size * 0.55 + (state === 'fly' ? 3 : state === 'climb' ? 1.4 : 0);
    game.player.spawn(cam.x + Math.sin(yaw + 1.57) * 2, cam.z + Math.cos(yaw + 1.57) * 2, 0);
    game.debugCam = { x: cam.x, y: Math.max(cy, ly + 0.1), z: cam.z, yaw: Math.atan2(cam.x - x, cam.z - z), pitch: Math.atan2(ly - Math.max(cy, ly + 0.1), Math.hypot(cam.x - x, cam.z - z)) };
    s.cam = cam;
  }, [what, state, yaw, spot]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(+(E.WAIT || 1400));
  if (E.SEQ) { for (let k = 0; k < +E.SEQ; k++) { await page.screenshot({ path: `${E.OUT}/seq_${what}_${state}_${String(k).padStart(2, '0')}.png` }); await page.waitForTimeout(+(E.STEP || 60)); } }
  else await page.screenshot({ path: `${E.OUT}/fauna_${what}_${state}.png` });
}
console.log(logs.join('\n') || 'ok');
await browser.close();
