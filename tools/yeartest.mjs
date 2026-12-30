// A year in the life: a bot lives one whole turning year (four seasons of six days) through the game's
// own entry points, with the frame stepped by hand so a day takes a minute and not twenty. Nothing is held
// still: the calendar turns, the weather and the events run, and whatever comes, comes.
// Each day it wakes, opens the satchel (the almanac), goes round the country (a creek, a pond, a field in
// flower, a bee tree, a sang cove, a ridge, a pine stump, a big maple, somebody's camp), walks about at
// each, puts its hand to everything in reach, throws a stone, wets a line, chops; sets snares and comes
// back to them; makes what it can make and eats what it carries; comes home, lights a fire, feeds it and
// sleeps till dawn by the real sleep. Once a season it saves and loads (a real page reload) and checks
// what came back. In the first spring a fire is set in the woods, so the summer's turn greens a scar.
// It is kept alive (topped up when it is about to die, and counted), since a dead bot tests nothing.
// What is collected: page and console errors, anything not a number where a number should be, toasts
// with 'undefined', 'NaN' or '[object' in them, what the save lost, and a line a season of what happened.
//   PORT=5199 SEED=4242 node tools/yeartest.mjs        (DAYS=24 by default; STOPS=6 places a day)
import { launch } from './_launch.mjs';
const E = process.env, PORT = E.PORT || 5199, SEED = E.SEED || 4242, DAYS = +(E.DAYS || 24), STOPS = +(E.STOPS || 6);
const browser = await launch(), page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const errs = new Map(), note = (m) => errs.set(m, (errs.get(m) || 0) + 1);
page.on('pageerror', (e) => /Pointer Lock/i.test(e.message) || note('page: ' + e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 3).map((s) => s.trim().replace(/http:\/\/localhost:\d+/, '')).join(' < ')));
page.on('console', (m) => { if (m.type() === 'error' && !/ReadPixels|GPU stall|pointer|Pointer/.test(m.text())) note('console: ' + m.text().slice(0, 240)); });

