// tools/breaktest.mjs — the johnboat split and broken (game/boat.js blow, mend, wreck): a boulder stood in the current
// under her, met at speed, slowly, and with the river only holding her on it; a shoal in fast water and in slow; what a split
// ships against what you bail, poling and not; patched on the bank with what you have; the blows it takes to lose her; and
// all of it through a save. PORT=5199 SEED=1 node tools/breaktest.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 1}&season=summer`);
const R = await page.evaluate(() => {
  const g = game, B = g.boat, P = g.player, I = g.inv, b = B.boats[0], W = WG.W(), o = {}, T = []; g.newGame(); g.ui.hide(); g.frame = () => {}; g.settings.glance = false; g.toast = (s) => T.push(s);
  const D = (x, z) => { const w = WG.waterAt(x, z); return w ? w.level - WG.height(x, z) : -1; }, keys = new Set(), input = { key: (k) => keys.has(k) };
  const step = (secs, f) => { for (let t = 0; t < secs; t += 0.05) { g.time += 0.05; P.stats.stamina = 100; if (f && f(t)) break; B.update(0.05, input); } };
  const start = JSON.parse(JSON.stringify(B.toJSON())), fresh = (hole = 0) => { B.fromJSON(JSON.parse(JSON.stringify(start))); b.hole = hole; b.ax = b.az = 0; T.length = 0; keys.clear(); for (const k of ['resin', 'cloth', 'tinder', 'tincan']) I.remove(k, 99); g.time += 60; };
  const bare = g.colliders.query; const trunk = W.rivers.reduce((a, r) => r.length > a.length ? r : a);
  // deep running water, no white water: where the trials are made
  let best = null, calm = null; trunk.forEach((p, i) => { if (Math.abs(p.x) > WG.HALF - 248 || Math.abs(p.z) > WG.HALF - 248 || i < 20 || i > trunk.length - 40) return; const w = WG.waterAt(p.x, p.z), n = WG.waterAt(trunk[i + 6].x, trunk[i + 6].z); if (!w || !n || w.lake || (w.speed ?? 0) > 1.2 || (n.speed ?? 0) > 1.2 || D(p.x, p.z) < 0.8 || g.strainers.list.some((q) => Math.hypot(q.mx - p.x, q.mz - p.z) < 60)) return; if (!best || w.vel > best.v) best = { v: w.vel, p, w }; if (w.vel > 0.5 && w.vel < 1.15 && (n.vel ?? 9) < 1.15 && (WG.waterAt(trunk[i + 2].x, trunk[i + 2].z)?.vel ?? 9) < 1.15 && (!calm || w.vel > calm.v)) calm = { v: w.vel, p, w }; });
  let p, w, fx, fz; const site = (q) => { ({ p, w } = q); const L = Math.hypot(w.fx, w.fz); fx = w.fx / L; fz = w.fz / L; }; site(best); o.v = w.vel;
  const put = (hole = 0) => { fresh(hole); P.spawn(b.x, b.z, 0); B.interact(b.io); b.x = p.x; b.z = p.z; b.yaw = Math.atan2(-fx, -fz); b.ax = b.az = b.ux = b.uz = 0; T.length = 0; };
  const rock = (d, top) => { const c = { x: p.x + fx * d, z: p.z + fz * d, r: 0.7, kind: 0, rock: true, topped: true, y0: w.level - 3, y1: w.level + top }; g.colliders.insert(c); return c; };
  const meet = (top, k) => { put(); const c = rock(3.6, top); if (k) keys.add(k); let first = 0, why = ''; step(12, () => { if (b.hole && !first) { first = b.hole; why = [T.find((q) => /splits|shudders/.test(q))?.slice(0, 24), +Math.hypot(b.x - c.x, b.z - c.z).toFixed(1), +(b.current || 0).toFixed(1)]; } }); step(20); g.colliders.remove(c); return { first: +first.toFixed(2), after: +b.hole.toFixed(2), why }; };
  o.fast = meet(0.3, 'KeyW'); o.awash = meet(-0.05, 'KeyW'); o.under = meet(-0.5, 'KeyW'); if (calm) { site(calm); o.slow = { ...meet(0.3), v: w.vel }; site(best); }
  // a shoal
  const shoal = (v, sp) => { put(); b.ax = fx * v; b.az = fz * v; const H = b.hole; const was = B.blow; let k = 0; B.blow = (q, n, on) => { k = n; return was.call(B, q, n, on); }; let s = null; for (let i = 0; i < trunk.length - 2 && !s; i++) { const t = trunk[i], u = trunk[i + 1], l = Math.hypot(u.x - t.x, u.z - t.z) || 1; if (Math.abs(t.x) > WG.HALF - 248 || Math.abs(t.z) > WG.HALF - 248) continue; for (let d = -t.w - 2; d < t.w + 2; d += 0.6) { const x = t.x - (u.z - t.z) / l * d, z = t.z + (u.x - t.x) / l * d, q = WG.waterAt(x, z); if (q && q.level - WG.height(x, z) > 0.04 && q.level - WG.height(x, z) < 0.12 && ((q.speed ?? 0) > 1.2) === sp) { s = [x, z]; break; } } } if (!s) { B.blow = was; return null; } b.x = s[0]; b.z = s[1]; b.aground = false; step(0.1); B.blow = was; return +b.hole.toFixed(2); };
  o.shoalFast = shoal(2.4, true); o.shoalEasy = shoal(1.0, true); o.shoalQuiet = shoal(2.4, false);
  // the leak against the bailing, her kept where she is
  const leak = (hole, key, can) => { put(hole); if (can) I.add('tincan', 1); if (key) keys.add(key); b.bilge = 0.3; step(10, () => { b.x = p.x; b.z = p.z; b.bilge = Math.max(b.bilge, 0.001); }); return +((b.bilge - 0.3) / 10).toFixed(4); };
  o.leak = { small: leak(0.2), smallPole: leak(0.2, 'KeyW'), bad: leak(0.75), badCan: leak(0.75, null, true), sound: leak(0) }; put(0.9); b.bilge = 0; keys.add('KeyW'); let sank = 0; step(200, (t) => { b.x = p.x; b.z = p.z; if (!B.aboard) { sank = t; return true; } }); o.sank = Math.round(sank);
  // mended
  fresh(0.5); o.none = B.label(b.io); I.add('resin', 3); I.add('tinder', 1); I.add('cloth', 1); o.can = B.label(b.io); const h0 = g.env.time; B.interact(b.io); o.once = [+b.hole.toFixed(2), I.count('resin'), I.count('cloth'), I.count('tinder'), Math.round((g.env.time - h0) * 1440), !B.aboard]; B.interact(b.io); o.twice = [b.hole, I.count('resin'), I.count('tinder')]; B.interact(b.io); o.out = B.aboard === b;
  // until she is gone, in deep water, by the hardest blows there are
  put(); let n = 0; while (!b.wreck && n < 20) { g.time += 10; n++; B.blow(b, 1, 'x'); if (n === 1) { const j = JSON.parse(JSON.stringify(B.toJSON())); const h = b.hole; b.hole = 0; B.fromJSON(j); o.holeKept = Math.abs(b.hole - h) < 0.01; } } o.blows = n;
  o.wreck = { in: !B.aboard && P.wet === 1, hidden: !b.mesh.visible, boards: b.wreck.length, dry: b.wreck.every(([x, z]) => D(x, z) <= 0.05), drawn: !!b.bits, offered: !!b.io._cells?.length };
  step(5); const j = JSON.parse(JSON.stringify(B.toJSON())); B.fromJSON(JSON.parse(JSON.stringify(start))); o.undone = !b.wreck && b.mesh.visible && !!b.io._cells?.length && !b.bits; B.fromJSON(j); o.kept = !!b.wreck && !b.mesh.visible && !!b.bits && B.aboard === null; o.other = B.boats[1].mesh.visible && !B.boats[1].wreck;
  g.newGame(); B.init(); o.again = B.boats.every((q) => !q.wreck && q.hole === 0 && q.mesh.visible);
  return o;
});
ok('a rock met at speed splits her', R.fast.first > 0.1 && R.fast.first <= 0.34, `${R.fast.first} in ${R.v.toFixed(1)} m/s of water`); ok('once, though the river holds her on it', R.fast.after === R.fast.first, R.fast.after);
ok('so does one just awash', R.awash.first > 0.1, R.awash.first); ok('one well under does not', R.under.after === 0); ok('drifted onto in slow water, no harm', !R.slow || R.slow.after === 0, R.slow ? `${R.slow.after} at ${R.slow.v.toFixed(1)} m/s ${R.slow.why}` : 'no slow reach');
ok('a shoal in fast water, hard', R.shoalFast === null || R.shoalFast > 0.1, R.shoalFast); ok('not gently, nor in quiet water', !R.shoalEasy && !R.shoalQuiet, `${R.shoalEasy} ${R.shoalQuiet}`);
ok('a small split: resting the pole you gain on it, poling you lose', R.leak.small < 0 && R.leak.smallPole > 0, JSON.stringify(R.leak)); ok('a bad one gains on your hands, not on a can', R.leak.bad > 0 && R.leak.badCan < 0);
ok('left to it, a bad one sinks her in a minute or so', R.sank > 25 && R.sank < 90, `${R.sank} s`);
ok('she says what she wants', /wants pitch/.test(R.none) && /Patch/.test(R.can)); ok('one patch: a pitch, a rag, twenty minutes, most of it', JSON.stringify(R.once) === '[0.1,2,0,1,20,true]', JSON.stringify(R.once)); ok('another, with bark, and she is sound', JSON.stringify(R.twice) === '[0,1,0]' && R.out, JSON.stringify(R.twice));
ok('never fewer than three blows to lose her', R.blows === 3, R.blows); ok('then you are in the river and she is boards on the banks', R.wreck.in && R.wreck.hidden && R.wreck.boards > 3 && R.wreck.dry && R.wreck.drawn && !R.wreck.offered, JSON.stringify(R.wreck));
ok('a split is saved', R.holeKept); ok('and the wreck, and an older save puts her back', R.kept && R.undone && R.other); ok('new mountains, new boats', R.again);
ok('no page errors', !logs.filter((l) => !/Pointer/.test(l)).length, logs.slice(0, 3).join(' | '));
await browser.close(); process.exit(failed() ? 1 : 0);
