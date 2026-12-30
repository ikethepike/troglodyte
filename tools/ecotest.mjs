// The food web, run to its ends without waiting for it: where the map puts the animals by season and hour,
// a hunt driven to a kill or a give-up, a carcass through its days, what a night's sleep costs with meat in
// the satchel (fire, no fire, bag hung), a stone thrown at small game, an alarm call, a fire under a herd.
//   PORT=5199 SEED=4242 node tools/ecotest.mjs        (ONLY=map,hunt,carcass,camp,stone,alarm,fire,save runs some)
// Everything is stepped by hand in the page (fauna.update / eco.update with a fixed dt), so a night takes
// seconds and does not depend on the frame rate. (tools/ecoview.mjs photographs the animals.)
import { launch } from './_launch.mjs';
const E = process.env, only = (n) => !E.ONLY || E.ONLY.split(',').includes(n);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=${E.SEASON || 'autumn'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9;
  game.eco.update(1.1);
  // step the animals and the map together, n times
  window.step = (n, dt = 1 / 20) => { for (let i = 0; i < n; i++) { game.time += dt; for (let k = game.tasks.length - 1; k >= 0; k--) { const t = game.tasks[k]; if ((t.t -= dt) <= 0) { game.tasks.splice(k, 1); t.fn(); } } game.eco.update(dt); game.fauna.update(dt); } };
  window.land = (x, z) => { for (let r = 0; r < 400; r += 20) for (let a = 0; a < 6.28; a += 0.5) { const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (!game.waterAt(px, pz) && WG.forestDensity(px, pz) > 0.3) return [px, pz]; } return [x, z]; };
  window.put = (x, z) => { const [px, pz] = land(x, z); game.player.spawn(px, pz, 0); game.fauna.reset(); };
});
const run = async (name, fn, arg) => { if (!only(name)) return; const r = await page.evaluate(fn, arg); console.log(`\n== ${name}\n` + (typeof r === 'string' ? r : JSON.stringify(r, null, 1))); };

// ---- the map: who is where, and whether they sit on better ground than chance would put them
await run('map', () => {
  const eco = game.eco, out = [`mast index this year: ${eco.mast()}  (next four: ${[1, 2, 3, 4].map((y) => eco.mast(y)).join(' ')})`];
  const mean = (k, f) => { let s = 0, n = 0; for (const G of eco.groups) if (G.k === k && G.n > 0) { s += f(G); n++; } return (s / (n || 1)).toFixed(2); };
  const cell = (G) => Math.min(WG.GRID / 8 - 1, Math.floor((G.z + WG.HALF) / 64)) * (WG.GRID / 8) + Math.min(WG.GRID / 8 - 1, Math.floor((G.x + WG.HALF) / 64));
  const world = (A) => (A.reduce((a, b) => a + b, 0) / A.length).toFixed(2);
  const count = {}; for (const G of eco.groups) count[G.k] = (count[G.k] || 0) + G.n;
  out.push('animals on the map: ' + JSON.stringify(count));
  const look = (label) => out.push(`${label}: deer on oak ${mean('deer', (G) => eco.oak[cell(G)])} hemlock ${mean('deer', (G) => eco.hem[cell(G)])} open ${mean('deer', (G) => eco.open[cell(G)])} water ${mean('deer', (G) => eco.wat[cell(G)])} | bear on oak ${mean('bear', (G) => eco.oak[cell(G)])} open ${mean('bear', (G) => eco.open[cell(G)])}`);
  out.push(`the country as a whole: oak ${world(eco.oak)} hemlock ${world(eco.hem)} open ${world(eco.open)} water ${world(eco.wat)}`);
  const settle = (season, time, snow, drought) => { game.season = season; game.env.setSeason(season); game.env.time = time; game.env.snowCover = snow; WG.W().drought = drought; for (let i = 0; i < 900; i++) { game.time += 4; const t = game.env.time; eco.update(4); game.env.time = t; } };
  const mastWas = eco.mast;
  eco.mast = () => 1; settle('autumn', 0.3, 0, 0); look('autumn dawn, a mast year  ');
  eco.mast = () => 0.1; settle('autumn', 0.3, 0, 0); look('autumn dawn, the oaks failed');
  settle('autumn', 0.5, 0, 0); look('autumn noon               ');
  settle('summer', 0.3, 0, 1); look('summer dawn, drought      ');
  settle('winter', 0.3, 0.9, 0); look('winter, deep snow         ');
  const dead = eco.carcasses.filter((c) => c.by === 'winter').length;
  out.push(`winterkill in that spell: ${dead} carcasses`);
  eco.mast = mastWas; settle('autumn', 0.3, 0, 0);
  for (const c of [...eco.carcasses]) eco.drop(c);
  return out.join('\n');
});

