// The year's work (game/work.js), run to its ends without waiting for it: a bee let go and its line, two
// lines crossed on the tree, honey with and without smoke, a bear at the tree; a maple tapped and what a
// freeze, a thaw and a warm spell each do to the bucket; snares on good and poor sign, baited, robbed;
// wood rained on, dried, stacked under cover and in the open, fatwood; and all of it through a save.
//   PORT=5199 SEED=4242 node tools/worktest.mjs        (SHOTS=dir also photographs each new thing)
// The weather is put in by hand (the thermometer is stubbed), and time is stepped with big dt.
import { launch } from './_launch.mjs';
const E = process.env, URL = `http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 200)); });
let fails = 0;
const ok = (name, cond, note = '') => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? '   [' + note + ']' : ''}`); };
const report = (R) => { for (const [n, c, note] of R) ok(n, c, note ?? ''); };
const boot = async () => {
  await page.goto(URL);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
};
const setup = () => page.evaluate(() => {
  const g = game, env = g.env, w = g.work;
  g.godMode = true; env.nextWeather = 1e9; g.eventT = 1e9; env.holdYear = true;
  window.T = 20; env.tempAt = () => window.T;
  window.wx = (rain, wind = 0.1, cloud = rain > 0 ? 1 : 0) => { for (const o of [env.weather, env.target]) if (o) Object.assign(o, { rain, wind, cloud, storm: 0, fog: 0 }); env.precipSnow = false; };
  window.when = (season, frac, time, temp) => { g.season = season; env.setSeason(season, frac); env.time = time; window.T = temp; };
  window.run = (secs, dt = 30) => { for (let t = 0; t < secs; t += dt) w.update(dt); };
  window.toasts = []; const t0 = g.toast.bind(g); g.toast = (m, b) => { window.toasts.push(m); t0(m, b); };
  window.fake = () => ({ material: { color: { setHex() {} } } });
});

await boot();
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await setup();

// ---- what the world was given
report(await page.evaluate(() => { const w = game.work; return [
  ['bee trees stand in the woods', w.trees.length >= 3, w.trees.length],
  ['flowering ground within their range', w.patches.length >= 10, w.patches.length],
  ['pine stumps on the dry ridges', w.stumps.length >= 20, w.stumps.length],
  ['every bee tree is in grown woods', w.trees.every((t) => WG.forestDensity(t.x, t.z) >= 0.6)],
  ['every patch is in the open', w.patches.every((p) => WG.forestDensity(p.x, p.z) <= 0.28)],
]; }));

