// The trout you can see and the autumn run (game/creek.js, trout.js), and what comes to it: that a fish is drawn through
// the water; that they gather on the beds and go again, none made or lost by it, none over a fall; that they dart and
// come back; that a bear finds a bed, fishes it and thins it, keeps its ground there, and a raccoon does the same by night.
//   PORT=5199 SEED=4242 node tools/trouttest.mjs      (stepped by hand: about a minute)
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 4242}&season=autumn`);
const r = await page.evaluate(async () => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.settings.glance = false; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const C = game.creek, R = C.reaches, env = game.env, F = game.fauna, S = F.shoal, P = game.player, eco = game.eco, out = {};
  const sum = (f) => R.filter(f).reduce((a, q) => a + q.n, 0), room = (f) => R.filter(f).reduce((a, q) => a + q.base, 0), per = (f) => sum(f) / room(f);
  // ---- the run, through its weeks (the clock's year set by hand)
  const at = (y) => { env.year = y; env.season = y < 2 ? 'summer' : y < 3 ? 'autumn' : 'winter'; };
  for (const q of R) { q.n = q.base * 0.9; q.T = 11; } C.settled = true;
  const bed = (q) => q.bed, not = (q) => !q.bed && q.base > 1;
  at(2.1); C.move(0.01); C.scentMap(); out.before = [per(bed), per(not), Math.max(...C.map)];
  const n0 = sum(() => true); at(2.6); for (let i = 0; i < 300; i++) C.move(0.01); C.scentMap(); out.on = [per(bed), per(not), Math.max(...C.map)]; out.kept = [n0, sum(() => true)];
  // nothing goes up a fall, run or no run
  const save = R.map((q) => q.n), fall = R.find((q) => q.fall && q.base > 0.5 && !q.up.length) || R.find((q) => q.fall && q.base > 0.3); if (fall) { const up = new Set([fall.id]); (function w(i) { for (const u of R[i].up) { up.add(u); w(u); } })(fall.id); for (const u of up) R[u].n = 0; for (let i = 0; i < 100; i++) C.move(0.01); out.over = [...up].reduce((a, u) => a + R[u].n, 0); } R.forEach((q, i) => { q.n = save[i]; });
  // the food web's own score draws a bear to a bed
  eco.update(1.1); eco.S.season = 'autumn'; const H = eco.HALF; let B0 = C.beds.filter((q) => q.n > 12 && Math.abs(q.bx) < H - 300 && Math.abs(q.bz) < H - 300).sort((a, b) => b.n - a.n)[0], c = eco.ci(B0.bx, B0.bz); const s1 = eco.score('bear', c), m = C.map[c]; C.map[c] = 0; out.score = [eco.score('bear', c), s1]; C.map[c] = m;
  // ---- by the water
  env.time = 0.5; const dt = 1 / 20, step = (s, f) => { for (let i = 0; i < s / dt; i++) { game.time += dt; f(); } };
  P.spawn(B0.bx + 16, B0.bz + 16, 0); P.noise = 0; S.clear(); S.fresh = true; step(8, () => S.update(dt));
  const seen = S.fish.filter((f) => f.q === B0 && !f.gone); out.seen = [seen.length, seen.filter((f) => Math.hypot(f.x - B0.bx, f.z - B0.bz) < 6).length, seen.filter((f) => f.lv - f.y > 0.02).length >= seen.length * 0.8];
  step(60, () => S.update(dt)); out.leaps = S.leaps;
  // (the ground and the water there made first: the frame loop is held)
  for (let i = 0; i < 120 && !(i > 5 && game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0); i++) { game.chunks.update(P.pos.x, P.pos.z); await new Promise((k) => setTimeout(k, 150)); }
  // the picture: with the camera over one, does drawing it change the picture? (everything else as it is)
  out.drawn = 0; for (const f0 of S.fish.filter((f) => f.st === 'hold' && f.dep > 0.15 && !f.lake)) { // (the whole shoal: a limb hangs over most of them)
    game.camera.position.set(f0.x + 0.5, f0.lv + 1.6, f0.z + 0.5); game.camera.lookAt(f0.x, f0.y, f0.z); game.camera.updateMatrixWorld(true);
    const n = 160, T = game.post.rt.clone(); T.setSize(n, n); const px = (vis) => { S.mesh.visible = S.line.visible = vis; const r = game.renderer; r.setRenderTarget(T); r.clear(); r.render(game.scene, game.camera); const b = T.texture.type === 1016 ? new Uint16Array(n * n * 4) : T.texture.type === 1015 ? new Float32Array(n * n * 4) : new Uint8Array(n * n * 4); r.readRenderTargetPixels(T, 0, 0, n, n, b); r.setRenderTarget(null); return b; };
    try { px(true); const a = px(true), b = px(false); let d = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1]) d++; out.drawn = Math.max(out.drawn, d); } catch (e) { out.drawn = 'x ' + e.message; } S.mesh.visible = S.line.visible = true;
  }
  // you walk in on them: off they go, and back when you have stood away
  P.spawn(B0.bx, B0.bz, 0); P.noise = 1; const c0 = S.fish.filter((f) => f.q === B0 && f.st !== 'hide').length; step(1.5, () => S.update(dt)); out.dart = [c0, S.fish.filter((f) => f.q === B0 && Math.hypot(f.x - B0.bx, f.z - B0.bz) < 2.2 && f.st !== 'hide' && f.st !== 'dart').length]; P.spawn(B0.bx + 14, B0.bz + 14, 0); P.noise = 0; step(50, () => S.update(dt)); out.back = S.fish.filter((f) => f.q === B0 && f.st !== 'hide' && f.st !== 'dart').length;
  const land = (d, a0 = 0) => { for (let k = 0; k < 60; k++) { const a = a0 + (k % 2 ? 1 : -1) * k * 0.07, x = B0.bx + Math.sin(a) * d, z = B0.bz + Math.cos(a) * d; if (!game.waterAt(x, z) && Math.abs(game.groundY(x, z) - B0.y) < d * 0.35) return [x, z]; } return [B0.bx + d, B0.bz]; };
  // ---- the bear: set down 60 m off, it finds its way to them (a bed down in a gorge or under a fall may be past it: it tries the next)
  for (const q of [B0, ...C.beds.filter((q) => q !== B0 && q.n > 12 && Math.abs(q.bx) < H - 300 && Math.abs(q.bz) < H - 300).sort((a, b) => b.n - a.n).slice(0, 3)]) { if (out.bear?.had) break; B0 = q; for (const o of C.beds) if (o !== q && Math.hypot(o.bx - q.bx, o.bz - q.bz) < 500) o.n = 0; // (nor another nearer to it)
  // (you stand on the far side of it from there)
  const B = F.bear;
  for (const D of F.deer) D.state = 'off'; F.scentFactor = () => 0.5; eco.reach = () => null; eco.carcasses.length = 0; F.spawnBear(true); const [bx, bz] = land(60), [px, pz] = land(34, Math.PI); B.pos.set(bx, game.groundY(bx, bz), bz); P.spawn(px, pz, 0); if (B.grp) B.grp.x = bx; B.state = 'forage'; B.look = 0; F.cubs.forEach((x) => { x.state = 'off'; x.m.visible = false; }); B.cubs = 0; game.notes.delete('bearfish');
  const b0 = B0.n, seenIn = {}; let most = 0, wade = 0, vis = false; step(260, () => { F.updateBear(dt); S.update(dt); if (B.fp) seenIn[B.fp] = 1; most = Math.max(most, B.had || 0); if (B.fp === 'eat' && B.fish.visible) vis = true; if (B.fp === 'stand') { const w = game.waterAt(B.pos.x, B.pos.z); if (w) wade = Math.max(wade, w.level - B.pos.y); } });
  out.bear = { fp: Object.keys(seenIn), had: most, vis, wade: +wade.toFixed(2), n: [b0, B0.n], state: B.state, at: [B.pos.x - B0.bx, B.pos.z - B0.bz, B.ft], note: game.notes.has('bearfish') };
  // and you walk up on it
  B.badBed = null; F.dropFish(B); B.fishCool = 0; B.state = 'forage'; B.pos.set(B0.bx, game.groundY(B0.bx, B0.bz), B0.bz); B0.n = 20; F.scentFactor = () => 1; const R0 = Math.random; P.spawn(...land(60), 0); step(3, () => F.updateBear(dt)); Math.random = () => 0.3; P.spawn(...land(9), 0); step(0.3, () => F.updateBear(dt)); out.close = [B.state, B.defend]; Math.random = R0; step(9, () => F.updateBear(dt)); out.after = [B.state, B.fish.visible, !!B.bed]; F.reset(); }
  // ---- the raccoon, by night
  env.time = 0.95; env.update(0, P); const K = F.coon; P.spawn(...land(22), 0); P.noise = 0; let met = 0, ate = 0; const q0 = B0.n; for (let t = 0; t < 40 && !ate; t++) { K.cool = 0; step(20, () => { F.updateCoon(dt); if (K.state === 'dabble') met = 1; if (K.ate > 0) ate = 1; }); } out.coon = { met, ate, n: [q0, B0.n], day: env.dayFactor };
  // ---- the end of it: they go back down
  at(3.05); for (let i = 0; i < 300; i++) C.step(0.01); out.over2 = [per(bed), per(not), Math.max(...C.map), C.run];
  return out;
});
console.log(JSON.stringify(r)); const f = (a) => a.map((v) => (typeof v === 'number' ? +v.toFixed(2) : v)).join(' / ');
ok('before it they are spread as the water feeds them', Math.abs(r.before[0] - r.before[1]) < 0.15 && r.before[2] === 0, f(r.before));
ok('on the run they crowd the beds and thin elsewhere', r.on[0] > r.on[1] * 3 && r.on[2] > 0.8, f(r.on)); ok('none made or lost by it', Math.abs(r.kept[0] - r.kept[1]) < r.kept[0] * 0.03, f(r.kept));
if (r.over !== undefined) ok('none over a fall', r.over < 0.01, f([r.over])); ok('a bed is worth a bear\'s while', r.score[1] > r.score[0] + 0.5, f(r.score));
ok('you see them, over the gravel, under the water', r.seen[0] >= 8 && r.seen[1] >= 6 && r.seen[2], f(r.seen)); ok('and in the picture, through the surface', r.drawn > 60, `${r.drawn} of 25600 pixels`); ok('they jump', r.leaps > 0 && r.leaps < 60, `${r.leaps} in a minute`);
ok('walked in on, they dart', r.dart[0] > 4 && r.dart[1] <= 1, f(r.dart)); ok('and come back', r.back >= 5, `${r.back}`);
ok('a bear finds the bed and fishes it', ['go', 'stand', 'rush'].every((k) => r.bear.fp.includes(k)), `${r.bear.fp.join(' ')}, ${r.bear.state}, ${f(r.bear.at)}`); ok('it stands in no more than it can', r.bear.wade > 0.05 && r.bear.wade < 0.75, `${r.bear.wade} m`);
ok('takes some, and eats them on the bank', r.bear.had > 0 && r.bear.vis && r.bear.n[1] <= r.bear.n[0] - r.bear.had + 0.01, `${r.bear.had} taken, ${f(r.bear.n)}`); ok('the note is written', r.bear.note);
ok('come on it there and it stands its ground', r.close[0] === 'huff' && r.close[1], f(r.close)); ok('and nothing is left in its mouth when it goes', r.after[0] === 'forage' || !r.after[1] && !r.after[2], f(r.after));
ok('a raccoon comes to it by night, and takes one', r.coon.met && r.coon.ate && r.coon.n[1] < r.coon.n[0], JSON.stringify(r.coon));
ok('and after, they go back down', r.over2[0] < 1.3 && r.over2[1] > 0.5 && r.over2[2] === 0, f(r.over2));
ok('no errors', !logs.length, logs.slice(0, 4).join('\n')); await browser.close(); console.log(failed() ? `${failed()} failed` : 'all passed'); process.exit(failed() ? 1 : 0);
