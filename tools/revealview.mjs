// tools/revealview.mjs — the look-out's reveal, photographed. Puts you at the top of the nearest climbable conifer,
// facing the most country, and steps the look-out by hand (a thirtieth of a second at a time, however slow the machine):
// held still, then turning (TURN=0: not). SITE=lookout: from the height of a fire tower, beside it. SCALE=0.5: as a slow machine draws it. PORT=5199 SEED=4242 OUT=dir W=640 H=360 TIME=0.45 AT=0.3,0.7,1.2,2,3,6 node tools/revealview.mjs
import { launch } from './_launch.mjs';
const { OUT = '.', PORT = 5199, SEED = 4242, W = 640, H = 360, TIME = 0.45, SEASON = 'autumn', AT = '0.3,0.7,1.2,2,3,6', TURN = 3, SITE = '', SCALE = 1 } = process.env;
const browser = await launch(), page = await browser.newPage({ viewport: { width: +W, height: +H } });
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text().slice(0, 800)); });
await page.goto(`http://localhost:${PORT}/?seed=${SEED}&season=${SEASON}`);
await page.waitForFunction(() => window.game?.state === 'title' && game.chunks.loadedFraction() > 0.9 && game.chunks.chunks.size > 12, null, { timeout: 240000 });
const at = await page.evaluate(([time, site, scale]) => {
  game.newGame(); game.ui.hide(); game.locked = true; game.env.holdYear = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.time = time; Object.assign(game.env.weather, { fog: 0, rain: 0 });
  const P = game.player, set = game.post.setScale; set.call(game.post, scale); game.post.setScale = () => {}; game.hideVM = true;
  let best = null, bd = 1e9; const T = site && WG.W().sites.find((q) => q.kind === site);
  if (T) best = { x: T.x + 9, z: T.z, h: 22, t: site };
  if (!T) game.colliders.query(P.pos.x, P.pos.z, 600, (c) => { if (c.kind === 2 && c.climb && game.nav.topsWoods(c)) { const d = Math.hypot(c.x - P.pos.x, c.z - P.pos.z); if (d < bd) { bd = d; best = c; } } });
  if (!best) return null;
  P.spawn(best.x + 1.2, best.z, 0);
  const eye = P.pos.y + best.h - 2.5; let yaw = 0, most = -1;
  for (let i = 0; i < 24; i++) { const y = i / 24 * Math.PI * 2; let n = 0; for (let r = -8; r <= 8; r++) game.nav.ray(P.pos.x, P.pos.z, eye, r * 0.07 - y, 2400, () => n++); if (n > most) { most = n; yaw = y; } }
  // from here on the look-out and its wash move only when told to
  const look = game.updateLook, wash = game.nav.updateWash; game.updateLook = game.nav.updateWash = () => {};
  window.run = (secs, turn = 0) => { for (let i = 0; i < Math.round(secs * 30); i++) { P.yaw += turn / 30; look.call(game, 1 / 30); wash.call(game.nav, 1 / 30); } };
  return { yaw, tree: best.t };
}, [+TIME, SITE, +SCALE]);
if (!at) { console.log('no tree to climb'); await browser.close(); process.exit(1); }
await page.waitForTimeout(2000);
await page.evaluate(([yaw, tower]) => { game.glance = null; game.lookOut(tower); if (tower) Object.defineProperty(game.player, 'liftY', { get: () => 20, set() {} }); game.climbswim.free(); for (let i = 0; i < 900 && game.look.phase !== 'top'; i++) run(1 / 30); game.player.yaw = yaw; game.player.pitch = -0.08; game.nav.seen.fill(0); }, [at.yaw, !!SITE]);
await page.addStyleTag({ content: '#hud, #hud * { visibility: hidden !important; }' });
const shot = async (name) => { await page.evaluate(() => new Promise((r) => { let n = 3; const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); })); await page.screenshot({ path: `${OUT}/${name}.png` }); };
await page.waitForTimeout(+(process.env.SETTLE || 4000)); await shot('still_0'); // (the woods in, the eye adapted)
let t = 0;
for (const a of AT.split(',').map(Number)) { await page.evaluate((s) => run(s), a - t); t = a; await shot(`still_${a}`); }
for (let i = 1; i <= +TURN; i++) { await page.evaluate(() => run(0.5, 0.9)); await shot(`turn_${i}`); }
console.log(errs.length ? errs.slice(0, 4).join('\n') : 'no errors', at);
await browser.close();