// ---- bees
report(await page.evaluate(() => {
  const g = game, w = g.work, R = [], P = g.player;
  const byTree = {}; for (const p of w.patches) (byTree[p.tree] ||= []).push(p);
  const tid = Object.keys(byTree).sort((a, b) => byTree[b].length - byTree[a].length)[0], t = w.trees[tid];
  // two patches whose lines cross at a fair angle
  let A = byTree[tid][0], B = A, best = 0;
  for (const p of byTree[tid]) for (const q of byTree[tid]) { const a = Math.atan2(t.x - p.x, t.z - p.z), b = Math.atan2(t.x - q.x, t.z - q.z), s = Math.abs(Math.sin(a - b)); if (s > best) { best = s; A = p; B = q; } }
  when('summer', 0.5, 0.5, 22); wx(0);
  R.push(['summer noon, warm and dry: the bees are flying', w.flying() > 0.25, w.flying().toFixed(2)]);
  P.spawn(A.x, A.z, 0); w.lines = []; toasts.length = 0;
  w.interact(A.io);
  R.push(['a bee let go gives a line', w.lines.length === 1 && !!w.fly, toasts[0]]);
  if (byTree[tid].length > 1 && best > 0.2) {
    P.spawn(B.x, B.z, 0); w.interact(B.io);
    const [x1, z1, a1, b1] = w.lines[0], [x2, z2, a2, b2] = w.lines[1], den = a1 * b2 - b1 * a2, k = ((x2 - x1) * b2 - (z2 - z1) * a2) / den;
    const ix = x1 + a1 * k, iz = z1 + b1 * k, err = Math.hypot(ix - t.x, iz - t.z);
    R.push(['two lines from two places cross at the tree', err < 25, `${err.toFixed(1)} m off, lines ${(Math.asin(best) * 57.3).toFixed(0)} deg apart, tree ${A.dist.toFixed(0)} m and ${B.dist.toFixed(0)} m away`]);
  } else R.push(['two lines from two places cross at the tree (no second patch for this tree: skipped)', true]);
  const n0 = w.lines.length;
  wx(0.5); w.interact(A.io); R.push(['no bee flies in the rain', w.lines.length === n0 && w.flying() < 0.25, toasts.at(-1)]);
  wx(0); T = 6; w.interact(A.io); R.push(['nor in the cold', w.lines.length === n0, toasts.at(-1)]);
  T = 22; g.env.time = 0.02; w.interact(A.io); R.push(['nor at night', w.lines.length === n0, toasts.at(-1)]);
  when('winter', 0.5, 0.5, 14); w.interact(A.io); R.push(['nor in winter, with nothing in flower', w.lines.length === n0 && w.bloom() < 0.2, toasts.at(-1)]);
  R.push(['the flowers are put away out of bloom', (w.update(1.1), w.flowers.visible === false)]);
  when('summer', 0.5, 0.5, 22); w.update(1.1); R.push(['and there in bloom', w.flowers.visible === true]);
  // honey
  const st = P.stats; P.spawn(t.x + 1.2, t.z, 0); g.fires.forEach((f) => (f.burn = 0)); P.torchLit = false;
  g.inv.remove('hatchet', 9); t.honey = 5; t.robbed = null; w.interact(t.io);
  R.push(['no hatchet, no honey', g.inv.count('honey') === 0 && t.honey === 5, toasts.at(-1)]);
  g.inv.add('hatchet'); st.health = 100; w.interact(t.io); const bare = g.inv.count('honey'), hurt = 100 - st.health;
  R.push(['without smoke: stung, and a poor take', hurt >= 8 && bare >= 1, `${bare} honey, ${hurt.toFixed(0)} health`]);
  t.honey = 5; st.health = 100; P.torchLit = true; w.interact(t.io); const calm = g.inv.count('honey') - bare;
  R.push(['with a lit torch: no stings, and more of it', st.health === 100 && calm > bare, `${calm} honey`]);
  R.push(['a robbed tree is left what it needs', (t.honey = 0.6, w.interact(t.io), g.inv.count('honey') === bare + calm), toasts.at(-1)]);
  P.torchLit = false;
  // the store through the year, and the bears
  const o = w.trees.find((q) => q !== t); o.honey = 2; o.robbed = null; const near0 = g.eco.nearest; g.eco.nearest = () => null;
  w.bees(3); const grown = o.honey; R.push(['the store builds in bloom', grown > 2, grown.toFixed(2)]);
  when('winter', 0.5, 0.5, -3); w.bees(6); R.push(['and is eaten down in winter', o.honey < grown, o.honey.toFixed(2)]);
  when('autumn', 0.2, 0.5, 15); o.honey = 6; const bear = { fed: 0 }; g.eco.nearest = (k) => (k === 'bear' ? bear : null);
  for (let i = 0; i < 40 && o.robbed !== 'bear'; i++) w.bees(0.5);
  R.push(['a bear in the country finds the tree', o.robbed === 'bear' && o.honey < 1.5 && bear.fed > 0, `honey left ${o.honey.toFixed(2)}`]);
  g.eco.nearest = () => null; o.honey = 6; o.robbed = null; for (let i = 0; i < 40; i++) w.bees(0.5);
  R.push(['no bear, no robbery', o.robbed === null]);
  g.eco.nearest = near0;
  when('winter', 0.5, 0.5, -3); o.honey = 4; o.robbed = null; P.spawn(o.x + 1.2, o.z, 0); P.torchLit = true; w.interact(o.io); P.torchLit = false;
  R.push(['a tree opened in winter dies of it', o.dead === true, toasts.at(-1)]);
  o.dead = false; o.honey = 4; o.robbed = null;
  const h0 = st.hunger = 40; g.useItem('honey'); R.push(['honey is food', st.hunger > h0, `+${st.hunger - h0}`]);
  window.beeT = t.id; window.beeP = A.id;
  return R;
}));

