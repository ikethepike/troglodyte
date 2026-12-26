// The ones that hunt alone (game/hunters.js): how they stand at the start, eight years of them against the rabbits,
// a cached deer, prints laid where you will cross them, each of them in the flesh and gone, the voices, the save.
//   SEED=7 node tools/hunttest.mjs     (OUT=dir: only portraits)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 7;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 720, height: 450 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 400)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.OUT ? 'summer' : 'winter'}`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 120000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
if (E.OUT) {
  await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; const env = game.env; env.time = 0.42; Object.assign(env.weather, { rain: 0, cloud: 0.1, fog: 0, wind: 0.05, storm: 0 }); Object.assign(env.target, env.weather); env.nextWeather = 1e9;
    let b = null; const W = WG.W(); for (const R of W.roads) { const Q = R.pts || R; for (let i = 3; i < Q.length - 3; i++) { const p = Q[i], q = Q[i + 1]; if (W.sites.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 60) || WG.waterAt(p.x, p.z)) continue; const s = -Math.abs(game.groundY(p.x, p.z + 3) - game.groundY(p.x, p.z)) - Math.abs(game.groundY(p.x + 2, p.z) - game.groundY(p.x - 2, p.z)) - Math.abs(q.x - p.x) / (Math.abs(q.z - p.z) + 0.1); if (!b || s > b.s) b = { x: p.x, z: p.z, s }; } } window.__b = b; game.player.spawn(b.x, b.z, 0); });
  await page.waitForTimeout(400); await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 25000 }).catch(() => {});
  await page.evaluate(() => { document.querySelectorAll('body *').forEach((e) => { if (e.tagName !== 'CANVAS' && !e.querySelector('canvas')) e.style.visibility = 'hidden'; });
    const b = window.__b, H = game.hunters; H.update = () => {}; window.__who = 'cat'; let t = 0;
    const loop = () => { t += 0.016; for (const k of ['cat', 'fox', 'owl']) { const A = H[k]; A.m.visible = k === window.__who; if (!A.m.visible) continue; const z = b.z + (k === 'owl' ? 1.5 : 2.1); A.pos.set(b.x, game.groundY(b.x, z), z); A.yaw = 2.2; A.speed = 0; A.t = t; if (k !== 'owl') H.pose(A, 0.016); else { A.m.position.copy(A.pos); A.m.position.y += 0.15; A.m.rotation.set(0, Math.PI + 0.4, 0); A.m.userData.wings.forEach((w, i) => { w.rotation.set(0.1, (i ? -1 : 1) * 1.4, 0); w.scale.set(0.42, 1.15, 1); }); } } requestAnimationFrame(loop); }; loop();
    game.debugCam = { x: b.x, y: game.groundY(b.x, b.z + 2) + 0.65, z: b.z, yaw: Math.PI, pitch: -0.12 }; });
  for (const k of ['cat', 'fox', 'owl']) { await page.evaluate((k) => { window.__who = k; }, k); await page.waitForTimeout(900); await page.screenshot({ path: `${E.OUT}/hunter_${k}.png` }); }
} else {
  const r = await page.evaluate(async () => {
    game.newGame(); game.ui.hide(); game.godMode = true; game.state = 'paused';
    game.hunters.ensure(true); const H = game.hunters, eco = game.eco, env = game.env, out = {}, P = game.player; env.nextWeather = 1e9;
    out.start = H.census(); out.apart = Math.min(...H.list.filter((h) => h.k === 'bobcat').flatMap((a, i, L) => L.slice(i + 1).map((b) => Math.hypot(a.hx - b.hx, a.hz - b.hz))));
    // eight years: the whole country's rabbits and what eats them, by the clock
    const S = ['spring', 'summer', 'autumn', 'winter'], T0 = performance.now(), hist = []; const ctx = eco.context; eco.context = () => {};
    const sum = () => { let s = 0; for (const v of eco.rab) s += v; return s | 0; }; out.rab0 = sum();
    for (let y = 0; y < 8; y++) { for (let d = 0; d < 24; d += 0.25) { eco.calendar(d / 6, y + 1); env.season = S[d / 6 | 0]; env.yearN = y + 1; env.time = d % 1; eco.fields(0.25); H.step(0.25); } const n = {}; for (const h of H.list) n[h.k] = (n[h.k] || 0) + 1; hist.push([n.bobcat | 0, n.fox | 0, n.owl | 0, sum()]); }
    out.years = hist; out.ms = performance.now() - T0 | 0;
    // a crash: no rabbits at all
    const keep = eco.rab.slice(), n0 = H.list.length, L0 = JSON.stringify(H.toJSON()); for (let i = 0; i < 48; i++) { eco.rab.fill(0); eco.S.season = env.season = 'winter'; H.step(0.25); } out.crash = [n0, H.list.length]; eco.rab.set(keep); H.fromJSON(JSON.parse(L0)); eco.context = ctx; eco.context();
    // a deer
    env.time = 0.45; const cat = H.list.find((h) => h.k === 'bobcat'), D = eco.nearest('deer', cat.x, cat.z); const c = H.kill(cat, D); P.pos.set(c.x + 4, game.groundY(c.x + 4, c.z), c.z); game.notes = new Set(); H.signs(); out.cache = [!!c, H.rakes[0].visible, game.notes.has('cache')];
    const j = JSON.stringify(H.toJSON()); const c0 = JSON.stringify(H.census()); H.fromJSON(JSON.parse(j)); out.save = [c0 === JSON.stringify(H.census()), j.length, H.list.some((h) => h.cache)];
    // prints
    env.snowCover = 1; cat.x = P.pos.x + 60; cat.z = P.pos.z; cat.tx = P.pos.x; cat.tz = P.pos.z; cat.lay = 0; const i0 = game.tracks.i; H.lay(cat, P.pos); out.prints = [game.tracks.i - i0, H.prints.length]; if (H.prints[0]) { P.pos.x = H.prints[0].x + 2; P.pos.z = H.prints[0].z; H.signs(); } out.print = game.notes.has('catprints');
    // in the flesh: stood near them, how each goes
    const act = (A, k, set) => { const h = H.list.find((q) => q.k === k); A.H = h; h.live = true; A.m.visible = true; set(A); const d0 = Math.hypot(A.pos.x - P.pos.x, A.pos.z - P.pos.z); let max = 0, st = new Set(), top = 0; const f = { cat: 'stepCat', fox: 'stepFox', owl: 'stepOwl' }[k === 'bobcat' ? 'cat' : k]; for (let t = 0; t < 14 && A.state !== 'off'; t += 0.033) { H[f](A, 0.033); st.add(A.state); max = Math.max(max, Math.hypot(A.pos.x - P.pos.x, A.pos.z - P.pos.z)); top = Math.max(top, A.m.position.y - game.groundY(A.pos.x, A.pos.z)); if (!Number.isFinite(A.m.position.y)) return 'NaN'; } const res = [d0 | 0, max | 0, [...st].join('>'), +top.toFixed(1)]; if (A.state !== 'off') H.off(A); return res; };
    P.noise = 0.5; const near = (A, d) => { for (let a = 0; a < 6.3; a += 0.2) { const x = P.pos.x + Math.sin(a) * d, z = P.pos.z + Math.cos(a) * d; if (!WG.waterAt(x, z)) { A.pos.set(x, game.groundY(x, z), z); return; } } };
    out.cat = act(H.cat, 'bobcat', (A) => { near(A, 20); A.state = 'watch'; A.t = 0; }); out.fox = act(H.fox, 'fox', (A) => { near(A, 24); A.state = 'trot'; A.goal = 0; A.t = 0; });
    P.noise = 0; const px = P.pos.x; out.pounce = act(H.fox, 'fox', (A) => { near(A, 75); A.state = 'listen'; A.goal = 1; A.t = 2.5; }); P.noise = 0.5;
    out.owl = act(H.owl, 'owl', (A) => { A.pos.set(P.pos.x + 10, 0, P.pos.z); /* (in its tree: it does not matter if you are stood in a creek) */ A.from.copy(A.pos); H.sit(A, { x: A.pos.x, z: A.pos.z, sc: 1 }); A.state = 'perch'; A.t = 0; });
    // the voices
    const n = {}; for (const f of ['hoot', 'foxBark', 'bobcat']) game.audio[f] = () => { n[f] = (n[f] || 0) + 1; }; env.time = 0.97; env.season = 'winter'; env.year = 3.6; Object.assign(env.weather, { rain: 0, wind: 0.1 }); for (const k of ['owl', 'fox', 'bobcat']) { const h = H.list.find((q) => q.k === k); h.x = P.pos.x + 200; h.z = P.pos.z; } for (let i = 0; i < 4000; i++) H.voices(5); out.voices = n;   // (long enough that luck does not come into it: about 510 hoots, 60 barks, 44 screams)
    return out;
  });
  console.log(JSON.stringify(r));
  ok('each on its own ground', r.apart >= 900, `${JSON.stringify(r.start)}, the nearest cats ${r.apart | 0} m apart`);
  ok('eight years on, all three are there, and so are the rabbits', r.years.every((y) => y[0] >= 1 && y[1] >= 2 && y[2] >= 1) && r.years[7][3] > r.rab0 * 0.4, r.years.map((y) => y.join('/')).join('  ') + ` (${r.ms} ms)`);
  ok('no rabbits, few hunters', r.crash[1] < r.crash[0] * 0.55, r.crash.join(' → '));
  ok('a deer raked over, and you find it', r.cache.every(Boolean)); ok('a line of prints, read', r.prints[0] > 30 && r.print, r.prints.join(' '));
  ok('the cat looks, and goes', /watch>run/.test(r.cat[2]) && r.cat[1] > 40, r.cat.join(' ')); ok('the fox runs', /run/.test(r.fox[2]) && r.fox[1] > 50, r.fox.join(' ')); ok('the fox mouses', /listen>pounce/.test(r.pounce[2]) && r.pounce[3] > 0.7, r.pounce.join(' ')); ok('the owl goes off through the trees', /fly/.test(r.owl[2]) && r.owl[1] > 40, r.owl.join(' '));
  ok('heard', r.voices.hoot > 250 && r.voices.foxBark > 25 && r.voices.bobcat > 15, JSON.stringify(r.voices)); ok('saved', r.save[0] && r.save[2], `${r.save[1]} characters`);
}
ok('no errors', !logs.length, logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
