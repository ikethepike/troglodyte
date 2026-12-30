// what the ruins do under you and with you: a rotten plank, a rotten span (walked, run, crept), the cable car over and
// back, the vines on a wall that comes down, the bell, and all of it through a save. Each part prints as it finishes.
//   SEED=3 PART=walk,car,vines,grow,rest node tools/ruintest.mjs
import { launch } from './_launch.mjs';
const SEED = process.env.SEED || 3, browser = await launch(), page = await browser.newPage({ viewport: { width: 480, height: 270 } }), logs = [];
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 12, null, { timeout: 180000 });
const PARTS = (process.env.PART || 'walk,car,vines,grow,rest').split(',');
console.log('seed ' + SEED + ' ready');
await page.evaluate(() => { game.renderer.render = () => {}; }); // (nothing here is looked at)
for (const part of PARTS) { const t0 = Date.now(), R = await page.evaluate((part) => {
  const g = game, W = WG.W(), out = []; if (g.state === 'title') { g.newGame(); g.ui.hide(); } const P = g.player, F = g.footfall, ok = (n, v, d = '') => out.push(`${v ? 'pass' : 'FAIL'}  ${n}  ${d}`);
  const toasts = []; const t0 = g.toast.bind(g); g.toast = (m, b) => { toasts.push(m); t0(m, b); };
  const spans = g.structures.list.filter((S) => S.span), frail = g.structures.list.filter((S) => S.frail != null);
  out.push(`${frail.length} walks with old boards, ${spans.length} rotten spans, roadbridges ${(W.roadBridges || []).length} (${(W.roadBridges || []).filter((b) => b.out).length} out)`);
  if (part === 'walk') {
  // how it is to walk across each: planks lost, by gait
  const cross = (S, v, crouch) => { // along the longest line of its floors
    const fl = (S.floorL || []).map((L) => L.f).filter(Boolean); if (!fl.length) return null;
    let a = fl[0], b = fl[0], bd = 0; for (const p of fl) for (const q of fl) { const d = Math.hypot(p.x - q.x, p.z - q.z); if (d > bd) { bd = d; a = p; b = q; } }
    if (fl.length === 1) { const f = fl[0], X = f.hx > f.hz, h = (X ? f.hx : f.hz) * 0.95, ux = X ? f.ca : -f.sa, uz = X ? f.sa : f.ca; a = { x: f.x - ux * h, z: f.z - uz * h }; b = { x: f.x + ux * h, z: f.z + uz * h }; bd = h * 2; } // (one deck all in a piece: the length of it)
    const n0 = S.members.filter((m) => m.state).length, len = bd, dt = 1 / 30; P.crouch = crouch; let through = 0;
    for (let s = 0; s < len; s += v * dt) { const x = a.x + (b.x - a.x) * s / len, z = a.z + (b.z - a.z) * s / len, y = fl.reduce((m, f) => (Math.hypot(f.x - x, f.z - z) < f.br + 0.3 ? Math.max(m, f.y) : m), -1e9); if (y < -1e8) continue; const sf = g.surfaceInfo(x, z, y + 0.05); if (sf.ground < y - 0.4) { through++; continue; } P.pos.set(x, sf.ground, z); P.vel.set(v, 0, 0); P.onGround = true; P.swimming = false; F.update(dt); }
    for (let k = 0; k < 30; k++) { P.pos.set(0, 900, 0); F.update(0.1); }
    return { len: +len.toFixed(1), lost: S.members.filter((m) => m.state).length - n0, holes: through, down: !!S.span?.down };
  };
  g.godMode = true;
  const T = { creep: [0, 0, 0], walk: [0, 0, 0], run: [0, 0, 0] };
  for (const [nm, v, c] of [['creep', 1.1, true], ['walk', 2.0, false], ['run', 4.6, false]]) for (const S of [...spans.slice(0, 2), ...frail.filter((q) => !q.span).slice(0, 5)]) { if (S.span) S.span.s = 0; const r = cross(S, v, c); if (!r) continue; T[nm][0] += r.len; T[nm][1] += r.lost; T[nm][2] += r.down ? 1 : 0; if (S.span) out.push(`   span ${nm} len ${r.len} weak ${S.span.weak.toFixed(2)} lost ${r.lost} strain ${(S.span.s || 0).toFixed(2)} down ${r.down}`); }
  // (a short span is strained less at each crossing: a sound-ish 7 m one takes six runs to bring down)
  if (spans[0]) { const S = spans[0]; if (!S.span.down) { S.span.s = 0; let n = 0, r; for (; n < 8 && !S.span.down; n++) { const s0 = S.span.s; r = cross(S, 4.6, false); if (!S.span.down) S.span.s = Math.max(s0, S.span.s); } ok('run back and forth, a rotten span goes down', !!S.span.down, `after ${n} crossings, ${S.members.filter((m) => m.state).length} of ${S.members.length} members down`); } const n1 = toasts.length; delete S.span.down; delete S.span.rev; S.span.s = 0.99; F.strain(S, 0.1, 1); ok('and is known to be down after a save', S.span.down && toasts.length === n1); }
  for (const k in T) out.push(`   ${k}: ${T[k][0].toFixed(0)} m of deck, ${T[k][1]} members lost, ${T[k][2]} spans down`);
  ok('creeping loses no planks', T.creep[1] === 0); ok('running loses some', T.run[1] > 0 || !frail.length);
  }
  // the cable car
  const C = g.cable, c = C.car;
  if (c && part === 'car') {
    const e = c.R.start, key = (k) => ({ key: (q) => q === k }); C.interact(c.io[e]); ok('boards the cable car', C.aboard === c); let t = 0, min = 1e9;
    P.stats.stamina = 100; while (t < 240 && !C.near(1 - e)) { C.update(1 / 30, key('KeyW')); t += 1 / 30; const w = WG.waterAt(P.pos.x, P.pos.z); if (w) min = Math.min(min, P.pos.y - w.level); P.stats.stamina = Math.min(100, P.stats.stamina + 0.05); }
    ok('pulls across', C.near(1 - e), `${t.toFixed(0)} s, ${(c.R.x1 - c.R.x0).toFixed(0)} m, ${min.toFixed(1)} m clear of the water`);
    const sv = JSON.parse(JSON.stringify(C.toJSON())); C.fromJSON(sv); ok('kept in a save', C.aboard === c && Math.abs(c.x - sv.x) < 0.02);
    C.land(); const s = g.surfaceInfo(P.pos.x, P.pos.z, P.pos.y); ok('lands on the stand', !C.aboard && s.onFloor && Math.abs(s.ground - P.pos.y) < 0.2, `${(P.pos.y - s.ground).toFixed(2)}`);
    for (let k = 0; k < 2000 && C.car.haul !== 0 || k === 0; k++) { if (k === 0) C.interact(c.io[e]); C.update(1 / 30, null); } ok('hauled back empty', C.near(e));
    const m = c.R.S.members[c.R.cable]; C.interact(c.io[e]); c.x = (c.R.x0 + c.R.x1) / 2; C.set(); C.seat(); m.state = 1; C.update(1 / 30, null); ok('goes with its cable', c.down && !C.aboard); m.state = 0;
  }
  // that it is grown and not laid: the same every time, whatever has fallen since; its own in every world; and led by the site
  if (part === 'grow') {
    const O = g.overgrowth, all = (S, k = O.amount(S)) => { const L = []; if (k > 0.03) for (const _ of O.grow(S, k, L)); return L; }, key = (L) => L.map((o) => o.kind + Array.from(o.m, (v) => v.toFixed(3)).join()).join('|');
    const B = g.structures.list.filter((S) => S.years > 0.5 && S.members.length > 150 && S.radius < 12 && O.amount(S) > 0.15).slice(1, 5), shape = () => { O.own = null; return Object.values(O.shapes()).map((q) => q.attributes.position.array.slice(0, 60).join()); };
    const was = B.map((S) => key(all(S))), sh = shape(); ok('grows the same twice', B.length > 0 && B.every((S, i) => key(all(S)) === was[i]), `${B.length} buildings`);
    W.seed++; const sh2 = shape(); ok('another world, other vines and other leaves', B.every((S, i) => key(all(S)) !== was[i]) && sh.filter((a, i) => a === sh2[i]).length <= 1, `${sh.length - 1} shapes`); W.seed--; O.own = null;
    let N = 0, Z = 0, n = 0; const kinds = {}, lit = { shade: [0, 0], open: [0, 0] }, t = performance.now();
    for (const S of g.structures.list) { S.prepare(); const E = O.site(S), k = O.amount(S, E), L = all(S, k); if (!L.length) continue; n++; for (const o of L) { kinds[o.kind] = (kinds[o.kind] || 0) + 1; if (o.kind.startsWith('pad')) { const l = Math.hypot(o.m[8], o.m[9], o.m[10]), z = o.m[10] / l; if (z < -0.3) N++; else if (z > 0.3) Z++; } } const v = L.filter((o) => /^(creeper|ivy|grape|brier)/.test(o.kind)); const q = E.shade > 0.55 ? lit.shade : lit.open; q[0] += v.filter((o) => o.kind.startsWith('grape')).length; q[1] += v.length; }
    ok('more moss on north slopes than south', N > Z * 1.25, `${N} north, ${Z} south, ${n} buildings, ${((performance.now() - t) / n).toFixed(1)} ms each`);
    out.push(`   grape's share of the vines: in shade ${(100 * lit.shade[0] / (lit.shade[1] || 1)).toFixed(0)} % of ${lit.shade[1]}, in the open ${(100 * lit.open[0] / (lit.open[1] || 1)).toFixed(0)} % of ${lit.open[1]}`);
    out.push('   ' + Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(', '));
    for (const S of B) { for (const m of S.members) if (m.state === 0 && !m.anchor && m.obb.c.x > 0) S.fall(m, 'struck'); S.settle('struck'); S.flush(); }
    ok('and the same with half of it knocked down', B.every((S, i) => key(all(S)) === was[i]));
  }
  // vines and their wall
  const O = g.overgrowth, H = g.structures.list.filter((S) => S.years > 0.5 && !S.burned && S.members.length > 150 && S.radius < 12)[0];
  if (H && part === 'vines') {
    P.pos.set(H.center.x, H.center.y, H.center.z); for (let k = 0; k < 6000 && !(O.grown.get(H)?.ready); k++) { O.tick = 11; O.update(20); }
    O.fill(P.pos); const own = () => O.grown.get(H).list.filter((o) => o.host && o.host.state === 0).length, a = own(), n0 = O.count;
    for (const m of H.members) if (m.state === 0 && !m.anchor && m.obb.c.x > 0) H.fall(m, 'struck'); H.settle('struck'); H.flush(); H.remesh(); O.tick = 9; O.update(1); const b = own(), t1 = performance.now(); O.fill(P.pos); const ms = performance.now() - t1;
    ok('vines go with the wall', a > 0 && b < a && O.count < n0, `${a} -> ${b} pieces held, ${O.count} drawn, fill ${ms.toFixed(1)} ms`);
    const n2 = O.count, st = g.fire.state, was = st.slice(); st.fill(2); g.fire.ver++; O.tick = 59; O.update(1); ok('and what stood round it goes when the ground burns', O.count < n2, `${n2} -> ${O.count}`); st.set(was); g.fire.ver++;
  }
  const D = part === 'vines' && g.structures.list.find((S) => S.burned && O.amount(S) > 0.15);
  if (D) {
    P.pos.set(D.center.x, D.center.y, D.center.z); for (let k = 0; k < 6000 && !(O.grown.get(D)?.ready); k++) { O.tick = 11; O.update(20); }
    const L = O.grown.get(D).list.filter((o) => o.host), hid = L.length; O.fill(P.pos); const n0 = O.count; for (const o of L) o.host.char = 0; O.fill(P.pos); ok('what burned long ago is grown over', hid > 0 && O.count === n0, `${hid} pieces, ${O.count - n0} hidden for old char`);
  }
  if (part === 'rest') {
  const bell = g.structures.list.find((S) => S.members.some((m) => m.kind === 'bell')); if (bell) { F.interact({ kind: 'ruinbell', S: bell }); ok('the bell answers', /clapper|weeds/.test(toasts.at(-1))); }
  const js = JSON.stringify(g.structures.toJSON()); ok('structures save', js.length > 2, `${js.length} bytes`); g.structures.fromJSON(JSON.parse(js)); const n = g.structures.list.reduce((a, S) => a + S.members.filter((m) => m.state).length, 0); ok('and load', n > 0, `${n} members down`);
  }
  return out;
}, part).catch((e) => ['EVAL ' + e.message.slice(0, 600)]);
console.log(`-- ${part} ${((Date.now() - t0) / 1000).toFixed(1)} s\n` + R.join('\n')); }
console.log(logs.slice(0, 6).join('\n') || 'no page errors'); await browser.close();
