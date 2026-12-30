// Simulation suite: runs each season's weather + hydrology forward several days (no rendering)
// and flags results that break physical sense.
//   DAYS=6 SEED=777 node tools/simsuite.mjs
import { launch } from './_launch.mjs';
const DAYS = +(process.env.DAYS || 5), SEED = process.env.SEED || 777;
const browser = await launch();
const RULES = {
  // [season]: checks on the aggregate
  summer: (a) => [['no frost in summer valleys', a.tMin > 2], ['summer afternoons warm (>22°C)', a.tMax > 22], ['no ice in summer', a.iceMax < 0.1], ['no snow cover in summer', a.snowMax < 0.01]],
  winter: (a) => [['winter nights freeze', a.tMin < -2], ['ice forms on still water', a.iceMax > 1], ['snow lies some of the time', a.snowMax > 0.05], ['no thunderstorm convection in winter', a.convection === 0]],
  spring: (a) => [['spring temps 0–28°C range', a.tMin > -8 && a.tMax < 30], ['rain happens in spring', a.rainH > 2]],
  autumn: (a) => [['autumn has frost or near-frost nights', a.tMin < 6], ['autumn days mild', a.tMax < 28]],
};
const COMMON = (a, days) => [
  ['fronts cycle (≥3 phases seen)', Object.keys(a.phases).length >= 3],
  ['some rain in the run', a.rainH > 0.5],
  ['rivers rise after rain (flood > 0.05)', a.rainH < 2 || a.floodMax > 0.05],
  ['flood stays bounded', a.floodMax < 2.4],
  ['not storming more than a quarter of the time', a.storms < days * 1200 * 0.25],
  ['temperatures finite', Number.isFinite(a.tMin) && Number.isFinite(a.tMax)],
];
let fails = 0;
for (const season of ['spring', 'summer', 'autumn', 'winter']) {
  const page = await browser.newPage({ viewport: { width: 480, height: 300 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=${season}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.chunks.size > 8, null, { timeout: 120000 });
  const a = await page.evaluate((days) => {
    game.newGame(); game.ui.hide?.(); game.godMode = true; game.env.holdYear = true; // (each season judged as itself: the calendar stands still)
    const env = game.env, W = WG.W(), P = game.player;
    const agg = { tMin: 99, tMax: -99, rainH: 0, storms: 0, iceMax: 0, glazeMax: 0, frostMax: 0, floodMax: 0, droughtMax: 0, snowMax: 0, phases: {}, kinds: {}, convection: 0, daily: [] };
    let day = { tMin: 99, tMax: -99, rain: 0, flood: 0 };
    for (let s = 0; s < days * 1200; s += 4) {
      env.update(4, P);
      const t = env.valleyTemp, w = env.weather;
      agg.tMin = Math.min(agg.tMin, t); agg.tMax = Math.max(agg.tMax, t);
      day.tMin = Math.min(day.tMin, t); day.tMax = Math.max(day.tMax, t); day.rain += w.rain * 4 / 50; day.flood = Math.max(day.flood, W.flood.slow + W.flood.fast);
      if (w.rain > 0.2) agg.rainH += 4 / 50;
      if (w.storm > 0.5) agg.storms += 4;
      if (env.kind === 'thunder' || env.kind === 'storm') agg.convection += env.season === 'winter' && !env.syn ? 1 : 0;
      agg.iceMax = Math.max(agg.iceMax, env.ice || 0); agg.glazeMax = Math.max(agg.glazeMax, env.glaze || 0); agg.frostMax = Math.max(agg.frostMax, env.frost || 0);
      agg.floodMax = Math.max(agg.floodMax, W.flood.slow + W.flood.fast); agg.droughtMax = Math.max(agg.droughtMax, W.drought || 0); agg.snowMax = Math.max(agg.snowMax, env.snowCover);
      agg.phases[env.syn?.phase || 'event'] = (agg.phases[env.syn?.phase || 'event'] || 0) + 1;
      agg.kinds[env.kind] = (agg.kinds[env.kind] || 0) + 1;
      if ((s + 4) % 1200 === 0) { agg.daily.push(day); day = { tMin: 99, tMax: -99, rain: 0, flood: 0 }; }
    }
    return agg;
  }, DAYS);
  console.log(`\n== ${season}  T ${a.tMin.toFixed(1)}…${a.tMax.toFixed(1)}°C  rain ${a.rainH.toFixed(1)}h  storm ${(a.storms / 50).toFixed(1)}h  flood≤${a.floodMax.toFixed(2)}  drought≤${a.droughtMax.toFixed(2)}  ice≤${a.iceMax.toFixed(1)}cm  glaze≤${a.glazeMax.toFixed(2)}  frost≤${a.frostMax.toFixed(2)}  snow≤${a.snowMax.toFixed(2)}`);
  console.log('   days: ' + a.daily.map((d, i) => `d${i + 1} ${d.tMin.toFixed(0)}/${d.tMax.toFixed(0)}° rain ${d.rain.toFixed(1)}h flood ${d.flood.toFixed(2)}`).join(' | '));
  console.log('   weather: ' + Object.entries(a.kinds).map(([k, v]) => `${k} ${(v * 4 / 50).toFixed(0)}h`).join(', '));
  for (const [name, ok] of [...RULES[season](a), ...COMMON(a, DAYS)]) { if (!ok) fails++; console.log(`   ${ok ? 'ok  ' : 'FLAG'} ${name}`); }
  if (errs.length) { fails++; console.log('   errors: ' + errs.slice(0, 3).join(' | ')); }
  await page.close();
}
console.log(`\n${fails ? fails + ' flags' : 'all clear'}`);
await browser.close();