// ---- a hunt, to its end: a herd at dusk, the pack brought to 90 m, twenty tries
await run('hunt', () => {
  const eco = game.eco, F = game.fauna, P = game.player.pos, out = [];
  let kills = 0, lost = 0, none = 0, bare = 0; const times = [];
  const N = 40;
  for (let trial = 0; trial < N; trial++) {
    put((Math.random() - 0.5) * 2400, (Math.random() - 0.5) * 2400);
    game.env.time = 0.92; game.env.snowCover = trial >= N / 2 ? 0.9 : 0;
    for (const c of [...eco.carcasses]) eco.drop(c);
    if (!F.spawnHerd(true)) { none++; continue; }
    const D = F.deer.find((d) => d.state !== 'off'), K = eco.pack;
    K.live = false; K.cool = 0; K.fed = 0; K.n = Math.max(3, K.n);
    const a = Math.atan2(D.pos.x - P.x, D.pos.z - P.z);
    K.x = D.pos.x + Math.sin(a) * 90; K.z = D.pos.z + Math.cos(a) * 90;
    if (!F.spawnPack(K)) { none++; continue; }
    F.pack.huntCool = 0;
    let t = 0, res = '';
    while (t < 90 && !res) { step(4); t += 0.2; if (eco.carcasses.length) res = 'kill'; else if (F.pack.mode === 'off' || (t > 6 && F.pack.mode === 'roam' && F.pack.huntCool > 30)) res = 'lost'; }
    if (res === 'kill') { kills++; if (trial < N / 2) bare++; times.push(t.toFixed(0)); } else lost++;
    if (trial === 0 || trial === N / 2) out.push(`trial ${trial}: ${res || 'still running'} after ${t.toFixed(1)} s, pack ${F.pack.mode}, herd now ${F.herd ? F.herd.n : '?'}, carcass by: ${eco.carcasses[0]?.by}`);
    F.reset();
  }
  game.env.snowCover = 0;
  out.push(`${N} hunts, half on bare ground and half in deep snow: ${bare} kills bare, ${kills - bare} in snow (at ${times.join(', ')} s), ${lost} given up, ${none} not staged`);
  return out.join('\n');
});

