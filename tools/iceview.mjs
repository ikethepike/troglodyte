// The ice, by kind of water and by how thick it is: each view at eye height on the shore, looking out over it.
// (one place to a process is quickest: ONLY=lake & ONLY=mill & ...) SIZE=1280x720
//   SEED=4242 OUT=dir [ICE=12] [SNOW=0.3] [ONLY=lake,hole,far,quarry,mill,beaver,creek,brook,river] [TIME=0.45] node tools/iceview.mjs
import { launch } from './_launch.mjs';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242, ICES = (process.env.ICE || '12').split(',').map(Number), SNOW = +(process.env.SNOW ?? 0.3), TIME = +(process.env.TIME || 0.45);
const [WD, HT] = (process.env.SIZE || '1280x720').split('x').map(Number);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: WD, height: HT } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 1500)); });
await page.goto(`http://localhost:${process.env.PORT || 5199}/?seed=${SEED}&season=winter`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 240000 });
// where to stand, and what to look at: for each, the nearest dry ground to a spot on the water, a little back from it
const views = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.hideVM = true;
  const W = WG.W(), out = [];
  const see = (name, x, z, back) => {
    let best = null;
    for (let a = 0; a < 6.28; a += 0.2) for (let d = 2; d < back; d += 1) { const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (!WG.waterAt(px, pz)) { if (!best || (back < 10 ? d < best.d : d > best.d)) best = { x: px, z: pz, d }; break; } }
    const w = WG.waterAt(x, z); if (w && best) out.push({ name, x: best.x, z: best.z, tx: x, tz: z, lvl: w.level });
  };
  const L = [...W.lakes].filter((l) => l.cells.length).sort((a, b) => b.cells.length - a.cells.length)[0]; if (L) { const c = L.cells[L.cells.length >> 1], G = Math.sqrt(W.lakeId.length), H = 5120 / G; see('lake', -2560 + (c % G + 0.5) * H, -2560 + (((c / G) | 0) + 0.5) * H, 60); }
  const q = (W.quarries || []).find((o) => o.level !== null); if (q) see('quarry', q.x, q.z, 60);
  for (const k of ['mill', 'beaver']) { const D = (W.dams || []).find((d) => d.kind === k); if (D) see(k, D.x - D.dx * 14, D.z - D.dz * 14, 40); }
  const pick = (name, ok) => { for (const r of W.rivers) for (let i = 12; i < r.length - 12; i += 3) { const p = r[i]; if (!p.pool && !p.fall && ok(p)) return see(name, p.x, p.z, name === 'brook' ? 9 : 25); } };
  pick('creek', (p) => (p.resp ?? 0.5) < 0.6 && p.steep < 0.012 && p.w > 1.5); pick('brook', (p) => (p.resp ?? 0.5) < 0.6 && p.steep > 0.025 && p.steep < 0.06 && p.w > 1.2 && p.w < 4); pick('river', (p) => p.resp > 0.9);
  // the hole somebody chopped in the lake, looked down on; and the lake from up the hill, past where the chunks reach
  if (out[0]?.name === 'lake') { const l = out[0]; out.push({ ...l, name: 'hole', hole: true }, { ...l, name: 'far', up: 330, x: l.tx + 420, z: l.tz + 420 }); }
  let n = 0, fz = 0; for (const r of W.rivers) for (const p of r) { n++; if (WG.iceOf(p.steep, p.resp ?? 0.5) > 0.15) fz++; }
  document.head.insertAdjacentHTML('beforeend', '<style>body > *:not(#c) { visibility: hidden !important; } body > *:not(#c) * { visibility: hidden !important; }</style>');
  return { out, share: fz / n };
});
console.log('share of stream length that freezes:', views.share.toFixed(3));
for (const v of views.out) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(v.name)) continue;
  for (const ICE of ICES) {
    const w = await page.evaluate(([v, ICE, SNOW, TIME]) => {
      const e = game.env; e.setWeatherTarget('clear'); Object.assign(e.weather, e.target); e.time = TIME; e.snowCover = SNOW; e.ice = ICE; const F = WG.W().flood; F.fast = F.slow = 0;
      if (game._at !== v.name) { game._at = v.name; game.player.spawn(v.x, v.z, 0); }
      const y = v.up ? v.lvl + v.up : Math.max(WG.height(v.x, v.z), v.lvl) + 1.7, D = Math.hypot(v.tx - v.x, v.tz - v.z);
      game.iceHole = v.hole ? { x: v.x + (v.tx - v.x) / D * 5.5, z: v.z + (v.tz - v.z) / D * 5.5, r: +(v.r || 0.7), until: game.time + 1e6 } : null;
      game.debugCam = { x: v.x, y, z: v.z, yaw: Math.atan2(-(v.tx - v.x), -(v.tz - v.z)), pitch: v.up ? Math.atan2(-v.up, D) : v.hole ? -0.3 : v.name === 'brook' ? -0.5 : -0.16 };
      return WG.waterAt(v.tx, v.tz);
    }, [v, ICE, SNOW, TIME]);
    await page.waitForTimeout(500);
    await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}/${v.name}_${ICE}.png` });
    console.log(v.name, ICE, 'ice', (w?.ice ?? NaN).toFixed(1), 'speed', (w?.speed ?? NaN).toFixed(2));
  }
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
