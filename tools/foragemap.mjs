// Where does each thing to gather land, and does it keep the calendar?
// Loads one world, walks a ring of places so chunks build, and for every forage kind reports: how many the
// worker placed, the habitat they sit in (moisture, ridge, forest density, floodplain, old field, distance to
// water), and in which seasons the main thread shows them. Then goes to one of each in its season, takes its
// picture and picks it, so the satchel shows what a handful is.
//   PORT=5196 SEED=9009 OUT=dir node tools/foragemap.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT, SEED = E.SEED || 9009;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=spring`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
await page.evaluate(() => { game.newGame(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9; });
const settle = () => page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 240000 }).catch(() => logs.push('chunks never settled'));
await settle();
// visit a spread of country: the start, the town, and every kind of site (ponds, fields and river bottoms among them)
const stops = await page.evaluate(() => { const S = WG.W().sites, seen = new Set(), out = []; for (const s of S) { if (seen.has(s.kind)) continue; seen.add(s.kind); out.push([s.kind, s.x, s.z]); } return out; });
const FOR = ['ramps', 'morel', 'blackberry', 'pawpaw', 'persimmon', 'hickory', 'acorn', 'cattail', 'teaberry', 'crawstone', 'poke', 'pawpawtree', 'persimmontree'];
const census = {};
for (const [kind, x, z] of stops.slice(0, +(E.STOPS || 9))) {
  await page.evaluate(([x, z]) => game.player.spawn(x, z, 0), [x, z]);
  await page.waitForTimeout(1500); await settle();
  const r = await page.evaluate((FOR) => {
    const out = {}, info = {};
    for (const c of game.chunks.chunks.values()) {
      const inst = c.data?.inst; if (!inst || c.__counted) continue; c.__counted = true;
      for (const t of FOR) {
        const it = inst[t]; if (!it) continue;
        const o = (out[t] ||= { n: 0, moist: 0, r: 0, dens: 0, riverD: 0, field: 0, at: [] });
        for (let k = 0; k < it.m.length; k += 16) {
          const x = it.m[k + 12], z = it.m[k + 14];
          WG.sample(x, z, info);
          o.n++; o.moist += info.moist; o.r += info.r; o.dens += WG.forestDensity(x, z); o.riverD += Math.min(99, info.riverD); o.field += WG.fieldAt(x, z).f;
          if (o.at.length < 3) o.at.push([Math.round(x), Math.round(z), `${c.cx},${c.cz},${t},${k / 16}`]);
        }
      }
    }
    return { out, chunks: game.chunks.chunks.size };
  }, FOR);
  for (const [t, o] of Object.entries(r.out)) { const c = (census[t] ||= { n: 0, moist: 0, r: 0, dens: 0, riverD: 0, field: 0, at: [] }); for (const k of ['n', 'moist', 'r', 'dens', 'riverD', 'field']) c[k] += o[k]; c.at.push(...o.at); }
  console.log('stop', kind, Math.round(x), Math.round(z), 'chunks', r.chunks);
}
console.log('\nkind            n   moist ridge  dens  water(m) field');
for (const t of FOR) { const c = census[t]; if (!c) { console.log(t.padEnd(14), '  0'); continue; } const a = (k) => (c[k] / c.n).toFixed(2).padStart(6); console.log(t.padEnd(14), String(c.n).padStart(3), a('moist'), a('r'), a('dens'), a('riverD'), a('field')); }
// the calendar: which kinds are out (drawn and pickable) in each season, around one busy place
const SHOW = {};
for (const season of ['spring', 'summer', 'autumn', 'winter']) {
  SHOW[season] = await page.evaluate((season) => {
    game.env.setSeason(season); game.season = season; game.chunks.refreshDetail();
    return new Promise((res) => setTimeout(() => { const n = {}; for (const c of game.chunks.chunks.values()) for (const o of c.interact || []) if (o.kind === 'pickup') n[o.item] = (n[o.item] || 0) + 1; res(n); }, 2500));
  }, season);
  console.log(season.padEnd(7), JSON.stringify(SHOW[season]));
}
// one of each, in its season: a picture, then pick it
const WHEN = { ramps: 'spring', morel: 'spring', blackberry: 'summer', pawpaw: 'autumn', persimmon: 'autumn', hickory: 'autumn', acorn: 'autumn', cattail: 'summer', teaberry: 'winter', crawstone: 'summer', poke: 'summer' };
for (const [t, season] of Object.entries(WHEN)) {
  const c = census[t]; if (!c || !c.at.length) { console.log(t, 'none placed in the country visited'); continue; }
  const [x, z] = c.at[0];
  const got = await page.evaluate(async ([t, x, z, season]) => {
    game.env.setSeason(season); game.season = season; game.env.time = 0.5; game.env.setWeatherTarget('clear'); Object.assign(game.env.weather, game.env.target);
    game.env.snowCover = 0; game.env.ice = 0;
    game.player.spawn(x + 1.6, z + 1.2, 0);
    await new Promise((r) => setTimeout(r, 3500));
    game.chunks.refreshDetail();
    await new Promise((r) => setTimeout(r, 2500));
    let best = null, bd = 1e9;
    game.interactables.query(x, z, 30, (o) => { if (o.kind === 'pickup' && o.item === t) { const d = Math.hypot(o.x - x, o.z - z); if (d < bd) { bd = d; best = o; } } });
    if (!best) return { miss: true };
    const P = game.player; P.spawn(best.x + 1.5, best.z + 1.1, 0);
    const eye = P.pos.y + 1.6; P.yaw = Math.atan2(P.pos.x - best.x, P.pos.z - best.z); P.pitch = Math.atan2(best.y - eye, Math.hypot(best.x - P.pos.x, best.z - P.pos.z));
    window.__best = best;
    return { label: game.labelFor(best), x: best.x | 0, z: best.z | 0 };
  }, [t, x, z, season]);
  if (got.miss) { console.log(t, 'placed but not shown in', season, '(picked, thinned, or out of season)'); continue; }
  await page.waitForTimeout(2500);
  if (OUT) await page.screenshot({ path: `${OUT}/forage_${t}.png` });
  const after = await page.evaluate(() => { const before = JSON.stringify(game.inv.toJSON()); game.interact(window.__best); return { focus: game.focus?.item || game.focus?.kind || null, inv: game.inv.toJSON().filter(([k, n]) => !before.includes(`["${k}",${n}]`)) }; });
  console.log(t.padEnd(10), season.padEnd(7), JSON.stringify(got.label), 'focus:', after.focus, '->', JSON.stringify(after.inv));
}
console.log(logs.slice(0, 15).join('\n') || 'no errors');
await browser.close();