// ---- what runs in the page: the bot's hands (installed again after every reload)
const install = () => page.evaluate(() => {
  const g = game, P = g.player, env = g.env, G = window.__G;
  g.post.render = () => {}; // (nothing is looked at: the frames between the bot's turns cost nothing)
  const B = window.B = { toasts: [], bad: [], n: {}, rescues: 0 };
  const cnt = (k, d = 1) => { B.n[k] = (B.n[k] || 0) + d; };
  const t0 = g.toast.bind(g); g.toast = (m, b) => { B.toasts.push(String(m)); if (/feet go out/.test(m)) cnt('falls'); if (/Hello the fire|sits down across your fire/.test(m)) cnt('visitors'); t0(m, b); };
  const l0 = g.learn.bind(g); g.learn = (id) => { if (!g.notes?.has(id)) cnt('notes'); return l0(id); };
  g.onDeath = (cause) => { cnt('death.' + cause); P.dead = false; P.stats.health = 80; P.stats.warmth = Math.max(P.stats.warmth, 60); }; // (it dies as anyone would, is counted, and gets up again)
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  B.sane = (where) => {
    const bad = (k, v) => { if (!fin(v)) B.bad.push(`${where}: ${k} = ${v}`); };
    for (const [k, v] of Object.entries(P.stats)) bad('stats.' + k, v);
    bad('pos.x', P.pos.x); bad('pos.y', P.pos.y); bad('pos.z', P.pos.z); bad('vel', P.vel.x + P.vel.y + P.vel.z);
    bad('valleyTemp', env.valleyTemp); bad('tempHere', env.tempAt(P.pos.y)); bad('year', env.year); bad('time', env.time); bad('day', env.day);
    for (const k of ['rain', 'wind', 'cloud', 'storm', 'fog']) bad('weather.' + k, env.weather[k]);
    bad('snow', env.snowCover); bad('ice', env.ice || 0); bad('dryness', env.dryness); bad('uTime', G.uTime.value); bad('wet', P.wet || 0);
    for (const Gp of g.eco.groups || []) { bad('eco.' + Gp.k + '.n', Gp.n); bad('eco.' + Gp.k + '.x', Gp.x); bad('eco.' + Gp.k + '.z', Gp.z); }
    for (const f of g.fires) bad('fire.burn', f.burn);
    for (const s of g.snares) bad('snare.setAt', s.setAt);
    bad('work.wet', g.work.wet); bad('work.damp', g.work.damp);
  };
  // the frame, by hand: the timers, the clock, the game's own update; kept alive; menus shut
  B.step = (secs, dt, keys = []) => {
    const inp = g.input; inp.down.clear(); keys.forEach((k) => inp.down.add(k));
    for (let t = 0; t < secs && g.state === 'playing'; t += dt) {
      for (const q of g.tasks) q.t -= dt; const due = g.tasks.filter((q) => q.t <= 0); g.tasks = g.tasks.filter((q) => q.t > 0); due.forEach((q) => q.fn());
      G.uTime.value += dt; g.time = G.uTime.value;
      if (g.ui.mode) g.closeMenus();
      g.updatePlaying(dt); inp.endFrame();
      const st = P.stats;
      if (st.health < 25 || st.warmth < 14 || st.hunger < 8 || st.thirst < 8 || st.energy < 8) { B.rescues++; st.health = Math.max(st.health, 80); st.warmth = Math.max(st.warmth, 70); for (const k of ['hunger', 'thirst', 'energy']) if (k in st) st[k] = Math.max(st[k], 70); P.bleeding = 0; P.wet = 0; }
    }
    inp.down.clear(); B.sane('step');
    if (g.state !== 'playing') B.bad.push('state went to ' + g.state);
  };
  B.go = (x, z) => { P.spawn(x, z, 0); P.vel.set(0, 0, 0); g.chunks.update(x, z); };
  const near = (r) => { const out = []; g.interactables.query(P.pos.x, P.pos.z, r, (o) => out.push(o)); return out; };
  B.hands = (r = 9, max = 14) => { // a hand to everything in reach, as E would
    let n = 0;
    for (const o of near(r)) { if (n >= max) break; try { const lab = g.labelFor(o); if (lab === '' || ((o.kind === 'deadwood' || o.kind === 'resin' || o.kind === 'bark') && g.harvested.has(o.id))) continue; g.interact(o); n++; cnt('hands'); cnt('kind.' + o.kind); if (g.ui.mode) g.closeMenus(); } catch (e) { B.bad.push(`interact ${o.kind}: ${e.message} @ ${(e.stack || '').split('\n')[1]?.trim()}`); } }
    return n;
  };
  B.tryIt = (name, fn) => { try { return fn(); } catch (e) { B.bad.push(`${name}: ${e.message} @ ${(e.stack || '').split('\n')[1]?.trim()}`); } };
  B.give = (o) => { for (const [k, n] of Object.entries(o)) if (g.inv.count(k) < n) g.inv.add(k, n - g.inv.count(k)); };
  // places
  const s0 = WG.site('start'); B.home = { x: s0.x, z: s0.z };
  B.water = (still) => { for (let r = 30; r < 1500; r += 25) for (let a = 0; a < 6.28; a += 0.25) { const x = B.home.x + Math.cos(a) * r, z = B.home.z + Math.sin(a) * r, w = WG.waterAt(x, z); if (w && Math.abs(x) < WG.HALF - 98 && Math.abs(z) < WG.HALF - 98 && (still ? (w.speed || 0) < 0.2 : (w.speed || 0) > 0.3)) return { x, z }; } return null; };
  B.maple = () => { let m = null; g.colliders.query(P.pos.x, P.pos.z, 60, (c) => { if (m || c.kind !== 2 || !c.t || !/maple/.test(c.t) || !c.mat) return; if (Math.hypot(c.mat[c.mo], c.mat[c.mo + 2]) >= 0.8) m = c; }); return m; };
  B.snap = () => { let b = 0, gr = 0; for (const v of g.fire.state) { if (v === 2) b++; else if (v === 3) gr++; } return { day: env.day, year: +env.year.toFixed(3), yearN: env.yearN || 0, inv: [...g.inv.m.entries()].sort().join(), notes: g.notes?.size || 0, snares: g.snares.length, fires: g.fires.filter((f) => !f.folk && f !== g.titleFire).length, burnt: b, green: gr, taps: g.work.taps.length, piles: g.work.piles.length, racks: g.forage.racks.length, eco: (g.eco.groups || []).length, folk: JSON.stringify(g.folk.toJSON()).length }; };
  B.size = () => { let io = 0; g.interactables.query(0, 0, WG.HALF + 52, () => io++); let co = 0; g.colliders.query(0, 0, WG.HALF + 52, () => co++); return { scene: g.scene.children.length, io, co, tasks: g.tasks.length, fires: g.fires.length, smokes: g.smokes.length, inv: [...g.inv.m.values()].some((v) => !(v >= 0)) ? 'NEGATIVE' : 'ok' }; };
  B.drain = () => { const o = { toasts: B.toasts, bad: B.bad, n: B.n, rescues: B.rescues }; B.toasts = []; B.bad = []; B.n = {}; B.rescues = 0; return o; };
  return true;
});