// ---- a carcass through its days, in warm weather and in frost
await run('carcass', () => {
  const eco = game.eco, P = game.player.pos, out = [];
  for (const season of ['summer', 'winter']) {
    game.season = season; game.env.setSeason(season); put(300, 300);
    for (const c of [...eco.carcasses]) eco.drop(c);
    const K = eco.pack; K.x = P.x + 1500; K.z = P.z; K.hx = K.x; K.hz = K.z; K.fed = 1e9;     // (the pack kept away: birds alone)
    for (const G of eco.groups) if (G.k === 'bear') { G.x = -1900; G.z = -1900; G.hx = G.x; G.hz = G.z; }
    const c = eco.addCarcass('deer', P.x + 30, P.z + 30, 'winter'), t0 = game.absTime();
    out.push(`${season} (${game.env.tempAt(c.y).toFixed(0)}° at the carcass):`);
    let last = '';
    for (let i = 0; i < 1500 && !c.gone; i++) {
      game.env.time += 8 / 1200; if (game.env.time >= 1) { game.env.time -= 1; game.env.day++; }
      game.time += 8; eco.update(8);
      if (c.o.label !== last) { last = c.o.label; out.push(`  day ${(game.absTime() - t0).toFixed(1)}: "${last}"  rot ${c.rot.toFixed(2)} meat ${c.meat.toFixed(1)} risk ${Math.max(0, Math.min(0.9, (c.rot - 0.6) * 0.4)).toFixed(2)}`); }
    }
    out.push(`  after ${(game.absTime() - t0).toFixed(1)} days: ${c.gone ? 'gone' : 'still there (rot ' + c.rot.toFixed(2) + ', meat ' + c.meat.toFixed(1) + ')'}`);
    eco.drop(c);
  }
  // and the birds: by day the kettle sits over it and the crows are on it
  game.season = 'autumn'; game.env.setSeason('autumn'); game.env.time = 0.5; put(300, 300);
  const c = eco.addCarcass('deer', P.x + 120, P.z + 60, 'coyote'); c.rot = 0.3;
  game.fauna.carrT = 0; step(400);
  const F = game.fauna.flocks;
  out.push(`vultures ${Math.hypot(F[0].c.x - c.x, F[0].c.z - c.z).toFixed(0)} m from it (${(F[0].c.y - c.y).toFixed(0)} m up); crows ${Math.hypot(F[3].c.x - c.x, F[3].c.z - c.z).toFixed(0)} m from it, ${F[3].landed ? 'on the ground' : 'in the air'}; drawn as: ${c.vis ? (game.fauna.dead.some((v) => v.c === c) ? 'a body' : 'bones') : 'nothing'}`);
  // the pack finds it at night
  for (const q of [...eco.carcasses]) if (q !== c) eco.drop(q);   // (only this one to come to)
  const K = eco.pack; K.fed = 0; K.n = Math.max(K.n, 3); K.fat = 0.5; K.x = c.x + 500; K.z = c.z; K.live = false; game.env.time = 0.95;   // (a live pack: the twenty days above may have starved it)
  const m0 = c.meat; for (let i = 0; i < 300; i++) { game.time += 4; const t = game.env.time; eco.update(4); game.env.time = t; }
  out.push(`night: the pack, started 500 m off, is ${Math.hypot(K.x - c.x, K.z - c.z).toFixed(0)} m from it after ${(300 * 4 / 60).toFixed(0)} min; meat ${m0.toFixed(1)} -> ${c.meat.toFixed(1)}`);
  // butchering it
  game.inv.add('hatchet', 1); const before = game.inv.count('meat'); c.rot = 0.3; c.meat = 4; c.hide = 1; eco.butcher(c);
  out.push(`butchered: +${game.inv.count('meat') - before} meat, hide ${game.inv.count('hide')}, taint ${eco.taint.toFixed(2)}, scent now ${(eco.smell(1), eco.scent.toFixed(2))}`);
  eco.drop(c);
  return out.join('\n');
});

