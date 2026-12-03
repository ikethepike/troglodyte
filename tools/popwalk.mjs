// Pop-in, measured where you'd see it: walks the camera at a walking pace along a line through the
// woods, and every step counts what is changing on screen that isn't the camera's doing:
//   grow     instances part-way through inking in or out (by distance, a new chunk, or a block
//            crossfading its detail), weighted by how big they stand on screen (projected height in
//            pixels), so a fern at 40 m counts for little and a tree at 90 m for a lot
//   tiers    chunks switching detail (near/mid/far) this step, and their distance
//   detail   chunks getting or dropping their ground detail this step
// FRAMES=1 also saves a frame each step (OUT=dir) to look at.
//   SEED=9009 STEPS=60 node tools/popwalk.mjs
import { chromium } from 'playwright';
const E = process.env, SEED = E.SEED || 9009, STEPS = +(E.STEPS || 60), STEP = +(E.STEP || 1.4);
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}&season=${E.SEASON || 'summer'}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
const start = await page.evaluate(() => {
  game.newGame(); game.ui.hide(); game.godMode = true; game.env.time = 0.45;
  // a long, gentle forest walk: dense woods, not too steep
  let s = 3, best = null; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 3000; t++) { const x = (R() * 2 - 1) * 1500, z = (R() * 2 - 1) * 1500, a = R() * 6.283; let ok = 0; for (let d = 0; d < 90; d += 10) { const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (WG.forestDensity(px, pz) > 0.6 && !WG.waterAt(px, pz) && Math.abs(WG.height(px + 2, pz) - WG.height(px, pz)) < 0.8) ok++; } if (ok === 9) { best = { x, z, a }; break; } }
  // instrument the chunk manager
  const C = game.chunks, ev = (window.__ev = { tier: [], detail: [] });
  const st = C.setTier.bind(C); C.setTier = (c, tier) => { ev.tier.push([Math.hypot((c.cx + 0.5) * 80 - game.camera.position.x, (c.cz + 0.5) * 80 - game.camera.position.z) | 0, c.tier, tier]); return st(c, tier); };
  const bd = C.buildDetail.bind(C); C.buildDetail = (c) => { ev.detail.push(Math.hypot((c.cx + 0.5) * 80 - game.camera.position.x, (c.cz + 0.5) * 80 - game.camera.position.z) | 0); return bd(c); };
  game.player.spawn(best.x, best.z, 0);
  return best;
});
await page.waitForFunction(() => game.chunks.loadedFraction() > 0.97 && game.chunks.pending === 0, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(2000);
const rows = [];
for (let k = 0; k < STEPS; k++) {
  const r = await page.evaluate(([b, k, STEP]) => {
    const ux = Math.cos(b.a), uz = Math.sin(b.a), x = b.x + ux * k * STEP, z = b.z + uz * k * STEP, y = WG.groundAt(x, z) + 1.7;
    game.player.pos.x = x; game.player.pos.z = z;
    game.debugCam = { x, y, z, yaw: Math.atan2(-ux, -uz), pitch: -0.05 };
    window.__ev.tier.length = 0; window.__ev.detail.length = 0;
    return 0;
  }, [start, k, STEP]);
  await page.waitForTimeout(Math.round(STEP / 1.4 * 1000)); // (walking pace: 1.4 m/s)
  const m = await page.evaluate(() => {
    const cam = game.camera, now = __G.uTime.value, pop = __G.uPopDist.value, v = new cam.position.constructor(), top = new cam.position.constructor();
    cam.updateMatrixWorld(); const byKind = {}; let grow = 0, n = 0;
    game.scene.traverse((o) => {
      if (!o.isInstancedMesh || !o.visible) return;
      const a = o.instanceMatrix.array, h = (o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox)).max.y;
      for (let i = 0; i < o.count; i++) {
        const q = i * 16, mode = a[q + 11], rr = a[q + 7], spawn = a[q + 3];
        const px = a[q + 12], py = a[q + 13], pz = a[q + 14], dc = Math.hypot(px - cam.position.x, py - cam.position.y, pz - cam.position.z);
        let pp = 1;
        // (as materials.js draws it: inked in over a 6 m band (ground plants), 9 m (shrubs), 1.1 s (a new
        // chunk, or a block changing its detail: mode 3 inks the old one out)
        if (mode > 2.5) pp = Math.min(1, Math.max(0, (now - spawn) / 1.1));
        else if (mode > 0.5) { const R = pop * (mode > 1.5 ? 2.6 : 1); pp = Math.min(1, Math.max(0, (R * (0.75 + rr * 0.5) - dc) / (mode > 1.5 ? 9 : 6))); }
        else pp = Math.min(1, Math.max(0, (now - spawn) / 1.1));
        if (pp <= 0.001 || pp >= 0.999) continue;
        v.set(px, py, pz).project(cam); if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) continue;
        const sy = Math.hypot(a[q + 4], a[q + 5], a[q + 6]) * h; top.set(px, py + sy, pz).project(cam);
        const pix = Math.abs(top.y - v.y) * 270; if (pix < 2) continue;
        grow += pix; n++; const k2 = (o.userData.type || '?') + (mode > 1.5 ? '@shrub' : mode > 0.5 ? '@ground' : '@spawn');
        byKind[k2] = (byKind[k2] || 0) + pix;
      }
    });
    return { grow: Math.round(grow), n, byKind, tier: window.__ev.tier.slice(), detail: window.__ev.detail.slice() };
  });
  rows.push(m);
  if (E.FRAMES) await page.screenshot({ path: `${E.OUT}/pw_${SEED}_${String(k).padStart(2, '0')}.png` });
}
const tot = {}; let grow = 0, tiers = 0, details = 0;
for (const r of rows) { grow += r.grow; tiers += r.tier.length; details += r.detail.length; for (const [k, v] of Object.entries(r.byKind)) tot[k] = (tot[k] || 0) + v; }
console.log(`walk ${STEPS} x ${STEP} m: growing pixels per step ${(grow / STEPS).toFixed(0)}, tier switches ${tiers}, detail builds ${details}`);
console.log('by kind (pixel-steps):', JSON.stringify(Object.fromEntries(Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => [k, Math.round(v)]))));
const tierD = rows.flatMap((r) => r.tier.map((t) => `${t[1]}->${t[2]}@${t[0]}m`)); console.log('tier switches:', tierD.slice(0, 12).join(' '));
console.log(logs.join('\n') || 'no errors');
await browser.close();
