// Photographs of the birds and small life (src/game/birds.js): each sign forced up and looked at, near and
// as you would see it.   SHOTS=tools/shots/birds.mjs OUT=dir node tools/gallery.mjs
const pre = `const B = game.birds, P = game.player.pos, e = game.env; B.hold = false; e.holdYear = true; e.syn = { phase: 'fair', t: 0, dur: 1e9, strength: 0.8 };
  const look = (x, y, z, lx, ly, lz) => { game.debugCam = { x, y, z, yaw: Math.atan2(x - lx, z - lz), pitch: Math.atan2(ly - y, Math.hypot(lx - x, lz - z)) }; };
  const step = (s) => { for (let t = 0; t < s; t += 0.05) { __G.uTime.value += 0.05; B.update(0.05); } };
  const shade = (x, z) => { if (game.waterAt(x, z)) return 9; let m = 0; for (let a = 0; a < 6.28; a += 0.5) for (const r of [0, 12, 26, 40]) m = Math.max(m, WG.forestDensity(x + Math.cos(a) * r, z + Math.sin(a) * r)); return m - WG.openAt(x, z) * 0.05; };
  const open = () => { if (!window.__open) { let best = 9; for (let x = -1800; x <= 1800; x += 40) for (let z = -1800; z <= 1800; z += 40) { const m = shade(x, z); if (m < best) { best = m; window.__open = [x, z]; } } } return game.player.spawn(__open[0], __open[1], 0); };
  const eye = () => game.groundY(P.x, P.z) + 1.65;`;
const S = (name, o, code) => ({ name, season: 'summer', time: 0.5, wait: 2500, ...o, eval: pre + code + ' B.hold = true;' });
export default [
  S('swallows-high', {}, `open(); step(40); const b = B.b[20].p; look(P.x, eye(), P.z, b.x, b.y, b.z);`),
  S('swallows-low', {}, `open(); e.syn.phase = 'prefront'; step(40); const b = B.b[20].p; look(P.x, eye(), P.z, b.x, b.y, b.z);`),
  S('swallow-near', {}, `open(); step(40); const b = B.b[20].p; look(b.x + 1.2, b.y + 0.4, b.z + 1.2, b.x, b.y, b.z);`),
  S('bats', {}, `open(); e.time = e.sunset + 0.012; step(40); const b = B.b[20].p; look(P.x, eye(), P.z, b.x, b.y, b.z);`),
  S('hawks', {}, `open(); step(120); const b = B.b[28].p; look(P.x, eye(), P.z, b.x, b.y, b.z);`),
  S('hawk-near', {}, `open(); step(120); const b = B.b[28].p; look(b.x + 4, b.y + 1.5, b.z + 4, b.x, b.y, b.z);`),
  S('flush', {}, `open(); let q = null; for (let r = 60; r < 400 && !q; r += 10) for (let a = 0; a < 6.28; a += 0.4) { const x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r; if (WG.forestDensity(x, z) > 0.6) { q = [x, z]; break; } }
     B.flush(q[0], q[1], 0.7, 0.7, 'deer'); step(1.2); look(P.x, eye(), P.z, q[0], B.fl[0].y + 4, q[1]);`),
  S('flush-near', {}, `open(); B.fl[0].on = B.fl[1].on = false; B.flush(P.x + 14, P.z, 0, 1, 'deer'); step(0.6); const b = B.b[3].p; look(P.x, eye(), P.z, b.x, b.y + 4, b.z + 12);`),
  S('heron', {}, `open(); const R = B.hr; let p = null; for (let r = 0; r < 2000 && !p; r += 25) for (let a = 0; a < 6.28; a += 0.3) { const x = __start.x + Math.cos(a) * r, z = __start.z + Math.sin(a) * r, w = game.waterAt(x, z); if (w && (w.lake ? 0 : w.vel ?? 1) < 0.4 && w.level - game.groundY(x, z) < 0.5) { p = [x, z]; break; } }
     game.player.spawn(p[0] + 100, p[1], 0); R.state = 'none'; for (let i = 0; i < 300 && R.state === 'none'; i++) { R.t = 0; B.decide(); } step(0.1);
     const dx = P.x - R.x, dz = P.z - R.z, l = Math.hypot(dx, dz); look(R.x + dx / l * 7, R.y + 1.5, R.z + dz / l * 7, R.x, R.y + 0.8, R.z); window.__hr = [dx / l, dz / l];`),
  S('heron-far', {}, `B.hold = true; const R = B.hr, u = __hr; game.player.spawn(R.x + u[0] * 100, R.z + u[1] * 100, 0); look(R.x + u[0] * 45, game.groundY(R.x + u[0] * 45, R.z + u[1] * 45) + 1.65, R.z + u[1] * 45, R.x, R.y + 1, R.z);`),
  S('heron-up', { wait: 600 }, `const R = B.hr, u = __hr; game.player.spawn(R.x + u[0] * 45, R.z + u[1] * 45, 0); B.decide(); step(2.4); const b = B.b[43].p;  look(b.x + 5, b.y + 1.5, b.z + 5, b.x, b.y, b.z);`),
  S('geese', { season: 'autumn', time: 0.4 }, `open(); const g = B.gs; g.on = false; g.next = 0; B.decide(); step(1); let best = 1e9; for (let i = 0; i < 4000; i++) { step(0.05); const d = B.b[30].p.distanceTo(P); if (d > best + 2) break; best = Math.min(best, d); } const b = B.b[33].p; look(P.x, eye(), P.z, b.x, b.y, b.z);`),
  S('geese-near', { season: 'autumn', time: 0.4, wait: 600 }, `B.hold = true; const b = B.b[30].p, g = B.gs; look(b.x - g.dx * 40, b.y - 60, b.z - g.dz * 40, b.x - g.dx * 40, b.y, b.z - g.dz * 40 + 1);`),
  S('butterflies', {}, `open(); step(3); B.bfU.uOn.value = 1; look(P.x, eye() - 0.5, P.z, P.x + 6, eye() - 1.2, P.z + 4);`),
];
