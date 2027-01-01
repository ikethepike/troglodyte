// A blizzard and what it leaves: the lull, the gust, by a house, at dusk with the torch, and the morning after; and that no
// snow stands inside the house.   PORT=5199 SEED=9009 OUT=dir node tools/blizzardview.mjs
import { launch } from './_launch.mjs';
const E = process.env, browser = await launch(), page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 300)); });
await page.addInitScript(() => { navigator.getGamepads = () => []; });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=winter`);
await page.waitForFunction(() => window.game?.state === 'title' && game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; game.lock = () => {}; game.settings.glance = false; game.env.holdYear = true; });
const settle = async () => { await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(900); };
const sky = (k, time, deep, gust, plaster) => page.evaluate(([k, time, deep, gust, plaster]) => { const e = game.env; e.nextWeather = 1e9; e.setWeatherTarget(k); Object.assign(e.weather, e.target); e.time = time; e.front += -8 - e.valleyTemp; if (deep != null) { e.snow.d.fill(deep); e.snow.tally(); e.snow.send(); } Object.defineProperty(e, 'gust', { configurable: true, get: () => gust, set() {} }); window.__pl = plaster; }, [k, time, deep, gust, plaster]);
const shot = async (n) => { await page.evaluate(async () => { const { G } = await import('/src/render/materials.js').catch(() => ({})); if (G) G.uPlaster.value.z = window.__pl; }); await page.waitForTimeout(500); await page.screenshot({ path: `${E.OUT}/bz_${n}.png` }); };
await sky('blizzard', 0.45, 0.9, 0.05, 0.6); await settle(); await shot('lull');
await sky('blizzard', 0.45, 0.9, 0.9, 0.6); await shot('gust');
await page.evaluate(() => { const w = game.env.airWind; game.player.yaw = Math.atan2(-w.x, -w.y); }); await sky('clear', 0.45, 1.3, 0, 1); await shot('after');
const inside = await page.evaluate(() => { const b = game.structures.list?.find?.((s) => s.kind === 'building') || WG.W().sites.find((s) => s.kind === 'homestead' || s.kind === 'cabin' || s.kind === 'ghosttown'); const s = WG.W().sites.find((s) => ['homestead', 'cabin', 'ghosttown', 'town'].includes(s.kind)); const P = game.player; window.__s = s; P.spawn(s.x + 13, s.z + 13, Math.atan2(13, 13)); return s.kind; });
await sky('clear', 0.44, 1.5, 0, 1); await settle(); await shot('house');
const r = await page.evaluate(() => { const g = game; let n = 0, bad = 0; const p = g.player.pos; for (const R of g.indoors?.items?.() || []) void R; for (let x = p.x - 45; x < p.x + 45; x += 0.5) for (let z = p.z - 45; z < p.z + 45; z += 0.5) { const s = g.surfaceInfo(x, z, g.bareY(x, z) + 1.2); if (!s.onFloor) continue; n++; const over = g.bareY(x, z) + g.snowground.top(x, z) - s.ground; if (over > 0.15) // (a low step outdoors goes under, and should)
    { bad++; (window.__o ||= []).push([+(x - __s.x).toFixed(1), +(z - __s.z).toFixed(1), +over.toFixed(2), +(s.ground - g.bareY(x, z)).toFixed(2), +g.env.indoor]); } } return [n, bad, window.__o]; });
console.log(`by the ${inside}: ${r[0]} points of floor, snow through ${r[1]} of them ${r[1] ? JSON.stringify(r[2]) : ''}`);
await sky('blizzard', 0.78, 1.0, 0.5, 0.8); await page.evaluate(() => { game.hotbar.select('torch', true); game.player.torchLit = true; }); await shot('dusk');
console.log(logs.join('\n') || 'no errors'); await browser.close(); process.exit(r[1] > 0 || !r[0] || logs.length ? 1 : 0);