// ---- sugaring: find a maple first (the woods are only there round the player)
const maple = await (async () => {
  for (let i = 0; i < 14; i++) {
    const went = await page.evaluate((i) => {
      const g = game, a = i * 2.4, r = 150 + i * 110, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (i > 0 && (WG.forestDensity(x, z) < 0.5 || g.waterAt(x, z))) return false;
      if (i > 0) g.player.spawn(x, z, 0);
      g.chunks.update(g.player.pos.x, g.player.pos.z); return true;
    }, i);
    if (!went) continue;
    await page.waitForTimeout(i ? 5000 : 500);
    const m = await page.evaluate(() => {
      const g = game, seen = {}; let best = null;
      g.colliders.query(g.player.pos.x, g.player.pos.z, 120, (c) => { if (c.kind !== 2) return; seen[c.t] = (seen[c.t] || 0) + 1; if (c.t && c.t.replace('_o', '') === 'maple' && c.mat && Math.hypot(c.mat[c.mo], c.mat[c.mo + 2]) >= 0.8 && !best) best = { x: c.x, z: c.z, h: c.h }; });
      return best || { none: JSON.stringify(seen) };
    });
    if (!m.none) return m;
    console.log('     (no maple here: ' + m.none + ')');
  }
  return null;
})();
ok('a sugar maple found to tap', !!maple, maple ? `${maple.x.toFixed(0)}, ${maple.z.toFixed(0)}, ${maple.h?.toFixed(0)} m tall` : '');
if (maple) report(await page.evaluate((m) => {
  const g = game, w = g.work, R = [], P = g.player, inv = g.inv;
  when('winter', 0.8, 0.5, -6); wx(0);
  P.spawn(m.x, m.z + 1.3, 0); P.yaw = 0; P.pos.x = m.x; P.pos.z = m.z + 1.3; // (facing -z: at the trunk)
  g.hotbar.held = 'hatchet';
  R.push(['bare hands: no tap', w.tapSpot() === null]);
  w.crafted('spile'); w.crafted('sapbucket');
  const s = w.tapSpot(); R.push(['hatchet, spile and bucket at a maple: it can be tapped', !!s, s?.label]);
  g.hotbar.held = 'hands'; R.push(['not without the hatchet in hand', w.tapSpot() === null]); g.hotbar.held = 'hatchet';
  if (!s) return R;
  w.interact(s);
  R.push(['tapped: the spile and bucket are on the tree', w.taps.length === 1 && !inv.has('spile') && !inv.has('sapbucket') && w.taps[0].mesh.visible]);
  R.push(['the same tree is not tapped twice', (w.crafted('spile'), w.crafted('sapbucket'), w.tapSpot() === null)]); inv.remove('spile'); inv.remove('sapbucket');
  const tp = w.taps[0]; w.charge = 0;
  T = 5; w.sap(600); R.push(['a thaw with no freeze behind it: nothing', tp.sap === 0 && w.running(tp.y) === 0]);
  T = -6; w.sap(360); R.push(['a freezing night loads the tree, and nothing runs', w.charge > 0.9 && tp.sap === 0, `charge ${w.charge.toFixed(2)}`]);
  toasts.length = 0; w.interact(tp.io); R.push(['(frozen: the bucket says so)', /icicle/.test(toasts[0] || ''), toasts[0]]);
  T = 5; w.sap(300); const run1 = tp.sap; R.push(['the thaw after it: the sap runs', run1 > 1, `${run1.toFixed(2)} in a quarter day`]);
  w.sap(3000); R.push(['the run ends when the freeze is spent, or the bucket brims', tp.sap <= 4 && (tp.sap === 4 || w.charge === 0), `${tp.sap.toFixed(2)}, charge ${w.charge.toFixed(2)}`]);
  tp.sap = 0; w.charge = 1; T = 17; w.sap(300); R.push(['a warm spell stops it', tp.sap === 0]);
  when('summer', 0.5, 0.5, 5); w.charge = 1; w.sap(300); R.push(['a maple in leaf gives nothing', tp.sap === 0 && w.bare < 0.6, `bare ${w.bare.toFixed(2)}`]);
  when('autumn', 0.95, 0.5, 5); w.charge = 1; w.sap(300); const fall = tp.sap; when('winter', 0.8, 0.5, 5); tp.sap = 0; w.charge = 1; w.sap(300);
  R.push(['a fall run is a thin one beside late winter', fall < tp.sap * 0.6, `${fall.toFixed(2)} against ${tp.sap.toFixed(2)}`]);
  tp.sap = 4; w.interact(tp.io); R.push(['the bucket empties into the satchel', inv.count('sap') === 4 && tp.sap === 0]);
  const th = P.stats.thirst = 40; g.useItem('sap'); R.push(['sap is drink', P.stats.thirst > th && inv.count('sap') === 3]); inv.add('sap');
  g.fires.forEach((f) => (f.burn = 0)); inv.remove('sticks', 99); inv.add('sticks', 4);
  g.craft('syrup'); R.push(['no fire, no syrup', inv.count('syrup') === 0 && inv.count('sap') === 4]);
  const tf = g.titleFire, ox = tf.x, oy = tf.y, oz = tf.z; tf.burn = 500; tf.x = P.pos.x + 1; tf.y = P.pos.y; tf.z = P.pos.z;
  g.craft('syrup'); R.push(['four of sap and four of wood at a fire: one of syrup', inv.count('syrup') === 1 && inv.count('sap') === 0, `nearFire ${!!g.nearFire(4)}`]);
  tf.x = ox; tf.y = oy; tf.z = oz; tf.burn = 0;
  const h0 = P.stats.hunger = 40; g.useItem('syrup'); R.push(['syrup is food', P.stats.hunger > h0]);
  tp.sap = 2.5; w.charge = 0.4;
  return R;
}, maple));

