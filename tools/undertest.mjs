// Walks every cave and mine of a world with the player's own legs, the frame stepped by hand: in from outside, to the
// end of each way that can be reached, and out again; then blunders about at a run with no idea where the walls are.
// Then the bad air, the water to the roof, and a walk kept and picked up again under the ground.
//   SEED=9009 node tools/undertest.mjs      (prints a line for each and FAIL where something is wrong)
import { launch } from './_launch.mjs';
const SEED = process.env.SEED || 9009, browser = await launch(), page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title', null, { timeout: 120000 });
const out = await page.evaluate(() => {
  const g = game, res = []; g.newGame(); g.ui.hide(); g.frame = () => {}; const P = g.player, inp = g.input, CS = 0.4; g.env.holdYear = true; g.godMode = true;
  const F = WG.W().flood; F.fast = F.slow = 0;
  const tick = () => { const p = P.pos, cv = g.caveAt(p.x, p.z, p.y); g.inUnder = cv && cv.cave.water && cv.u > -0.6 ? cv : null; for (const U of g.unders) U.update(); g.underTick(1 / 30); P.update(1 / 30, inp); g.time += 1 / 30; };
  for (const U of g.unders) {
    const G = U.g, N = G.wd.length, id = `${U.kind} @${U.x | 0},${U.z | 0}`, cell = (x, z) => Math.round((z - G.z0) / CS) * G.nx + Math.round((x - G.x0) / CS), pos = (k) => [G.x0 + (k % G.nx) * CS, G.z0 + ((k / G.nx) | 0) * CS];
    // the way to every cell from the mouth, keeping to the middle
    const s0 = U.at(1.5), start = cell(s0.x, s0.z), prev = new Int32Array(N).fill(-1), q = [start]; prev[start] = start; const clear = (k) => { const [x, z] = pos(k); let ok = true; g.colliders.query(x, z, 1.5, (c) => { if (c.under && Math.hypot(c.x - x, c.z - z) < c.r + 0.42 && c.y1 > G.F[k] + 0.4) ok = false; }); return ok; };
    for (let h = 0; h < q.length; h++) { const k = q[h]; for (const d of [1, -1, G.nx, -G.nx]) { const b = k + d; if (prev[b] < 0 && G.wd[b] > 0.6 && G.C[b] - G.F[b] > 1.3 && !(G.lv[b] > G.C[b] - 0.45) && clear(b)) { prev[b] = k; q.push(b); } } }
    const goals = [['the end', U.at(U.len - 2)], ...U.ends.map((e, i) => [`way ${i}`, e])], walk = (pts) => {
      let i = 0, t = 0, stuck = 0, bump = 0, last = 1e9; inp.down.clear(); inp.down.add('KeyW');
      while (i < pts.length && t < 3000) { const [x, z] = pts[i], d = Math.hypot(x - P.pos.x, z - P.pos.z); if (d < 0.6) { i++; last = 1e9; stuck = 0; continue; } P.yaw = Math.atan2(P.pos.x - x, P.pos.z - z); const y = P.pos.y; tick(); if (Math.abs(P.pos.y - y) > 0.5) bump++; if (d > last - 0.005) { if (++stuck > 75) return { i, at: [x, z], bump }; } else stuck = 0; last = Math.min(last, d); t++; }
      inp.down.clear(); return { ok: i >= pts.length, bump, i }; };
    const said = [];
    for (const [name, e] of goals) {
      let k = cell(e.x, e.z), n = 0; if (prev[k] < 0) { let b = -1, bd = 2.5; for (const c of q) { const [x, z] = pos(c), d = Math.hypot(x - e.x, z - e.z); if (d < bd) { bd = d; b = c; } } k = b; } if (k < 0) { said.push(`${name} shut off`); continue; }
      const path = []; while (prev[k] !== k && n++ < 9000) { path.push(pos(k)); k = prev[k]; } path.reverse(); const pts = path.filter((_, i) => i % 3 === 2 || i === path.length - 1), out0 = U.P(-5), out1 = U.P(-1.5);
      P.spawn(out0[0], out0[1], 0); const a = walk([out1, [s0.x, s0.z], ...pts]), in_ = !!g.inUnder, b = a.ok ? walk([...pts].reverse().concat([[s0.x, s0.z], out1, out0])) : {}, free = !g.inUnder && Math.abs(P.pos.y - WG.groundAt(P.pos.x, P.pos.z)) < 1.2;
      said.push(`${name} ${(path.length * CS).toFixed(0)} m ${a.ok && in_ && b.ok && free ? 'in and out' : 'FAIL ' + JSON.stringify({ a, in_, b, free, u: g.inUnder?.u, p: [P.pos.x, P.pos.y, P.pos.z].map((v) => +v.toFixed(1)) })}${a.bump + (b.bump || 0) ? ` FAIL ${a.bump + b.bump} jolts` : ''}`);
    }
    // what there is to find in here can be got at from somewhere you can stand
    { const G2 = q.map(pos); g.interactables.query(U.cx, U.cz, U.br, (o) => { if (o.kind !== 'loot' || !U.query(o.x, o.z, o.y)) return; let b = 99; for (const [x, z] of G2) b = Math.min(b, Math.hypot(x - o.x, z - o.z)); said.push(b < o.r ? `'${o.label}' in reach` : `'${o.label}' FAIL ${b.toFixed(1)} m out of reach`); }); }
    // blundering: a run in any direction, a new one each second or so
    let out = 0, head = 0, lost = 0, seed = 7, deep = 0; /* (deep: how far in you last were. Out by the mouth and up the hill over it is not through the rock) */ const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; P.spawn(s0.x, s0.z, 0); { const p = U.at(12); P.pos.set(p.x, p.f + 0.05, p.z); }
    inp.down.add('KeyW'); inp.down.add('ShiftLeft');
    for (let t = 0; t < 3600; t++) { if (t % 35 === 0) { P.yaw = rnd() * 6.28; P.stats.stamina = 100; if (rnd() < 0.2) inp.down.add('Space'); else inp.down.delete('Space'); } tick(); const p = P.pos, u = (p.x - U.x) * U.ux + (p.z - U.z) * U.uz; if (g.inUnder) deep = g.inUnder.u; if (!g.inUnder) { if (deep > 1.5) lost++; if (u < -3 || u > 4) { const c = U.at(12); P.pos.set(c.x, c.f + 0.05, c.z); P.vel.set(0, 0, 0); } deep = 0; continue; } const w = U.read(G.wd, p.x, p.z); if (w < 0.15) out++; if (g.camera.position.y > U.read(G.C, p.x, p.z) - 0.1) head++; }
    inp.down.clear(); said.push(out > 5 || head > 5 || lost ? `blundering FAIL in the wall ${out}, head in the roof ${head}, out through the rock ${lost}` : `blundering ok${out + head ? ` (${out + head} frames of 3600 too close to the rock)` : ''}`);
    res.push(`${id}: ${said.join('; ')}`);
  }
  // the bad air: the torch, then you
  g.godMode = false; const U = g.unders.find((u) => u.ends.some((e) => e.bad && e.f > u.level - 0.6));
  if (U) { const e = U.ends.find((q) => q.bad && q.f > U.level - 0.6); P.spawn(e.x, e.z, 0); P.pos.y = e.f + 0.05; P.stats.health = 100; P.torchLit = true; P.stats.fuel = 100; let t = 0, dark = 0; while (t < 60 && P.stats.health > 40) { tick(); t += 1 / 30; if (!P.torchLit && !dark) dark = t; } res.push(`blackdamp: light out after ${dark.toFixed(1)} s, health 40 after ${t.toFixed(0)} s ${dark > 3 && dark < 12 && t > 12 && t < 60 ? 'ok' : 'FAIL'}`); } else res.push('blackdamp: none in this world');
  // the flood: how far in you can go dry-headed at low water and high
  P.stats.health = 100; for (const C of g.unders.filter((u) => u.kind === 'cave')) { const roof = (f) => { F.fast = f; F.slow = f * 0.8; C.update(); let n = 0; for (let u = 1; u < C.len; u++) { const p = C.at(u), w = C.water(p.x, p.z); if (w && w.level > C.read(C.g.C, p.x, p.z) - 0.35) n++; } return `${C.rise.toFixed(2)} m up, ${n} m of the way under to the roof`; }; { const a = roof(0), b = roof(1); if (C.rise < 0.8) res.push('FAIL no flood in it'); } res.push(`flood, cave @${C.x | 0},${C.z | 0}: ${roof(0)} -> ${roof(1)}`); } F.fast = F.slow = 0;
  // kept and picked up in there
  g.godMode = true; for (const C of g.unders.slice(0, 4)) { const p = C.at(Math.min(18, C.len - 3)); P.spawn(p.x, p.z, 0); P.pos.y = p.f + 0.05; tick(); const y = P.pos.y; g.save(true, '__undertest'); const d = localStorage.getItem('__undertest') || Object.keys(localStorage).map((k) => k.includes('__undertest') && localStorage.getItem(k)).find(Boolean); localStorage.removeItem('__undertest'); res.push(d ? `kept at ${JSON.parse(d).pos[1].toFixed(1)}, hill over it ${WG.groundAt(p.x, p.z).toFixed(1)}, in there: ${!!g.caveAt(p.x, p.z, JSON.parse(d).pos[1] + 0.2)}${g.caveAt(p.x, p.z, y + 0.2) ? '' : ' FAIL'}` : 'nothing kept'); }
  return res;
}).catch((e) => ['FAIL ' + e.message]);
console.log(out.join('\n')); console.log(errs.length ? 'FAIL errors: ' + errs.slice(0, 4).join('\n') : 'no errors');
await browser.close(); process.exitCode = out.some((l) => l.includes('FAIL')) || errs.length ? 1 : 0;
