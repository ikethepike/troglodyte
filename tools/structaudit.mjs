// The seams between the building drawn and the building played (world/structure), on every structure:
//   - at rest: settle() on a building as the world made it brings nothing down (what stands is held)
//   - numbers: every member's box finite
//   - walls: every standing wall member (logs, siding, sheathing, stone walls) between knee and head height has
//     a collider over it (you can't walk through a drawn wall), and every wall collider has members under it
//   - floors: every standing floorboard has a walking floor at its height over it (you don't fall through a
//     drawn floor), and every floor tied to a building has boards
//   - piers: what is anchored reaches the ground as drawn
//   PORT=5311 SEED=9009 node tools/structaudit.mjs   (SEEDS=9009,4242: several)
import { launch } from './_launch.mjs';
const E = process.env, SEEDS = (E.SEEDS || E.SEED || '9009').split(',');
const browser = await launch();
for (const seed of SEEDS) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:${E.PORT || 5199}/?seed=${seed}`);
  await page.waitForFunction(() => window.game && window.game.state === 'title' && window.game.warmed, null, { timeout: 120000 });
  const r = await page.evaluate(() => {
    game.newGame();
    const out = { floorSites: {}, wallKinds: {}, anchorKinds: {}, contentClips: 0, clipKinds: {}, structures: 0, members: 0, settleFell: 0, nan: 0, wallMembers: 0, wallUncovered: 0, colsNoMembers: 0, floorBoards: 0, floorUncovered: 0, floorsNoBoards: 0, anchorsFloating: 0, worst: [] };
    const V = new THREE.Vector3();
    const inCol = (x, z, y) => { let hit = false; game.colliders.query(x, z, 0.6, (c) => { if (hit || !c.box || c.kind === 2) return; if (c.y0 !== undefined && (y < c.y0 - 0.1 || y > c.y1 + 0.1)) return; const dx = x - c.x, dz = z - c.z, lx = dx * c.ca + dz * c.sa, lz = -dx * c.sa + dz * c.ca; if (Math.abs(lx) <= c.hx + 0.12 && Math.abs(lz) <= c.hz + 0.12) hit = true; }); return hit; };
    for (const S of game.structures.list) {
      S.prepare(); out.structures++; out.members += S.members.length;
      for (const m of S.members) if (![m.obb.c.x, m.obb.c.y, m.obb.c.z, ...m.obb.h].every(Number.isFinite)) out.nan++;
      if (!S.age) continue; // (the kit's buildings: the old builders' parts carry no kinds)
      const fell = S.settle('audit').length; out.settleFell += fell;
      let wu = 0, fu = 0;
      const base = S.baseY(0, 0);
      for (const m of S.members) {
        if (m.state !== 0) continue;
        const wall = m.kind === 'log' || m.kind === 'siding' || m.kind === 'sheathing' || m.kind === 'wall';
        if (wall && m.obb.c.y > base + 0.4 && m.obb.c.y < base + 1.9 && S.rooms.length) {
          out.wallMembers++; const p = S.toWorld(V.copy(m.obb.c));
          if (!inCol(p.x, p.z, p.y)) { out.wallUncovered++; wu++; const k = m.kind + (S.cols.some((L) => !L.on) ? '(fell)' : '') + (S.site?.kind ? '' : ''); out.wallKinds[k] = (out.wallKinds[k] || 0) + 1; }
        }
        if (m.kind === 'floor' && m.obb.c.y < base + 1.2) {
          out.floorBoards++; const p = S.toWorld(V.copy(m.obb.c)), top = p.y + 0.015;
          if (!game.floors.some((f) => Math.abs(f.y - top) < 0.12 && game.inside([f], p.x, p.z) && (!f.solid || f.solid(p.x, p.z))) && Math.abs(WG.groundAt(p.x, p.z) - top) > 0.15) { out.floorUncovered++; fu++; const k = (S.site?.kind || S.id) + ':' + m.obb.c.y.toFixed(1); out.floorSites[k] = (out.floorSites[k] || 0) + 1; }
        }
        if (m.anchor && m.mat === 'stone') { const A = m.obb, p = S.toWorld(V.copy(A.c)); const lo = p.y - Math.max(A.h[1], A.h[0] * Math.abs(A.u[0].y), A.h[2] * Math.abs(A.u[2].y)); if (lo > WG.groundAt(p.x, p.z) + 0.2) { out.anchorsFloating++; out.anchorKinds[m.kind] = (out.anchorKinds[m.kind] || 0) + 1; } }
      }
      // furniture into the walls, the stove into the ladder: what's in a room cutting more than 4 cm into what stands
      for (const m of S.members) {
        if (m.state !== 0 || m.layer !== 'content') continue;
        for (const j of m.links) { const n = S.members[j]; if (n.state !== 0 || n.layer === 'content' && n.kind === m.kind) continue; if (OBB.obbTouch(m.obb, n.obb, -0.04) && !(n.kind === 'floor' || n.kind === 'joist')) { out.contentClips++; const k = m.kind + '>' + n.kind; out.clipKinds[k] = (out.clipKinds[k] || 0) + 1; } }
      }
      for (const L of S.cols || []) if (L.on && !L.ms.some((i) => S.members[i].state === 0)) out.colsNoMembers++;
      for (const L of S.floorL || []) if (L.on && !L.ms.some((i) => S.members[i].state === 0)) out.floorsNoBoards++;
      if (wu + fu + fell) out.worst.push([S.id, S.site?.kind || '', wu, fu, fell]);
    }
    out.worst.sort((a, b) => b[2] + b[3] + b[4] - a[2] - a[3] - a[4]); out.worst = out.worst.slice(0, 8);
    return out;
  });
  console.log('seed', seed, JSON.stringify(r));
  console.log(logs.join('\n') || 'ok');
  await page.close();
}
await browser.close();
