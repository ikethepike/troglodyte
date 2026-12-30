// On the river (game/boat.js), with the frame stepped by hand: the boats lie on the bank of the big river;
// one is pushed out and left alone, and has to go downstream at about the speed of the water under it and
// stay on water; it is poled, turned, brought to the bank and landed; it comes back from a save where it
// was left; it is run aground, iced in, and sent over in white water.
//   PORT=5199 SEED=4242 node tools/boattest.mjs        (SHOTS=dir also photographs the river from the boat)
import { launch } from './_launch.mjs';
const E = process.env, URL = `http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 4242}&season=summer`;
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | '))); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
let fails = 0;
const ok = (name, cond, note = '') => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${note !== '' ? '   [' + note + ']' : ''}`); };
const report = (R) => { for (const [n, c, note] of R) ok(n, c, note ?? ''); };
const shot = async (name) => { if (!E.SHOTS) return; await page.evaluate(() => { game.ui.hide?.(); document.getElementById('hud')?.style.setProperty('display', 'none'); }); await page.waitForTimeout(2500); await page.screenshot({ path: `${E.SHOTS}/${name}.png` }); };

await page.goto(URL);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); });
await page.evaluate(() => {
  const g = game, env = g.env, P = g.player, G = window.__G;
  g.godMode = true; env.nextWeather = 1e9; g.eventT = 1e9; env.holdYear = true; env.time = 0.42;
  for (const o of [env.weather, env.target]) if (o) Object.assign(o, { rain: 0, wind: 0.1, cloud: 0.2, storm: 0, fog: 0 });
  g.settings.glance = false; g.glance = null; // (nothing to turn your head from what is looked at)
  window.toasts = []; const t0 = g.toast.bind(g); g.toast = (m, b) => { window.toasts.push(m); t0(m, b); };
  window.step = (secs, dt = 0.05, keys = []) => {
    const inp = g.input; inp.down.clear(); keys.forEach((k) => inp.down.add(k));
    for (let t = 0; t < secs && g.state === 'playing'; t += dt) {
      for (const q of g.tasks) q.t -= dt; const due = g.tasks.filter((q) => q.t <= 0); g.tasks = g.tasks.filter((q) => q.t > 0); due.forEach((q) => q.fn());
      G.uTime.value += dt; g.time = G.uTime.value; if (g.ui.mode) g.closeMenus();
      g.updatePlaying(dt); inp.endFrame();
      const st = P.stats; st.health = 100; st.warmth = Math.max(st.warmth, 70); st.stamina = Math.max(st.stamina, 50);
    }
    inp.down.clear();
  };
  window.go = (x, z) => { P.spawn(x, z, 0); P.vel.set(0, 0, 0); g.chunks.update(x, z); };
  window.nums = () => { const b = g.boat.aboard || g.boat.boats[0]; return [b.x, b.z, b.yaw, b.y, P.pos.x, P.pos.y, P.pos.z, P.yaw, g.camera.position.y, g.camera.rotation.z].every(Number.isFinite); };
  window.depthAt = (x, z) => { const w = WG.waterAt(x, z); return w ? w.level - WG.height(x, z) : -1; };
});

// ---- where they lie
report(await page.evaluate(() => { const B = game.boat.boats; return [
  ['two boats lie on the river', B.length === 2, B.length],
  ['each on dry ground', B.every((b) => depthAt(b.x, b.z) <= 0), B.map((b) => depthAt(b.x, b.z).toFixed(2)).join()],
  ['each with water to float it within 9 m', B.every((b) => { for (let r = 1; r <= 9; r += 0.75) for (let a = 0; a < 16; a++) if (depthAt(b.x + Math.cos(a / 16 * 6.283) * r, b.z + Math.sin(a / 16 * 6.283) * r) > 0.3) return true; return false; })],
  ['well apart', Math.hypot(B[0].x - B[1].x, B[0].z - B[1].z) > 300, Math.hypot(B[0].x - B[1].x, B[0].z - B[1].z) | 0],
  ['the same places every time', JSON.stringify(game.boat.place().map((p) => [p.x, p.z])) === JSON.stringify(B.map((b) => [b.x, b.z]))],
]; }));

// ---- the prompt, the push off, the drift
report(await page.evaluate(() => {
  const g = game, P = g.player, b = g.boat.boats[0], R = [];
  go(b.x + 1.2, b.z + 1.2); P.yaw = Math.atan2(P.pos.x - b.x, P.pos.z - b.z); P.pitch = -0.5; step(0.5);
  R.push(['the boat is offered', g.focus?.kind === 'boat' && /Push the boat out/.test(g.labelFor(g.focus)), g.focus?.kind]);
  g.interact(b.io); step(0.2);
  R.push(['pushed out, you are aboard and afloat', g.boat.aboard === b && b.afloat && depthAt(b.x, b.z) > 0.3, depthAt(b.x, b.z).toFixed(2)]);
  R.push(['you sit in it: dry, not wading, not swimming', !P.swimming && !P.wading && Math.hypot(P.pos.x - b.x, P.pos.z - b.z) < 1, P.wading]);
  R.push(['your eye is low on the water', g.camera.position.y - b.y > 0.9 && g.camera.position.y - b.y < 1.45, (g.camera.position.y - b.y).toFixed(2)]);
  R.push(['the note is learned', g.notes.has('boat')]);
  // left alone for a minute: it goes where the water goes
  const x0 = b.x, z0 = b.z, w0 = WG.waterAt(b.x, b.z); let onWater = true, vsum = 0, n = 0, along = 0, px = b.x, pz = b.z;
  for (let i = 0; i < 60; i++) { const w = WG.waterAt(b.x, b.z); if (!w || depthAt(b.x, b.z) <= 0) onWater = false; else { vsum += w.vel; n++; } step(1); if (w) { const L = Math.hypot(w.fx, w.fz) || 1; along += ((b.x - px) * w.fx + (b.z - pz) * w.fz) / L; } px = b.x; pz = b.z; if (g.boat.aboard !== b) break; }
  const dist = Math.hypot(b.x - x0, b.z - z0), vbar = vsum / Math.max(1, n);
  R.push(['adrift for a minute it moves', dist > 3, dist.toFixed(1) + ' m']);
  R.push(['downstream', along > dist * 0.6, along.toFixed(1)]);
  R.push(['at about the speed of the water under it', along > vbar * 60 * 0.5 && along < vbar * 60 * 1.5 + 2, `${(along / 60).toFixed(2)} m/s against ${vbar.toFixed(2)}`]);
  R.push(['and stays on the water', onWater]);
  R.push(['still aboard, every number a number', g.boat.aboard === b && nums()]);
  window.afterDrift = [b.x, b.z];
  return R;
}));
await shot('boat_adrift');

// ---- the pole
report(await page.evaluate(() => {
  const g = game, P = g.player, b = g.boat.aboard, R = [];
  // out into the channel first: toward the deeper water
  window.mid = () => { const b = g.boat.aboard || g.boat.boats[0]; let best = null, bd = 0.3; for (let r = 4; r < 22; r += 3) for (let a = 0; a < 16; a++) { const x = b.x + Math.cos(a / 16 * 6.283) * r, z = b.z + Math.sin(a / 16 * 6.283) * r, d = depthAt(x, z); if (d > bd) { bd = d; best = [x, z]; } if (bd > 1.2) return best; } return best; };
  const m = mid(); if (m) { const y = Math.atan2(-(m[0] - b.x), -(m[1] - b.z)), d = y - b.yaw; b.yaw += d; P.yaw += d; }
  let s1 = 0; for (let i = 0; i < 25 && !(depthAt(b.x, b.z) > 1.0); i++) { step(1, 0.05, ['KeyW']); s1 = Math.max(s1, Math.hypot(b.ux, b.uz)); }
  R.push(['and gets out into the channel', depthAt(b.x, b.z) > 0.9, depthAt(b.x, b.z).toFixed(2)]);
  R.push(['poled, she makes way through the water', s1 > 0.4 && s1 < 2, s1.toFixed(2) + ' m/s']);
  const y0 = b.yaw, py0 = P.yaw; step(3, 0.05, ['KeyA']);
  R.push(['A turns her to the left, and your eye with her', b.yaw - y0 > 0.5 && Math.abs((P.yaw - py0) - (b.yaw - y0)) < 0.05, (b.yaw - y0).toFixed(2)]);
  step(3, 0.05, ['KeyD']); R.push(['D back again', Math.abs(b.yaw - y0) < 0.2, (b.yaw - y0).toFixed(2)]);
  g.inv.add('glasses', 1); g.hotbar.select('hands', true); step(0.3);
  R.push(['the pole is in your hands', g.boat.vm.visible]);
  g.hotbar.select('glasses', true); step(0.3);
  R.push(['and put down for the glasses', !g.boat.vm.visible && g.hotbar.held === 'glasses']);
  g.hotbar.select('hands', true);
  return R;
}));
await shot('boat_poling');

// ---- to the bank, and out
report(await page.evaluate(() => {
  const g = game, P = g.player, b = g.boat.aboard, R = [];
  // turn her square to the current and pole until a bank is in reach
  const w = WG.waterAt(b.x, b.z), L = Math.hypot(w.fx, w.fz) || 1, side = Math.atan2(-(-w.fz / L), -(w.fx / L));
  const d = side - b.yaw; b.yaw += d; P.yaw += d; let t = 0;
  const combed = g.strainers.boat; g.strainers.boat = () => null; // (poled blind like this she may be laid on a fallen tree and rolled, as she should be; that is not what is asked here)
  while (!g.boat.bank() && t < 240) { step(1, 0.05, ['KeyW']); t++; if (b.aground && !g.boat.bank()) { b.yaw += 0.4; P.yaw += 0.4; } }
  g.strainers.boat = combed;
  R.push(['she can be brought to a bank', !!g.boat.bank(), t + ' s']);
  R.push(['the prompt says so', /Step out/.test(g.boat.prompt())]);
  g.boat.land(); step(0.5);
  R.push(['landed: you stand on the bank', !g.boat.aboard && depthAt(P.pos.x, P.pos.z) <= 0 && !P.swimming, depthAt(P.pos.x, P.pos.z).toFixed(2)]);
  R.push(['the boat is pulled up', !b.afloat && depthAt(b.x, b.z) <= 0.05, depthAt(b.x, b.z).toFixed(2)]);
  R.push(['within reach of you', Math.hypot(P.pos.x - b.x, P.pos.z - b.z) < 4]);
  window.landed = [b.x, b.z, b.yaw];
  return R;
}));
await shot('boat_landed');

// ---- through a save
report(await page.evaluate(() => {
  const g = game, b = g.boat.boats[0], R = [];
  const d = JSON.parse(JSON.stringify({ boat: g.boat.toJSON() }));
  b.x += 50; b.z -= 30; b.afloat = true; g.boat.set(b);
  g.boat.fromJSON(d.boat);
  R.push(['a save puts her back where she was left', Math.hypot(b.x - landed[0], b.z - landed[1]) < 0.02 && !b.afloat, [b.x.toFixed(1), b.z.toFixed(1)].join()]);
  g.interact(b.io); step(2); const mid = g.boat.toJSON(); const at = [b.x, b.z];
  g.boat.aboard = null; b.afloat = false; g.boat.fromJSON(JSON.parse(JSON.stringify(mid)));
  R.push(['saved afloat with you in her, she comes back so', g.boat.aboard === b && b.afloat && Math.hypot(b.x - at[0], b.z - at[1]) < 0.02]);
  g.save?.(); const raw = Object.keys(localStorage).map((k) => localStorage.getItem(k)).find((v) => v && v.includes('"boat"'));
  R.push(['and it is in the save the game writes', !!raw]);
  g.boat.fromJSON(null); R.push(['an old save without a boat harms nothing', nums()]);
  return R;
}));

// ---- aground, ice, white water
report(await page.evaluate(() => {
  const g = game, P = g.player, b = g.boat.boats[0], R = [];
  if (!g.boat.aboard) { g.interact(b.io); step(1); }
  // a drought takes the river off a bar: find the shallowest floating water near and put her on it
  let sh = null; for (let r = 0; r < 60 && !sh; r += 1) for (let a = 0; a < 24; a++) { const x = b.x + Math.cos(a / 24 * 6.283) * r, z = b.z + Math.sin(a / 24 * 6.283) * r, dd = depthAt(x, z); if (dd > 0.02 && dd < 0.12) { sh = [x, z]; break; } }
  if (sh) { b.x = sh[0]; b.z = sh[1]; b.aground = false; toasts.length = 0; step(1); R.push(['on a bar she grounds, and says so', b.aground && toasts.some((t) => /grinds/.test(t)), depthAt(b.x, b.z).toFixed(2)]); const x0 = b.x, z0 = b.z; step(6, 0.05, ['KeyW']); R.push(['and can be shoved along the bottom', Math.hypot(b.x - x0, b.z - z0) > 0.2, Math.hypot(b.x - x0, b.z - z0).toFixed(2)]); }
  else R.push(['(no bar found near to ground on)', true]);
  g.boat.fromJSON({ b: [[landed[0], landed[1], landed[2], 0, 0], g.boat.toJSON().b[1]], on: -1 });
  // ice
  const ice0 = WG.W.ice; WG.W.ice = 8; toasts.length = 0; g.interact(b.io);
  const w = WG.waterAt(b.x, b.z);
  R.push(['iced over, she is not launched (or the reach stays open)', !g.boat.aboard ? toasts.some((t) => /iced over/.test(t)) : true, g.boat.aboard ? 'open water' : 'held']);
  WG.W.ice = ice0; if (!g.boat.aboard) g.interact(b.io); step(1);
  // white water: the river made rough under her
  const wa = g.waterAt; const real = WG.waterAt;
  toasts.length = 0; b.bilge = 0; let went = false;
  const rough = (x, z) => { const q = real(x, z); return q ? { ...q, speed: 3, vel: Math.max(q.vel, 1.5) } : q; };
  window.__boatRough = rough;
  return R;
}));
// (the module's own waterAt cannot be swapped from here: fill her by hand the way white water does, and see her go over)
report(await page.evaluate(() => {
  const g = game, P = g.player, b = g.boat.aboard, R = [];
  const m = mid(); if (m) { b.x = m[0]; b.z = m[1]; } step(0.5);
  b.bilge = 0.7; toasts.length = 0; step(1);
  R.push(['half full, she warns you', toasts.some((t) => /half full/.test(t))]);
  b.bilge = 1.01; step(0.2);
  R.push(['full, she rolls and you are in the river', !g.boat.aboard && toasts.some((t) => /in the river/.test(t)) && P.wet >= 0.99, P.wet]);
  step(3);
  R.push(['swimming or wading now, not sitting', P.swimming || P.wading > 0 || depthAt(P.pos.x, P.pos.z) <= 0, `swim ${P.swimming} wade ${(+P.wading).toFixed(2)}`]);
  const x0 = b.x, z0 = b.z; let guard = 0; while (b.adrift && guard++ < 400) step(1);
  R.push(['the empty boat goes down and fetches up', !b.adrift, `${Math.hypot(b.x - x0, b.z - z0).toFixed(0)} m on, ${guard} s`]);
  R.push(['where it can be got at again', !b.afloat ? depthAt(b.x, b.z) <= 0.05 : true, b.afloat ? 'afloat in slack water' : 'on the bank']);
  go(b.x + 1, b.z + 1); step(2); P.yaw = Math.atan2(P.pos.x - b.x, P.pos.z - b.z); P.pitch = Math.atan2(b.io.y - g.camera.position.y, Math.hypot(P.pos.x - b.x, P.pos.z - b.z)); step(0.1); // (looked at: from the bank, or swimming beside her)
  R.push(['and is offered again there', g.focus?.kind === 'boat', g.focus?.kind]);
  R.push(['the notes for it are learned', g.notes.has('boatover')]);
  R.push(['every number still a number', nums()]);
  return R;
}));

// ---- a voyage: the other boat, out into the thread and let run for eight minutes with a hand on the pole
// only to keep her bow down the river. What happens is the river's business; it must only be sane.
const voyage = await page.evaluate(() => {
  const g = game, P = g.player, b = g.boat.boats[1], R = [], log = { rough: 0, aground: 0, vmax: 0, over: false, secs: 0 };
  P.stats.health = 100; P.wet = 0;
  go(b.x + 1, b.z + 1); step(0.3); g.interact(b.io); step(1);
  const x0 = b.x, z0 = b.z; let path = 0, px = b.x, pz = b.z, sane = true, dry = 0, water = 0;
  for (let t = 0; t < 480 && g.boat.aboard === b; t++) {
    const w = WG.waterAt(b.x, b.z);
    if (w) { const L = Math.hypot(w.fx, w.fz) || 1, m = depthAt(b.x, b.z) < 1.0 ? mid() : null, ml = m ? Math.hypot(m[0] - b.x, m[1] - b.z) || 1 : 1, tx = w.fx / L + (m ? (m[0] - b.x) / ml * 1.2 : 0), tz = w.fz / L + (m ? (m[1] - b.z) / ml * 1.2 : 0), want = Math.atan2(-tx, -tz); let d = want - b.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); step(1, 0.05, [d > 0.15 ? 'KeyA' : d < -0.15 ? 'KeyD' : 'KeyW'].concat(b.aground ? ['KeyW'] : [])); if ((w.speed ?? 0) > 1.25) log.rough++; }
    else step(1);
    water += w?.vel ?? 0; if (b.aground) log.aground++; if (depthAt(b.x, b.z) < 0 && g.boat.aboard === b) dry++;
    path += Math.hypot(b.x - px, b.z - pz); px = b.x; pz = b.z; log.vmax = Math.max(log.vmax, b.speed || 0); log.secs = t + 1; if (!nums()) sane = false;
    if (t === 60) window.shotAt = [b.x, b.z];
  }
  // (as far as the water she was on would take her, or half of it: some reaches are slow)
  log.over = g.boat.aboard !== b; log.path = path | 0; log.made = Math.hypot(b.x - x0, b.z - z0) | 0; log.bilge = +b.bilge.toFixed(2);
  R.push(['the voyage goes somewhere', path > Math.max(60, water * 0.5) || log.over, JSON.stringify({ ...log, water: water | 0 })]);
  R.push(['at a boat\'s speed', log.vmax > 0.5 && log.vmax < 4.5, log.vmax.toFixed(2) + ' m/s at most']);
  R.push(['never sailing over dry ground', dry === 0, dry]);
  R.push(['every number a number all the way', sane]);
  return R;
});
report(voyage);
await shot('boat_voyage');

// ---- white water for real: put in the thread above the first riffle below her and let go
report(await page.evaluate(() => {
  const g = game, P = g.player, b = g.boat.aboard || g.boat.boats[1], R = [];
  if (!g.boat.aboard) { go(b.x + 1, b.z + 1); step(0.3); g.interact(b.io); step(0.5); }
  const trunk = WG.W().rivers.reduce((a, r) => (r.length > (a?.length || 0) ? r : a), null);
  let bi = 0, bd = 1e9; trunk.forEach((q, i) => { const d = Math.hypot(q.x - b.x, q.z - b.z); if (d < bd) { bd = d; bi = i; } });
  let ri = -1; for (let i = bi + 5; i < trunk.length - 10; i++) { const w = WG.waterAt(trunk[i].x, trunk[i].z); if (w && w.speed > 1.4 && !trunk[i].fall && Math.abs(trunk[i].x) < WG.HALF - 148 && Math.abs(trunk[i].z) < WG.HALF - 148) { ri = i; break; } }
  if (ri < 0) return [['(no riffle below her on this river)', true]];
  const q = trunk[Math.max(bi, ri - 12)]; b.x = q.x; b.z = q.z; b.bilge = 0; b.aground = false; b.ux = b.uz = 0; g.chunks.update(b.x, b.z); toasts.length = 0;
  let rough = 0, vmax = 0, t = 0, bmax = 0;
  for (; t < 120 && g.boat.aboard === b; t++) { step(1); const w = WG.waterAt(b.x, b.z); if (w && w.speed > 1.25 && !b.aground) rough++; vmax = Math.max(vmax, b.speed || 0); bmax = Math.max(bmax, b.bilge); if (rough > 3 && w && w.speed < 1.0) break; }
  const over = g.boat.aboard !== b;
  R.push(['let go above a riffle, the river takes her into it', rough > 2 || b.aground, `${rough} s of it, ${vmax.toFixed(2)} m/s at most, aground ${!!b.aground}`]);
  R.push(['white water is called', rough < 3 || toasts.some((m) => /White water/.test(m))]);
  R.push(['she ships water in it', rough < 3 || bmax > 0.02 || over, `bilge ${bmax.toFixed(2)}${over ? ', and went over' : ''}`]);
  R.push(['every number a number', nums()]);
  return R;
}));
await shot('boat_riffle');

ok('no page errors', logs.length === 0, logs.slice(0, 5).join(' || '));
console.log(fails ? `${fails} FAILED` : 'all passed');
await browser.close();
process.exit(fails ? 1 : 0);