// ---- snares
report(await page.evaluate(() => {
  const g = game, w = g.work, R = [], P = g.player, real = g.snares;
  when('autumn', 0.5, 0.5, 12); wx(0);
  let hi = null, lo = null; for (let i = 0; i < 4000; i++) { const x = (Math.random() - 0.5) * 3600, z = (Math.random() - 0.5) * 3600; if (g.waterAt(x, z)) continue; const s = w.sign(x, z); if (!hi || s > hi.s) hi = { x, z, s }; if (!lo || s < lo.s) lo = { x, z, s }; }
  R.push(['sign differs across the country', hi.s > lo.s * 2, `best ${hi.s.toFixed(2)} (forest ${WG.forestDensity(hi.x, hi.z).toFixed(2)}), worst ${lo.s.toFixed(2)} (forest ${WG.forestDensity(lo.x, lo.z).toFixed(2)})`]);
  const pk = g.eco.pack; g.eco.pack = null; P.spawn(0, 0, 0);
  // (the rabbits held at an ordinary number while the trials run: three hundred snares on one spot would empty it)
  const small0 = g.eco.small, took0 = g.eco.took; let thick = 0.8; g.eco.small = () => thick; g.eco.took = () => {};
  const mk = (o, extra) => ({ x: o.x, z: o.z, setAt: -9, caught: false, sign: o.s, mesh: fake(), ...extra });
  const trial = (o, extra, secs = 240) => { g.snares = []; for (let i = 0; i < 300; i++) g.snares.push(mk(o, extra)); for (let t = 0; t < secs; t += 30) w.snares(30); return g.snares.filter((s) => s.caught).length; };
  const good = trial(hi), poor = trial(lo), plain = trial(hi, null, 60), bait = trial(hi, { bait: 1 }, 60);
  R.push(['good sign catches more than poor', good > poor * 2, `${good} against ${poor} of 300 in a fifth of a day`]);
  R.push(['bait helps', bait > plain * 1.2, `${bait} against ${plain} in a twentieth of a day`]);
  const free = trial(hi, null, 60); thick = 0.15; const thin = trial(hi, null, 60); thick = 0.8;
  R.push(['ground the rabbits have gone from is thin ground', thin < free * 0.5, `${thin} against ${free} in the same while`]);
  g.eco.small = small0; g.eco.took = took0;
  { const e = g.eco, c0 = e.ci(hi.x, hi.z), n = e.block(c0, 10), B = [...e._blk.slice(0, n)]; for (const c of B) e.rab[c] = Math.max(e.rab[c], 1.2);
    const before = e.small('rabbit', hi.x, hi.z, 10), K = e.group('coyote', hi.x, hi.z, 4, 0.4); for (let i = 0; i < 60; i++) e.lifeCoyote(K, 0.1);
    const after = e.small('rabbit', hi.x, hi.z, 10);
    R.push(['a pack holds its country\'s rabbits down', after < before * 0.8, `${before.toFixed(2)} a cell, six days of four coyotes later ${after.toFixed(2)}`]); }
  g.eco.small = () => thick; g.eco.took = () => {};
  g.snares = []; for (let i = 0; i < 300; i++) g.snares.push(mk(hi, { setAt: g.absTime() })); w.snares(30);
  R.push(['a snare just set has caught nothing', g.snares.every((s) => !s.caught)]);
  // a catch left hanging
  const hang = (time, px, pz) => { g.env.time = time; P.pos.x = px; P.pos.z = pz; g.snares = []; for (let i = 0; i < 300; i++) g.snares.push(mk(hi, { caught: true, at: g.absTime() - 1 })); for (let t = 0; t < 400; t += 30) w.snares(30); return g.snares.filter((s) => s.robbed).length; };
  const night = hang(0.02, hi.x + 500, hi.z), day = hang(0.5, hi.x + 500, hi.z), by = hang(0.02, hi.x + 5, hi.z);
  R.push(['a catch left out at night is somebody else\'s', night > 100, `${night} of 300 robbed in a third of a night`]);
  R.push(['by day it mostly keeps', day < night * 0.5, `${day}`]);
  R.push(['under your eye it is not touched', by === 0]);
  // the real thing: set one with an apple in the satchel
  g.snares = real; g.env.time = 0.5; P.spawn(hi.x, hi.z, 0); P.pos.x = hi.x; P.pos.z = hi.z; g.inv.add('snare'); g.inv.remove('apple', 99); for (const k of ['persimmon', 'pawpaw', 'blackberries', 'berries', 'honey', 'nuts', 'acorns']) g.inv.remove(k, 99); g.inv.add('apple', 2); const n0 = real.length;
  g.useItem('snare'); w.snares(1);
  const s = real[real.length - 1];
  R.push(['a snare set with an apple in the satchel is baited with it', real.length === n0 + 1 && s.bait === 1 && g.inv.count('apple') === 1 && Math.abs(s.sign - hi.s) < 0.01, `sign ${s?.sign?.toFixed(2)}`]);
  s.caught = false; s.robbed = true; const io = { kind: 'snare', snare: s };
  R.push(['a robbed snare says so', /sprung/.test(g.labelFor(io)), g.labelFor(io)]);
  const m0 = g.inv.count('meat'); g.interact(io); R.push(['and gives nothing but is reset', g.inv.count('meat') === m0 && !s.robbed && !s.caught]);
  s.caught = true; g.interact(io); R.push(['a catch still in it is a rabbit', g.inv.count('meat') === m0 + 1]);
  g.eco.pack = pk; g.eco.small = small0; g.eco.took = took0;
  return R;
}));