// ---- the tallies, kept this side of the reloads
const toasts = new Map(), bad = new Map(), season = () => ({ falls: 0, fires: 0, catches: 0, trades: 0, visitors: 0, notes: 0, hands: 0, rescues: 0, made: 0, eaten: 0 });
const deaths = {};
const tally = [season(), season(), season(), season()], kinds = {};
let cur = 0;
const drain = async () => {
  const d = await page.evaluate(() => B.drain());
  for (const t of d.toasts) toasts.set(t, (toasts.get(t) || 0) + 1);
  for (const b of d.bad) bad.set(b, (bad.get(b) || 0) + 1);
  const T = tally[cur]; T.rescues += d.rescues;
  for (const [k, v] of Object.entries(d.n)) { if (k.startsWith('kind.')) kinds[k.slice(5)] = (kinds[k.slice(5)] || 0) + v; else if (k.startsWith('death.')) deaths[k.slice(6)] = (deaths[k.slice(6)] || 0) + v; else if (k in T) T[k] += v; }
};

await page.goto(`http://localhost:${PORT}/?seed=${SEED}&season=spring`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.chunks.chunks.size > 8, null, { timeout: 180000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await page.waitForTimeout(2500);
await install();
const info = await page.evaluate(() => ({ season: game.season, year: game.env.year, day: game.env.day, hr: game.env.time * 24, camps: game.folk.camps.map((c) => c.kind), sang: game.work.sang.length, trees: game.work.trees.length, patches: game.work.patches.length, stumps: game.work.stumps.length }));
console.log(`seed ${SEED}: starts day ${info.day} at ${info.hr.toFixed(1)} h, ${info.season} (year ${info.year.toFixed(2)}); camps ${info.camps.join(', ')}; ${info.sang} sang, ${info.trees} bee trees, ${info.patches} flower patches, ${info.stumps} pine stumps`);

const PLACES = ['creek', 'field', 'camp', 'pond', 'cove', 'ridge', 'beetree', 'stump', 'maple', 'snares', 'camp2', 'woods'];
const t00 = Date.now(); let burned = false, stopN = 0;
for (let day = 0; day < DAYS; day++) {
  const tDay = Date.now();
  const at = await page.evaluate(() => ({ year: game.env.year, sn: game.season, day: game.env.day }));
  cur = Math.min(3, Math.floor(((at.year % 4) + 4) % 4));
  // morning: the satchel and its almanac, the map, what the kit lets you make, a bite
  await page.evaluate(() => {
    const g = game; B.give({ sticks: 8, tinder: 3, matches: 6, stone: 5, cordage: 3, hatchet: 1, snare: 2, spile: 2, sapbucket: 2, jerky: 2, bandage: 1 });
    B.tryIt('satchel', () => { g.ui.openInventory(); const h = document.getElementById('panelInner').innerHTML; if (/undefined|NaN|\[object/.test(h)) B.bad.push('satchel page has ' + h.match(/.{30}(undefined|NaN|\[object).{30}/)?.[0]); g.closeMenus(); });
    B.tryIt('map', () => { g.ui.openMap(); g.closeMenus(); });
    B.tryIt('sleepAdvice', () => { const s = g.sleepAdvice(); if (/undefined|NaN/.test(s)) B.bad.push('sleepAdvice: ' + s); });
  });
  for (let s = 0; s < STOPS; s++) {
    const place = PLACES[stopN++ % PLACES.length];
    const ok = await page.evaluate(([place, n]) => B.tryIt('go ' + place, () => {
      const g = game, W_ = g.work, pick = (a) => a.length ? a[n % a.length] : null;
      const p = place === 'creek' ? B.water(false) : place === 'pond' ? (WG.site('beaver') || WG.site('quarry') || B.water(true)) : place === 'field' ? pick(W_.patches) : place === 'beetree' ? pick(W_.trees)
        : place === 'cove' ? pick(W_.sang) : place === 'stump' ? pick(W_.stumps) : place === 'camp' ? pick(g.folk.camps.filter((c) => g.folk.up(c))) || pick(g.folk.camps) : place === 'camp2' ? pick(g.folk.camps)
        : place === 'ridge' ? (WG.site('lookout') || WG.site('tower') || { x: B.home.x + 300, z: B.home.z - 200 }) : place === 'snares' ? pick(g.snares) : place === 'maple' ? { x: B.home.x - 120 + (n % 5) * 60, z: B.home.z + 80 } : { x: B.home.x + ((n * 97) % 600) - 300, z: B.home.z + ((n * 61) % 600) - 300 };
      if (!p) return false;
      B.go(Math.max(98 - WG.HALF, Math.min(WG.HALF - 98, p.x + 1.5)), Math.max(98 - WG.HALF, Math.min(WG.HALF - 98, p.z + 1.2))); return true;
    }), [place, stopN]);
    if (!ok) continue;
    await page.waitForTimeout(1300); // (the ground and what stands on it arrive from the workers)
    await page.evaluate(([place, n, day, stops]) => {
      const g = game, P = g.player, env = g.env;
      B.step(3, 0.05); B.hands();
      // on foot: a walk, a run, a crouch, a jump
      P.yaw = n * 1.7; B.step(4, 0.05, ['KeyW']); B.step(3, 0.05, ['KeyW', 'ShiftLeft']); P.yaw += 2; B.step(2, 0.05, ['KeyW', 'KeyC']); B.step(1, 0.05, ['KeyW', 'Space']); B.hands();
      // the things in the hand
      B.tryIt('torch', () => { g.toggleTorch(); });
      B.tryIt('throw', () => { g.hotbar.select('hands', true); P.pitch = 0.1; g.hotbar.use(); B.step(3, 0.05); });
      B.tryIt('hatchet', () => { g.hotbar.select('hatchet', true); P.pitch = -0.1; g.hotbar.use(); B.step(2, 0.05); });
      if (place === 'creek' || place === 'pond') { B.tryIt('line', () => { g.hotbar.select('line', true); P.pitch = -0.3; g.hotbar.use(); B.step(8, 0.25); g.hotbar.use(); }); B.tryIt('drink', () => { g.drinkOrSnow(); }); }
      if (place === 'ridge') B.tryIt('lookOut', () => { g.lookOut(); B.step(2, 0.05); g.hotbar.select('glasses', true); g.hotbar.use(); B.step(2, 0.05); g.hotbar.use(); });
      if (place === 'maple') B.tryIt('tap', () => { const m = B.maple(); if (!m) return; B.go(m.x + 1.3, m.z); P.yaw = Math.atan2(1.3, 0); P.yaw = Math.atan2(P.pos.x - m.x, P.pos.z - m.z); g.hotbar.select('hatchet', true); B.step(0.2, 0.05); const sp = g.work.tapSpot(); if (sp) { g.interact(sp); B.n.taps = (B.n.taps || 0) + 1; } });
      if (place === 'woods' || place === 'field') B.tryIt('snare', () => { if (g.snares.length < 6 && g.inv.has('snare')) g.useItem('snare'); });
      if (place === 'camp' || place === 'camp2') B.tryIt('camp', () => { const inv0 = [...g.inv.m.entries()].join(); for (let i = 0; i < 4; i++) { B.hands(14, 6); B.step(1.5, 0.25); } if ([...g.inv.m.entries()].join() !== inv0) B.n.trades = (B.n.trades || 0) + 1; });
      B.tryIt('torch off', () => { if (P.torchLit) g.toggleTorch(); });
      // make whatever can be made (twice a day, away from home), eat or use something carried
      if (n % 3 === 0) B.tryIt('craft', () => { for (const r of window.__DATA.RECIPES) if (r.id !== 'campfire' && g.canCraft(r)) { g.craft(r.id); B.n.made = (B.n.made || 0) + 1; if (g.ui.mode) g.closeMenus(); } });
      if (n % 2 === 0) B.tryIt('use', () => { const ks = [...g.inv.m.keys()].filter((k) => window.__DATA.ITEMS[k]?.use); const k = ks[n % (ks.length || 1)]; if (k && k !== 'snare') { g.useItem(k); B.n.eaten = (B.n.eaten || 0) + 1; if (g.ui.mode) g.closeMenus(); } });
      B.hands();
      // and the rest of this part of the day goes by
      const until = Math.min(0.86, env.time + 0.62 / Math.max(1, stops)); let guard = 0;
      while (env.time < until && env.time > 0.2 && guard++ < 400 && g.state === 'playing') B.step(4, 0.5);
    }, [place, stopN, day, STOPS]).catch((e) => note('bot: ' + e.message.split('\n')[0]));
    await drain();
  }
  // once, in the first spring: a fire in the woods a little way off, forced; it burns while the days go by
  if (!burned && day === 1) { burned = true; console.log('   fire set: ' + JSON.stringify(await page.evaluate(() => { const g = game, F = g.fire; let lit = 0; for (let a = 0; a < 6.28 && lit < 3; a += 0.5) if (F.ignite(B.home.x + Math.cos(a) * 420, B.home.z + Math.sin(a) * 420, true)) lit++; return { lit }; }))); }
  // the save, once a season, at the day's end: what goes into it must come out of it
  if (day % 6 === 2) {
    const before = await page.evaluate(() => { game.save(true); return B.snap(); });
    await drain();
    await page.evaluate(() => game.loadGame());
    await page.waitForTimeout(2500);
    await page.waitForFunction(() => window.game && game.state === 'playing' && game.chunks.chunks.size > 4, null, { timeout: 240000 });
    await page.waitForTimeout(2500);
    await install();
    const after = await page.evaluate(() => B.snap());
    const diff = Object.keys(before).filter((k) => k === 'year' ? Math.abs(before[k] - after[k]) > 0.01 : String(before[k]) !== String(after[k])); // (the clock has ticked a little since)
    console.log(`   save/load day ${before.day}: ${diff.length ? 'DIFFERS in ' + diff.map((k) => `${k} (${String(before[k]).slice(0, 80)} -> ${String(after[k]).slice(0, 80)})`).join('; ') : 'came back whole'}  [${before.snares} snares, ${before.fires} fires, ${before.burnt} burnt, ${before.green} green, ${before.taps} taps]`);
    for (const k of diff) if (k !== 'folk') note(`save/load lost ${k}: ${String(before[k]).slice(0, 100)} -> ${String(after[k]).slice(0, 100)}`);
  }
  // home, a fire, supper, and the night by the real sleep
  await page.evaluate(() => { B.go(B.home.x + 3, B.home.z + 3); });
  await page.waitForTimeout(1300);
  await page.evaluate(() => {
    const g = game, n0 = g.fires.length;
    B.step(2, 0.05);
    B.tryIt('campfire', () => { g.player.yaw = 0.7; for (let i = 0; i < 6 && g.fires.length === n0; i++) { B.give({ sticks: 8, tinder: 3, matches: 6, stone: 5 }); g.craft('campfire'); } if (g.fires.length > n0) B.n.fires = (B.n.fires || 0) + 1; });
    B.step(2, 0.05); B.hands(5, 4); // (feeds it, cooks at it)
    B.tryIt('supper', () => { for (const r of window.__DATA.RECIPES) if (r.fire && g.canCraft(r)) { g.craft(r.id); B.n.made = (B.n.made || 0) + 1; } });
    let guard = 0; while (g.env.time < 0.86 && g.env.time > 0.2 && guard++ < 300) B.step(4, 0.5);
  }).catch((e) => note('evening: ' + e.message.split('\n')[0]));
  await drain();
  for (let tries = 0; tries < 4; tries++) {
    const night = await page.evaluate(() => { const e = game.env; return e.time > e.sunset - 0.05 || e.time < e.sunrise; });
    if (!night) break;
    await page.evaluate(() => { B.tryIt('sleep', () => game.sleep('dawn')); });
    await page.waitForTimeout(400);
    await page.waitForFunction(() => !game.sleeping && !game.fadeFn, null, { timeout: 120000 }).catch(() => note('sleep never ended'));
    await page.evaluate(() => { B.sane('woke'); B.step(6, 0.5); });
    await drain();
    if (await page.evaluate(() => game.state !== 'playing')) break;
  }
  const st = await page.evaluate(() => { const g = game, e = g.env; let b = 0, gr = 0, al = 0; for (const v of g.fire.state) { if (v === 1) al++; else if (v === 2) b++; else if (v === 3) gr++; }
    return { state: g.state, sn: g.season, day: e.day, hr: (e.time * 24).toFixed(1), T: e.valleyTemp.toFixed(0), rain: e.weather.rain.toFixed(2), snow: e.snowCover.toFixed(2), al, b, gr, snares: g.snares.length, caught: g.snares.filter((s) => s.caught).length, notes: g.notes?.size || 0, eco: (g.eco.groups || []).reduce((a, G) => a + (G.n || 0), 0), health: g.player.stats.health | 0 }; });
  if (day % 6 === 5 || day === 0) { const z = await page.evaluate(() => B.size()); console.log(`   in the world: ${z.scene} scene objects, ${z.io} things to put a hand to, ${z.co} colliders, ${z.tasks} timers, ${z.fires} fires, ${z.smokes} smokes; satchel ${z.inv}`); if (z.inv !== 'ok') note('a count in the satchel went below nothing'); }
  tally[cur].catches += st.caught;
  console.log(`day ${String(day + 1).padStart(2)} ${st.sn.padEnd(6)} woke ${st.hr} h  ${st.T}°C rain ${st.rain} snow ${st.snow}  fire ${st.al}/${st.b}/${st.gr} (alight/black/green)  snares ${st.caught}/${st.snares}  notes ${st.notes}  animals ${st.eco}  health ${st.health}  [${((Date.now() - tDay) / 1000).toFixed(0)} s]`);
  if (st.state !== 'playing') { note('the game left play: state ' + st.state); break; }
}

// ---- what the year came to
console.log('\nseason   falls fires catches trades visitors notes hands made eaten rescues');
['spring', 'summer', 'autumn', 'winter'].forEach((n, i) => { const T = tally[i]; console.log(`${n.padEnd(8)} ${[T.falls, T.fires, T.catches, T.trades, T.visitors, T.notes, T.hands, T.made, T.eaten, T.rescues].map((v) => String(v).padStart(5)).join(' ')}`); });
console.log('hands put to: ' + Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
console.log('died of: ' + (Object.entries(deaths).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing'));
console.log(`${toasts.size} different toasts; ${((Date.now() - t00) / 1000 / DAYS).toFixed(0)} s a simulated day`);
if (E.TOASTS) for (const [t, n] of [...toasts].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${t}`);
const odd = [...toasts.keys()].filter((t) => /undefined|NaN|\[object|null\b/.test(t));
let fails = 0;
if (odd.length) { fails += odd.length; console.log('\ntoasts that read wrong:\n' + odd.map((t) => '  ' + t).join('\n')); }
if (bad.size) { fails += bad.size; console.log('\nwrong in the game\'s state, or thrown at the bot\'s hand:\n' + [...bad].map(([b, n]) => `  ${n}×  ${b}`).join('\n')); }
if (errs.size) { fails += errs.size; console.log('\nerrors:\n' + [...errs].map(([b, n]) => `  ${n}×  ${b}`).join('\n')); }
console.log(fails ? `\n${fails} FAILED` : '\nthe year went round');
await browser.close(); process.exit(fails ? 1 : 0);