// ---- what a night's sleep costs: eight hours, 300 nights each way
await run('camp', () => {
  const eco = game.eco, P = game.player.pos, out = [];
  game.season = 'autumn'; game.env.setSeason('autumn'); put(-400, 200);
  const night = (setup) => {
    let lost = 0, by = { raccoon: 0, bear: 0, coyote: 0, bag: 0 };
    for (let n = 0; n < 300; n++) {
      game.inv.m.clear(); if (eco.bag) eco.takeBag(); game.inv.m.clear();
      game.inv.add('meat', 3); game.inv.add('jerky', 2);
      game.env.time = 0.9; eco.pack.x = P.x + 300; eco.pack.z = P.z; eco.pack.live = false; eco.pack.n = Math.max(eco.pack.n, 3);
      const B = eco.groups.find((G) => G.k === 'bear' && G.n > 0) || Object.assign(eco.groups.find((G) => G.k === 'bear'), { n: 1 }); B.x = P.x - 300; B.z = P.z + 100; B.live = false; B.cool = 0;
      setup(); eco.smell(1);
      const real = eco.update; eco.update = () => {};           // (hold the map still: only the dice)
      let woke = null; for (let s = 0; s < 400 && !woke; s += 4) woke = eco.sleepTick(4);
      eco.update = real;
      if (woke) { lost++; by[/raccoon/.test(woke) ? 'raccoon' : /bear/.test(woke) ? 'bear' : /bag/.test(woke) ? 'bag' : 'coyote']++; }
      game.fauna.reset();
    }
    return `${(lost / 3).toFixed(0)}% of nights disturbed ` + JSON.stringify(by) + ` scent ${eco.scent.toFixed(2)}`;
  };
  const nf = game.nearFire;
  out.push('meat in the satchel, no fire: ' + night(() => {}));
  game.nearFire = () => true; out.push('meat in the satchel, a fire:  ' + night(() => {})); game.nearFire = nf;
  out.push('bag hung 80 m off, no fire:   ' + night(() => { game.inv.add('bearbag', 1); eco.hang({ x: P.x + 80, z: P.z }); }));
  out.push('bag hung 10 m off, no fire:   ' + night(() => { game.inv.add('bearbag', 1); eco.hang({ x: P.x + 10, z: P.z }); }));
  if (eco.bag) eco.takeBag();
  out.push('after taking the bag down: meat ' + game.inv.count('meat') + ', jerky ' + game.inv.count('jerky') + ', bag ' + game.inv.count('bearbag'));
  // awake in camp at night with meat: does the raccoon come, and take something?
  game.inv.m.clear(); game.inv.add('meat', 2); game.env.time = 0.95; game.fauna.reset(); eco.pack.x = P.x + 1500; eco.pack.cool = 1e9;
  eco.still = 60; game.fauna.coon.cool = 0;
  let t = 0, came = -1, took = -1; while (t < 400 && took < 0) { step(10); t += 0.5; eco.still = 60; if (came < 0 && game.fauna.coon.state !== 'off') came = t; if (game.inv.count('meat') < 2) took = t; }
  out.push(`sitting still at night with meat: raccoon came at ${came} s, took a piece at ${took} s (state now ${game.fauna.coon.state})`);
  eco.pack.cool = 0;
  return out.join('\n');
});

