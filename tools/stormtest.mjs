// A cloudburst on one hollow, in the game: the drawn water and the water you wade in told the same by it; the next hollow dry;
// a dam's water let go down a creek; whatever sets the flood by hand still does; the save.   SEED=7 node tools/stormtest.mjs
import { open, ok, failed } from './_page.mjs';
const t0 = Date.now(), { browser, page, logs } = await open(`seed=${process.env.SEED || 7}&season=summer`);
const PART = process.env.PART || ''; // (PART=audit: only the drawn water against the rules, the slow half)
const r = await page.evaluate((audit) => {
  game.newGame(); game.ui.hide(); game.godMode = true; const W = WG.W(), env = game.env, H = game.runoff.hydro, P = game.player, out = {}, RF = env.rainField;
  const run = (s, dt = 1) => { for (let t = 0; t < s; t += dt) { env.update(dt, P); game.runoff.update(dt); } };
  Object.assign(W.flood, { fast: 0, slow: 0, bare: 0 }); env.nextWeather = 1e9; env.rainAccum = 3; Object.assign(env.target, { rain: 0.8, storm: 0.9, wind: 0.4 });
  const A = H.nodes.filter((q) => q.q.w > 0.9 && q.q.w < 2.6 && q.area > 25 && q.area < 90 && !q.ext && q.q.kf > 0.05).sort((a, b) => b.q.kf - a.q.kf)[0], p = A.q; out.A = [p.x | 0, p.z | 0, A.area | 0];
  P.pos.x = p.x; P.pos.z = p.z; env.patchy = 1; RF.patch = 1; RF.next = 1e9; RF.cells = [{ x: p.x, z: p.z, vx: 0, vz: 0, r: 400, k0: 1.2, k: 1.2, t: 60, life: 400 }];
  const B = H.nodes.find((q) => Math.hypot(q.q.x - p.x, q.q.z - p.z) > 1400 && q.q.w > 0.9 && q.q.w < 2.6 && q.q.kf > 0.05 && !q.ext);
  const lvl = (q) => (WG.waterAt(q.x, q.z)?.level ?? q.lvl) - q.lvl; const l0 = [lvl(p), lvl(B.q)]; out.kb = B.q.kf; run(170); out.rise = [lvl(p) - l0[0], lvl(B.q) - l0[1]]; out.k = p.kf; out.rain = [env.region.rain, env.weather.rain];
  P.pos.x = B.q.x; P.pos.z = B.q.z; run(20); out.dryRain = env.weather.rain; P.pos.x = p.x; P.pos.z = p.z;
  // the mismatch audits look at the whole map's water as it stands, each stream at its own
  if (audit) { const FL = { ...W.flood }; out.mis = game.debug.waterMismatch(FL).bad; out.inv = game.debug.waterInvisible(FL).bad; return out; }
  const T = game.runoff.drawn, a = T.a, o = (T.at + H.base[p.ri] + p.ix) * 4; out.tex = [a[o], H.f[H.base[p.ri] + p.ix], a[p.ri * 4] - T.at - H.base[p.ri]];
  const js = JSON.parse(JSON.stringify(game.runoff.toJSON())); out.size = JSON.stringify(js).length; const f0 = H.F[H.nodes.indexOf(A)]; H.F.fill(0); game.runoff.fromJSON(js); out.back = [f0, H.F[H.nodes.indexOf(A)]];
  // by hand
  RF.cells = []; H.calm();   env.target.rain = env.target.storm = 0; env.region.rain = env.region.storm = 0; Object.assign(W.flood, { fast: 0, slow: 0, bare: 0 }); run(1); out.off = lvl(p); W.flood.fast = 1.2; run(1); out.hand = lvl(p) / p.kf;
  W.flood.fast = 0; run(3); const at = lvl(p); game.runoff.pour(p.ri, Math.max(0, p.ix - 40), 1500); let top = 0; for (let t = 0; t < 60; t++) { run(1); top = Math.max(top, lvl(p)); } out.surge = top - at; run(300); out.gone = lvl(p) - at;
  return out;
}, PART === 'audit');
if (PART === 'audit') ok('the drawn water agrees with the water you wade in', r.mis < 700 && r.inv < 25, `${r.mis} float, ${r.inv} undrawn`);
else {
ok('the creek under it comes up', r.rise[0] > r.k * 0.35 && r.rise[0] > 0.02, `${(r.rise[0] * 100).toFixed(0)} cm (${(r.rise[0] / r.k).toFixed(2)} of its flash) on ${r.A[2]} ha at (${r.A[0]}, ${r.A[1]})`);
ok('and the far one does not', r.rise[1] < r.rise[0] * 0.25, `${(r.rise[1] * 100).toFixed(1)} cm`);
ok('it rains under it, and not over there', r.rain[1] > 0.6 && r.dryRain < 0.15, `${r.rain[1].toFixed(2)} against ${r.dryRain.toFixed(2)}`);
ok('the shader is told what the rules are told', Math.abs(r.tex[0] - r.tex[1]) < 1e-6 && r.tex[2] === 0);
ok('set by hand, it goes where it is sent', r.off < 0.03 && r.hand > 1, `${r.off.toFixed(3)}, ${r.hand.toFixed(2)}`);
ok('a pond let go comes down the creek and is gone', r.surge > 0.25 && Math.abs(r.gone) < 0.03, `${r.surge.toFixed(2)} m, then ${r.gone.toFixed(3)}`);
ok('saved and back', Math.abs(r.back[0] - r.back[1]) < 0.002, `${(r.size / 1024).toFixed(0)} KB`);
}
ok('no errors', !logs.length, logs.slice(0, 3).join('\n'));
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`); await browser.close(); process.exit(failed() ? 1 : 0);
