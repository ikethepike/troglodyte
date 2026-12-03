// One fixed view through the year: seasons, a flood, a drought, snow at night — composed into a
// contact sheet.   SEED=4242 VIEW=bend|mill|beaver|start OUT=dir node tools/timelapse.mjs
import { chromium } from 'playwright';
import fs from 'fs';
const OUT = process.env.OUT, SEED = process.env.SEED || 4242, VIEW = process.env.VIEW || 'bend';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=summer`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const where = await page.evaluate((VIEW) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.hideVM = true;
  document.getElementById('hud').style.display = 'none';
  const W = WG.W();
  let x, z, tx, tz;
  if (VIEW === 'mill' || VIEW === 'beaver') { const D = (W.dams || []).find((d) => d.kind === VIEW); if (!D) return null; x = D.x + D.dx * 22 - D.dz * 8; z = D.z + D.dz * 22 + D.dx * 8; tx = D.x - D.dx * 10; tz = D.z - D.dz * 10; }
  else if (VIEW === 'start') { const s = WG.site('start'); x = s.x + 6; z = s.z + 6; tx = s.x - 30; tz = s.z - 20; }
  else {
    let best = null;
    for (const r of W.rivers) for (let i = 20; i < r.length - 20; i++) { const p = r[i]; if (p.w > 1.4 && p.w < 9 && !p.pool && Math.abs(p.x) < 1700 && Math.abs(p.z) < 1700 && (!best || Math.abs(p.curv) > Math.abs(best.p.curv))) best = { p, r, i }; }
    const { p, r, i } = best, a = r[i - 4], b = r[i + 4], tl = Math.hypot(b.x - a.x, b.z - a.z), sd = Math.sign(p.curv), nx = -(b.z - a.z) / tl * sd, nz = (b.x - a.x) / tl * sd;
    tx = p.x - nx * p.w; tz = p.z - nz * p.w;
    // stand where no trunk is in the way: try a fan of spots back from the bank
    game.player.spawn(p.x, p.z, 0);
    let ok = null;
    for (const d of [10, 14, 18, 24, 30]) for (const a of [0, 0.3, -0.3, 0.6, -0.6]) {
      if (ok) break;
      const cx = p.x + (nx * Math.cos(a) - nz * Math.sin(a)) * (p.w + d), cz = p.z + (nz * Math.cos(a) + nx * Math.sin(a)) * (p.w + d);
      let clear = true; game.colliders.query(cx, cz, 4, (c) => { if (Math.hypot(c.x - cx, c.z - cz) < (c.kind === 2 ? 3.5 : c.r + 1)) clear = false; });
      if (clear) ok = [cx, cz];
    }
    [x, z] = ok || [p.x + nx * (p.w + 12), p.z + nz * (p.w + 12)];
  }
  const y = WG.height(x, z) + (VIEW === "bend" ? 4.5 : 3), ty = WG.height(tx, tz);
  game.player.spawn(x, z, 0);
  game.debugCam = { x, y, z, yaw: Math.atan2(-(tx - x), -(tz - z)), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)) };
  return { x: x | 0, z: z | 0 };
}, VIEW);
if (!where) { console.log('no', VIEW); process.exit(0); }
const FRAMES = [
  ['spring noon', { season: 'spring', time: 0.5, w: 'clear' }],
  ['summer noon', { season: 'summer', time: 0.5, w: 'clear' }],
  ['summer flood', { season: 'summer', time: 0.55, w: 'storm', flood: 1.2 }],
  ['summer drought', { season: 'summer', time: 0.6, w: 'clear', drought: 1 }],
  ['autumn', { season: 'autumn', time: 0.45, w: 'clear' }],
  ['autumn dusk fog', { season: 'autumn', time: 0.76, w: 'fog' }],
  ['winter snow', { season: 'winter', time: 0.5, w: 'clear', snow: 1, ice: 15 }],
  ['winter moonlight', { season: 'winter', time: 0.95, w: 'clear', snow: 1, ice: 15 }],
];
const shots = [];
for (const [label, f] of FRAMES) {
  await page.evaluate((f) => {
    const e = game.env, W = WG.W();
    e.setSeason(f.season); game.season = f.season; e.time = f.time;
    e.setWeatherTarget(f.w); Object.assign(e.weather, e.target);
    e.snowCover = f.snow || 0; e.ice = f.ice || 0; W.flood.slow = f.flood || 0; W.flood.fast = (f.flood || 0) * 0.6;
    e.dryness = f.drought ? 1 : 0.5; e.rainAccum = f.flood ? 4 : 0;
    window.__dr = f.drought || 0;
  }, f);
  // let the slow uniforms settle
  for (let i = 0; i < 12; i++) { await page.evaluate(() => { const G = game.__G; WG.W().drought = window.__dr; }); await page.waitForTimeout(150); }
  await page.waitForTimeout(800);
  shots.push([label, (await page.screenshot({ type: 'jpeg', quality: 80 })).toString('base64')]);
}
const sheet = await page.evaluate(async (shots) => {
  const cv = document.createElement('canvas'), cols = 4, w = 480, h = 270; cv.width = cols * w; cv.height = Math.ceil(shots.length / cols) * h;
  const c = cv.getContext('2d');
  for (let i = 0; i < shots.length; i++) {
    const img = new Image(); img.src = 'data:image/jpeg;base64,' + shots[i][1]; await img.decode();
    const x = (i % cols) * w, y = Math.floor(i / cols) * h;
    c.drawImage(img, x, y, w, h); c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(x, y, 170, 24); c.fillStyle = '#ffd37a'; c.font = '16px serif'; c.fillText(shots[i][0], x + 6, y + 17);
  }
  return cv.toDataURL('image/jpeg', 0.85);
}, shots);
fs.writeFileSync(`${OUT}/timelapse_${SEED}_${VIEW}.jpg`, Buffer.from(sheet.split(',')[1], 'base64'));
console.log('view', VIEW, JSON.stringify(where), logs.join('\n') || 'no errors');
await browser.close();