// ---- sang
report(await page.evaluate(() => {
  const g = game, w = g.work, R = [], inv = g.inv, W = WG.W(), env = g.env;
  const real = w.sang.filter((S) => !S.fake), fake = w.sang.filter((S) => S.fake);
  const north = (S) => (WG.height(S.x, S.z + 8) - WG.height(S.x, S.z - 8)) / 16;
  R.push(['sang in the country, and sarsaparilla to be fooled by', real.length >= 6 && fake.length >= 3, `${real.length} patches of ${real.reduce((a, S) => a + S.n, 0)} plants, ${fake.length} of sarsaparilla`]);
  R.push(['every patch on damp north ground under grown woods, low on the slope', real.every((S) => north(S) >= 0.1 && W.moist[WG.cellIndex(S.x, S.z)] >= 0.56 && WG.forestDensity(S.x, S.z) >= 0.62 && W.tpi[WG.cellIndex(S.x, S.z)] <= 1.5),
    `north ${Math.min(...real.map(north)).toFixed(2)}..${Math.max(...real.map(north)).toFixed(2)}, daily sun ${(real.reduce((a, S) => a + env.sunDaily(S.x, S.z), 0) / real.length).toFixed(2)}`]);
  const cal = [0.3, 0.8, 1.2, 1.7, 2.3, 2.8, 3.2, 3.7].map((y) => (w.sangRed(y) ? 'R' : w.sangUp(y) ? 'x' : '.')).join('');
  R.push(['its year: up in late spring, berries from late summer, gone by winter', cal === '.xxRRx..', cal]);
  const [A, B, C] = real, F = fake[0];
  when('summer', 0.2, 0.5, 20); w.sangTick(); inv.remove('sticks', 99); inv.remove('hatchet', 9); inv.remove('ginseng', 99);
  R.push(['summer: the plants are up, no berries, and you cannot tell it by looking', w.sangMesh.visible && !w.sangBerry.visible && A.ioOn && F.ioOn && w.label(A.io) === w.label(F.io), w.label(A.io)]);
  w.interact(A.io); R.push(['it wants a stick to dig with', inv.count('ginseng') === 0 && !A.dead]);
  inv.add('sticks', 2); w.interact(F.io); R.push(['sarsaparilla: nothing for the digging, and the note', inv.count('ginseng') === 0 && F.dead && g.notes.has('sang') && !F.ioOn]);
  w.interact(A.io); R.push(['sang dug green: the roots, and the patch is done for good', inv.count('ginseng') === A.n && A.dead && !A.ioOn, `+${A.n}`]);
  when('autumn', 0.2, 0.5, 14); w.sangTick();
  R.push(['autumn: berries red, and the prompt knows it', w.sangBerry.visible && /berries are red/.test(w.label(B.io)) && !/red/.test(w.label(fake[1].io))]);
  const n0 = inv.count('ginseng'); w.interact(B.io);
  R.push(['dug with the berries red: the roots, and gone for this year', inv.count('ginseng') === n0 + B.n && B.dug === (env.yearN || 0) && !B.dead && !B.ioOn]);
  const P = g.player; P.spawn(C.x + 300, C.z, 0);
  const T = w.diggerTakes(C.x + 50, C.z); R.push(['the digger takes the patch nearest his camp, in season', T === C && !w.sangThere(C) && !C.dead]);
  when('winter', 0.5, 0.5, -2); w.sangTick(); R.push(['winter: nothing shows', !w.sangMesh.visible && !real.some((S) => S.ioOn)]);
  R.push(['(and he does not dig out of season)', w.diggerTakes(real[3].x, real[3].z) === null]);
  env.yearN = (env.yearN || 0) + 1; when('summer', 0.5, 0.5, 20); w.sangTick();
  R.push(['next year: what was dug red is back, what was dug green is not', B.ioOn && C.ioOn && !A.ioOn && !F.ioOn]);
  env.yearN -= 1; when('summer', 0.5, 0.5, 20); w.sangTick();
  const e0 = (P.stats.energy = 40); g.useItem('ginseng'); R.push(['a root chewed puts something back', P.stats.energy > e0 && inv.count('ginseng') === n0 + B.n - 1]);
  return R;
}));

