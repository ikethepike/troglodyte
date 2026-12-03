// The look under every light: a fixed set of scenes (clear noon in the woods and in the open, dusk,
// a clear night, fog, a storm in the woods and in the open, a cold storm late in a long session, a deer
// close by), each photographed after the eye has adjusted, with the brightness spread of the frame
// (5th/50th/95th/99th percentile of 0-255 and how many of 16 value bands hold over 1% of it) and the
// adapted level.   SEED=9009 OUT=dir node tools/looktest.mjs   (ONLY=storm,night; SEASON=summer; W/H; PORT=5199;
// EVAL='game.post.uniforms.uHatch.value = 0' runs in the page first; TAG=x suffixes the file names)
import { chromium } from 'playwright';
import { execFileSync } from 'child_process';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT;
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +(E.W || 960), height: +(E.H || 540) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL/.test(m.text())) logs.push('CONSOLE: ' + m.text().slice(0, 400)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => {
  game.newGame(); game.ui.hide(); const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st);
  game.godMode = true; game.env.nextWeather = 1e9; window.__strike = game.env.strike.bind(game.env); game.env.strike = () => {};
  const P = game.player.pos; window.__start = { x: P.x, z: P.z, yaw: game.player.yaw };
  const s = WG.W().sites.find((s) => /homestead/.test(s.kind)); window.__open = { x: s.x + 25, z: s.z + 25, yaw: Math.atan2(25, 25) };
});
// [name, weather, time, where, extra]
if (E.EVAL) await page.evaluate((c) => { const r = game.post.render.bind(game.post); game.post.render = (s, cm) => { new Function(c)(); r(s, cm); }; }, E.EVAL);
const SCENES = [
  ['noon_woods', 'clear', 0.45, 'start'], ['noon_open', 'clear', 0.45, 'open'], ['dusk_open', 'clear', 0.71, 'open'],
  ['night_woods', 'clear', 0.95, 'start'], ['fog_morning', 'fog', 0.3, 'open'],
  ['storm_woods', 'storm', 0.45, 'start'], ['storm_open', 'storm', 0.45, 'open'], ['storm_night', 'storm', 0.95, 'open'],
  ['newmoon', 'clear', 0.95, 'start', 'newmoon'], ['newmoon_torch', 'clear', 0.95, 'start', 'torch'],
  ['cold_late', 'storm', 0.45, 'open', 'cold'], ['deer', 'clear', 0.45, 'open', 'deer'], ['flash', 'storm', 0.45, 'open', 'flash'],
].filter((s) => !E.ONLY || E.ONLY.split(',').some((o) => s[0].includes(o)));
const hist = (f) => {
  const buf = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1e8 });
  const h = new Array(256).fill(0); for (const v of buf) h[v]++;
  const n = buf.length, q = (p) => { let a = 0; for (let i = 0; i < 256; i++) { a += h[i]; if (a >= p * n) return i; } return 255; };
  let bands = 0; for (let b = 0; b < 16; b++) { let s = 0; for (let i = b * 16; i < b * 16 + 16; i++) s += h[i]; if (s > 0.01 * n) bands++; }
  return `p5 ${String(q(0.05)).padStart(3)} p50 ${String(q(0.5)).padStart(3)} p95 ${String(q(0.95)).padStart(3)} p99 ${String(q(0.99)).padStart(3)}  bands ${bands}/16`;
};
for (const [name, wx, time, where, extra] of SCENES) {
  await page.evaluate(([wx, time, where, extra]) => {
    const env = game.env, u = game.post.uniforms;
    env.time = time; env.setWeatherTarget(wx); Object.assign(env.weather, env.target);
    const s = where === 'open' ? window.__open : window.__start;
    game.player.spawn(s.x, s.z, s.yaw); game.player.pitch = 0.04;
    for (let i = 0; i < 3000; i++) game.updateMist();
    game.__cold = extra === 'cold';
    if (extra === 'newmoon' || extra === 'torch') env.moonOffset = 29.53 - ((env.day + time) % 29.53);
    game.player.torchLit = extra === 'torch';
    if (!game.__hooked) {
      game.__hooked = true;
      const r = game.post.render.bind(game.post);
      game.post.render = (sc, c) => { if (game.__cold) { u.uDread.value = 0.9; u.uCold.value = 0.8; } r(sc, c); };
    }
    // a long session: the clock well on (the hatch, grain and boil must hold up)
    if (extra === 'cold') env.rainU.uTime.value += 7200;
    if (extra === 'deer') {
      const F = game.fauna, P = game.player.pos, a = game.player.yaw;
      const x = P.x - Math.sin(a) * 9, z = P.z - Math.cos(a) * 9;
      F.reset(); F.herdT = F.turkeyT = 1e9;
      window.__stage = { what: 'buck', state: 'graze', x, z, y: game.groundY(x, z), yaw: a + 1.4 };
      F.update = (dt) => F.stage(window.__stage, dt);
    }
    if ('snap' in game.post) game.post.snap = true;
  }, [wx, time, where, extra]);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(2200);
  if (extra === 'flash') { await page.evaluate(() => window.__strike(game.player)); await page.waitForTimeout(40); }
  const f = `${OUT}/look_${name}${E.TAG || ''}.png`;
  await page.screenshot({ path: f });
  const ad = await page.evaluate(() => { if (!game.post.readAdapt) return ''; const a = game.post.readAdapt(), u = game.post.uniforms; return `avg ${a.avg.toFixed(4)} high ${a.high.toFixed(3)}`; });
  console.log(name.padEnd(13), hist(f), ' ', ad);
}
console.log(logs.slice(0, 10).join('\n') || 'no errors');
await browser.close();