// ---- a stone, an alarm call
await run('stone', () => {
  const F = game.fauna, P = game.player.pos, eco = game.eco, out = [];
  game.env.time = 0.5; put(100, -300);
  const V = game.player.pos.clone().constructor;
  let k = 0;
  for (let n = 0; n < 40; n++) { F.stage({ what: 'rabbit', x: P.x + 6, z: P.z + 6, yaw: 0, state: 'idle' }, 0.05); const c = F.critters.find((c) => c.kind === 'rabbit' && c.state !== 'off' && c.state !== 'dead'); const r = F.stoneHit(new V(c.pos.x, c.m.position.y + 0.08, c.pos.z), new V(0, 0, 14)); if (r && r.killed) k++; for (const q of [...eco.carcasses]) eco.drop(q); F.syncCarcasses(); }
  out.push(`40 stones on a rabbit: ${k} killed`);
  F.stage({ what: 'rabbit', x: P.x + 6, z: P.z + 6, yaw: 0, state: 'idle' }, 0.05);
  const c = F.critters.find((c) => c.kind === 'rabbit' && c.state !== 'off');
  let r = null; for (let i = 0; i < 30 && !(r && r.killed); i++) { c.state = 'idle'; r = F.stoneHit(new V(c.pos.x, c.m.position.y + 0.08, c.pos.z), new V(0, 0, 14)); }
  const q = eco.carcasses[eco.carcasses.length - 1], m0 = game.inv.count('meat');
  out.push(`a kill leaves: ${q ? q.o.label : 'nothing'}; the slot is ${c.state}`); if (q) eco.butcher(q);
  out.push(`picked up: +${game.inv.count('meat') - m0} meat; a miss returns ${JSON.stringify(F.stoneHit(new V(P.x + 50, 0, P.z), new V(0, 0, 14)))}`);
  F.syncCarcasses();
  // a stone on a coyote, on a bear
  const K = eco.pack; K.live = false; K.cool = 0; K.x = P.x + 70; K.z = P.z; game.env.time = 0.95; F.spawnPack(K);
  const C = F.coyotes[0]; r = F.stoneHit(new V(C.pos.x, C.m.position.y + 0.45, C.pos.z), new V(0, 0, 14)); out.push(`on a coyote: ${JSON.stringify(r)} -> pack ${F.pack.mode}`);
  step(400); out.push(`  20 s later: pack ${F.pack.mode}, ${Math.hypot(K.x - P.x, K.z - P.z).toFixed(0)} m off`);
  F.spawnBear(true); const B = F.bear; r = F.stoneHit(new V(B.pos.x, B.m.position.y + 0.6, B.pos.z), new V(0, 0, 14)); out.push(`on a bear: ${JSON.stringify(r)} -> ${B.state}`);
  F.reset();
  return out.join('\n');
});
await run('alarm', () => {
  const F = game.fauna, P = game.player.pos, out = [];
  game.env.time = 0.5; put(-200, -500); F.spawnHerd(true);
  for (const D of F.deer) if (D.state !== 'off') D.state = 'graze';
  const D = F.deer.find((d) => d.state !== 'off');
  const n = F.alarm(D.pos.x + 20, D.pos.z, { x: D.pos.x + 40, z: D.pos.z });
  out.push(`a jay scolds 20 m from the herd: ${n} looked up (${F.deer.filter((d) => d.state !== 'off').map((d) => d.state).join(' ')})`);
  step(200); out.push(`10 s on, nothing came: ${F.deer.filter((d) => d.state !== 'off').map((d) => d.state).join(' ')}`);
  // a bear walking within earshot by day: scolds, and the hush
  F.reset(); F.spawnBear(true); F.bear.state = 'forage'; game.eco.hush = 0;
  let scolds = 0; const real = game.audio.scold; game.audio.scold = () => { scolds++; };
  const keep = F.bear; step(600); game.audio.scold = real;
  out.push(`a bear about for 30 s by day: ${scolds} scolds, hush ${game.eco.hush.toFixed(2)}, bear ${keep.state} at ${Math.hypot(keep.pos.x - P.x, keep.pos.z - P.z).toFixed(0)} m, note learnt: ${game.notes?.has('alarm')}`);
  F.reset();
  return out.join('\n');
});

// ---- a fire front walked toward a herd (flames put on the fire's own list by hand, so it is the same every run)
await run('fire', () => {
  const eco = game.eco, out = [], B = game.fire.burning;
  game.fauna.reset(); game.env.time = 0.3;
  const G = eco.groups.filter((g) => g.k === 'deer' && g.n > 0).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
  const x0 = G.x, z0 = G.z, n0 = G.n; G.live = false;
  let fx = G.x + 260, min = 1e9;
  for (let i = 0; i < 600; i++) {
    fx -= 0.7; B.clear();                                              // a front 300 m long, coming on at 0.7 m/s
    for (let k = -5; k <= 5; k++) B.set(k, { x: fx, z: z0 + k * 30, y: 0, flame: 1 });
    game.time += 1; const t = game.env.time; eco.update(1); game.env.time = t;
    min = Math.min(min, Math.abs(G.x - fx));
  }
  B.clear();
  out.push(`a front walked 420 m through where a herd stood: the herd went ${Math.hypot(G.x - x0, G.z - z0).toFixed(0)} m, was never nearer than ${min.toFixed(0)} m to the flames; ${n0} -> ${G.n} deer; killed by fire: ${eco.carcasses.filter((c) => c.by === 'fire').length}`);
  for (const c of [...eco.carcasses]) eco.drop(c);
  return out.join('\n');
});

// ---- saved and loaded
await run('save', () => {
  const eco = game.eco; eco.addCarcass('deer', 10, 10, 'flood');
  const j = JSON.stringify(eco.toJSON()), d = JSON.parse(j);
  return `the food web in a save: ${j.length} bytes, ${d.g.length} groups, ${d.c.length} carcasses, bag ${d.bag ? 'hung' : 'none'}`;
});

console.log('\n' + (logs.join('\n') || 'no errors'));
await browser.close();
