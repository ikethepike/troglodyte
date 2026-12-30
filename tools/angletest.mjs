// The pole and line (game/angling.js): the cast goes where you look and the cork rides the water; a fish lying there
// comes to it; struck too soon or too late it is lost; held through a run the line parts, left slack it is off; played
// it is landed, one out of the creek and into the satchel; nothing in dead water; and through a hole in the ice.
//   PORT=5199 SEED=4242 node tools/angletest.mjs      (stepped by hand)
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 4242}&season=autumn`);
const r = await page.evaluate(async () => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.settings.glance = false; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const C = game.creek, F = game.fauna, S = F.shoal, P = game.player, HB = game.hotbar, A = HB.angle, inv = game.inv, out = {}, dt = 1 / 30, said = [];
  C.update(6.1); game.env.time = 0.76; inv.add('cordage', 1); HB.select('line', true); const toast = game.toast.bind(game); game.toast = (m, b) => { said.push(m); toast(m, b); };
  const tick = () => { game.time += dt; S.update(dt); HB.update(dt); A.late(); P.thrustT = Math.max(0, P.thrustT - dt); };
  const until = (f, s) => { let t = 0; for (; t < s && !f(); t += dt) tick(); return f() ? t : -1; };
  // a stand 4 to 7 m off a bed, on the bank, with water where it looks
  const stand = (q) => { let b = null, bs = 1e9; for (let a = 0; a < 6.28; a += 0.2) for (let d = 4.5; d < 7; d += 0.5) { const x = q.bx + Math.sin(a) * d, z = q.bz + Math.cos(a) * d, y = game.groundY(x, z), w = game.waterAt(x, z); if (w && w.level > y || y - q.y > 2.5) continue; const s = Math.abs(d - 5) + Math.abs(y - q.y); if (s < bs) { bs = s; b = [x, z]; } } if (!b) return false;
    P.spawn(b[0], b[1], Math.atan2(b[0] - q.bx, b[1] - q.bz)); P.crouch = true; P.noise = 0; const eye = P.pos.y + 1.1, d = Math.hypot(b[0] - q.bx, b[1] - q.bz); P.pitch = -Math.atan2(eye - game.waterAt(q.bx, q.bz).level, d); game.camera.position.set(b[0], eye, b[1]); game.camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ'); return true; };
  const q = C.beds.filter((q) => q.n > 12).sort((a, b) => b.n - a.n).find(stand); const fresh = () => { A.reset(); A.next = 0; game.fished?.clear(); S.clear(); S.fresh = true; for (let i = 0; i < 200; i++) tick(); }; fresh();
  HB.use(); out.fly = [A.st, until(() => A.st === 'soak', 3)]; out.at = [Math.hypot(A.x - q.bx, A.z - q.bz), !!game.waterAt(A.x, A.z)]; for (let i = 0; i < 20; i++) tick(); out.cork = [A.cork.visible, A.cork.position.y - A.lv, A.line.visible]; out.end = Math.hypot(A.a.array[0] - A.tip.x, A.a.array[1] - A.tip.y);
  // and to be seen: with the ground and the water there made, does drawing it change the picture? And gone when it is taken under
  for (let i = 0; i < 100 && !(i > 5 && game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0); i++) { game.chunks.update(P.pos.x, P.pos.z); await new Promise((k) => setTimeout(k, 150)); }
  game.scene.traverse((o) => { if (o.isMesh && o.renderOrder === 5) o.visible = false; }); // (the far land, which the frame loop cuts away about you, and it is held)
  const W = 960, H = 540, T = game.post.rt.clone(); T.setSize(W, H); game.camera.aspect = W / H; game.camera.updateProjectionMatrix();
  const shot = () => { const r = game.renderer, b = T.texture.type === 1016 ? new Uint16Array(W * H * 4) : T.texture.type === 1015 ? new Float32Array(W * H * 4) : new Uint8Array(W * H * 4); r.setRenderTarget(T); r.clear(); r.render(game.scene, game.camera); r.readRenderTargetPixels(T, 0, 0, W, H, b); r.setRenderTarget(null); return b; };
  const px = () => { A.cork.visible = true; shot(); const a = shot(); A.cork.visible = false; const b = shot(); A.cork.visible = true; let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1]) n++; return n; };
  const c0 = game.camera.position.clone(), r0 = game.camera.quaternion.clone(), un = Math.hypot(P.pos.x - A.x, P.pos.z - A.z); // (3 m from it on your side, over whatever stands on the bank)
  game.camera.position.set(A.x + (P.pos.x - A.x) / un * 2.4, A.lv + 1.9, A.z + (P.pos.z - A.z) / un * 2.4); game.camera.lookAt(A.x, A.lv, A.z); game.camera.updateMatrixWorld(true);
  out.seen = [px()]; A.cork.position.y -= 0.8; out.seen.push(px()); A.cork.position.y += 0.8; game.camera.position.copy(c0); game.camera.quaternion.copy(r0); game.camera.updateMatrixWorld(true);
  // how long for a bite, a few times over; and that it is one of those you can see
  const bite = () => { for (let k = 0; k < 40; k++) { if (A.st === 'idle') { A.next = 0; HB.use(); } if (until(() => A.st === 'take' || A.st === 'idle', 60) >= 0 && A.st === 'take') return true; } return false; };
  const t0 = game.time; let real = 0, n = 0; for (let i = 0; i < 6; i++) { A.reset(); if (bite()) { n++; if (A.f && S.fish.includes(A.f) && A.f.q === q && Math.hypot(A.f.x - A.x, A.f.z - A.z) < 0.5) real++; } } out.bites = [n, real, (game.time - t0) / 6, A.o.p]; for (let i = 0; i < 6; i++) tick(); out.under = A.cork.position.y - A.lv;
  // too late
  until(() => A.st !== 'take', 3); out.late = [A.st, said.at(-1)];
  // too soon
  for (let k = 0; k < 30; k++) { if (A.st === 'idle') { A.next = 0; HB.use(); } if (until(() => A.st === 'touch' || A.st === 'idle', 60) >= 0 && A.st === 'touch') break; } HB.use(); out.soon = [A.st, said.at(-1)];
  // held through everything; and let go of altogether
  const play = (how) => { fresh(); if (!bite()) return ['no bite']; HB.use(); const st = A.st; A.hold = false; let m = 0, t = 0, run = 0; for (; t < 60 && A.out; t += dt) { if (A.H) { run = A.H.run ? run + dt : 0; A.hold = how === 'hold' ? true : how === 'slack' ? false : !(A.H.run && run > 0.25); } tick(); m = Math.max(m, A.ten); } A.hold = null; return [st, t, m, said.at(-1), A.f === null]; };
  const fish = () => inv.count('fish'); const tally = (how, n) => { const c = [0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) { const f0 = fish(), r = play(how); if (fish() > f0) { c[0]++; c[3] += r[1]; } else if (/parts/.test(r[3])) c[1]++; else if (/slack/.test(r[3])) c[2]++; else c[4]++; } c[3] /= Math.max(1, c[0]); return c; };
  out.held = tally('hold', 12); out.slack = tally('slack', 5); const f0 = fish(), all = () => C.reaches.reduce((a, o) => a + o.n, 0), n0 = all(); out.played = tally('play', 12); out.count = [fish() - f0, n0 - all()]; out.left = [A.st, A.cork.visible, A.line.visible, S.fish.filter((f) => !f.gone && (f.st === 'hook' || f.st === 'take')).length];
  // put away with one on
  fresh(); if (bite()) HB.use(); HB.select('hands', true); tick(); out.away = [A.st, A.line.visible]; HB.select('line', true); for (let i = 0; i < 30; i++) tick();
  // no fish in it
  const n1 = q.n; for (const o of C.reaches) o.n = 0; S.clear(); A.spot = null; for (let i = 0; i < 60; i++) tick(); A.next = 0; HB.use(); out.dead = [until(() => A.st === 'touch', 60), said.at(-1)]; for (const o of C.reaches) o.n = o.base;
  // through the ice
  A.reset(); A.next = 0; game.env.setSeason('winter'); game.season = 'winter'; game.env.ice = 14; WG.W().ice = 14; let hole = null;
  for (const L of WG.W().lakes || []) for (const c of L.cells) { const x = -WG.HALF + ((c % WG.GRID) + 0.5) * 8, z = -WG.HALF + (((c / WG.GRID) | 0) + 0.5) * 8, w = game.waterAt(x, z), v = game.waterAt(x, z + 4); if (w?.lake && !w.quarry && w.ice > 3 && v?.ice > 3 && w.level - game.groundY(x, z) > 0.6 && !hole && C.thick(x, z) > 0.5) hole = { x, z, lv: w.level, ice: w.ice }; }
  out.iced = hole?.ice; P.pos.set(hole.x, hole.lv, hole.z + 4); P.yaw = 0; P.pitch = -0.35; game.camera.position.set(hole.x, hole.lv + 1.6, hole.z + 4); game.iceHole = null; HB.use(); out.noHole = [A.st, said.at(-1)]; game.iceHole = { x: hole.x, z: hole.z, until: game.time + 1e6 }; const i0 = fish(); for (let k = 0; k < 6 && fish() === i0; k++) { A.reset(); A.next = 0; if (!bite()) break; HB.use(); for (let t = 0; t < 60 && A.out; t += dt) { A.hold = !A.H?.run; tick(); } A.hold = null; } out.ice = fish() - i0;
  out.said = said.some((s) => /undefined|NaN/.test(s)); return out;
});
const f = (a) => a.map((v) => (typeof v === 'number' ? +v.toFixed(2) : v)).join(' / ');
ok('the bait goes out and into the water', r.fly[0] === 'fly' && r.fly[1] > 0.2 && r.fly[1] < 1.5, f(r.fly));
ok('where you look', r.at[0] < 1 && r.at[1], f(r.at));
ok('the cork rides on it, on the end of your line', r.cork[0] && r.cork[2] && r.cork[1] > 0.12 && r.cork[1] < 0.27 && r.end < 0.05, f(r.cork));
ok('you can see it on the water, and not when it is under', r.seen[0] > 90 && r.seen[1] < r.seen[0] * 0.5, /* (in clear water it can be made out down there) */ `${f(r.seen)} pixels of 960 x 540`);
ok('they take it, and they are the ones you can see', r.bites[0] === 6 && r.bites[1] >= 4, `${f(r.bites)} (bites / seen / s each / odds)`);
ok('and the cork goes under', r.under < -0.3, r.under.toFixed(2));
ok('too late and it is gone with the bait', r.late[0] === 'idle' && /grub/.test(r.late[1]), r.late[1]);
ok('too soon and you pull it away', r.soon[0] === 'idle' && /Too soon/.test(r.soon[1]), r.soon[1]);
ok('held through its runs, the line parts', r.held[1] >= 8, `${f(r.held)} (landed / parted / shaken / s / other)`);
ok('left slack, it is off', r.slack[2] === 5, f(r.slack));
ok('played, it comes in', r.played[0] >= 9 && r.played[3] > 3 && r.played[3] < 25, f(r.played));
ok('and each is one out of the creek', r.count[0] === r.played[0] && Math.abs(r.count[1] - r.count[0]) < 0.01, f(r.count));
ok('nothing left in the water after', r.left[0] === 'idle' && !r.left[1] && !r.left[2] && r.left[3] === 0, f(r.left));
ok('put the pole away and it is all in', r.away[0] === 'idle' && !r.away[1], f(r.away));
ok('nothing in dead water, and you are told', r.dead[0] === -1 && /no fish/.test(r.dead[1]), f(r.dead));
ok('ice wants a hole', r.iced > 3 && r.noHole[0] === 'idle' && /Chop/.test(r.noHole[1]), `${r.iced} ${f(r.noHole)}`);
ok('and through one you can catch', r.ice === 1, r.ice);
ok('no errors', !logs.length && !r.said, logs.join('\n'));
console.log(failed() ? `${failed()} failed` : 'all passed'); await browser.close(); process.exit(failed() ? 1 : 0);
