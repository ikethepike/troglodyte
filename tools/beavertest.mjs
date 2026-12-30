// The beavers (game/beavers.js), stepped by the clock: where they are at the start, a dam going up and the pond
// behind it, the trees they take, the move when the wood is gone, the grey dam going out in high water, six years
// of it, the save.   SEED=7 node tools/beavertest.mjs     (OUT=dir: only photographs)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 7;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 720, height: 450 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 400)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 120000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
if (E.OUT) {
  const list = await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45; Object.assign(game.env.weather, { rain: 0, cloud: 0.2, fog: 0, wind: 0.1, storm: 0 }); Object.assign(game.env.target, game.env.weather); game.env.nextWeather = 1e9; return game.beavers.dams.map((D) => [D.x, D.z, D.dx, D.dz, D.top, +D.e[0].toFixed(0), +D.e[1].toFixed(0)]); });
  console.log(JSON.stringify(list));
  for (const [i, [x, z, dx, dz, top]] of list.slice(0, 2).entries()) for (const [n, u, v, up] of [['below', 7, 2, 2.2], ['above', -9, 7, 3.5]]) {
    if (i && n === 'below') continue;
    await page.evaluate(([x, z, dx, dz, top, u, v, up]) => { const cx = x + dx * u - dz * v, cz = z + dz * u + dx * v, tx = x, tz = z; document.querySelectorAll('body > *:not(canvas):not(script)').forEach((e) => { if (!e.querySelector('canvas')) e.style.display = 'none'; }); game.player.spawn(cx, cz, 0); game.debugCam = { x: cx, y: Math.max(top, game.groundY(cx, cz)) + up, z: cz, yaw: Math.atan2(cx - tx, cz - tz), pitch: -0.22 }; }, [x, z, dx, dz, top, u, v, up]);
    await page.waitForTimeout(400); await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 25000 }).catch(() => {}); await page.waitForTimeout(500);
    await page.screenshot({ path: `${E.OUT}/beaver_${i}_${n}.png` });
  }
} else {
  const r = await page.evaluate(async () => {
    game.newGame(); game.ui.hide(); game.godMode = true;
    const B = game.beavers, env = game.env, W = WG.W(), out = {}; env.nextWeather = 1e9; game.state = 'paused';
    const calm = () => { W.flood.fast = W.flood.slow = W.flood.bare = 0; }; calm(); W.ice = 0; env.season = 'summer';
    // (m metres up the creek from a dam, along its own course: straight back from one, where the creek bends, is up the bank)
    const upCreek = (D, m) => { const r = W.rivers[D.ri]; for (let i = D.i; i > 0; i--) { const a = r[i], b = r[i - 1], L = Math.hypot(b.x - a.x, b.z - a.z); if (m <= L) return [a.x + (b.x - a.x) * m / L, a.z + (b.z - a.z) * m / L]; m -= L; } return [r[0].x, r[0].z]; };
    out.start = B.census(); out.d0 = B.dams.map((D) => { const w = [3, 4.5, 6, 7.5, 9].map((m) => WG.waterAt(...upCreek(D, m))?.level ?? null), lo = w.includes(null) ? null : Math.min(...w); return { h: +(D.top - D.lvl).toFixed(2), area: game.slides.areaAt(D.S, D.top), w: lo === null ? null : +lo.toFixed(2), top: +D.top.toFixed(2), wide: +(D.e[0] + D.e[1]).toFixed(0) }; });
    // one going up from nothing
    const t0 = performance.now(), S = B.site(null, 0), ms1 = performance.now() - t0, C = B.colony(S.p.x, S.p.z, { n: 4 }); let D = null, t1 = performance.now(); for (let i = 0; i < 40 && !D; i++) { const s = i ? B.site(null, 0) : S; D = s && B.lay(C, s, false); } if (!D) throw new Error('no creek would hold a new dam, in 40 tries'); // (in some worlds half the sites won't)
    out.ms = [ms1, performance.now() - t1];
    const at = upCreek(D, 5), wl = () => WG.waterAt(...at)?.level ?? null, days = []; const w0 = wl();
    for (let d = 0; d <= 5; d += 0.25) { if (d % 1 === 0) days.push([d, +D.up.toFixed(2), wl() && +(wl() - D.lvl).toFixed(2)]); B.step(0.25); } out.rise = days; out.src = WG.waterSource(...at, WG.waterAt(...at))?.kind;
    const v = 0, s = game.surface ? null : null; out.floor = D.floors.length && +(D.floors[D.floors.length >> 1].y - D.top).toFixed(2);
    // the wood runs out
    const x0 = C.x, z0 = C.z; C.food = 0.05; for (let i = 0; i < 40 && C.dam === D.id; i++) B.step(0.25); out.moved = [C.dam !== D.id, Math.hypot(C.x - x0, C.z - z0) | 0, D.state];
    // high water on the grey one, and on a kept one
    W.flood.fast = 1.2; W.flood.bare = 1.2; W.flood.slow = 0.9; let t = 0; game.player.pos.x = 1900; for (; t < 3 && D.state !== 'gone'; t += 0.02) { B.step(0.02); if (B.going.length) while (B.going.length) B.update(0.5); } out.gone = [+t.toFixed(2), D.state, !!D.mesh, wl() === w0 || Math.abs((wl() ?? 0) - (w0 ?? 0)) < 1.2]; calm();
    // six years
    const S4 = ['spring', 'summer', 'autumn', 'winter'], hist = []; game.absTime0 = game.absTime; let clock = 0; const base = game.absTime(); game.absTime = () => base + clock;
    const T0 = performance.now(); for (let y = 0; y < 6; y++) { for (let q = 0; q < 24; q += 0.5) { clock += 0.5; env.season = S4[q / 6 | 0]; W.ice = env.season === 'winter' ? 10 : 0; W.flood.fast = q === 3 || q === 14 ? 1 : 0; env.yearN = y; B.step(0.5); while (B.going.length) B.update(0.5); } const n = B.census(); hist.push([n.colonies, n.beavers, B.dams.filter((d) => d.state === 'kept').length, B.dams.filter((d) => d.state === 'left').length, B.dams.filter((d) => d.state === 'gone').length]); if (performance.now() - T0 > 25000) break; } out.years = hist; out.msYears = performance.now() - T0 | 0;
    calm(); const J = JSON.stringify(B.toJSON()), c0 = JSON.stringify(B.census()), p0 = B.ponds().length; B.fromJSON(JSON.parse(J)); out.save = [c0 === JSON.stringify(B.census()), J.length, p0, B.ponds().length]; out.floors = game.floors.filter((f) => f.cross).length;
    return out;
  });
  console.log(JSON.stringify(r));
  ok('some about at the start', r.start.colonies > 0 && r.start.dams.length > 0, `${r.start.beavers} in ${r.start.colonies}, ${r.start.dams.length} newer dams`);
  ok('a pond stands behind each', r.d0.every((d) => d.w !== null && d.w > d.top - 0.1), r.d0.map((d) => `${d.h} m high, ${d.wide} m long, ${d.area} m²`).join('; '));
  ok('a dam goes up over days and the water with it', r.rise[0][1] < 0.1 && r.rise[5][1] === 1 && r.rise[5][2] > 0.35, r.rise.map((a) => a.join('/')).join(' '));
  ok('its water is a beaver pond', r.src === 'beaver'); ok('you can walk the crest', r.floor > 0.1 && r.floor < 0.4, r.floor);
  ok('the wood gone, they move', r.moved[0] && r.moved[1] > 80 && r.moved[2] === 'left', `${r.moved[1]} m off`);
  ok('high water takes the grey dam', r.gone[1] === 'gone' && !r.gone[2] && r.gone[3], `after ${r.gone[0]} days of it`);
  r.half = await page.evaluate(() => WG.HALF);
  ok('six years on there are beavers still', r.years.length === 6 && r.years.every((y) => y[0] >= 2 && y[0] <= 8 * (r.half / 2048) ** 2), r.years.map((y) => y.join('/')).join('  ') + `  (${r.msYears} ms)`);
  ok('saved', r.save[0] && r.save[2] === r.save[3], `${r.save[1]} characters, ${r.save[3]} ponds`);
}
ok('no errors', !logs.length, logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
