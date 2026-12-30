// What fire does to what it reaches, and the heat of it: the front keeps to the pace the model gives (rothermel.js); brush is burnt to
// stalks and hardwoods stand; a house, a bridge, a fire tower and a fence each take from a fire at their feet, and a wet one doesn't;
// poles, a lean-to and a woodpile are lost; a campfire, a front, a house afire each warm you, by how near, and burn you too near.   node tools/firetouchtest.mjs
import { open, ok, failed } from './_page.mjs';
const t0 = Date.now(), { browser, page, logs } = await open('seed=4242&season=autumn', { w: 200, h: 120 });
const r = await page.evaluate(async () => {
  const g = game, F = g.fire, e = g.env, P = g.player, H = WG.groundAt, out = {}; g.newGame(); g.ui.hide(); g.godMode = true; F.fuel(0);
  const dry = (w = 0.3) => { e.time = 0.55; e.nextWeather = 1e9; e.setWeatherTarget('clear'); Object.assign(e.weather, e.target, { wind: w, rain: 0 }); e.dryness = 1; e.rainAccum = 0; e.snowCover = 0; e.region.rain = 0; e.rainField.patch = 0; e.rainField.fill(); };
  const clear = () => { F.reset(); g.burns.reset(); dry(); };
  const run = (s, dt = 0.5, each) => { for (let t = 0; t < s; t += dt) { F.update(dt); g.burns.update(dt); g.houseFire.update(dt); if (each?.(t)) return t; } return s; };
  const go = async (x, z) => { P.spawn(x, z, 0); const t = performance.now(); while (performance.now() - t < 9000) { g.chunks.update(x, z); await new Promise((q) => setTimeout(q, 20)); const c = g.chunks.chunks.get(g.chunks.key(Math.floor(x / 80), Math.floor(z / 80))); if (c?.state === 'ready' && performance.now() - t > 1200) return true; } return false; };
  const burnRound = (x, z, r) => { for (let a = -r; a <= r; a += 8) for (let b = -r; b <= r; b += 8) F.ignite(x + a, z + b, true); };
  // --- the pace of it: from one cell to the next, against the rate
  { dry(); const L = [], rnd = Math.random; Math.random = () => 0.999; // (no embers over it)
    for (const t of [1, 2, 4]) { let k = -1; for (let q = WG.GRID * 80 + 80; q < WG.GRID * 430; q += 13) if (F.fuel(q) === t && F.fuel(q + 1) === t && F.fuel(q - 1) === t && F.fuel(q + WG.GRID) === t && F.fuel(q - WG.GRID) === t && F.moisture(q) < 0.12) { k = q; break; } if (k < 0) continue; clear(); const x = -WG.HALF + (k % WG.GRID + 0.5) * 8, z = -WG.HALF + (((k / WG.GRID) | 0) + 0.5) * 8; F.ignite(x, z, true); const b = F.burning.get(k); let when = 0; run(1500, 0.5, (t) => { when = t; return !F.burning.size || [...F.burning.keys()].some((q) => q !== k && Math.abs(q % WG.GRID - k % WG.GRID) < 2 && Math.abs(((q / WG.GRID) | 0) - ((k / WG.GRID) | 0)) < 2); }); L.push({ t, s: when, model: 8 / Math.max(...b.rl) }); } out.pace = L; Math.random = rnd; }
  // --- what grows
  clear(); { let best = null; for (let q = WG.GRID * 200 + 200; q < WG.GRID * 330; q += 37) { let n = 0; for (const a of [-2, 0, 2]) for (const b of [-2, 0, 2]) n += F.fuel(q + a * WG.GRID + b) === 2; if (n === 9) { best = q; break; } }
    const x = -WG.HALF + (best % WG.GRID + 0.5) * 8, z = -WG.HALF + (((best / WG.GRID) | 0) + 0.5) * 8; out.chunk = await go(x, z); dry(); burnRound(x, z, 16); run(600);
    const c = g.chunks.chunks.get(g.chunks.key(Math.floor(x / 80), Math.floor(z / 80))), T = { trees: 0, black: 0, sc: 0, bush: 0, bushBurnt: 0, ground: 0, burnt: F.state.reduce((a, v) => a + (v === 2), 0), charred: 0, un: {} };
    const TR = new Set(); for (const t in c.data.inst) { const m = c.data.inst[t].m, tall = (g.chunks.flora.dims[t]?.h || 0) > 5; for (let o = 0; o < m.length; o += 16) { const X = m[o + 12], Z = m[o + 14]; if (Math.abs(X - x) > 14 || Math.abs(Z - z) > 14 || F.state[WG.cellIndex(X, Z)] !== 2) continue; const v = m[o + 15]; if (tall) { T.trees++; if (v > 1) T.sc++; if (v > 1.6) T.black++; } else if (v > 1) T.bushBurnt++; else if (v === 1) T.un[t] = (T.un[t] || 0) + 1; else T.ground++; } }
    T.charred = c.charred ? [...c.charred].filter((v) => v > 0.6).length : 0; out.grow = T; }
  // --- what was built
  // (up to six of each: a swept yard keeps the flames off, and then it is down to the embers, so some are lost and some are not)
  const kinds = {}, at = (kind) => WG.W().sites.filter((s) => s.kind === kind).map((s) => g.structures.list.filter((S) => S.members.length > 25 && Math.hypot(S.center.x - s.x, S.center.z - s.z) < 25).sort((a, b) => b.members.length - a.members.length)[0]).filter(Boolean);
  const fence = (S) => { if (S.members.length < 9 || S.members.length > 80 || S.radius < 6) return false; S.prepare(); return S.members.every((m) => m.kind === 'part' && m.mat !== 'iron' && m.mat !== 'stone' && Math.min(...m.obb.h) < 0.08 && S.toWorld(m.obb.c.clone()).y - H(S.center.x, S.center.z) < 1.6); };
  const wood = (S) => S.members.some((m) => m.mat === 'board' || m.mat === 'hewn' || m.mat === 'log');
  const pick = { house: at('homestead'), tower: at('lookout'), bridge: g.structures.list.filter((S) => S.members.length > 60 && S.radius > 12 && WG.waterNear(S.center.x, S.center.z) && S.members.every((m) => m.kind === 'part') && wood(S)), fence: g.structures.list.filter(fence) };
  // (the wind and the dice the same each run: left as the page woke with them, the losses of a whole run went up and down together)
  const air = e.air.at, rnd = Math.random; let blow = 0, sd = 1; e.air.at = (x, z, o = {}) => Object.assign(o, { x: Math.cos(blow) * 0.6, z: Math.sin(blow) * 0.6 }); Math.random = () => { sd = (sd + 0x6D2B79F5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (const wet of [0, 1]) for (const k in pick) {
    if (wet && k !== 'house') continue; const T = { of: 0, took: 0, s: [] }; kinds[k + (wet ? ' soaked' : '')] = T;
    const six = pick[k].slice(0, k === 'bridge' ? 12 : 6); for (const S of k === 'bridge' ? [...six, ...six, ...six] : six) { blow = T.of * 1.7 + 0.4; // (a bridge is lost or not by the way the wind has the fire come at it: three winds at each)
      g.houseFire.burning.clear(); clear(); if (wet) { e.dryness = 0.6; } dry(0.6); S.prepare(); for (const m of S.members) { m.burn = 0; m.heat = 0; m.wet = wet ? 0.95 : 0; } P.pos.set(S.center.x + 60, S.center.y, S.center.z); T.of++;
      const R = Math.ceil((S.radius + 14) / 8) * 8; for (let a = -R; a <= R; a += 8) for (const b of [-R, R]) { F.ignite(S.center.x + a, S.center.z + b, true); F.ignite(S.center.x + b, S.center.z + a, true); } let when = null; run(400, 0.5, (t) => { if (wet) for (const m of S.members) m.wet = 0.95; if (g.houseFire.burning.get(S)?.set.size) { when = t; return true; } }); if (when !== null) { T.took++; T.s.push(when); }
    }
  }
  e.air.at = air; Math.random = rnd; out.built = kinds; g.houseFire.burning.clear();
  // --- poles, and your own things
  { clear(); const p = g.poles.list.find((q) => !q.down && q.wood > 0 && F.fuel(WG.cellIndex(q.x, q.z)) === 1) || g.poles.list.find((q) => F.fuel(WG.cellIndex(q.x, q.z)) > 0); if (p) { P.pos.set(p.x + 30, p.y, p.z); burnRound(p.x, p.z, 8); run(500); out.pole = { fuel: F.fuel(WG.cellIndex(p.x, p.z)), burned: p.burned, down: !!p.down }; } }
  { clear(); let q = WG.GRID * 256 + 256; while (F.fuel(q) !== 2) q += 3; const x = -WG.HALF + (q % WG.GRID + 0.5) * 8, z = -WG.HALF + (((q / WG.GRID) | 0) + 0.5) * 8; P.pos.set(x + 20, H(x, z), z); g.buildLeanTo?.(x, z, 0); const n = g.leanBuilt?.length || 0, sh = g.shelters.length; burnRound(x, z, 8); run(700); out.lean = { n, left: g.leanBuilt?.length, sh, sh2: g.shelters.length }; }
  // --- warmth
  { clear(); const m = await import('/src/render/fx.js'), fx = P.pos.x + 200, fz = P.pos.z, y = H(fx, fz), f = m.makeCampfire(g, fx, y, fz); f.burn = 200; f.coal = 1; g.fires.push(f); const q = [1, 2, 4, 8].map((d) => +g.burns.heat(fx + d, y + 0.9, fz).toFixed(3)); g.fires.length = 0; const cold = g.burns.heat(fx + 2, y + 0.9, fz); f.burn = 0; g.fires.push(f); const coals = g.burns.heat(fx + 1.5, y + 0.9, fz); g.fires.length = 0;
    const S = pick.house.map((q) => { q.prepare(); return [q.members.filter((m) => m.state === 0 && !m.char).length, q]; }).sort((a, b) => b[0] - a[0])[0][1]; S.prepare(); for (const q of S.members) { q.wet = 0; q.burn = 0; q.heat = 0; } let i = 0; for (const q of S.members) if (i++ % 4 === 0) g.houseFire.ignite(S, q); P.pos.set(S.center.x + 20, S.center.y, S.center.z); for (let t = 0; t < 12; t += 0.5) g.houseFire.update(0.5); g.houseFire.draw(0.1); const house = [S.radius + 2, S.radius + 8, S.radius + 25].map((d) => +g.burns.heat(S.center.x + d, S.center.y, S.center.z).toFixed(3));
    const warm = (d) => { P.pos.set(S.center.x + d, H(S.center.x + d, S.center.z), S.center.z); g.godMode = false; P.stats.warmth = 40; P.stats.health = 100; P.wet = 0; e.temp = -5; for (let t = 0; t < 10; t += 0.05) g.updateStats(0.05); const o = { w: +(P.stats.warmth - 40).toFixed(2), hp: +P.stats.health.toFixed(1), q: +g.heatOnYou.toFixed(2) }; g.godMode = true; return o; };
    out.warm = { q, cold, coals, house, on: [pick.house.length, S.members.length, S.members.filter((m) => m.state === 0).length, g.houseFire.burning.get(S)?.set.size, g.houseFire.hot.length, g.houseFire.hot[0]?.kW, g.houseFire.hot[0]?.p.toArray(), S.center.toArray()], at: warm(S.radius + 9), far: warm(S.radius + 160) }; g.houseFire.burning.clear(); g.houseFire.hot.length = 0;
    clear(); let k = WG.GRID * 250 + 250; while (F.fuel(k) !== 1) k += 3; const x = -WG.HALF + (k % WG.GRID + 0.5) * 8, z = -WG.HALF + (((k / WG.GRID) | 0) + 0.5) * 8; P.pos.set(x + 10, H(x + 10, z), z); burnRound(x, z, 0); run(6); F.draw?.(0.1); out.front = [1, 4, 10, 30].map((d) => { const L = F.line[0]; return L ? +g.burns.heat(L.x0 + d, H(L.x0 + d, L.z0) + 0.9, L.z0).toFixed(3) : null; }); out.frontH = F.line[0]?.h0; }
  return out;
});
if (process.env.V) console.log(JSON.stringify(r, null, 1));
for (const p of r.pace) ok(`fuel ${p.t}: 8 m in the time the model gives`, p.s < p.model * 1.6 + 25 && p.s > p.model * 0.5, `${p.s} s, against ${p.model.toFixed(0)} s`);
const G = r.grow; for (const t of ['moss', 'rock', 'mrock', 'slabrock', 'roundrock', 'outcrop', 'pebbles', 'stone', 'crawstone']) delete G.un[t];
ok('brush is burnt to stalks', G.bushBurnt + G.ground > 0 && !Object.keys(G.un).length, `${G.bushBurnt} black, ${G.ground} gone; left: ${JSON.stringify(G.un)}`);
ok('most hardwoods live through a fire in the leaves, scorched', G.sc > 0 && G.black < G.trees * 0.5, `${G.sc} of ${G.trees} scorched, ${G.black} killed`);
ok('the ground is black', G.charred > 20, `${G.charred} points`);
for (const k of ['house', 'bridge', 'tower', 'fence']) ok(`a ${k} is lost to a fire round it`, r.built[k].of > 0 && r.built[k].took >= r.built[k].of * 0.3, `${r.built[k].took} of ${r.built[k].of}, after ${r.built[k].s.join(', ')} s`);
ok('fewer when they are soaked', r.built['house soaked'].took * 2 <= r.built.house.took, JSON.stringify(r.built['house soaked']));
ok('a pole burns through', r.pole?.burned, JSON.stringify(r.pole)); ok('a lean-to is lost', r.lean.n > 0 && r.lean.left < r.lean.n && r.lean.sh2 < r.lean.sh, JSON.stringify(r.lean));
const w = r.warm; ok('a campfire warms you, more the nearer', w.q[0] > w.q[1] && w.q[1] > w.q[2] && w.q[2] > w.q[3] && w.q[1] > 0.15 && w.q[1] < 1.5 && !w.cold, w.q.join(' ') + ' kW/m² at 1, 2, 4, 8 m'); ok('and so do its coals', w.coals > 0.05, w.coals.toFixed(3));
ok('a house afire is felt from well off, and too much close to', w.house[0] > 2.5 && w.house[2] > 0.15 && w.house[2] < 2.5, w.house.join(' ') + ' kW/m² ' + (process.env.V ? JSON.stringify(w.on) : '')); ok('it keeps you warm in the cold', w.at.w > 0 && w.at.w > w.far.w, JSON.stringify([w.at, w.far]));
ok('the front of a wildfire too', r.front[0] > r.front[2] && r.front[2] > r.front[3] && r.front[2] > 0.03, r.front.join(' ') + ` at 1, 4, 10, 30 m of flames ${r.frontH?.toFixed(1)} m`);
ok('no errors', !logs.length, logs.slice(0, 3).join('\n')); console.log(((Date.now() - t0) / 1000).toFixed(0) + ' s'); await browser.close(); process.exit(failed() ? 1 : 0);
