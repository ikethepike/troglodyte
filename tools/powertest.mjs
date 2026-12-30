// The power line (world/linepoles.js, ruinsites.js placePower): strung clear of the ground through a cut strip; felled on dry
// ground it arcs, lights the grass and has whoever touches it, till it is switched off; on wet ground it trips and is dead;
// a tree over it brings it down; the telegraph does none of it; and it is all kept with a save.
//   PORT=5199 SEED=28 [OUT=dir: photos] node tools/powertest.mjs     (a seed with a company dam: 3 16 24 25 26 28 29 33)
import { open, ok, failed } from './_page.mjs';
const E = process.env, OUT = E.OUT, { browser, page, logs } = await open('seed=' + (E.SEED || 28) + '&season=autumn', { frames: !!OUT, w: OUT ? 960 : 480, h: OUT ? 600 : 300 });
await page.evaluate(() => {
  game.newGame(); game.inv.add('hatchet', 1); game.env.nextWeather = 1e9; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
  const G = game.poles, P = game.player, f = game.fire;
  window.H = {
    hv: G.list.filter((p) => p.hv), said: [], ground: (p) => ({ t: f.fuel(WG.cellIndex(p.x, p.z)) }),
    dry(on) { G.earths = () => !on; f.moisture = () => (on ? 0.02 : 0.9); f.reallyWet = !on; },
    run(s, each) { for (let k = 0; k < s * 30; k++) { G.update(1 / 30); each?.(); } },
    down(p) { p.n = 1; p.dx = p.tz; p.dz = -p.tx; G.fell(p, p.tz, -p.tx); this.run(8, () => { if (!G.anim.length) return; }); },
    away: (p) => { const R = WG.W().reservoir; return Math.hypot(p.x - R.x, p.z - R.z) > 160; }, // (the ones by the dam are left for the flood)
    far(p) { P.spawn(p.x - p.tz * 40, p.z + p.tx * 40, 0); },
  };
  const T = game.toast.bind(game); game.toast = (s, b) => { H.said.push(s); T(s, b); };
});
// (what the weather makes of it, untouched: at how many of its poles the ground would take the current)
console.log('       earths at, of the poles:', JSON.stringify(await page.evaluate(() => { const env = game.env, w = env.weather, r0 = w.rain, t0 = env.time, acc = env.rainAccum, o = {}, n = () => +(H.hv.filter((p) => game.poles.earths(p.x, p.z)).length / H.hv.length).toFixed(2); env.time = 0.55; o.clearNoon = n(); o.dayFactor = +env.dayFactor.toFixed(2); env.rainAccum = 3; o.dayAfterRain = n(); w.rain = 0.6; o.inRain = n(); w.rain = r0; env.time = t0; env.rainAccum = acc; return o; })));
const a = await page.evaluate(() => {
  let low = 99, trees = 0, n = 0; const G = game.poles, A = G.wires.geometry.attributes.position.array;
  for (const s of G.spans) if (s.a.hv) for (let i = s.o; i < s.o + s.ks.length * 60; i += 3) low = Math.min(low, A[i + 1] - WG.groundAt(A[i], A[i + 2]));
  for (let i = 1; i < H.hv.length; i++) { const p = H.hv[i], q = H.hv[i - 1]; for (let f = 0; f < 1; f += 0.1) { n++; if (WG.forestDensity(p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f) > 0.1) trees++; } }
  return { n: H.hv.length, low: +low.toFixed(1), trees, live: G.live };
});
ok('a live line, its wires clear of the ground, the woods cut under it', a.live && a.n > 10 && a.low > 4 && !a.trees, JSON.stringify(a));
const t = await page.evaluate(() => { const G = game.poles, p = G.list.find((q) => !q.hv && G.spans.some((s) => s.a === q || s.b === q)); if (!p) return null; H.dry(true); H.far(p); H.down(p); const n = game.fire.burning.size; return { faults: G.faults.length, n, live: G.live }; });
if (t) ok('the telegraph: down in the dry, and nothing comes of it', t.faults === 0 && t.n === 0, JSON.stringify(t));
const w = await page.evaluate(() => { const G = game.poles, p = H.hv.find((q) => H.ground(q).t && H.hv.indexOf(q) > 2 && H.away(q)); H.dry(false); H.far(p); H.down(p); const at = { f: G.faults.length, live: G.live }; H.run(8); return { at, live: G.live, burning: game.fire.burning.size, said: H.said.slice(-3) }; });
ok('on wet ground: it trips and is dead, and nothing burns', !w.live && !w.burning, JSON.stringify(w));
const d = await page.evaluate(() => {
  const G = game.poles; G.live = true; H.dry(true); H.said.length = 0; const p = window.__p = H.hv.find((q, i) => i > 6 && i < H.hv.length - 3 && !q.down && !H.hv[i - 1].down && !H.hv[i + 1].down && H.away(q) && H.ground(q).t); H.far(p); H.down(p); H.run(6);
  return { live: G.live, faults: G.faults.length, at: G.faults[0]?.at.length, low: G.faults[0]?.low.length, burning: game.fire.burning.size, hint: G.hot(p), said: H.said };
});
ok('on dry ground: it goes on arcing, and lights the grass', d.live && d.faults === 1 && d.burning > 0 && d.hint, JSON.stringify(d));
if (OUT) {
  await page.addStyleTag({ content: 'body > *:not(#c) { display: none !important; }' }); await page.evaluate(() => { game.godMode = true; game.hotbar.select('hands', true); game.chunks.pool.without = /./; game.chunks.pool.touch(); });
  const shot = async (n, d, a, y, pitch, time = 0.5, id = null) => { await page.evaluate(([d, a, y, pitch, time, id]) => { const p = id === null ? __p : H.hv[id], b = Math.atan2(p.tx, p.tz) + a, x = p.x + Math.sin(b) * d, z = p.z + Math.cos(b) * d; game.player.spawn(x, z, 0); game.env.time = time; if (game.poles.faults[0]) game.poles.faults[0].until = game.env.day + 5; game.debugCam = { x, y: WG.groundAt(x, z) + y, z, yaw: Math.atan2(x - p.x, z - p.z), pitch }; }, [d, a, y, pitch, time, id]); await page.waitForTimeout(2500); await page.screenshot({ path: `${OUT}/pw_${n}.png` }); };
  await shot('down', 20, 1.1, 4, -0.12); await shot('night', 16, 1.4, 3, -0.1, 0.95); await shot('line', 22, 0.25, 2, 0.15, 0.5, 4); await shot('top', 6, 0.5, 10, 0.1, 0.5, 4);
} else {
  const k = await page.evaluate(() => {
    const G = game.poles, P = game.player, F = G.faults[0], s0 = P.stats.health = 100, q = F.low[Math.floor(F.low.length / 2)], c = F.at[0]; H.said.length = 0;
    let sx = c[0] + 6, sz = c[2]; for (let r = 4; r < 7; r += 0.5) for (let b = 0; b < 6.28; b += 0.2) { const x = c[0] + Math.cos(b) * r, z = c[2] + Math.sin(b) * r; if (F.at.every((q) => Math.hypot(q[0] - x, q[2] - z) > 3.8) && F.low.every((q) => Math.hypot(q[0] - x, q[2] - z) > 1.2)) { sx = x; sz = z; } }
    P.spawn(sx, sz, 0); G.warned = false; G.shockT = 0; H.run(0.1); const warn = H.said.at(-1);
    P.spawn(c[0], c[2], 0); P.pos.y = WG.groundAt(c[0], c[2]); G.shockT = 0; H.run(0.1); const after = P.stats.health; P.stats.health = 100; H.far(F.p); return { warn, after, cause: P.lastCause, s0 };
  });
  ok('near it you are warned; touching it all but kills you', /hair/.test(k.warn || '') && k.after < 15 && k.cause === 'power', JSON.stringify(k));
  const e = await page.evaluate(() => { const G = game.poles; game.save(true); return { id: __p.id, until: G.faults[0].until, J: G.powerJSON() }; });
  await page.reload(); await page.waitForFunction(() => window.game && game.state === 'title', null, { timeout: 110000 });
  const l = await page.evaluate((id) => { window.__hold = true; game.loadGame(); const G = game.poles; const r = { down: !!G.list[id].down, live: G.live, f: G.faults.length }; G.earths = () => false; for (const F of G.faults) F.dry = true; /* (damp there, it would have tripped by itself) */ game.env.day += 1; G.update(0.1); r.later = G.live; 
    // (as a save made while one was still falling has it: down, and no fault)
    G.live = true; G.faults = []; G.powerFrom({ live: 1, f: [] }); r.mid = G.faults.length; const F = G.faults[0], P = game.player; P.stats.health = 100; P.spawn(F.at[0][0], F.at[0][2], 0); P.pos.y -= 20; G.shockT = 0; G.shock(0.1); r.cave = P.stats.health; G.faults = [];
    const R = WG.W().reservoir, up = G.list.filter((q) => q.hv && !q.down).length; G.flood(R.x, R.z, R.dx, R.dz, R.bottom + 5); r.flood = up - G.list.filter((q) => q.hv && !q.down).length; G.faults = [];
    // a tree across it
    G.live = true; const s = G.spans.find((q) => q.a.hv && !q.a.down && !q.b.down), mx = s.a.x * 0.6 + s.b.x * 0.4, mz = s.a.z * 0.6 + s.b.z * 0.4, nx = s.a.tz, nz = -s.a.tx; r.short = G.tree(mx - nx * 12, mz - nz * 12, nx, nz, 5); r.tree = G.tree(mx - nx * 10, mz - nz * 10, nx, nz, 26); r.pole = !!s.a.down; return r; }, e.id);
  ok('saved as it falls, it is live on the ground when you come back; none of it reaches a cave below', l.mid === 2 && l.cave === 100, JSON.stringify([l.mid, l.cave])); ok('the dam going takes the pole by it', l.flood > 0, l.flood);
  ok('kept with a save; switched off by the next day', l.down && l.live && l.f === 2 && /* (this one, and the one felled in the wet before the line was made live again) */ !l.later, JSON.stringify([e, l])); ok('a tall tree across it takes a pole; one too short does not', !l.short && l.tree && l.pole);
}
console.log(logs.join('\n') || 'no errors'); await browser.close(); process.exit(failed() || logs.length ? 1 : 0);
