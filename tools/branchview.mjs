// Trees one at a time against the sky, to judge how their limbs are shaped and how they move. For each type, the
// nearest standing one, everything else that grows left out, the wind held steady; SEQ pictures GAP seconds apart, and how much of the picture changed between them.
//   PORT=5199 OUT=dir TYPES=oak_o,hemlock WIND=0.2,1.1 SEQ=4 GAP=0.7 SEASON=winter D=16 node tools/branchview.mjs
import { launch } from './_launch.mjs';
const E = process.env, OUT = E.OUT || '.', SEQ = +(E.SEQ || 1), GAP = +(E.GAP || 0.7), D = +(E.D || 16), TAG = E.TAG || '';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +(E.W || 900), height: +(E.H || 900) } });
const logs = []; page.on('pageerror', (e) => { console.log('PAGEERROR: ' + e.stack); process.exit(1); }); page.on('console', (m) => { if (m.type() === 'error' || /shader|THREE/i.test(m.text())) logs.push(m.text().slice(0, 1500)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${E.SEED || 9009}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: +(E.LOAD || 60000) });
console.log(JSON.stringify(await page.evaluate(() => { const F = game.chunks.flora, n = (g) => g && [(g.index ? g.index.count : g.attributes.position.count) / 3, g.attributes.position.count], o = {}; for (const t in F.dims) o[t] = { near: n(F.near[t]), light: n(F.lod1[t]), bare: n(F.bare0[t]), bareLight: n(F.bare1[t]) }; return o; })).replace(/\},/g, '},\n'));
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9; game.env.holdYear = true; game.env.time = 0.45; game.hideVM = true;
  const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
});
for (const t of (E.TYPES || 'oak_o,hemlock').split(',')) {
  const at = await page.evaluate(async (t) => {
    const P = game.player.pos; let best = null;
    for (let ring = 0; ring < 14 && !best; ring++) {
      const a = ring * 2.4, x = P.x + Math.cos(a) * ring * 90, z = P.z + Math.sin(a) * ring * 90;
      game.player.spawn(x, z, 0); await new Promise((r) => { const T0 = Date.now(), f = () => ((game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0) || Date.now() - T0 > 60000 ? r() : setTimeout(f, 200)); setTimeout(f, 600); });
      for (const c of game.chunks.chunks.values()) { const it = c.data?.inst?.[t]; if (!it) continue; for (let o = 0; o < it.m.length; o += 16) { if (!it.m[o + 15]) continue; const d = Math.hypot(it.m[o + 12] - x, it.m[o + 14] - z); if (d < 150 && (!best || d < best.d)) best = { d, x: it.m[o + 12], y: it.m[o + 13], z: it.m[o + 14], s: Math.hypot(it.m[o + 4], it.m[o + 5], it.m[o + 6]) }; } }
    }
    return best;
  }, t);
  if (!at) { console.log(t, 'none found'); continue; }
  await page.evaluate(([at, t, D]) => {
    game.chunks.pool.without = new RegExp(`^(?!${t}$)`); game.chunks.pool.touch();
    const h = game.chunks.flora.dims[t].h * at.s, cx = at.x + D * 0.8, cz = at.z + D * 0.6, y = Math.max(WG.groundAt(cx, cz) + 1.7, at.y + h * 0.35), ly = at.y + h * 0.62;
    game.player.spawn(cx + 3, cz + 3, 0); game.debugCam = { x: cx, y, z: cz, yaw: Math.atan2(cx - at.x, cz - at.z), pitch: Math.atan2(ly - y, D) };
  }, [at, t, D]);
  for (const wind of (E.WIND || '0.2').split(',').map(Number)) {
    await page.evaluate((w) => { const e = game.env; Object.assign(e.target, { wind: w, rain: 0, storm: 0, cloud: 0.1, fog: 0 }); Object.assign(e.weather, e.target); }, wind);
    await page.waitForTimeout(+(E.SETTLE || 4000));
    let was = null;
    for (let i = 0; i < SEQ; i++) {
      const buf = await page.screenshot({ path: `${OUT}/${t}_w${wind}_${i}${TAG}.png` }), b64 = buf.toString('base64');
      if (was) console.log(t, 'wind', wind, 'changed', await page.evaluate(async ([a, b]) => {
        const px = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height).data; };
        const A = await px(a), B = await px(b); let n = 0; for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) > 40) n++; return (n / (A.length / 4) * 100).toFixed(1) + '%';
      }, [was, b64]));
      was = b64; await page.waitForTimeout(GAP * 1000);
    }
  }
}
console.log(logs.slice(0, 8).join('\n') || 'no errors');
await browser.close();
