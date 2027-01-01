// The great storms (environment.js brew, synoptic), by the clock: how often they come, that each builds in steps and is well
// past an ordinary one, what it brings down, that nothing goes wrong in the numbers, and that you are told before it is on you.
//   PORT=5199 SEED=9009 node tools/greatstorm.mjs     (OUT=dir photographs the worst of each)
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch(); let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${w}   ${d}`); };
const logs = [];
await Promise.all(['winter', 'summer'].map(async (season) => {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 700 } })).newPage(); page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 300)); });
  await page.addInitScript(() => { navigator.getGamepads = () => []; });
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=${season}`);
  await page.waitForFunction(() => window.game?.state === 'title' && game.warmed, null, { timeout: 100000 });
  const r = await page.evaluate(() => {
    game.newGame(); game.ui.hide(); game.godMode = true; game.lock = () => {}; game.settings.glance = false; const real = game.frame; game.frame = () => {}; const env = game.env, W = WG.W(), out = {}; env.holdYear = true; env.time = 0.3;
    // how often: two thousand fronts brewed
    let n = 0, gap = 0, worst = 0; env.quiet = 0; for (let i = 0; i < 2000; i++) { const s = env.brew({}); gap++; if (s.great) { n++; worst = Math.max(worst, gap); gap = 0; } } out.often = n / 2000; out.gap = worst;
    const said = []; game.toast = (m) => said.push(m); game.later = () => {};
    const go = (great) => { let sd = 777; Math.random = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296); env.time = 0.3; game.aftermath.fallen = []; Object.assign(W.flood, { fast: 0, slow: 0, bare: 0 }); env.rainAccum = 1; env.front = 0; env.nextWeather = 0; env.syn = { phase: 'prefront', t: 0, dur: 300, strength: 1, great, said: 0 }; for (const k of ['rain', 'wind', 'storm', 'fury']) env.weather[k] = 0; game.blowdown.patches.length = 0;
      const S = { wind: 0, rain: 0, ws: 0, flood: 0, cold: 99, blind: 0, bolts: 0, steps: [], bad: 0, fell: 0, t: 0, warned: -1, hit: -1 }, st = env.strike, f0 = game.aftermath.fallen?.length || 0; env.strike = function (...a) { S.bolts++; return st.apply(this, a); }; said.length = 0;
      let phase = '', F0 = 0, rising = false; for (let t = 0; t < 2600 && !(env.syn.phase === 'postfront' && env.syn.t > 100); t += 0.5) { env.update(0.5, game.player); game.runoff.update(0.5); game.aftermath.update(0.5); game.blowdown.update(0.5); game.stormWarning(); const w = env.weather; S.wind = Math.max(S.wind, w.wind); S.rain = Math.max(S.rain, w.rain); S.ws = Math.max(S.ws, env.windSpeed); S.flood = Math.max(S.flood, W.flood.fast); S.cold = Math.min(S.cold, env.valleyTemp); S.blind = Math.max(S.blind, game.post.uniforms.uBlind.value.x); if (w.fury > 0.5 * (great || 9)) S.t += 0.5; if (S.warned < 0 && said.length) S.warned = t; if (S.hit < 0 && w.fury > 0.25) S.hit = t; if (![w.wind, w.rain, w.fury, env.windSpeed, env.gust, env.valleyTemp, W.flood.fast].every(Number.isFinite)) S.bad++; const T = env.target.fury; if (T > F0 + 1e-4) rising = true; else if (rising && T < F0 - 1e-4) { S.steps.push(+F0.toFixed(2)); rising = false; } F0 = T; }
      env.strike = st; S.fell = (game.aftermath.fallen?.length || 0) - f0; S.stands = game.blowdown.patches.length; S.said = said.filter((m) => /big is coming|no ordinary storm|like a train|lays the brush|any worse|blows itself/.test(m)).length; return S; };
    out.plain = go(0); out.great = go(1); const s = JSON.parse(JSON.stringify(env.toJSON())); env.fromJSON(s); out.kept = Number.isFinite(env.weather.fury) && env.syn.great === 1;
    game.frame = real; real.call(game, performance.now()); return out;
  });
  const a = r.plain, b = r.great, f = (q) => `wind ${q.wind.toFixed(1)}, rain ${q.rain.toFixed(1)}, flood ${q.flood.toFixed(2)}, ${q.cold.toFixed(0)}°C, bolts ${q.bolts}, trees ${q.fell}, stands ${q.stands}`;
  console.log(`${season}   ordinary: ${f(a)}\n${season}   great:    ${f(b)}; at its worst ${b.t.toFixed(0)} s; steps ${b.steps.join(' ')}`);
  ok(`${season}: one front in three or so, never long without`, r.often > 0.2 && r.often < 0.5 && r.gap <= 7, `${(r.often * 100).toFixed(0)}%, at most ${r.gap} apart`);
  ok(`${season}: a good deal worse than an ordinary one`, b.wind > a.wind * 1.4 && b.rain > a.rain * 1.3 && b.fell >= a.fell && b.stands <= 12); ok(`${season}: it builds in steps`, b.steps.length >= 3 && b.steps.at(-1) > b.steps[0]);
  ok(`${season}: you are told, two minutes ahead and more`, b.said >= 3 && a.said === 0 && b.hit - b.warned > 90, `${(b.hit - b.warned).toFixed(0)} s`); ok(`${season}: the numbers hold, and keep`, !a.bad && !b.bad && r.kept);
  if (season === 'winter') ok('a great blizzard shuts in closer, and colder', b.blind > a.blind * 1.5 && b.cold < a.cold - 3, `${b.blind.toFixed(2)} / ${a.blind.toFixed(2)}`); else ok('a great storm has more lightning in it, and brings the creeks up', b.bolts > a.bolts * 1.5 && b.flood > a.flood);
  if (E.OUT) { await page.evaluate((s) => { const e = game.env; e.fromJSON(e.toJSON()); e.nextWeather = 1e9; if (s === 'winter') e.front += -14 - e.valleyTemp; e.setWeatherTarget(s === 'winter' ? 'whiteout' : 'tempest'); Object.assign(e.weather, e.target); e.time = 0.5; if (s === 'winter') { e.snow.d.fill(1.2); e.snow.tally(); e.snow.send(); } const P = game.player; P.spawn(P.pos.x, P.pos.z, P.yaw); }, season); await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95, null, { timeout: 20000 }).catch(() => {}); for (const [n, g] of [['lull', 0.1], ['gust', 1]]) { await page.evaluate((g) => { Object.defineProperty(game.env, 'gust', { configurable: true, get: () => g, set() {} }); }, g); await page.waitForTimeout(2500); await page.screenshot({ path: `${E.OUT}/great_${season}_${n}.png` }); } }
  await page.close();
}));
console.log(logs.slice(0, 5).join('\n') || 'no errors'); await browser.close(); process.exit(bad || logs.length ? 1 : 0);
