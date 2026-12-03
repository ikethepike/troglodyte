// Invisible walls and clipping around rocks: from 12 m out, horizontal rays at hip and chest height
// toward each rock near the player; compares where the ray meets the drawn rock with where it meets a
// collider. Positive gap = an invisible wall that far out from the rock; negative = you can push into it.
//   SEED=9009 SPOTS=4 node tools/rockfit.mjs
import { chromium } from 'playwright';
const SEED = process.env.SEED || 9009, SPOTS = +(process.env.SPOTS || 4), TREES = process.env.TREES === '1';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto(`http://localhost:5199/?seed=${SEED}`);
await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
await page.evaluate(() => { game.newGame(); game.ui.hide(); game.godMode = true; });
const all = [];
for (let s = 0; s < SPOTS; s++) {
  await page.evaluate((s) => { const W = WG.W(), r = W.rivers[(s * 37) % W.rivers.length], p = r[(r.length / 2) | 0]; game.player.spawn(p.x + 20, p.z + 20, 0); }, s);
  await page.waitForFunction(() => game.chunks.loadedFraction() > 0.95 && game.chunks.pending === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(600);
  const r = await page.evaluate((TREES) => {
    const T = window.THREE_ || null;
    const g = game, F = g.chunks.flora, P = g.player.pos, out = [];
    const meshes = [], treeGeos = new Set(['oak', 'maple', 'poplar', 'sycamore', 'beech', 'birch', 'hemlock', 'whitepine', 'pitchpine', 'spruce', 'snag'].map((t) => F.near[t]).filter(Boolean));
    g.scene.traverse((o) => { if (o.isInstancedMesh && (TREES ? treeGeos.has(o.geometry) : (o.geometry === F.near.rock || o.geometry === F.near.mrock || o.geometry === F.near.outcrop))) meshes.push(o); });
    const Ray = g.camera.constructor.prototype.constructor; // (unused)
    const rc = new (g.raycasterClass || window.__RC)();
    const cols = []; for (const a of g.colliders.map.values()) for (const c of a) if (TREES ? (c.nat && !c.rock && c.kind === 0 && c.r < 1.3 && c.y0 === undefined) : c.rock) cols.push(c);
    const circleHit = (ox, oz, dx, dz, y, rx, rz) => { let best = 1e9; for (const c of cols) { if (TREES ? Math.hypot(c.x - rx, c.z - rz) > 0.05 : (Math.abs(c.rx - rx) > 0.01 || Math.abs(c.rz - rz) > 0.01)) continue; if (y > c.y1 || y < c.y0) continue; const fx = ox - c.x, fz = oz - c.z, b = fx * dx + fz * dz, cc = fx * fx + fz * fz - c.r * c.r, disc = b * b - cc; if (disc < 0) continue; const t = -b - Math.sqrt(disc); if (t > 0 && t < best) best = t; } return best; };
    const v = new g.camera.position.constructor(), dir = new g.camera.position.constructor();
    const MeshC = Object.getPrototypeOf(meshes[0].constructor.prototype).constructor, tmp = new MeshC(meshes[0].geometry, meshes[0].material); tmp.matrixAutoUpdate = false; tmp.material = new (tmp.material.constructor)(); tmp.material.side = 2;
    let rocks = 0;
    for (const m of meshes) {
      const n = m.count, mat = m.instanceMatrix.array;
      for (let i = 0; i < n && rocks < 400; i++) {
        const x = mat[i * 16 + 12], z = mat[i * 16 + 14];
        if (Math.hypot(x - P.x, z - P.z) > 60) continue;
        const gy = WG.groundAt(x, z); rocks++;
        tmp.geometry = m.geometry; tmp.matrixWorld.fromArray(mat, i * 16); { const e = tmp.matrixWorld.elements; e[3] = 0; e[7] = 0; e[11] = 0; e[15] = 1; } // (spare row: packed data)
        for (let a = 0; a < 6; a++) {
          // the nearest drawn surface along this bearing at any body height, against the collider
          const ang = a / 6 * 6.283 + i, dx = -Math.cos(ang), dz = -Math.sin(ang), ox = x - dx * 12, oz = z - dz * 12;
          let mh = 1e9, ch = 1e9;
          for (const hy of [0.45, 0.7, 1.0, 1.4]) {
            const y = gy + hy;
            rc.set(v.set(ox, y, oz), dir.set(dx, 0, dz)); rc.far = 24;
            const hits = rc.intersectObject(tmp, false);
            if (hits.length) mh = Math.min(mh, hits[0].distance);
            ch = Math.min(ch, circleHit(ox, oz, dx, dz, y, x, z));
          }
          if (mh > 1e8 && ch > 1e8) continue;
          out.push([mh > 1e8 ? 99 : ch > 1e8 ? -99 : +(mh - ch).toFixed(2), TREES ? 'tree' : m.geometry === F.near.outcrop ? 'outcrop' : 'rock']);
        }
      }
    }
    return { rocks, out };
  }, TREES);
  all.push(...r.out);
  console.log('spot', s, 'rocks', r.rocks, 'rays', r.out.length);
}
const by = {};
for (const [gap, k] of all) (by[k] ||= []).push(gap);
for (const [k, gs] of Object.entries(by)) {
  const wall = gs.filter((g) => g > 0.35 && g < 99).length, phantom = gs.filter((g) => g === 99).length, clip = gs.filter((g) => g < -0.35 && g > -99).length, noCol = gs.filter((g) => g === -99).length;
  const s = gs.filter((g) => Math.abs(g) < 99).sort((a, b) => a - b);
  console.log(k, { rays: gs.length, invisibleWall: wall, wallNoRock: phantom, pushIn: clip, rockNoCollider: noCol, median: s[(s.length / 2) | 0], p90: s[(s.length * 0.9) | 0] });
}
console.log(logs.join('\n') || 'no errors');
await browser.close();
