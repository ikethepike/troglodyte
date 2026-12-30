// tools/directortest.mjs — the director: nothing out of nowhere. With the quiet it waits for cut short (PACE s),
// it should bring forward the next front (which shows itself in the sky as a prefront before any rain), send real
// animals across your way, and do nothing at all while you are hurt; the dice no longer roll weather or bears.
// PORT=5199 SEED=4242 PACE=20 node tools/directortest.mjs
import { launch } from './_launch.mjs';
const browser = await launch(), page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${process.env.SEED || 4242}&season=autumn`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.chunks.loadedFraction() > 0.9 && window.game.chunks.chunks.size > 12, null, { timeout: 120000 });
await page.evaluate((pace) => { game.newGame(); game.ui.hide(); game.settings.pace = pace; game.env.time = 0.3; window.__toasts = []; const t0 = game.toast.bind(game); game.toast = (m, b) => { window.__toasts.push(m); return t0(m, b); }; }, +(process.env.PACE || 20));
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
// so many seconds of the game's own time (a slow machine's run behind the clock on the wall), with nothing drawn
await page.evaluate(() => { game.post.render = () => {}; });
const played = async (s) => { const t = await page.evaluate(() => game.time); await page.waitForFunction((t) => game.time >= t, t + s, { timeout: 120000 }); };
// hurt: it holds off
await page.evaluate(() => { const P = game.player; P.stats.health = 30; game.dir = { quiet: 1e4, t: 0, log: [] }; });
await played(12);
ok(await page.evaluate(() => game.dir.log.length === 0), 'hurt, and nothing is sent your way');
// well again: what comes
await page.evaluate(() => { const P = game.player; P.stats.health = 100; P.stats.warmth = 90; game.dir.quiet = 1e4; });
const phases = [];
for (let i = 0; i < 18; i++) {
  await played(5);
  const r = await page.evaluate(() => { const P = game.player, st = P.stats; st.health = 100; st.warmth = 90; st.hunger = 90; st.thirst = 90; st.energy = 90; return { log: game.dir.log.slice(), ph: game.env.syn?.phase, rain: +game.env.weather.rain.toFixed(2), quiet: Math.round(game.dir.quiet) }; });
  phases.push(r.ph + (r.rain > 0.05 ? '+rain' : ''));
  if (i === 17) {
    console.log('nudges:', JSON.stringify(r.log));
    ok(r.log.length >= 2, `${r.log.length} nudges over a minute and a half of enforced quiet`);
    const fronts = r.log.filter((q) => q.k === 'front').length;
    if (fronts) { const first = phases.findIndex((p) => p !== 'fair'); ok(phases[first]?.startsWith('prefront') && !phases[first].includes('rain'), `a front brought on shows itself first: ${[...new Set(phases)].join(' → ')}`); }
  }
}
const toasts = await page.evaluate(() => window.__toasts);
ok(!toasts.some((t) => /sky opens|temperature falls like a stone|Thunder grumbles|You smell smoke\. Upwind|FLASH FLOOD/.test(t)), 'no weather, fire or flood out of the dice');
const lured = await page.evaluate(() => game.eco.groups.filter((G) => G.lure).map((G) => `${G.k} ${Math.round(Math.hypot(G.x - G.lure.x, G.z - G.lure.z))} m from its ground, ${Math.round(Math.hypot(G.lure.x - game.player.pos.x, G.lure.z - game.player.pos.z))} m from you`));
console.log('lured:', lured.join('; ') || 'none');
// the front, on its own: with no animal to send, the director can only bring the weather on. It must show
// itself in the sky first (the prefront: mares' tails, a ring round the sun) before any rain falls.
{
  await page.evaluate(() => { const g = game, env = g.env; g.eco.lure = () => null; g.slides.soil = 0; env.nextWeather = 0; env.syn = { phase: 'fair', t: 0, dur: 2000, strength: 0.8 }; Object.assign(env.weather, { rain: 0, storm: 0 }); g.dir.quiet = 1e4; g.dir.log = []; });
  const seen = [];
  for (let i = 0; i < 90; i++) { // (it is one of the things it may pick, every ten seconds: give it the time to)
    await played(2.5);
    const r = await page.evaluate(() => { const P = game.player, st = P.stats; st.health = 100; st.warmth = 90; st.energy = 90; return { ph: game.env.syn.phase, rain: +game.env.weather.rain.toFixed(2), cirrus: +(game.env.cirrus ?? game.env.ahead ?? 0).toFixed(2), log: game.dir.log.map((q) => q.k) }; });
    seen.push(r.ph + (r.rain > 0.05 ? '+rain' : ''));
    if (r.ph === 'warmfront' || r.ph === 'coldfront') break;
  }
  const brought = await page.evaluate(() => game.dir.log.some((q) => q.k === 'front'));
  const firstNotFair = seen.findIndex((p) => !p.startsWith('fair'));
  ok(brought && firstNotFair >= 0 && seen[firstNotFair] === 'prefront', `the front brought on comes in the sky first: ${[...new Set(seen)].join(' → ')}`);
  ok(!seen.slice(0, Math.max(0, seen.indexOf('warmfront'))).some((p) => p.includes('rain')), 'no rain before the warm front');
}
ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
