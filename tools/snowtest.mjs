// Where the snow lies (render/snowfield.js): a storm on bare ground, the wind after it, and a thaw, all by the clock.
// High against low, north coves against south slopes, crest against lee; deer off the deep snow; the melt in the
// creeks; the save.   SEED=7 node tools/snowtest.mjs     (OUT=dir: only photographs, of a snowfall half melted)
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 7;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 720, height: 450 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 600)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=winter`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 120000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
if (!E.OUT) {
  const r = await page.evaluate(() => {
    game.newGame(); game.ui.hide(); game.godMode = true;
    const env = game.env, S = env.snow, n = S.d.length, W = WG.W(), out = {};
    const mean = (f) => { let s = 0, c = 0; for (let k = 0; k < n; k++) if (f(k)) { s += S.d[k]; c++; } return c ? s / c : 0; };
    const span = W.hi - W.lo, hi = (k) => S.y[k] > W.lo + span * 0.55, lo = (k) => S.y[k] < W.lo + span * 0.2, sorted = [...S.sun].sort((a, b) => a - b), q1 = sorted[n * 0.15 | 0], q9 = sorted[n * 0.85 | 0], mid = (k) => S.y[k] > W.lo + span * 0.15 && S.y[k] < W.lo + span * 0.5;
    const run = (secs, w, T, time) => { env.nextWeather = 1e9; for (let t = 0; t < secs; t += 4) { Object.assign(env.weather, w); Object.assign(env.target, env.weather); env.front += T - env.valleyTemp; env.time = time; env.syn && (env.syn.phase = 'fair'); env.update(4, game.player); } };
    const by = () => ({ hi: +mean(hi).toFixed(2), lo: +mean(lo).toFixed(2), n: +mean((k) => mid(k) && S.sun[k] <= q1).toFixed(2), s: +mean((k) => mid(k) && S.sun[k] >= q9).toFixed(2), all: +S.mean.toFixed(2) });
    for (const v of [0, 0.3, 0.6, 1]) { env.snowCover = v; (out.seed ||= []).push([v, +S.mean.toFixed(2)]); }
    env.snowCover = 0; run(120, { rain: 0.6, storm: 0, wind: 0.1, cloud: 1, fog: 0 }, 2.5, 0.5); out.border = by();        // a cold rain in the valley: snow on the tops
    env.snowCover = 0; run(140, { rain: 0.8, storm: 0, wind: 0.1, cloud: 1, fog: 0 }, -5, 0.5); out.fell = by();
    const before = S.d.slice(), sum = (a) => a.reduce((x, y) => x + y, 0); run(200, { rain: 0, storm: 0, wind: 0.95, cloud: 0.9, fog: 0 }, -10, 0.1); let up = 0, dn = 0; for (let k = 0; k < n; k++) { const f = S.d[k] - before[k]; up = Math.max(up, f); dn = Math.min(dn, f); } out.blow = [up, dn, sum(S.d) / sum(before)];
    W.flood.fast = W.flood.slow = W.flood.bare = 0; env.rainAccum = 1; env.snowCover = 0.8; // (an even cover: a storm lies deeper on the side it came from)
    run(180, { rain: 0, storm: 0, wind: 0.1, cloud: 0.1, fog: 0 }, 5, 0.52); out.thaw = by(); const wash = (v) => { env.snowCover = v; W.flood.fast = W.flood.slow = W.flood.bare = 0; env.rainAccum = 1.2; run(150, { rain: 0.45, storm: 0, wind: 0.2, cloud: 1, fog: 0 }, 7, 0.5); return +W.flood.fast.toFixed(2); }; out.flood = [wash(1), wash(0)];
    env.snowCover = 0.5; const t0 = performance.now(); for (let i = 0; i < 20; i++) S.step(0.001); out.ms = +((performance.now() - t0) / 20).toFixed(2);
    const s = S.toJSON(), d0 = S.d.slice(); S.fromJSON(s); let e = 0; for (let k = 0; k < n; k++) e = Math.max(e, Math.abs(S.d[k] - d0[k])); out.save = [s.length, e];
    // the deer: a slope half deep, half clear
    env.snowCover = 0.55; const eco = game.eco; if (!eco.built) eco.build(); eco.context(); let a = [0, 0], b = [0, 0]; for (let c = 0; c < eco.snw.length; c++) { const s = eco.score('deer', c); if (s < -2) continue; const t = eco.snw[c] > 0.9 ? a : eco.snw[c] < 0.2 ? b : null; if (t) { t[0] += s; t[1]++; } } out.deer = [a[0] / a[1], b[0] / b[1], a[1], b[1]];
    env.snowCover = 1; eco.context(); let yard = 0, bare = 0, y1 = 0, b1 = 0; for (let c = 0; c < eco.snw.length; c++) if (eco.snw[c] > 0.9) { const s = eco.score('deer', c); if (s < -2) continue; if (eco.hem[c] > 0.35) { yard += s; y1++; } else if (eco.hem[c] < 0.1) { bare += s; b1++; } } out.yard = [yard / y1, bare / b1];
    // walking: the same ground, under a drift and clear
    const P = game.player.pos; out.at = [env.snowAt(P.x, P.z), S.at(P.x, P.z)];
    return out;
  });
  console.log(JSON.stringify(r));
  ok('set, it covers what it was set to', r.seed.every(([a, b]) => Math.abs(a - b) < 0.04), r.seed.map((s) => s.join('→')).join(' '));
  ok('rain in the valley is snow on the tops', r.border.hi > 0.2 && r.border.lo < 0.02, `${r.border.hi} / ${r.border.lo}`);
  ok('a cold storm lies everywhere', r.fell.lo > 0.4 && r.fell.hi > 0.4, `${r.fell.hi} / ${r.fell.lo}`);
  ok('the wind moves it and loses little', r.blow[0] > 0.15 && r.blow[1] < -0.1 && r.blow[2] > 0.9 && r.blow[2] < 1.02, r.blow.map((v) => v.toFixed(2)).join(' '));
  ok('a thaw takes the south slopes first', r.thaw.s < r.thaw.n * 0.6 && r.thaw.n > 0.1, `north ${r.thaw.n}, south ${r.thaw.s}, tops ${r.thaw.hi}, valley ${r.thaw.lo}`);
  ok('a warm rain on a deep pack is a worse flood than the rain alone', r.flood[0] > r.flood[1] * 1.6 && r.flood[0] > 0.15, r.flood.join(' against '));
  ok('deer do better off the deep snow, and in it under the hemlocks', r.deer[1] > r.deer[0] && r.yard[0] > r.yard[1] + 0.5, r.deer.map((v) => v.toFixed(2)).join(' ') + ' / ' + r.yard.map((v) => v.toFixed(2)).join(' '));
  ok('cheap', r.ms < 4, `${r.ms} ms a step, one every 4 s`); ok('saved', r.save[1] < 0.02, `${r.save[0]} characters`);
} else {
  for (const [n, code] of [['far', '(r)=>r.sort((a,b)=>b.h-a.h)[0]'], ['near', '(r)=>r.sort((a,b)=>Math.abs(a.c-0.5)-Math.abs(b.c-0.5))[0]']]) {
    await page.evaluate(([n, code]) => { if (n === 'far') { game.newGame(); game.ui.hide(); game.godMode = true; } const env = game.env, W = WG.W(); Object.assign(env.weather, { rain: 0, storm: 0, wind: 0.1, cloud: 0.15, fog: 0 }); Object.assign(env.target, env.weather); env.nextWeather = 1e9; env.time = 0.45; env.snowCover = 0.45; env.front += -1 - env.valleyTemp;
      const r = []; for (let i = 0; i < 4000; i++) { const x = (Math.random() - 0.5) * 3400, z = (Math.random() - 0.5) * 3400; if (!WG.waterAt(x, z) && !game.canopyAt(x, z)) r.push({ x, z, h: game.groundY(x, z), c: env.snowAt(x, z) }); }
      const p = eval(code)(r); game.player.spawn(p.x, p.z, 0); const up = n === 'far' ? 60 : 9; game.debugCam = { x: p.x, y: p.h + up, z: p.z, yaw: Math.atan2(p.x, p.z), pitch: n === 'far' ? -0.28 : -0.3 }; }, [n, code]);
    await page.waitForTimeout(400); await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(600);
    await page.screenshot({ path: `${E.OUT}/snow_${n}.png` });
  }
}
ok('no errors', !logs.length, logs.slice(0, 4).join('\n'));
await browser.close(); process.exit(bad ? 1 : 0);
