// Other people in the hills (game/folk.js), run to its ends without waiting for the year: where the camps
// fall on several worlds, who is in the country in which season and at which hour, their fires among the
// far smokes and lights, a swap and what it does to the satchel, what they tell and whether it is so, a still
// come up on in the dark and with a light, a camp gone through, fire in the woods, the hunter's kill, and
// all of it through a save.
//   PORT=5199 SEED=4242 SEEDS=77,9009 node tools/folktest.mjs        (SHOTS=dir also photographs each camp)
import { launch } from './_launch.mjs';
const E = process.env, url = (seed) => `http://localhost:${E.PORT || 5199}/?seed=${seed}&season=autumn`;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 200)); });
let fails = 0;
const ok = (name, cond, note = '') => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? '   [' + note + ']' : ''}`); };
const report = (R) => { for (const [n, c, note] of R) ok(n, c, note ?? ''); };
const boot = async (seed) => {
  await page.addInitScript(() => { try { const k = 'backcountry-settings-v2', s = JSON.parse(localStorage.getItem(k) || '{}'); s.folk = true; localStorage.setItem(k, JSON.stringify(s)); } catch {} });
await page.goto(url(seed));
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
};
const setup = () => page.evaluate(() => {
  const g = game, env = g.env, f = g.folk;
  g.godMode = true; env.nextWeather = 1e9; g.eventT = 1e9; env.holdYear = true;
  window.wx = (rain, wind = 0.1, cloud = rain > 0 ? 1 : 0) => { for (const o of [env.weather, env.target]) if (o) Object.assign(o, { rain, wind, cloud, storm: 0, fog: 0 }); env.precipSnow = false; };
  // the year (0 spring .. 4) and the hour; then a day he is at home on
  window.when = (year, hr) => { const y = ((year % 4) + 4) % 4, n = ['spring', 'summer', 'autumn', 'winter'][Math.floor(y)]; g.season = n; env.setSeason(n, y % 1); env.time = hr / 24; };
  window.homeDay = (c, yes = true) => { for (let d = env.day + 1; d < env.day + 400; d++) if (f.homeDay(c, d - (env.time < 0.5 ? 1 : 0)) === yes) { env.day = d; c.day = d; return d; } };
  window.camp = (k) => f.camps.find((c) => c.kind === k);
  window.mid = (c) => (c.K.from + c.K.to) / 2;
  window.fresh = (c) => { c.gone = 0; c.sour = c.robbed = c.hailed = false; c.pull = 0; c.offer = null; c.talked = -1; c.stock = c.K.gives.map((a) => a[2]); };
  window.empty = () => { for (const k of [...g.inv.m.keys()]) g.inv.remove(k, 999); };
  window.toasts = []; const t0 = g.toast.bind(g); g.toast = (m, b) => { window.toasts.push(m); t0(m, b); };
});
const placed = () => page.evaluate(() => {
  const f = game.folk, W = WG.W(), R = [], st = WG.site('start');
  const rough = (c) => Math.abs(WG.height(c.x + 4, c.z) - WG.height(c.x - 4, c.z)) + Math.abs(WG.height(c.x, c.z + 4) - WG.height(c.x, c.z - 4));
  const wet = (c) => { const w = WG.waterAt(c.x, c.z); return !!w && w.level > WG.height(c.x, c.z); };
  R.push([`world ${game.seed}: a camp of each kind`, f.camps.length === 4 && new Set(f.camps.map((c) => c.kind)).size === 4, f.camps.map((c) => `${c.kind} ${c.x.toFixed(0)},${c.z.toFixed(0)} tpi ${W.tpi[WG.cellIndex(c.x, c.z)].toFixed(1)} woods ${WG.forestDensity(c.x, c.z).toFixed(2)}`).join(' · ')]);
  R.push(['  on dry, level ground', f.camps.every((c) => !wet(c) && rough(c) <= 2.6), f.camps.map((c) => rough(c).toFixed(1)).join(' ')]);
  R.push(['  well apart, and off from where you wake', f.camps.every((c) => Math.hypot(c.x - st.x, c.z - st.z) > 300 && f.camps.every((d) => d === c || Math.hypot(c.x - d.x, c.z - d.z) > 449))]);
  const s = f.camps.find((c) => c.kind === 'still'), h = f.camps.find((c) => c.kind === 'hunter');
  R.push(['  the still lies lower in its ground than the hunter on his gap', s && h && W.tpi[WG.cellIndex(s.x, s.z)] < W.tpi[WG.cellIndex(h.x, h.z)]]);
  R.push(['  the same ground asked twice', JSON.stringify(f.place().map((c) => [c.kind, c.x, c.z])) === JSON.stringify(f.camps.map((c) => [c.kind, c.x, c.z]))]);
  return R;
});

// ---- other worlds: only where the camps fall
for (const s of (E.SEEDS ?? '77,9009').split(',').filter(Boolean)) { await boot(+s); report(await placed()); }

await boot(E.SEED || 4242);
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await setup();
report(await placed());

// ---- the calendar and the clock
report(await page.evaluate(() => {
  const g = game, f = g.folk, env = g.env, R = [];
  const cal = (c) => [0.1, 0.6, 1.1, 1.6, 2.1, 2.6, 3.1, 3.6].map((y) => (f.inSeason(c, y) ? 'x' : '.')).join('');
  R.push(['each in his season (spring .. winter, by halves)', cal(camp('digger')) === '...xxx..' && cal(camp('still')) === '.xxxxx..' && cal(camp('hunter')) === '.....xx.' && cal(camp('trapper')) === 'x.....xx', f.camps.map((c) => c.kind + ' ' + cal(c)).join('  ')]);
  let home = 0; for (let d = 0; d < 200; d++) if (f.homeDay(camp('digger'), d)) home++;
  R.push(['at home most days, not all', home > 110 && home < 175, `${home} of 200`]);
  const c = camp('digger'); wx(0); when(mid(c), 18); homeDay(c); fresh(c); f.tick(1);
  R.push(['dusk, in season, at home: by his fire, and it is lit', c.state === 'in' && c.fire.burn >= 150 && c.sit.visible && c.parts[0].visible && c.ioOn && !c.sioOn]);
  const B = g.beacons.sources().find((s) => Math.hypot(s.x - c.x, s.z - c.z) < 1);
  R.push(['his smoke and his light stand among the far ones', !!B && B.smoke > 40 && B.light > 0.5, B && `column ${B.smoke.toFixed(0)} m, light ${B.light.toFixed(2)}`]);
  when(mid(c), 12); f.tick(1);
  R.push(['noon: out at his work, the fire let go, the camp standing empty', c.state === 'out' && c.fire.burn <= 20 && !c.sit.visible && !c.stand.visible && c.parts[0].visible && c.sioOn && !c.ioOn]);
  wx(0.7); f.tick(1); R.push(['a wet day keeps him in camp with the fire up', c.state === 'in' && c.fire.burn >= 150 && c.stand.visible]); wx(0);
  when(mid(c), 1); g.env.day++; c.day = g.env.day; f.tick(1); R.push(['the small hours: asleep, the fire banked', c.state === 'asleep' && c.fire.burn <= 20 && c.ioOn && /asleep/.test(f.label(c.io))]);
  when(mid(c), 18); homeDay(c, false); f.tick(1); R.push(['a day he is off somewhere: nobody, no fire', c.state === 'away' && c.fire.burn <= 20 && c.parts[0].visible]);
  when(c.K.to + 0.3, 18); homeDay(c); f.tick(1); c.fire.burn = 0;
  R.push(['out of season: no camp, no smoke', c.state === 'away' && !c.parts[0].visible && !c.ioOn && !c.sioOn && !g.beacons.sources().some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 1)]);
  // the still
  const s = camp('still'); when(1.5, 22); homeDay(s); fresh(s); wx(0, 0.1); g.player.spawn(s.x + 300, s.z, 0); f.tick(1);
  const SB = g.beacons.sources().find((q) => Math.hypot(q.x - s.x, q.z - s.z) < 1);
  R.push(['a still night: the still is running, under a thin smoke', s.state === 'in' && !!SB && SB.smoke < 40 && SB.smoke > 10, SB && `column ${SB.smoke.toFixed(0)} m`]);
  wx(0, 0.6); f.tick(1); R.push(['not in wind', s.state === 'out']);
  wx(0, 0.1); when(1.5, 13); f.tick(1); R.push(['and nobody there by day', s.state === 'out' && s.sioOn]);
  return R;
}));

// ---- trade and talk
report(await page.evaluate(() => {
  const g = game, f = g.folk, inv = g.inv, R = [], h = camp('hunter');
  wx(0); when(mid(h), 18); homeDay(h); fresh(h); g.player.spawn(h.x + 2, h.z + 2, 0); f.tick(1); empty(); toasts.length = 0;
  f.interact(h.io); R.push(['E: he says who he is', toasts[0] === h.K.hello && f.label(h.io) === 'Talk to the hunter']);
  f.interact(h.io); R.push(['nothing he wants in the satchel: he says what he would take', /could use/.test(toasts[toasts.length - 1]) && !h.offer, toasts[toasts.length - 1]]);
  inv.add('coffee', 1); f.interact(h.io); const of = h.offer;
  R.push(['coffee in the satchel: an offer, and the prompt becomes the trade', !!of && of.take[0] === 'coffee' && /^Trade 1 Coffee Grounds for /.test(f.label(h.io)), f.label(h.io)]);
  const worth = of && h.K.gives[of.i][1] * of.give[1], st0 = of && h.stock[of.i];
  R.push(['a fair one by his own reckoning', of && worth <= h.K.wants.coffee && worth > h.K.wants.coffee - h.K.gives[of.i][1], of && `${of.give[1]} ${of.give[0]} (worth ${worth}) for coffee (worth ${h.K.wants.coffee})`]);
  f.interact(h.io); R.push(['E again: the coffee is his and the goods are yours', of && inv.count('coffee') === 0 && inv.count(of.give[0]) === of.give[1] && h.stock[of.i] === st0 - of.give[1] && !h.offer]);
  // small things for a dear one: several of yours for one of his
  empty(); inv.add('apple', 20); h.oi = 0; const L = f.offers(h), bl = L.find((o) => o.give[0] === 'blanket');
  R.push(['twelve apples for the blanket, and not eleven', !!bl && bl.take[1] === 12 && (inv.remove('apple', 9), !f.offers(h).some((o) => o.give[0] === 'blanket'))]);
  // let an offer lapse and he thinks of another
  empty(); inv.add('honey', 2); h.oi = 0; f.interact(h.io); const a1 = h.offer.give[0]; h.until = 0; f.interact(h.io); const a2 = h.offer.give[0];
  R.push(['an offer left to lapse is followed by a different one', a1 !== a2, `${a1}, then ${a2}`]);
  h.stock = h.stock.map(() => 0); h.offer = null; h.told = false; f.interact(h.io); R.push(['traded out, he says so', /traded out/.test(toasts[toasts.length - 1])]);
  // what he tells is read off the world
  fresh(h); g.env.syn = { phase: 'prefront', t: 10, dur: 400 }; const D = g.eco.nearest('deer', h.x, h.z, 1800), t = g.extraction || WG.site('town'), seen = new Set();
  for (let i = 0; i < 12; i++) seen.add(f.news(h));
  const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], way = (dx, dz) => dirs[Math.round(((Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
  const deer = [...seen].find((s) => /^"Deer/.test(s)), rail = [...seen].find((s) => /railroad/.test(s)), sky = [...seen].find((s) => /Weather by tonight/.test(s));
  R.push(['he knows where the deer are, and is right', !D || (!!deer && deer.includes(`using ${way(D.x - h.x, D.z - h.z)} of here`)), deer || 'no deer within reach']);
  R.push(['and which way the railroad lies', !!rail && rail.toLowerCase().includes(way(t.x - h.x, t.z - h.z) + ','), rail]);
  R.push(['and that weather is a day off, when it is', !!sky, `${g.env.syn?.phase}: ${sky}`]);
  // your own smoke
  const fake = { x: h.x + 600, z: h.z, burn: 100, smoky: 0.8 }; g.fires.push(fake); h.saw = false; f.tick(1); g.fires.splice(g.fires.indexOf(fake), 1);
  R.push(['a smoky fire of yours within a mile and a half is seen, and remarked on', h.saw && /Saw your smoke/.test(f.news(h)) && !h.saw]);
  // a new season's outfit
  h.stock = h.stock.map(() => 0); h.sour = true; when(h.K.to + 0.4, 18); f.tick(1); when(mid(h), 18); f.tick(1);
  R.push(['he comes in for the season with a fresh outfit and no grudge', h.stock.join() === h.K.gives.map((a) => a[2]).join() && !h.sour]);
  return R;
}));

// ---- what you can spoil
report(await page.evaluate(() => {
  const g = game, f = g.folk, inv = g.inv, P = g.player, R = [], now = () => g.absTime();
  // the still, come up on dark
  const s = camp('still'); wx(0, 0.1); when(1.5, 22); homeDay(s); fresh(s); P.torchLit = false; P.useLantern = false; P.spawn(s.x + 200, s.z, 0); f.tick(1);
  R.push(['(the still is running, and you are 200 m off in the dark)', s.state === 'in' && !s.hailed]);
  P.spawn(s.x + 30, s.z, 0); toasts.length = 0; f.tick(1);
  R.push(['come up on a still without a light: nobody there, and not for days', s.state === 'away' && s.gone > now() + 2.9 && s.fire.burn === 0 && !s.parts[0].visible && /kicked apart/.test(toasts[0] || ''), `gone ${(s.gone - now()).toFixed(1)} days`]);
  fresh(s); P.spawn(s.x + 200, s.z, 0); f.tick(1); P.torchLit = true; P.spawn(s.x + 30, s.z, 0); toasts.length = 0; f.tick(1);
  R.push(['with your torch lit: hailed, and let in', s.state === 'in' && s.hailed && /far enough/.test(toasts[0] || '')]);
  empty(); inv.add('honey', 1); f.interact(s.io); f.interact(s.io); f.interact(s.io);
  R.push(['and he will give whiskey for honey', inv.count('shine') === 1 && inv.count('honey') === 0]);
  // a camp gone through
  const d = camp('digger'); when(mid(d), 12); homeDay(d); fresh(d); P.spawn(d.x + 2, d.z, 0); f.tick(1); empty(); toasts.length = 0;
  R.push(['(noon: the digger is out and his camp stands open)', d.state === 'out' && f.label(d.sio).startsWith('Go through')]);
  f.interact(d.sio); const took = [...inv.m.values()].reduce((a, b) => a + b, 0);
  R.push(['E: you take what is worth taking', took >= 3 && d.robbed, [...inv.m].map(([k, n]) => n + ' ' + k).join(', ')]);
  f.interact(d.sio); R.push(['once', [...inv.m.values()].reduce((a, b) => a + b, 0) === took]);
  when(mid(d), 18); f.tick(1); inv.add('coffee', 2); f.interact(d.io); f.interact(d.io);
  R.push(['he is back at dusk, knows, and will not deal', d.sour && inv.count('coffee') === 2 && /in my things/.test(toasts[toasts.length - 1])]);
  d.pull = now(); f.tick(1); R.push(['and when he pulls out the camp is gone for the better part of a week', d.state === 'away' && d.gone > now() + 4.9 && !d.parts[0].visible, `${(d.gone - now()).toFixed(1)} days`]);
  // fire in the woods
  const t = camp('trapper'); when(3.5, 18); homeDay(t); fresh(t); P.spawn(t.x + 400, t.z, 0); f.tick(1);
  const was = t.state; g.fire.burning.set(-5, { x: t.x + 100, z: t.z, y: t.y, t: 0, life: 1e9, f: 0, model: 2, flame: 0 }); f.fireT = 0; f.tick(1); g.fire.burning.delete(-5);
  R.push(['fire within 160 m of a camp: they are gone', was === 'in' && t.state === 'away' && t.gone > now() + 4]);
  // the hunter hunts
  const h = camp('hunter'), eco = g.eco; when(mid(h), 18); fresh(h);
  let G = eco.nearest('deer', h.x, h.z, 1e9); G.x = h.x + 300; G.z = h.z + 50; G.n = Math.max(G.n, 3);
  let day = g.env.day; for (let k = 0; k < 400; k++) { day++; if (f.homeDay(h, day)) { h.day = day; const n0 = eco.carcasses.length, g0 = G.n; f.newDay(h); if (eco.carcasses.length > n0) { const c = eco.carcasses[eco.carcasses.length - 1];
    R.push(['a day he hunts: a deer fewer in the nearest herd, and what he left lying out toward them', G.n === g0 - 1 && c.by === 'hunter' && c.meat === 1 && Math.hypot(c.x - h.x, c.z - h.z) < 260, `${Math.hypot(c.x - h.x, c.z - h.z).toFixed(0)} m from camp, herd ${g0} -> ${G.n}, after ${k + 1} days`]); break; } } }
  R.push(['(he did hunt)', !!h.kill]);
  R.push(['and he will tell you to go round it', (() => { g.env.day = h.kill[2]; for (let i = 0; i < 12; i++) if (/dressed one out/.test(f.news(h))) return true; return false; })()]);
  // sang buys the most
  fresh(d); when(mid(d), 18); homeDay(d); P.spawn(d.x + 2, d.z, 0); f.tick(1); empty(); d.talked = g.env.day; inv.add('ginseng', 1);
  const L = f.offers(d); R.push(['the digger pays more for sang than for anything else you could carry', d.K.wants.ginseng === Math.max(...Object.values(d.K.wants)) && L.length >= 4 && L.every((o) => o.take[0] === 'ginseng'), L.map((o) => `${o.give[1]} ${o.give[0]}`).join(', ')]);
  inv.remove('ginseng', 9); inv.add('ginseng', 2); R.push(['two roots and he will part with his blanket', f.offers(d).some((o) => o.give[0] === 'blanket' && o.take[1] === 2)]);
  empty();
  // what stands in a camp stops you, while the camp stands
  const hit = (c) => { let n = 0; g.colliders.query(c.parts[1].position.x, c.parts[1].position.z, 0.5, (o) => { if (c.cols.includes(o)) n++; }); return n; };
  R.push(['the kit is solid while the camp stands', hit(d) >= 1 && d.colOn]);
  f.leave(d, 2, ''); R.push(['and not when it is struck', hit(d) === 0 && !d.colOn]); fresh(d); f.tick(1);
  // a figure you come up to turns to look at you
  when(mid(h), 18); homeDay(h); fresh(h); wx(0); P.spawn(h.sit.position.x + 3, h.sit.position.z - 3, 0); f.tick(1);
  const r0 = h.sit.userData.home[1]; for (let i = 0; i < 120; i++) f.alive(1 / 30);
  const want = Math.atan2(P.pos.x - h.sit.position.x, P.pos.z - h.sit.position.z), off = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  R.push(['the man by the fire turns toward you (as far as a sitting man can)', h.sit.visible && off(h.sit.rotation.y - r0) > 0.05 && off(h.sit.rotation.y - r0) <= 0.76 && off(want - h.sit.rotation.y) < off(want - r0), `turned ${off(h.sit.rotation.y - r0).toFixed(2)} rad`]);
  P.spawn(h.x + 300, h.z, 0); for (let i = 0; i < 200; i++) f.alive(1 / 30); R.push(['and back to his fire when you have gone', off(h.sit.rotation.y - r0) < 0.02]);
  // the visitor
  {
    const hz = (x, z) => { const w = WG.waterAt(x, z); return !w || w.level < WG.height(x, z); };
    let fx = h.x + 500, fz = h.z; for (let a = 0; a < 6.3 && !hz(fx, fz); a += 0.4) { fx = h.x + Math.cos(a) * 500; fz = h.z + Math.sin(a) * 500; }
    const mine = { x: fx, y: WG.height(fx, fz), z: fz, burn: 400, smoky: 0 }; g.fires.push(mine);
    const evening = (smoky, tries = 400) => { let n = 0; for (let k = 0; k < tries; k++) { homeDay(h); h.vday = -1; f.vnext = 0; f.visit = null; h.visiting = false; mine.smoky = smoky; h.state = f.stateOf(h); if (f.visitRoll(h)) { n++; f.visit = null; h.visiting = false; } } return n; };
    when(mid(h), 18.5); fresh(h); wx(0); P.spawn(fx + 2, fz, 0); f.tick(0);
    const plain = evening(0), smoky = evening(0.8);
    R.push(['an evening fire a walk from his camp: he comes over now and then, oftener to a smoky one', plain > 20 && plain < 110 && smoky > plain * 1.8, `${plain} of 400 evenings; ${smoky} with wet wood on`]);
    when(mid(h), 12); R.push(['never by day', evening(0.8, 60) === 0]); when(mid(h), 18.5);
    wx(0.8); R.push(['nor in rain', evening(0.8, 60) === 0]); wx(0);
    P.spawn(fx + 300, fz, 0); R.push(['nor to a fire you are not at', evening(0.8, 60) === 0]); P.spawn(fx + 2, fz, 0);
    g.fire.burning.set(-5, { x: fx + 900, z: fz, y: 0, t: 0, life: 1e9, f: 0, model: 2, flame: 0 }); R.push(['nor with fire in the woods', evening(0.8, 60) === 0]); g.fire.burning.delete(-5);
    // one visit, walked through
    let ok = false; for (let k = 0; k < 400 && !ok; k++) { homeDay(h); h.vday = -1; f.vnext = 0; h.state = f.stateOf(h); ok = f.visitRoll(h); }
    const V = f.visit; R.push(['(he sets out: seen 110 m off, his own fire left banked)', ok && !!V && h.stand.visible && !h.sit.visible && Math.abs(Math.hypot(V.x - fx, V.z - fz) - 110) < 1 && !h.ioOn]);
    toasts.length = 0; let secs = 0; while (f.visit && f.visit.phase === 'in' && secs < 200) { f.visiting(0.25); secs += 0.25; }
    const gy = Math.abs(h.sit.position.y - WG.height(h.sit.position.x, h.sit.position.z));
    R.push(['he walks in on the ground and sits down across your fire', !!f.visit && V.phase === 'sit' && h.sit.visible && !h.stand.visible && Math.hypot(h.sit.position.x - fx, h.sit.position.z - fz) < 2.6 && gy < 0.1 && toasts.some((t) => /Hello the fire/.test(t)), `${secs.toFixed(0)} s at a walk`]);
    empty(); inv.add('coffee', 1); f.interact(V.io); const of = h.offer; f.interact(V.io);
    R.push(['and trades there as he would at home', !!of && inv.count('coffee') === 0 && inv.count(of.give[0]) === of.give[1], of && `${of.give[1]} ${of.give[0]} for the coffee`]);
    for (let t = 0; t < 151 && f.visit?.phase === 'sit'; t += 0.5) f.visiting(0.5);
    R.push(['after a while he gets up', f.visit?.phase === 'out' && !V.ioOn && h.stand.visible]);
    secs = 0; while (f.visit && secs < 200) { f.visiting(0.25); secs += 0.25; }
    R.push(['and goes home: back by his own fire, and not out again for some days', !f.visit && !h.visiting && h.sit.position.distanceTo(h.sit.userData.home[0]) < 1e-6 && f.vnext > now() + 2.9 && (f.tick(1), h.state === 'in' && h.sit.visible && h.ioOn)]);
    g.fires.splice(g.fires.indexOf(mine), 1); empty(); f.vnext = 0;
  }
  // a night is one night: midnight changes nobody's mind
  {
    wx(0, 0.1); when(1.5, 22); homeDay(s); fresh(s); P.torchLit = true; P.spawn(s.x + 30, s.z, 0); f.tick(1); const was = s.hailed && s.state === 'in';
    let held = 0; for (let k = 0; k < 40; k++) { g.env.time = 22 / 24; homeDay(s); fresh(s); s.hailed = true; s.nd = f.nightDay(); f.tick(1); g.env.day++; g.env.time = 1 / 24; P.torchLit = false; f.tick(1); if (s.state === 'in' && s.hailed && s.gone <= now()) held++; }
    R.push(['let in at a still at ten, you are not a stranger at one in the morning (40 nights)', was && held === 40, `${held} of 40`]);
    P.torchLit = false; let slept = 0; for (let k = 0; k < 40; k++) { when(mid(h), 23); homeDay(h); fresh(h); f.tick(1); const a = h.state; g.env.day++; g.env.time = 2 / 24; f.tick(1); if (a === 'asleep' && h.state === 'asleep') slept++; }
    R.push(['and a man asleep at eleven is asleep at two', slept === 40, `${slept} of 40`]);
    // his fire ring: yours to use while he is out, and not there when the camp is not
    const near = (c) => { let n = 0; g.interactables.query(c.x, c.z, 1, (o) => { if (o === c.fire.interact) n++; }); return n; };
    when(mid(h), 18); homeDay(h); fresh(h); P.spawn(h.x + 300, h.z, 0); f.tick(1); const litB = h.fire.burn;
    g.env.time = 12 / 24; f.tick(1); const banked = h.fire.burn; h.fire.burn = 300; f.tick(1); f.tick(1);
    R.push(['his fire is banked once when he goes out; what you put on it after is left alone', litB >= 150 && banked === 20 && h.fire.burn === 300 && near(h) === 1, `${litB} -> ${banked}, then yours: ${h.fire.burn}`]);
    f.leave(h, 2, ''); R.push(['a struck camp has no fire ring to light', near(h) === 0 && !h.fire.mesh.visible && h.fire.burn === 0]);
    fresh(h); when(mid(h), 18); f.tick(1); R.push(['and it is back with the camp', near(h) === 1 && h.fire.mesh.visible && h.fire.burn >= 150]);
    // heard before he is seen
    const a0 = g.audio.camp; let heard = []; g.audio.camp = (c, p, w) => heard.push(w);
    P.spawn(h.x + 90, h.z, 0); h.snd = 0; f.tick(1); const n1 = heard.length; h.snd = 0; P.spawn(h.x + 400, h.z, 0); f.tick(1); const n2 = heard.length;
    wx(0, 0.1); when(1.5, 22); homeDay(s); fresh(s); s.hailed = true; s.nd = f.nightDay(); P.spawn(s.x + 90, s.z, 0); s.snd = 0; f.tick(1); g.audio.camp = a0;
    R.push(['a man in camp is heard from the woods round it; not from far off, and a still is run quiet', n1 === 1 && n2 === 1 && heard.length === 1 && s.state === 'in', `heard: ${['an axe', 'a cough', 'whistling'][heard[0]]}`]);
    s.hailed = true;
  }
  // leave something of each kind in the save
  fresh(d); d.robbed = true; d.met = true; d.stock[0] = 1; s.gone = now() + 3; h.oi = 5;
  f.tick(1); g.save(true);
  return R;
}));

// ---- through a save
const before = await page.evaluate(() => JSON.stringify(game.folk.toJSON()));
await boot(E.SEED || 4242);
await page.evaluate(() => game.loadGame());
await page.waitForFunction(() => game.state === 'playing', null, { timeout: 120000 });
const after = await page.evaluate(() => JSON.stringify(game.folk.toJSON()));
ok('save and load: who is gone, who is sour, what each has left', before === after, before === after ? after : `\n   ${before}\n   ${after}`);

// ---- photographs
if (E.SHOTS) {
  await setup();
  const shot = async (kind, hr, back, up = 1.9, wait = 12000) => {
    await page.evaluate(([kind, hr, back, up]) => {
      const g = game, f = g.folk, c = camp(kind); g.ui.hide(); document.getElementById('hud')?.style.setProperty('display', 'none'); wx(0, 0.05); when(mid(c) % 4, hr); homeDay(c); fresh(c); c.hailed = true;
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), x = c.x + 2.2 * cs + back * sn, z = c.z - 2.2 * sn + back * cs;
      g.player.spawn(x, z, 0); g.chunks.update(x, z); f.tick(1);
      const y = Math.max(WG.height(x, z), c.y) + up, dx = c.x - x, dz = c.z - z;
      g.debugCam = { x, y, z, pitch: -Math.atan2(y - (c.y + 0.9), Math.hypot(dx, dz)), yaw: Math.atan2(-dx, -dz) };
    }, [kind, hr, back, up]);
    await page.waitForTimeout(wait);
    await page.screenshot({ path: `${E.SHOTS}/folk_${kind}_${hr}.png` });
  };
  await shot('hunter', 18, 4.5, 1.7, 25000);
  await shot('hunter', 12, 4.5, 1.7);
  await shot('digger', 7, 4.5, 1.7);
  await shot('still', 22, 5, 1.7);
  await shot('still', 13, 5, 1.7);
  await shot('trapper', 17.5, 4.5, 1.7);
}

if (logs.length) { fails++; console.log('\nerrors on the page:\n' + [...new Set(logs)].slice(0, 12).join('\n')); }
console.log(fails ? `\n${fails} FAILED` : '\nall of it holds');
await browser.close();
process.exit(fails ? 1 : 0);
