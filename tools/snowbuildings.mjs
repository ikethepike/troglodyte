// Snow against buildings (src/game/snowdrifts.js): a great blizzard run by the clock over a few of them. None comes into a room;
// it lies deep in the lee and is scoured to windward; doors in the lee are buried and can be dug out from inside and out; a
// common blizzard leaves them be; roofs carry it; the save.   PORT=5199 SEED=9009 OUT=dir node tools/snowbuildings.mjs
import { launch } from './_launch.mjs';
const E = process.env, b = await launch(), p = await b.newPage({ viewport: { width: 1200, height: 700 } }), logs = [];
p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n')[1])); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 400)); });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${w}   ${d}`); };
await p.addInitScript(() => { navigator.getGamepads = () => []; });
await p.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=winter`); await p.waitForFunction(() => window.game?.state === 'title' && game.warmed, null, { timeout: 90000 });
await p.evaluate(() => {
  const g = game, e = g.env; g.newGame(); g.ui.hide(); g.godMode = true; g.lock = () => {}; g.settings.glance = false; e.holdYear = true; e.nextWeather = 1e9; document.getElementById('hud').style.display = 'none';
  window.sky = (k, T = -10) => { e.setWeatherTarget(k); Object.assign(e.weather, e.target); e.front += T - e.valleyTemp; e.time = 0.46; };
  window.blow = (k, secs) => { sky(k, -12); for (let t = 0; t < secs; t += 1) e.update(1, g.player); sky('clear'); };
  window.all = () => { g.drifts.budget = 1e9; for (let i = 0; i < 400; i++) { g.drifts.t = 0; g.drifts.update(0.01); } return [...g.drifts.live.values()].filter(Boolean); };
  e.snow.d.fill(0); e.snow.tally(); e.snow.send(); sky('clear');
});
const go = async (x, z) => { await p.evaluate(([x, z]) => { game.debugCam = null; game.player.spawn(x, z, 0); }, [x, z]); await p.waitForTimeout(400); await p.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 15000 }).catch(() => {}); };
const shot = async (n, c) => { if (!E.OUT) return; await p.evaluate((c) => { game.debugCam = c; }, c); await p.waitForTimeout(700); await p.screenshot({ path: `${E.OUT}/${n}.png` }); };
const sites = await p.evaluate(() => ['ghosttown', 'homestead', 'town'].map((k) => WG.W().sites.find((s) => s.kind === k)).filter(Boolean).map((s) => ({ kind: s.kind, x: s.x, z: s.z })));
let first = true;
for (const s of sites) {
  await go(s.x + 14, s.z + 14);
  const r = await p.evaluate((first) => {
    const g = game, e = g.env, D = g.drifts, out = {};
    const look = () => { const L = all(), o = { n: L.length, in: 0, inMax: 0, lee: 0, wind: 0, buried: 0, doors: 0, roofs: 0, bad: 0, ms: 0 }; for (const A of L) { let lm = 0, ws = 0, wn = 0; A.ground.used.forEach((k) => { const t = A.ground.t[k]; if (!Number.isFinite(t)) o.bad++; const lee = A.ox[k] * e.drift.x + A.oz[k] * e.drift.z, d = A.dist[k]; if (d >= 0 && d < 0.5 && lee > 0.8) lm = Math.max(lm, t); if (d >= 0.1 && d < 0.5 && lee < -0.8) { ws += t; wn++; } }); o.lee = Math.max(o.lee, lm); if (wn) o.wind = Math.max(o.wind, ws / wn); for (const q of A.doors) { o.doors++; o.buried += !!q.D.buried; } o.roofs += !!A.roof; const t0 = performance.now(); D.lay(A); o.ms = Math.max(o.ms, performance.now() - t0); }
      for (const f of g.indoors) { if (f.floorY != null || f.open || Math.hypot(f.x - g.player.pos.x, f.z - g.player.pos.z) > 80) continue; for (let a = -1; a <= 1; a += 0.1) for (let c = -1; c <= 1; c += 0.1) { const u = a * (f.hx - 0.05), v = c * (f.hz - 0.05), t = D.at(f.x + u * f.ca - v * f.sa, f.z + u * f.sa + v * f.ca); if (t > 0.01) { o.in++; o.inMax = Math.max(o.inMax, t); } } } return o; };
    if (first) { blow('blizzard', 330); out.common = look(); blow('whiteout', 420); } out.great = look(); return out;
  }, first); first = false;
  const a = r.great, c = r.common;
  if (c) { ok('a common blizzard banks it, and shuts no door', c.lee > 0.5 && c.lee < 1.4 && c.buried === 0, `${c.lee.toFixed(2)} m in the lee, ${c.buried} of ${c.doors} doors`); }
  console.log(`${s.kind}: ${a.n} buildings, ${a.roofs} roofs, lee ${a.lee.toFixed(2)} m, windward ${a.wind.toFixed(2)} m, doors buried ${a.buried} of ${a.doors}, ${a.ms.toFixed(1)} ms to lay one`);
  ok(`${s.kind}: no snow in a room, and sound numbers`, a.n > 0 && a.in === 0 && !a.bad, `${a.in} points, ${a.inMax.toFixed(2)} m`); ok(`${s.kind}: deep in the lee, scoured to windward`, a.lee > 1.3 && a.wind < a.lee * 0.45);
  const v = await p.evaluate(() => { const g = game, w = g.env.drift, L = [...g.drifts.live.values()].filter((A) => A && A.roof).sort((a, b) => b.S.radius - a.S.radius), A = L[0]; if (!A) return null; const c = A.S.center, R = A.S.radius, V = (dx, dz, up, pitch) => { const x = c.x + dx, z = c.z + dz; return { x, z, y: Math.max(g.bareY(x, z) + g.snowground.top(x, z), g.bareY(c.x, c.z)) + up, yaw: Math.atan2(x - c.x, z - c.z), pitch }; }; const q = L.flatMap((A) => A.doors.map((d) => ({ d, A }))).filter((o) => o.d.D.buried).find(({ d }) => { const k = d.D.collider, n = [d.x - k.x, d.z - k.z], l = Math.hypot(...n); return [1.5, 2.6, 4.2].every((s) => !g.inside(g.indoors, k.x + n[0] / l * s, k.z + n[1] / l * s)); }); let door = null; if (q) { const k = q.d.D.collider, m = [q.d.x - k.x, q.d.z - k.z], l = Math.hypot(...m), n = m.map((v) => v / l), y = q.d.sill; door = [[4.6, 2.2, -0.16], [-2.2, 1.55, -0.1]].map(([d, h, pi]) => { const x = k.x + n[0] * d, z = k.z + n[1] * d; return { x, z, y: y + h, yaw: Math.atan2(x - k.x, z - k.z), pitch: pi }; }); }
    const s = [-w.z, w.x]; return { lee: V(w.x * (R + 4), w.z * (R + 4), 1.6, -0.12), windward: V(-w.x * (R + 4), -w.z * (R + 4), 1.6, -0.12), above: V((w.x * 0.6 + s[0] * 0.8) * (R + 6), (w.z * 0.6 + s[1] * 0.8) * (R + 6), 6.5, -0.42), door }; });
  if (v) { await shot(`${s.kind}_lee`, v.lee); await shot(`${s.kind}_windward`, v.windward); await shot(`${s.kind}_above`, v.above); if (v.door) { await shot(`${s.kind}_door_out`, v.door[0]); await shot(`${s.kind}_door_in`, v.door[1]); } }
}
const d = await p.evaluate(() => { const g = game, D = g.drifts; let q = null; for (const A of D.live.values()) q ||= A?.doors.find((k) => k.D.buried); if (!q) { for (const [, A] of D.live) void A; return null; } const K = q.D, o = K.interact, out = { label: g.labelFor(o) }; K.open = false; g.player.stats.energy = 60; g.player.stats.warmth = 40; let n = 0; while (K.buried && n < 12) { g.interact(o); n++; } out.n = n; out.after = g.labelFor(o); g.interact(o); out.open = K.open; out.warm = g.player.stats.warmth; const s = JSON.stringify(D.toJSON()); D.fromJSON(JSON.parse(s)); all(); out.kept = !K.buried; blow('whiteout', 400); all(); out.again = K.buried; out.blocked = [...g.colliders.map.values()].some((a) => a.includes(K.collider)); return out; });
ok('a buried door is dug out, in a few goes, and opens', d && /snow|way out/i.test(d.label) && d.n >= 2 && d.n <= 4 && /Open/.test(d.after) && d.open && d.warm > 40, JSON.stringify(d)); ok('it stays dug through a save, and the next great one fills it, standing open or not', d?.kept && d.again && d.blocked);
console.log(logs.slice(0, 5).join('\n') || 'no errors'); await b.close(); process.exit(bad || logs.length ? 1 : 0);
