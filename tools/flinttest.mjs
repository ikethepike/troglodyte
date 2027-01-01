// tools/flinttest.mjs — fire without a match: chert struck on a fire steel (or a hatchet's back) into char cloth,
// dry and in the rain; char cloth baked at a fire; the bow drill with dry wood and wet; the torch lit from a spark;
// and how much of the world's loose stone is chert. PORT=5199 SEED=4242 node tools/flinttest.mjs
import { launch } from './_launch.mjs';
const browser = await launch(), page = await browser.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.eventT = 1e9; game.env.holdYear = true; game.env.nextWeather = 1e9; });
await page.waitForTimeout(1000);
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const R = await page.evaluate(() => {
  const g = game, P = g.player, inv = g.inv, env = g.env;
  g.toast = () => {}; g.later = () => {}; // (quiet)
  const clear = () => { for (const k of ['matches', 'chert', 'firesteel', 'charcloth', 'hatchet', 'tinder', 'sticks', 'stone', 'cordage', 'cloth', 'tincan']) inv.remove(k, inv.count(k)); P.torchLit = false; };
  const fires = () => g.fires.filter((f) => f.burn > 0 && f !== g.titleFire && !f.folk).length;
  const tryFire = (n, setup) => { let lit = 0; for (let i = 0; i < n; i++) { clear(); setup(); inv.add('sticks', 4); inv.add('stone', 3); inv.add('tinder', 1); g.work.wet = 0; g.work.sticks = -1; const f0 = fires(); g.craft('campfire'); if (fires() > f0) lit++; for (const f of g.fires) if (f !== g.titleFire) f.burn = 0; } return lit / n; };
  const steel = () => { inv.add('chert', 1); inv.add('firesteel', 1); inv.add('charcloth', 1); };
  const hatch = () => { inv.add('chert', 1); inv.add('hatchet', 1); inv.add('charcloth', 1); };
  env.weather.rain = 0; env.weather.wind = 0;
  const out = { steelDry: tryFire(60, steel), hatchDry: tryFire(60, hatch) };
  env.weather.rain = 0.8; out.steelRain = tryFire(60, steel); env.weather.rain = 0;
  out.none = tryFire(5, () => {});
  // char cloth at a fire
  clear(); inv.add('sticks', 4); inv.add('stone', 3); inv.add('tinder', 1); inv.add('matches', 1); g.craft('campfire'); inv.add('cloth', 1); inv.add('tincan', 1); g.craft('charcloth'); out.charcloth = inv.count('charcloth'); out.tincanKept = inv.count('tincan');
  for (const f of g.fires) if (f !== g.titleFire) f.burn = 0;
  // the bow drill, dry wood and wet
  const drill = (n, wet) => { let lit = 0; for (let i = 0; i < n; i++) { clear(); inv.add('sticks', 6); inv.add('stone', 3); inv.add('tinder', 1); inv.add('cordage', 1); g.work.sticks = inv.count('sticks'); g.work.wet = wet; P.stats.energy = 90; const f0 = fires(); g.craft('bowdrill'); if (fires() > f0) lit++; for (const f of g.fires) if (f !== g.titleFire) f.burn = 0; } return lit / n; };
  out.drillDry = drill(60, 0); out.drillWet = drill(60, 0.8);
  clear(); inv.add('sticks', 6); inv.add('stone', 3); inv.add('tinder', 1); inv.add('cordage', 1); P.stats.energy = 90; const e0 = P.stats.energy; g.work.wet = 0.8; g.craft('bowdrill'); out.drillCost = e0 - P.stats.energy; out.drillKeepsWood = inv.count('sticks');
  // the torch from a spark
  clear(); inv.add('chert', 1); inv.add('firesteel', 1); inv.add('charcloth', 5); inv.add('tinder', 5); P.stats.fuel = 80; let t = 0; for (let i = 0; i < 5 && !P.torchLit; i++) { g.toggleTorch(); t++; } out.torch = P.torchLit; out.torchTries = t;
  // what share of loose stones near here are chert, by bed
  let n = 0, ch = 0, lime = 0; const near = g.player.pos;
  g.interactables.query(near.x, near.z, 400, (o) => { if (o.kind !== 'pickup' || o.item !== 'stone') return; n++; const L = WG.rockAt(o.x, o.z, WG.height(o.x, o.z)) === WG.ROCK.LIMESTONE, w = !!WG.waterAt(o.x, o.z) || WG.nearestWaterDist(o.x, o.z) < 4, h = Math.abs(Math.sin(o.x * 12.9898 + o.z * 78.233) * 43758.5453) % 1; if (L) lime++; if (h < (L ? 0.3 : w ? 0.08 : 0.02)) ch++; });
  out.stones = n; out.chert = ch; out.lime = lime;
  return out;
});
console.log(JSON.stringify(R));
ok(R.steelDry > 0.75, `chert on a fire steel, dry: ${(R.steelDry * 100).toFixed(0)}% take`);
ok(R.hatchDry < R.steelDry && R.hatchDry > 0.45, `on a hatchet's back, dry: ${(R.hatchDry * 100).toFixed(0)}%`);
ok(R.steelRain < R.steelDry * 0.6, `on a fire steel in a hard rain: ${(R.steelRain * 100).toFixed(0)}%`);
ok(R.none === 0, 'with nothing to light it, no fire');
ok(R.charcloth === 3 && R.tincanKept === 1, 'cloth and the can at a fire: three char cloth, the can kept');
ok(R.drillDry === 1, `bow drill, dry wood: ${(R.drillDry * 100).toFixed(0)}%`);
ok(R.drillWet < 0.05, `bow drill, wet wood: ${(R.drillWet * 100).toFixed(0)}%`);
ok(R.drillCost === 0 && R.drillKeepsWood === 6, `wood too wet for it is refused: ${R.drillCost} energy spent, the wood kept`);
ok(R.torch, `the torch lit from a spark (${R.torchTries} tries)`);
ok(R.stones > 0, `${R.chert} of ${R.stones} loose stones within 400 m are chert (${R.lime} on limestone)`);
ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
