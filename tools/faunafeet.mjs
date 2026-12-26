// Feet on the ground: animals let loose with their own AI (herds, a bear, turkeys, squirrels and rabbits
// spawned round the player, who walks at them), and every frame each foot bone's height over the drawn
// ground is measured while the foot is planted (stance phase). Reports how far feet float or sink, by
// animal and gait, and how steep the ground was.   SEED=9009 SEASONS=summer,autumn node tools/faunafeet.mjs
import { launch } from './_launch.mjs';
const E = process.env, SEED = E.SEED || 9009;
const browser = await launch();
for (const season of (E.SEASONS || 'summer,autumn,winter,spring').split(',')) {
  const page = await browser.newPage({ viewport: { width: 480, height: 300 } });
  const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' | ')));
  page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 200)); });
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${SEED}&season=${season}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  const R = await page.evaluate(async () => {
    game.post.render = () => {}; game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.3;   // (the feet are measured, not the picture: without the drawing it is minutes, not an hour)
    const F = game.fauna, V = new (game.camera.position.constructor)(), stats = {};
    const add = (k, v, grade, x, z) => { const s = stats[k] || (stats[k] = { n: 0, float: 0, sink: 0, sum: 0, steep: 0, big: 0 }); s.n++; s.sum += v; if (Math.abs(v) > 0.15) s.big++; if (v > s.float) { s.float = v; s.fAt = `${x | 0},${z | 0}`; } if (v < s.sink) { s.sink = v; s.sAt = `${x | 0},${z | 0}`; } if (grade > s.steep) s.steep = grade; };
    const SOLE = { doe: 0.04, buck: 0.044, fawn: 0.022, yearling: 0.034, bear: 0.05, turkey: 0, squirrel: 0, rabbit: 0 };
    const feet = (A, name, n, stanceOnly) => {
      if (A.state === 'off' || !A.m.visible) return;
      const u = A.m.userData;
      A.m.updateMatrixWorld(true);
      u.legs.slice(0, n).forEach((J, i) => {
        const b = J[J.length - 1];
        b.getWorldPosition(V);
        const st = A.gOff ? ((A.gPh + A.gOff[i]) % 1 + 1) % 1 < (A.gDuty || 0.6) : true;
        if (stanceOnly && !st) return;
        if (i < 2 && (A.sitT || 0) > 0.5) return; // (sitting up: forepaws off the ground)
        if ((A.rr || 0) > 0.1 && i < 2) return;  // (a bear reared up)
        const g = game.groundY(V.x, V.z), gr = Math.hypot(game.groundY(V.x + 1, V.z) - g, game.groundY(V.x, V.z + 1) - g);
        add(`${name}:${A.state}${A.gKind === 2 ? '/run' : A.gKind === 1 ? '/trot' : ''}`, V.y - g - (SOLE[name] || 0), gr, V.x, V.z);
      });
    };
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    for (let round = 0; round < 3; round++) {
      F.herdT = 0; F.turkeyT = 0;
      F.spawnHerd(); F.spawnBear(true);
      for (const c of F.critters) if (c.state === 'off') { const a = Math.random() * 6.28, P = game.player.pos; c.pos.set(P.x + Math.cos(a) * 15, 0, P.z + Math.sin(a) * 15); c.pos.y = game.groundY(c.pos.x, c.pos.z); c.state = 'idle'; c.t = 0; c.m.visible = true; }
      for (let f = 0; f < 420; f++) {
        await frame();
        if (f === 200) { const d = F.deer.find((d) => d.state !== 'off') || F.bear; const P = game.player; const a = Math.atan2(d.pos.x - P.pos.x, d.pos.z - P.pos.z); P.spawn(d.pos.x - Math.sin(a) * 14, d.pos.z - Math.cos(a) * 14, a); P.noise = 1; }
        for (const D of F.deer) feet(D, D.m.userData.kind, 4, true);
        feet(F.bear, 'bear', 4, true);
        for (const T of F.turkeys) if (!T.alt) feet(T, 'turkey', 2, true);
        for (const c of F.critters) if (c.state !== 'climb') feet(c, c.kind, 4, true);
      }
      game.player.spawn(game.player.pos.x + 400, game.player.pos.z - 300, 0);
    }
    const out = {};
    for (const [k, s] of Object.entries(stats)) out[k] = `n${s.n} mean ${(s.sum / s.n).toFixed(3)} off>15cm ${(100 * s.big / s.n).toFixed(1)}% float ${s.float.toFixed(2)}@${s.fAt} sink ${s.sink.toFixed(2)}@${s.sAt} steepest ${s.steep.toFixed(2)}`;
    return out;
  });
  console.log(`== ${season}`);
  for (const [k, v] of Object.entries(R).sort()) console.log(`  ${k.padEnd(26)} ${v}`);
  console.log('  ' + (logs.slice(0, 6).join('\n  ') || 'no errors'));
  await page.close();
}
await browser.close();