// ---- wood
report(await page.evaluate(() => {
  const g = game, w = g.work, R = [], P = g.player, inv = g.inv;
  when('autumn', 0.3, 0.5, 12); g.fires.forEach((f) => (f.burn = 0)); g.hotbar.held = 'hands';
  const open = (() => { for (let i = 0; i < 3000; i++) { const x = (Math.random() - 0.5) * 3000, z = (Math.random() - 0.5) * 3000; if (!g.waterAt(x, z) && !g.shelterAt(x, z) && WG.forestDensity(x, z) > 0.3) return [x, z]; } })();
  P.spawn(open[0], open[1], 0); g.env.indoor = false;
  inv.remove('sticks', 99); w.wet = 0; w.damp = 0; w.sticks = 0; wx(0); run(60, 1.1);
  inv.add('sticks', 4); run(3, 1.1); R.push(['dry weather: sticks off the ground are dry', w.wet === 0, `damp ${w.damp.toFixed(2)}`]);
  wx(0.8); run(120, 1.1); R.push(['two hours of rain soak the ground wood', w.damp > 0.9, w.damp.toFixed(2)]);
  R.push(['what is already in the satchel stays dry', w.wet === 0]);
  inv.remove('sticks', 99); run(2, 1.1); toasts.length = 0; inv.add('sticks', 4); run(2, 1.1);
  R.push(['sticks picked up now are wet', w.wet > 0.85, `${w.wet.toFixed(2)}; "${toasts[0]}"`]);
  R.push(['wet wood wastes matches', w.wetLight(0) > 0.6, `+${(w.wetLight(0) * 60).toFixed(0)}% to lose the match`]);
  const f = { burn: 300 }; f.burn += 160; w.fed(f); R.push(['burns short and smokes', f.burn < 420 && f.smoky > 0.4, `+${(f.burn - 300).toFixed(0)} s for 160, smoky ${f.smoky?.toFixed(2)}, wet ${w.wet.toFixed(2)}`]);
  const tf = g.titleFire, rate = () => tf.smoke.u.uRate.value; tf.burn = 400; tf.smoky = 1; w.update(0.1); const r1 = rate(); tf.smoky = 0.0001; w.update(0.1); const r0 = rate(); tf.burn = 0; tf.smoky = 0;
  R.push(['a smoky fire throws more smoke', r1 > r0 * 2, `${r1.toFixed(2)} against ${r0.toFixed(2)}`]);
  inv.add('fatwood'); R.push(['fatwood answers it', w.wetLight(0.8) < 0 && w.fat === true, w.wetLight(0.8).toFixed(2)]);
  w.lit({ burn: 300 }); R.push(['and is burnt doing it', inv.count('fatwood') === 0]);
  // dry sources
  inv.remove('sticks', 99); run(2, 1.1); w.interact({ kind: 'deadwood' }); inv.add('sticks', 3); run(2, 1.1);
  R.push(['dead limbs off a standing tree are dry in the rain', w.wet === 0]);
  inv.remove('sticks', 99); run(2, 1.1); g.hotbar.held = 'hatchet'; inv.add('sticks', 3); run(2, 1.1); g.hotbar.held = 'hands';
  R.push(['and so is wood you cut', w.wet === 0]);
  // piles: one in the open, one under cover (the test says which is which)
  const cov0 = w.covered; w.covered = (x) => Math.abs(x - (open[0] + 40)) < 1;
  w.placePile(open[0] + 20, open[1], 6, 0.2); w.placePile(open[0] + 40, open[1], 6, 0.9);
  run(1200, 30); const [po, pc] = w.piles.slice(-2);
  R.push(['a day of rain: the pile in the open is soaked', po.wet > 0.85, po.wet.toFixed(2)]);
  R.push(['the wet pile under cover has dried', pc.wet < 0.15, pc.wet.toFixed(2)]);
  inv.remove('sticks', 99); run(2, 1.1); w.interact(pc.io); run(2, 1.1);
  R.push(['wood taken from it is dry', inv.count('sticks') === 3 && w.wet < 0.15 && pc.n === 3]);
  w.interact(po.io); run(2, 1.1); R.push(['wood from the other wets the armful', w.wet > 0.35, w.wet.toFixed(2)]);
  w.interact(po.io); R.push(['a pile taken down to nothing is gone', !w.piles.includes(po)]);
  wx(0, 0.3, 0); run(2400, 30); R.push(['two fair days dry the ground', w.damp < 0.1, w.damp.toFixed(2)]);
  tf.burn = 400; const ox = tf.x, oy = tf.y, oz = tf.z; tf.x = P.pos.x + 1; tf.y = P.pos.y; tf.z = P.pos.z; w.wet = 0.9; run(300, 1.1); tf.x = ox; tf.y = oy; tf.z = oz; tf.burn = 0;
  R.push(['wet sticks dry by a fire', w.wet < 0.1, w.wet.toFixed(2)]);
  w.covered = cov0;
  inv.add('sticks', 6); P.yaw = 0; g.craft('woodpile'); R.push(['stacking a pile takes six sticks and stands one up', w.piles.length === 2 && w.piles[1].n === 6, `${w.piles.length} piles`]);
  // stumps
  const S = w.stumps[0]; inv.remove('hatchet', 9); inv.remove('fatwood', 9); w.interact(S.io); R.push(['a stump needs a hatchet', !S.cut && inv.count('fatwood') === 0]);
  inv.add('hatchet'); w.interact(S.io); R.push(['split: two of fatwood', S.cut && inv.count('fatwood') === 2]);
  w.interact(S.io); R.push(['once', inv.count('fatwood') === 2 && w.label(S.io) === '']);
  const fu = P.stats.fuel = 10; g.craft('fattorch'); R.push(['fatwood feeds the torch', P.stats.fuel > fu && inv.count('fatwood') === 1]);
  // what has nothing to offer has no prompt
  const at = (o) => { let n = 0; g.interactables.query(o.x, o.z, 1, (q) => { if (q === o) n++; }); return n; };
  R.push(['a cut stump is no longer something to stop at', at(S.io) === 0 && at(w.stumps[1].io) === 1]);
  when('winter', 0.5, 0.5, -2); run(2, 1.1); const off = at(w.patches[0].io); when('summer', 0.3, 0.5, 20); run(2, 1.1);
  R.push(['nor a flower patch out of bloom', off === 0 && at(w.patches[0].io) === 1]);
  // a rack taken down is dry wood, whatever the ground is
  inv.remove('sticks', 99); run(2, 1.1); w.damp = 1; w.wet = 0; w.interact({ kind: 'rack' }); inv.add('sticks', 4); run(2, 1.1);
  R.push(['sticks off a rack taken down are dry', w.wet === 0]); w.damp = 0;
  // bait: the least that will do, and again at every reset
  const sn = { x: P.pos.x + 1, z: P.pos.z, setAt: g.absTime(), caught: false, mesh: fake(), sign: 1 }; g.snares.push(sn);
  for (const k of ['acorns', 'nuts', 'berries', 'blackberries', 'persimmon', 'pawpaw', 'apple', 'honey']) inv.remove(k, 99);
  inv.add('honey', 1); inv.add('acorns', 1); toasts.length = 0; w.snares(0.001);
  R.push(['a set is baited with the cheapest thing that will do, and says so', sn.bait === 1 && inv.count('honey') === 1 && inv.count('acorns') === 0 && /Baited with/.test(toasts.join('|')), toasts.find((t) => /Baited/.test(t))]);
  w.snares(0.001); R.push(['once a set', inv.count('honey') === 1]);
  sn.bait = 0; sn.setAt += 0.01; w.snares(0.001); R.push(['and again when it is reset', sn.bait === 1 && inv.count('honey') === 0]);
  g.snares.splice(g.snares.indexOf(sn), 1); inv.remove('honey', 9);
  w.wet = 0.5; w.damp = 0.3;
  g.save(true);
  return R;
}));

