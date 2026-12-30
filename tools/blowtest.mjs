// Blowdown (game/blowdown.js): the patches a world begins with; a stand laid over by you, counted and
// photographed; the same fire set to windward of it with nothing down, with it green, and with it cured; the
// rabbits it holds; and the save.   SEED=7 OUT=dir node tools/blowtest.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 7;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 720, height: 450 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=autumn`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 120000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
const a = await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; const B = game.blowdown; return { n: B.patches.length, days: B.patches.map((p) => +(B.now - p.day).toFixed(0)), cells: B.down.reduce((s, v) => s + (v > 0.3), 0) }; });
ok('a world begins with old blowdowns', a.n >= 2 && a.cells > 50, JSON.stringify(a));
// ---- one laid down now, walked to
const b = await page.evaluate(async () => {
  const B = game.blowdown, F = game.fire, G = -WG.HALF, c = (x, z) => (((z - G) / 8) | 0) * WG.GRID + (((x - G) / 8) | 0); let P = null;
  // (in woods that burn, all along the edge the fire will come in by: a damp cove or a creek there stops it, whatever is down behind)
  for (let i = 0; i < 40; i++) { const n = B.patches.length; P = B.strike(B.now, 0.8, 1, 300); if (!P) continue; let good = 0; for (let v = -3; v <= 3; v++) for (const u of [0.5, 0.65, 0.8]) { const t = F.fuelType[c(P.x - P.fx * P.a * u - P.fz * v * 8, P.z - P.fz * P.a * u + P.fx * v * 8)]; if (t >= 2 && t !== 5) good++; } if (good >= 17) break; B.patches.length = n; B.rebuild(); P = null; }
  if (!P) return null;
  const x = P.x - P.fx * (P.a + 6), z = P.z - P.fz * (P.a + 6); window.__P = P;
  game.player.spawn(x, z, 0); game.env.nextWeather = 9999; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target); game.env.time = 0.5;
  const cx = P.x - P.fx * P.a * 0.6, cz = P.z - P.fz * P.a * 0.6; game.debugCam = { x: cx, y: Math.max(game.groundY(cx, cz), game.groundY(P.x, P.z)) + 13, z: cz, yaw: Math.atan2(-P.fx, -P.fz), pitch: -0.55 };
  return P;
});
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(800);
const c = await page.evaluate(() => {
  const P = __P, B = game.blowdown; let up = 0, down = 0, hang = 0;
  for (const c of game.chunks.chunks.values()) for (const t in c.data?.inst || {}) { const m = c.data.inst[t].m; for (let o = 0; o < m.length; o += 16) { if (!m[o + 15] || B.at(P, m[o + 12], m[o + 14]) < 0.6) continue; if (/^(hemlock|whitepine|pitchpine|spruce|poplar|oak|maple|beech|birch|sycamore|snag|chestnut)/.test(t)) up++; if (t === 'windthrow' || t === 'stump' && m[o + 13]) { down++; if (m[o + 13] > game.groundY(m[o + 12], m[o + 14]) + 0.8) hang++; } } }
  return { up, down, hang, drawn: game.renderer.info.render.calls };
});
ok('the stand is down', b && c.down > 5 && c.down > c.up * 1.5, JSON.stringify(c)); ok('none hanging in the air', c.hang === 0);
if (E.OUT) await page.screenshot({ path: `${E.OUT}/blowdown.png` });
// ---- the same dry fall day, the same wind, the same spark: bare, green, cured
const f = await page.evaluate(() => {
  const F = game.fire, B = game.blowdown, P = __P, env = game.env, keep = Float32Array.from(B.down), out = {}, rnd = Math.random;
  F.draw = () => {}; game.chunks.charCell = () => {};
  env.dryness = 0.9; env.rainAccum = 0; env.snowCover = 0; Object.assign(env.weather, { rain: 0, fog: 0, cloud: 0.1 });
  for (const mode of ['bare', 'green', 'cured']) {
    let s = 5; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    F.reset(); B.spent.clear(); B.down.set(keep); if (mode === 'bare') B.down.fill(0);
    B.day.fill(mode === 'cured' ? B.now - 20 : B.now - 0.5);
    for (let v = -3; v <= 3; v++) F.ignite(P.x - P.fx * P.a * 0.8 - P.fz * v * 8, P.z - P.fz * P.a * 0.8 + P.fx * v * 8, true);
    let flame = 0, crown = 0, took = null, T = 0;
    // (the range's wind set down the patch, and bent by the country as it is in play: game/terrainwind.js)
    const blow = () => env.air.update(0.5, P.fx, P.fz, 1.6, 0, 0, 0, F.burning); blow();
    for (; T < 900 && F.burning.size; T += 0.5) { blow(); F.update(0.5); for (const q of F.burning.values()) { if (B.at(P, q.x, q.z) < 0.5) continue; if (q.flame > flame) flame = q.flame; if (q.crown) crown++; } }
    let n = 0; for (let k = 0; k < F.state.length; k++) if (F.state[k] >= 1 && keep[k] > 0.3 && Math.abs(-WG.HALF + (k % WG.GRID + 0.5) * 8 - P.x) < P.a * 1.3 && Math.abs(-WG.HALF + (((k / WG.GRID) | 0) + 0.5) * 8 - P.z) < P.a * 1.3) n++;
    out[mode] = { flame: +flame.toFixed(1), crown, cells: n, spent: B.spent.size };
  }
  Math.random = rnd; F.reset(); B.spent.clear(); B.down.set(keep); return out;
});
console.log('fire', JSON.stringify(f));
ok('green, it holds a fire back', f.green.cells < f.bare.cells || f.green.flame <= f.bare.flame);
ok('cured, it burns far harder than the litter', f.cured.flame > f.bare.flame * 1.4 && f.cured.crown > f.bare.crown);
ok('and is used up', f.cured.spent > 10);
const r = await page.evaluate(() => {
  const E = game.eco, B = game.blowdown, P = __P; B.spent.clear(); B.rebuild(); if (!E.built) E.build(); for (E.row = 0; E.row < WG.GRID / 8;) E.scars();
  let c = E.ci(P.x, P.z); for (const u of [-0.7, 0, 0.7]) for (const v of [-0.7, 0, 0.7]) { const q = E.ci(P.x + P.fx * P.a * u - P.fz * P.b * v, P.z + P.fz * P.a * u + P.fx * P.b * v); if (E.gap[q] > E.gap[c]) c = q; } // (the cell with the most of it in: its middle may lie in a corner of one)
  const k1 = E.capR(c); const g = E.gap[c]; E.gap[c] = 0; const k0 = E.capR(c);
  const j = JSON.parse(JSON.stringify(B.toJSON())), s0 = B.down.reduce((a, b) => a + b, 0); B.patches = []; B.down.fill(0); B.fromJSON(j);
  return { g, k0, k1, s0, s1: B.down.reduce((a, b) => a + b, 0) };
});
ok('it holds rabbits', r.k1 > r.k0 + 0.15, `${r.k0.toFixed(2)} → ${r.k1.toFixed(2)} a cell`); ok('kept with the save', Math.abs(r.s0 - r.s1) < 1e-3);
ok('no errors', !logs.length, logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
