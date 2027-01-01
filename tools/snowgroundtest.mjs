// The snow as ground (src/game/snowground.js), and getting through a cold night with no matches.
// Ground: what the graphics card raises against what the game thinks it does, at a few thousand points; none in the water
// or the houses; fires, packs and graves clear of it; what you gather lying on it. Cold: the bow drill without luck, the snow
// hole, the leaves, what you are told.   PORT=5199 SEED=9009 node tools/snowgroundtest.mjs   (the dev server; OUT=dir photographs)
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch(), page = await browser.newPage({ viewport: { width: 1100, height: 650 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + (e.stack || '').split('\n')[1])); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 500)); });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} ${w}   ${d}`); };
await page.addInitScript(() => { navigator.getGamepads = () => []; });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=winter`);
await page.waitForFunction(() => window.game?.state === 'title' && game.warmed, null, { timeout: 120000 });
const ready = () => page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
const shot = async (n) => { if (E.OUT) { await page.waitForTimeout(700); await page.screenshot({ path: `${E.OUT}/snow_${n}.png` }); } };
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.lock = () => {}; game.settings.glance = false; const e = game.env; e.holdYear = true; e.nextWeather = 1e9; e.setWeatherTarget('clear'); Object.assign(e.weather, e.target); e.time = 0.45; e.front -= e.valleyTemp + 6; });
await ready(); await page.evaluate(() => { game.env.snowCover = 0; }); await shot('bare');
await page.evaluate(() => { game.env.snow.d.fill(1.5); game.env.snow.tally(); game.env.snow.send(); }); await page.waitForTimeout(600); await shot('deep');
const g = await page.evaluate(async () => {
  const { SNOW_RISE, G } = await import('/src/render/materials.js'), R = game.renderer, P = game.player.pos, SG = game.snowground, N = 64, X = 120;
  SG.t = 0; SG.update(1);
  const q = game.env.splash, Mesh = q.constructor, Mat = q.material.constructor, Geo = q.geometry.constructor, Att = q.geometry.attributes.position.constructor;
  const geo = new Geo(); geo.setAttribute('position', new Att(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mat = new Mat({ uniforms: { uSnow: G.uSnow, tSnow: G.tSnow, uMelt: G.uMelt }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `${SNOW_RISE}\nvoid main(){ float h = snowRise(vec2(${P.x.toFixed(4)}, ${P.z.toFixed(4)}) + (gl_FragCoord.xy / ${N}.0 - 0.5) * ${X}.0); gl_FragColor = vec4(floor(h * 255.0) / 255.0, fract(h * 255.0), 0.0, 1.0); }` });
  const m = new Mesh(geo, mat); m.frustumCulled = false; const scene = new game.scene.constructor(); scene.add(m);
  const anyRT = Object.values(game.post).find((v) => v?.isWebGLRenderTarget), rt = new anyRT.constructor(N, N), px = new Uint8Array(N * N * 4), was = R.getRenderTarget();
  R.setRenderTarget(rt); R.render(scene, game.camera); R.readRenderTargetPixels(rt, 0, 0, N, N, px); R.setRenderTarget(was);
  const real = SG.mask; SG.mask = () => 1; let worst = 0, hi = 0; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const h = px[(j * N + i) * 4] / 255 + px[(j * N + i) * 4 + 1] / 65025, x = P.x + ((i + 0.5) / N - 0.5) * X, z = P.z + ((j + 0.5) / N - 0.5) * X; worst = Math.max(worst, Math.abs(h - SG.top(x, z))); hi = Math.max(hi, h); } SG.mask = real;
  const W = WG.W(); let wet = 0, wetMax = 0, house = 0, houseMax = 0, land = 0, n = 0;
  for (const c of game.chunks.chunks.values()) { const t = c.data?.terr; if (!t?.snw) continue; for (let k = 0; k < t.snw.length; k += 3) { const x = t.pos[k * 3], z = t.pos[k * 3 + 2], s = t.snw[k] / 255, w = WG.waterAt(x, z); if (w && w.level > t.pos[k * 3 + 1] + 0.02) { wet++; wetMax = Math.max(wetMax, s); } else if (WG.inFootprint?.(x, z)) { house++; houseMax = Math.max(houseMax, s); } else { land += s; n++; } } }
  let picks = 0, low = 0; game.interactables.query(P.x, P.z, 70, (o) => { if (o.kind === 'pickup') { picks++; const c = game.chunks.chunks.get(o.id.split(',').slice(0, 2).join(',')), arr = o.src, packed = Math.floor(arr[o.index * 16 + 7]) / 15; if (Math.abs(packed - SG.mask(o.x, o.z)) > 0.05) low++; } });
  return { worst, hi, wet, wetMax, house, houseMax, land: land / n, picks, low, up: game.player.snowUp };
});
ok('the ground as drawn is the ground as walked', Number.isFinite(g.worst) && g.worst < 0.012 && g.hi > 0.3, `${(g.worst * 1000).toFixed(1)} mm apart at worst, up to ${(g.hi * 100).toFixed(0)} cm deep`);
ok('no snow stands in the water', g.wet > 20 && g.wetMax < 0.35, `${g.wet} corners, at most ${g.wetMax.toFixed(2)}`); ok('nor in a house', g.houseMax === 0, `${g.house} corners`);
ok('it stands nearly everywhere else', g.land > 0.6, g.land.toFixed(2)); ok('what you gather lies on it', g.picks > 5 && !g.low, `${g.picks} things, ${g.low} out of place`); ok('and you stand in it', g.up > 0.1, `${(g.up * 100).toFixed(0)} cm up`);

const c = await page.evaluate(() => {
  const g = game, P = g.player, st = P.stats, inv = g.inv, env = g.env, said = [], out = {}; g.toast = (m) => said.push(m); g.later = () => {}; g.frame = () => {};
  const kit = (o) => { for (const k of ['matches', 'chert', 'charcloth', 'hatchet', 'tinder', 'sticks', 'stone', 'cordage']) inv.remove(k, inv.count(k)); for (const k in o) inv.add(k, o[k]); g.work.sticks = inv.count('sticks'); g.work.wet = 0; P.torchLit = P.useLantern = false; };
  const spells = (o) => { let n = 0; g.hearthBoard = null; for (const f of g.fires) f.burn = 0; for (; n < 9 && !g.fires.some((f) => f.burn > 0); n++) { kit({ sticks: 6, stone: 3, tinder: 1, cordage: 1, ...o.kit }); g.work.wet = o.wet || 0; P.numb = o.numb ?? 0; st.energy = o.energy ?? 80; env.weather.rain = o.rain || 0; g.craft('bowdrill'); } env.weather.rain = 0; return n; };
  // (somewhere with room for a fire)
  env.snow.d.fill(0); env.snow.tally(); env.snow.send();
  out.good = Array.from({ length: 12 }, () => spells({})); out.cold = Array.from({ length: 12 }, () => spells({ numb: 1, energy: 25 }));
  kit({ sticks: 6, stone: 3, tinder: 1, cordage: 1 }); g.work.wet = 0.8; st.energy = 50; g.hearthBoard = null; for (const f of g.fires) f.burn = 0; g.craft('bowdrill'); out.wet = [st.energy, inv.count('sticks')];
  st.warmth = 20; P.numb = 1; out.warms = (() => { g.work.wet = 0; g.craft('bowdrill'); return [st.warmth, P.numb]; })(); for (const f of g.fires) f.burn = 0;
  // a winter's night with nothing: how long, standing still, walking, and with what can be done about it
  const last = (o) => { kit({}); g.godMode = false; P.dead = false; g.worn.clear(); P.wet = 0; P.stuffed = o.stuffed || 0; Object.assign(st, { warmth: 85, health: 100, energy: 80, hunger: 80, thirst: 80 }); env.front += -8 - env.valleyTemp; env.weather.wind = 0.6; const od = g.onDeath; g.onDeath = () => {}; g.env.time = 0.05; let t = 0; const x = P.pos.x, z = P.pos.z; for (; t < 2400 && st.health > 0; t++) { P.vel.set(o.run ? 6 : 0, 0, 0); g.updateStats(1); } g.onDeath = od; P.dead = false; P.vel.set(0, 0, 0); g.godMode = true; st.health = 100; return t; };
  said.length = 0; g.counselled = 0; g.counselT = 0; out.still = last({}); out.said = said.filter((s) => /cold is getting|freezing/.test(s)); out.leaves = last({ stuffed: 1 });
  env.snow.d.fill(1.5); env.snow.tally(); env.snow.send(); let a = 0; for (; a < 400 && g.snowground.why(); a++) { const r = 20 + a * 0.4, q = a * 2.4, x = P.pos.x + Math.cos(q) * r * 0.2, z = P.pos.z + Math.sin(q) * r * 0.2; P.pos.set(x, g.bareY(x, z), z); }
  st.energy = 50; g.craft('snowhole'); const H = g.snowground.holes[0]; out.dug = !!H; if (H) { P.pos.set(H.x, g.bareY(H.x, H.z), H.z); out.hole = last({}); out.save = JSON.stringify(g.snowground.toJSON()); P.pos.x -= 0; }
  return out;
});
ok('the bow drill, dry and fit: the first spell, every time', c.good.every((n) => n === 1), c.good.join(' ')); ok('numb and worn out: more, but it always comes', c.cold.every((n) => n >= 2 && n <= 3), c.cold.join(' '));
ok('soaked wood is refused before it costs you', c.wet[0] === 50 && c.wet[1] === 6); ok('and it warms you to do it', c.warms[0] > 25 && c.warms[1] < 0.95, c.warms.map((v) => v.toFixed(2)).join(' '));
ok('a bitter night with nothing leaves time to do something', c.still > 480 && c.still < 2400, `${(c.still / 60).toFixed(1)} min to live`); ok('you are told what, twice', c.said.length === 2, c.said.join(' | '));
ok('leaves buy time', c.leaves > c.still * 1.15, `${(c.leaves / 60).toFixed(1)} min`); ok('a snow hole keeps you', c.dug && c.hole >= 2400, `${(c.hole / 60).toFixed(0)} min and alive`);
console.log(logs.slice(0, 6).join('\n') || 'no errors'); await browser.close(); process.exit(bad || logs.length ? 1 : 0);
