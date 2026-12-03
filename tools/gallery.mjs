// Many photographs from one loaded world: a list of shots (a module exporting an array), each with its own
// camera, season, hour and sky, so a look at the whole game costs one world's loading.
//   SEED=9009 SHOTS=tools/shots/survey.mjs OUT=dir node tools/gallery.mjs   (ONLY=name,name; W/H; HUD=1 keeps the HUD)
// A shot: { name, cam: 'function body returning {x,y,z,lx,ly,lz}' | where: 'start', season, time, w (weather kind),
//           snow, ice, flood, eval: 'code run in the page before the picture', wait: ms, walk: true (the player's own eye) }
import { launch } from './_launch.mjs';
import path from 'path';
const E = process.env, SEED = E.SEED || 9009, OUT = E.OUT;
const shots = (await import(path.resolve(E.SHOTS || 'tools/shots/survey.mjs'))).default.filter((s) => !E.ONLY || E.ONLY.split(',').some((o) => s.name.includes(o)));
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +(E.W || 960), height: +(E.H || 540) } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 600000 });
await page.evaluate((hud) => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.nextWeather = 1e9; game.eventT = 1e9;
  if (!hud) { const st = document.createElement('style'); st.textContent = 'body > *:not(#c) { display: none !important; }'; document.head.appendChild(st); }
  const P = game.player.pos; window.__start = { x: P.x, z: P.z, yaw: game.player.yaw };
}, !!E.HUD);
for (const s of shots) {
  const info = await page.evaluate((s) => {
    const e = game.env, W = WG.W();
    if (s.season) { e.setSeason(s.season); game.season = s.season; }
    e.time = s.time ?? 0.45;
    e.setWeatherTarget(s.w || 'clear'); Object.assign(e.weather, e.target);
    e.snowCover = s.snow ?? (s.season === 'winter' ? 0.8 : 0); e.ice = s.ice ?? (s.season === 'winter' ? 12 : 0);
    W.flood.slow = s.flood || 0; W.flood.fast = (s.flood || 0) * 0.6;
    game.debugCam = null; game.hideVM = !s.walk;
    if (s.cam) {
      const k = new Function(s.cam)();
      game.player.spawn(k.x, k.z, 0);
      if (s.walk) { game.player.yaw = Math.atan2(k.x - k.lx, k.z - k.lz); game.player.pitch = k.pitch ?? 0; }
      else game.debugCam = { x: k.x, y: k.y, z: k.z, yaw: Math.atan2(k.x - k.lx, k.z - k.lz), pitch: Math.atan2(k.ly - k.y, Math.hypot(k.lx - k.x, k.lz - k.z)) };
    } else { const st = window.__start; game.player.spawn(st.x, st.z, st.yaw); game.player.pitch = 0.04; }
    for (let i = 0; i < 3000; i++) game.updateMist();
    if (s.eval) new Function(s.eval)();
    if ('snap' in game.post) game.post.snap = true;
    return { x: game.player.pos.x | 0, z: game.player.pos.z | 0 };
  }, s);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 180000 }).catch(() => {});
  await page.waitForTimeout(s.wait ?? 3000);
  if (s.after) { const r = await page.evaluate((c) => new Function(c)(), s.after); if (r !== undefined) console.log(s.name, "after:", JSON.stringify(r)); }
  await page.screenshot({ path: `${OUT}/${s.name}.png` });
  console.log(s.name, JSON.stringify(info));
}
console.log(logs.slice(0, 12).join('\n') || 'no errors');
await browser.close();
