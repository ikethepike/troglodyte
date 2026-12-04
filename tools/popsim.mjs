// The food web run for decades, in node, on a real world's habitat map (tools/ecodump.mjs writes one): a
// census every season, deaths and births by cause, and whether the thing cycles or runs away or dies out.
//   HAB=habitat.json YEARS=30 node tools/popsim.mjs          (CSV=out.csv writes the seasonal census; SEED overrides)
//   (TRIALS=8: that many seeds of years on the one map, summarised: ranges, extinctions)
import { readFileSync, writeFileSync } from 'fs';
import { Web } from '../src/game/population.js';
import { mulberry32 } from '../src/util/noise.js';
const E = process.env, H = JSON.parse(readFileSync(E.HAB || 'habitat.json', 'utf8'));
const YEARS = +(E.YEARS || 30), TRIALS = +(E.TRIALS || 1);

function world(seed) {
  const w = new Web(H.half, 1200);
  for (const k of ['oak', 'hem', 'open', 'dens', 'wat', 'burn']) w[k].set(H[k]);
  w.seed = seed; w.calendar(2.5, 0); w.weather(2.5, 0);
  w.seedGroups(mulberry32(seed + 77)); w.seedFields();
  return w;
}
const f = (v, d = 0) => (typeof v === 'number' ? v.toFixed(d) : v);
const rows = [], sums = [];
for (let t = 0; t < TRIALS; t++) {
  const seed = (+E.SEED || H.seed || 1) + t * 1013, w = world(seed);
  w.tally = {};
  const t0 = performance.now(), cs = [];
  let lastS = -1;
  w.spinUp(YEARS, 2.5, YEARS, YEARS * 24, {
    step: +(E.STEP || 0.125),
    each: (s, y, yN) => {
      const si = Math.floor(y);
      if (si === lastS) return; lastS = si;
      const c = w.census(); c.year = yN; c.season = w.S.season; c.mast = w.S.mastLast; c.snow = +w.weather.length; cs.push(c);
    },
  });
  const ms = performance.now() - t0;
  if (t === 0) {
    console.log(`seed ${seed}: ${YEARS} years in ${ms.toFixed(0)} ms (${(ms / YEARS).toFixed(1)} ms a year)`);
    console.log('year season mast | deer (fawn) fat herds | turkey | bear (cub) fat | coyote (pup) packs fat | rabbits squirrels browse');
    for (const c of cs) console.log(`${String(c.year).padStart(4)} ${c.season.padEnd(6)} ${f(c.mast, 1)} | ${f(c.deer).padStart(4)} (${f(c.fawn).padStart(3)}) ${f(c.fatDeer, 2)} ${f(c.herds).padStart(2)} | ${f(c.turkey).padStart(4)} | ${c.bear} (${c.cub}) ${f(c.fatBear, 2)} | ${f(c.coyote).padStart(2)} (${f(c.pup).padStart(2)}) ${c.packs} ${f(c.fatCoy, 2)} | ${f(c.rabbit).padStart(5)} ${f(c.squirrel).padStart(5)} ${f(c.browse, 2)}`);
    console.log('\ndeaths by cause over the run:'); for (const [k, v] of Object.entries(w.tally.died || {}).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(32)} ${f(v)}`);
    console.log('births:'); for (const [k, v] of Object.entries(w.tally.born || {})) console.log(`  ${k.padEnd(32)} ${f(v)}`);
    rows.push(...cs);
  }
  const later = cs.slice(cs.length >> 2), rng = (k) => { const v = later.map((c) => c[k]); return [Math.min(...v), Math.max(...v)]; };
  sums.push({ seed, deer: rng('deer'), turkey: rng('turkey'), bear: rng('bear'), coyote: rng('coyote'), rabbit: rng('rabbit'), squirrel: rng('squirrel'), zero: ['deer', 'turkey', 'bear', 'coyote'].filter((k) => later.some((c) => c[k] === 0)) });
}
if (TRIALS > 1) { console.log('\nafter the first quarter of the run, min..max:'); for (const s of sums) console.log(`seed ${s.seed}: deer ${s.deer.map((v) => f(v)).join('..')} turkey ${s.turkey.map((v) => f(v)).join('..')} bear ${s.bear.join('..')} coyote ${s.coyote.join('..')} rabbit ${s.rabbit.map((v) => f(v)).join('..')} squirrel ${s.squirrel.map((v) => f(v)).join('..')}${s.zero.length ? '  WENT TO ZERO: ' + s.zero.join(',') : ''}`); }
if (E.CSV) writeFileSync(E.CSV, ['year,season,mast,deer,fawn,fatDeer,turkey,bear,cub,coyote,pup,packs,fatCoy,rabbit,squirrel,browse', ...rows.map((c) => [c.year, c.season, c.mast, c.deer, c.fawn, f(c.fatDeer, 3), c.turkey, c.bear, c.cub, c.coyote, c.pup, c.packs, f(c.fatCoy, 3), f(c.rabbit), f(c.squirrel), f(c.browse, 3)].join(','))].join('\n'));
