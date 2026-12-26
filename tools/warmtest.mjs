// Nothing is compiled as you walk (main.js, warmUp): the shader programs there are at the title, and any new one after,
// at the houses with the most growing on them, under canes and cattails, by water, up high, in each season.
//   PORT=5199 SEED=9009 node tools/warmtest.mjs
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch(), page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const logs = []; page.on('pageerror', (e) => logs.push(e.message));
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=summer`);
await page.waitForFunction(() => window.game && game.state === 'title' && game.warmed, null, { timeout: 240000 });
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
const made = await page.evaluate(() => { window.__had = new Set(game.renderer.info.programs.map((p) => p.cacheKey)); window.fresh = () => { const L = game.renderer.info.programs.filter((p) => !__had.has(p.cacheKey)).map((p) => p.cacheKey); L.forEach((k) => __had.add(k)); return L; }; const own = game.overgrowth.own; game.newGame(); game.ui.hide(); game.godMode = true; game.eventT = 1e9; return { n: __had.size, own: !!own, kept: own === game.overgrowth.own }; });
ok('the vines\' shapes are made before you start, and kept', made.own && made.kept, `${made.n} programs at the title`);
const spots = await page.evaluate(() => { const O = game.overgrowth, P = game.player.pos, L = [['the start', P.x, P.z]], seen = [];
  const S = []; game.structures.near(0, 0, 1e5, (s) => { S.push([O.amount(s), s]); }); S.sort((a, b) => b[0] - a[0]); for (const [k, s] of S.slice(0, 3)) L.push([`a house grown over (${k.toFixed(2)})`, s.center.x + s.radius + 5, s.center.z, s.center.x, s.center.z]);
  let wet = null, high = null, hh = -1e9; for (let i = 0; i < 6000; i++) { const x = (Math.random() - 0.5) * 3600, z = (Math.random() - 0.5) * 3600; if (game.waterAt(x, z)) { if (!wet) wet = [x + 6, z]; continue; } const h = WG.height(x, z); if (h > hh) { hh = h; high = [x, z]; } } if (wet) L.push(['by water', ...wet]); L.push(['the top', ...high]); return L; });
const visit = async (name, x, z, lx, lz) => {
  await page.evaluate(([x, z, lx, lz]) => { const P = game.player; P.spawn(x, z, lx === undefined ? 0 : Math.atan2(-(lx - x), -(lz - z))); window.__t = performance.now(); }, [x, z, lx, lz]);
  await page.waitForFunction(() => performance.now() - __t > 2500 && game.chunks.loadedFraction() > 0.9 && !game.overgrowth.job, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => ({ f: fresh(), vine: [...game.overgrowth.pools].reduce((n, [, q]) => n + (q.mesh?.visible && /vine/.test(q.mesh.material.customProgramCacheKey()) ? q.n : 0), 0) })); vines += r.vine;
  ok(name, !r.f.length, `${r.vine} sprays of vine` + r.f.map((k) => '\n        ' + k.slice(0, 12) + '…' + k.slice(-60)).join(''));
};
let vines = 0; for (const s of spots) await visit(...s);
// (what throws a shadow, of every kind, whether or not one stood where you began)
const casts = await page.evaluate(() => { const out = []; for (const [, L] of game.chunks.pool.casts) { const k = L.mesh?.customDepthMaterial?.customProgramCacheKey?.(); if (k && !out.includes(k)) out.push(k); } return out; });
for (const [se, fr] of [['autumn', 0.7], ['winter', 0.5], ['spring', 0.4]]) { await page.evaluate(([s, f]) => { game.env.setSeason(s, f); game.season = s; }, [se, fr]); await visit(`the same house in ${se}`, ...spots[1].slice(1)); }
ok('there were vines to see', vines > 0, `${vines}; casters: ${casts.join(' ')}`);
ok('no errors', !logs.length, logs.slice(0, 3).join(' | '));
await browser.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
