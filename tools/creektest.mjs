// The trout (game/creek.js), stepped by the clock: a year left alone, a hot dry summer, a hollow burned over and
// rained on, and how long it takes to fill again, below a fall and above one; what the pole and the traps make of it.
//   SEED=7 node tools/creektest.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 7;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 400)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=spring`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 120000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
const r = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true;
  const C = game.creek, env = game.env, W = WG.W(), out = {}, R = C.reaches;
  const reset = () => { W.drought = 0; W.flood.fast = W.flood.slow = W.flood.bare = 0; env.front = 0; for (const q of R) { q.T = 12; q.n = q.base * 0.9; q.dead = 0; q.lost = 0; } C.kills = []; };
  const pass = (days, season, front = 0, dr = 0) => { env.setSeason(season); game.season = season; env.front = front; W.drought = dr; env.dayFactor = 0.5; for (let d = 0; d < days; d += 0.02) C.step(0.02); };
  const sum = (f) => R.filter(f).reduce((a, q) => a + q.n, 0) / Math.max(1e-6, R.filter(f).reduce((a, q) => a + q.base, 0));
  const small = (q) => q.w < 1.4 && q.shade > 0.6 && q.base > 0.5, low = (q) => q.w > 2.5 && q.w < 8 && q.base > 0.5;
  out.start = C.census(); reset();
  out.year = []; for (const s of ['spring', 'summer', 'autumn', 'winter']) { pass(6, s); out.year.push(C.census().trout); }
  reset(); pass(6, 'summer', 7, 1); out.hot = [sum(small), sum(low), C.kills.length]; const mt = (f) => { const a = R.filter(f); return a.reduce((s, q) => s + q.T, 0) / a.length; }; out.temps = [mt(small), mt(low)];
  // one creek burned over
  reset(); const F = game.fire, RO = game.runoff; let ri = -1, bn = 0; W.rivers.forEach((r, i) => { if (r[0].area > 60) return; const n = R.filter((q) => q.ri === i && q.base > 1 && q.dn >= 0).length; if (n > bn && n < 25) { bn = n; ri = i; } });
  const end = W.rivers[ri].slice(-14, -4).sort((a, b) => RO.area[b.dk] - RO.area[a.dk])[0], into = new Uint8Array(512 * 512); into[end.dk] = 1; for (let i = RO.n - 1; i >= 0; i--) { const k = RO.order[i], q = RO.recv[k]; if (q >= 0 && into[q]) into[k] = 1; }
  for (let k = 0; k < into.length; k++) if (into[k] && F.fuelType[k]) F.state[k] = 2; F.ver++; RO.work(); C.shade();
  const mine = (q) => q.ri === ri && q.base > 1; out.burnt = { n: bn, before: sum(mine) }; env.setSeason('spring');
  out.dbg = [RO.area[end.dk], end.area, R.filter(mine).map((q) => [+(q.m.ash || 0).toFixed(2), +(q.m.bg || 0).toFixed(2)])]; W.flood.bare = 1; for (let t = 0; t < 0.12; t += 0.005) C.step(0.005); out.burnt.after = sum(mine); out.burnt.others = sum((q) => q.ri !== ri && q.base > 1); out.burnt.kills = C.kills.filter((k) => R[k.id].ri === ri).length; out.burnt.by = C.kills[0]?.by;
  const q0 = R.filter(mine)[0]; const M = W.rivers[ri][q0.a]; out.thick = C.thick(M.x, M.z);
  W.flood.bare = 0; for (let k = 0; k < into.length; k++) if (F.state[k] === 2) F.state[k] = 3; RO.work(); C.shade();
  out.back = []; for (let i = 0; i < 4; i++) { pass(6, 'spring'); out.back.push(+sum(mine).toFixed(2)); }
  // a headwater above a fall, killed out with everything over it
  reset(); const fl = R.filter((q) => q.fall && q.base > 0.8 && q.dn >= 0 && R[q.dn].base > 0.8 && !q.up.some((u) => R[u].ri !== q.ri)); out.falls = fl.length;
  if (fl.length) { const q = fl[0], up = new Set([q.id]); const walk = (i) => { for (const u of R[i].up) { up.add(u); walk(u); } }; walk(q.id); for (const u of up) R[u].n = 0; pass(12, 'spring'); out.above = [...up].reduce((s, u) => s + R[u].n, 0); }
  // no barrier: the same, on open water
  reset(); const op = R.find((q) => !q.fall && q.base > 1 && q.dn >= 0 && R[q.dn].base > 1); op.n = 0; pass(6, 'spring'); out.open = op.n / op.base;
  // taking them out by hand
  reset(); const m = op.m, t0 = C.thick(m.x, m.z); C.take(m.x, m.z, 3); out.take = [t0, C.thick(m.x, m.z)];
  const s = JSON.stringify(C.toJSON()), n0 = C.census().trout; for (const q of R) q.n = 0; C.fromJSON(JSON.parse(s)); out.save = [n0, C.census().trout, s.length];
  const a = performance.now(); for (let i = 0; i < 30; i++) C.step(1e-6); out.ms = +((performance.now() - a) / 30).toFixed(2);
  return out;
});
console.log(JSON.stringify(r));
ok('left alone they hold their own', r.year.every((n) => n > r.start.room * 0.6 && n < r.start.room * 1.1), `${r.year.join(', ')} of ${r.start.room}, ${r.start.reaches} reaches`);
ok('a hot dry summer empties the low water, and the shaded heads hold', r.hot[1] < 0.35 && r.hot[0] > 0.45, `heads ${r.hot[0].toFixed(2)} at ${r.temps[0].toFixed(1)}°, low creeks ${r.hot[1].toFixed(2)} at ${r.temps[1].toFixed(1)}°, ${r.hot[2]} kills`);
ok('ash kills the burned hollow and no other', r.burnt.after < r.burnt.before * 0.35 && r.burnt.others > 0.8 && r.burnt.by === 'ash', `${r.burnt.before.toFixed(2)} → ${r.burnt.after.toFixed(2)} (${r.burnt.n} reaches), elsewhere ${r.burnt.others.toFixed(2)}, ${r.burnt.kills} kills`);
ok('it fills again from below', r.back[3] > 0.5 && r.back[0] < r.back[3], r.back.join(' '));
if (r.falls) ok('but not up a fall', r.above < 0.01, `${r.falls} falls with trout over them`);
ok('open water fills in a season', r.open > 0.4, r.open.toFixed(2));
ok('fished, there are fewer', r.take[1] < r.take[0], r.take.map((v) => v.toFixed(2)).join(' → '));
ok('saved', Math.abs(r.save[0] - r.save[1]) <= 25, `${r.save[2]} characters`); ok('cheap', r.ms < 3, `${r.ms} ms`);
ok('no errors', !logs.length, logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
