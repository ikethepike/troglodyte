// tools/fronttest.mjs — the morning a walk begins under (environment.js begin) and the sky kept with a save. Over many
// throws: when the first front's rain comes, that its signs come first, that a world's morning is always the same one; then
// that a front on its way is still on its way after a save is loaded.
// PORT=5199 SEED=1 node tools/fronttest.mjs
import { open, ok, failed } from './_page.mjs';
const { browser, page, logs } = await open(`seed=${process.env.SEED || 1}&season=autumn`);
const R = await page.evaluate(async () => {
  const { mulberry32 } = await import('/src/util/noise.js'), g = game, e = g.env, F = { ...WG.W().flood }, ra = e.rainAccum, first = [], out = { behind: 0, dry: 0 };
  for (let s = 1; s <= 400; s++) {
    e.front = 0; e.begin(mulberry32(s + 47)); const y = e.syn;
    if (y.phase === 'postfront') { out.behind++; continue; }
    if (e.weather.rain === 0) out.dry++;
    // (the phases run on by the clock alone)
    let t = 0, sky = 0; const h = e.time; while (t < 3000 && !['warmfront', 'coldfront'].includes(e.syn.phase)) { e.synoptic(5); t += 5; if (e.syn.phase === 'prefront') sky += 5; } e.time = h;
    first.push([t / 60, sky / 60]);
  }
  Object.assign(WG.W().flood, F); e.rainAccum = ra; e.front = 0;
  const m = first.map((q) => q[0]).sort((a, b) => a - b); Object.assign(out, { n: m.length, min: m[0], med: m[m.length >> 1], max: m[m.length - 1], sky: Math.min(...first.map((q) => q[1])) });
  // the same mountains, the same morning
  const one = () => { e.front = 0; e.begin(mulberry32(g.seed + 47)); return JSON.stringify(e.syn); }; out.same = one() === one();
  // kept: in the middle of a front
  g.newGame(); e.syn = { phase: 'coldfront', t: 40, dur: 200, strength: 0.9 }; e.front = -3.21; e.weather.wind = 0.9; e.region.rain = 0.7; e.glaze = 0.2; g.player.numb = 0.5;
  g.save(true); const raw = Object.values(localStorage).find((v) => v.startsWith('{"v":2')); const d = JSON.parse(raw); out.saved = d.sky; out.numb = d.numb;
  e.syn = null; e.front = 0; e.region.rain = 0; e.weather.wind = 0; e.fromJSON(d.sky);
  out.back = [e.syn.phase, e.syn.t, e.front, e.region.rain, e.weather.wind, e.glaze]; e.fromJSON(undefined); out.old = e.syn.phase;
  return out;
});
ok('the first rain comes 5 to 15 minutes in', R.min >= 4.9 && R.max <= 15.2, `${R.min.toFixed(1)} .. ${R.med.toFixed(1)} .. ${R.max.toFixed(1)} min over ${R.n}`);
ok('never without a sky before it', R.sky >= 4.5, `${R.sky.toFixed(1)} min of it at the least`);
ok('now and then it has just gone through', R.behind > 25 && R.behind < 95, `${R.behind} in 400`);
ok('and none of the others begins in the rain', R.dry === R.n);
ok('the same mountains have the same morning', R.same);
ok('a front is kept with the walk', JSON.stringify(R.back) === JSON.stringify(['coldfront', 40, -3.21, 0.7, 0.9, 0.2]), R.back.join(' '));
ok('and cold hands', R.numb === 0.5);
ok('a save from before it still loads', R.old === 'coldfront');
ok('no page errors', !logs.filter((l) => !/Pointer/.test(l)).length, logs.slice(0, 3).join(' | '));
await browser.close(); process.exit(failed() ? 1 : 0);