// ---- through a save
const before = await page.evaluate(() => JSON.stringify(game.work.toJSON()));
await boot();
await page.evaluate(() => game.loadGame());
await page.waitForFunction(() => game.state === 'playing', null, { timeout: 120000 });
const after = await page.evaluate(() => JSON.stringify(game.work.toJSON()));
const a = JSON.parse(after);
ok('save and load: taps, piles, stores, lines, the cut stump, the wet in the wood', before === after, before === after ? `${a.taps.length} tap with ${a.taps[0]?.[4]} sap, ${a.piles.length} piles, ${a.lines.length} lines, stumps cut ${a.stumps}, wet ${a.wet}, damp ${a.damp}, charge ${a.charge}` : `\n  ${before}\n  ${after}`);
ok('the tap and the piles are standing again', await page.evaluate(() => game.work.taps.every((t) => t.mesh.visible) && game.work.piles.every((p) => p.mesh.visible) && game.work.stumps[0].cut));

// ---- photographs
if (E.SHOTS) {
  await setup();
  const shot = async (name, x, z, back, up = 1.2, at = 0.4, wait = 9000) => {
    await page.evaluate(([x, z, back, up, at]) => {
      const g = game; g.ui.hide(); when('summer', 0.5, 0.45, 22); wx(0); g.work.update(1.1);
      g.player.spawn(x, z + back, 0); g.chunks.update(x, z);
      const y = Math.max(WG.height(x, z + back), WG.height(x, z)) + up;
      g.debugCam = { x, y, z: z + back, pitch: -Math.atan2(y - (WG.height(x, z) + at), back), yaw: 0 };
    }, [x, z, back, up, at]);
    await page.waitForTimeout(wait);
    await page.screenshot({ path: `${E.SHOTS}/work_${name}.png` });
  };
  const S = await page.evaluate(() => {
    const w = game.work, t = w.trees[0], p = w.patches[0], tp = w.taps[0], st = w.stumps[1];
    for (const q of [...w.piles]) { q.n = 0; w.takePile(q); } w.placePile(st.x + 3, st.z, 6, 0); // (a pile where there is room to see it)
    return { t: [t.x, t.z], p: [p.x, p.z], tp: tp && [tp.x, tp.z], st: [st.x, st.z] };
  });
  await shot('beetree', S.t[0], S.t[1], 6, 2.6, 3);
  await shot('flowers', S.p[0], S.p[1], 5, 1.7, 0.2);
  if (S.tp) await shot('tap', S.tp[0], S.tp[1], 3, 1.5, 0.9, 25000);
  await shot('woodpile', S.st[0] + 3, S.st[1], 2.4, 1.5, 0.2);
  await shot('stump', S.st[0], S.st[1], 2.4, 1.5, 0.4);
}

if (logs.length) { fails++; console.log('\nerrors on the page:\n' + [...new Set(logs)].slice(0, 12).join('\n')); }
console.log(fails ? `\n${fails} FAILED` : '\nall of it holds');
await browser.close();
process.exit(fails ? 1 : 0);
