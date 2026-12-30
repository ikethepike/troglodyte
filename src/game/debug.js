// Debug & simulation tooling.
//   F4            — inspector: every system's state at your feet, live
//   M then 1..8   — map data layers (geology, drainage, moisture, fuel, forest, temperature, seen, off)
//   game.audit()  — checks the world against the physical and game rules; returns a report
//   game.sim(days, season) — runs the atmosphere/hydrology forward and returns a log
import { whole } from '../util/packed.js';
import { W, GEO, GRID, CELL, HALF, CHUNK, SEG, caveHole, tunnelPortals, groundAt, sample, height, waterAt, riseK, riseAt, floodAt, riverAt, forestDensity, openAt, trailDist, cellIndex, site, ROCK, bridgeAt } from '../world/worldgen.js';

const ROCKN = ['sandstone', 'shale', 'limestone', 'crystalline'];
const FUELN = ['none', 'grass', 'leaf litter', 'ridge litter', 'thicket', 'damp cove'];
const g_caveNear = (x, z) => (W.caves || []).some((c) => Math.hypot(c.x - x, c.z - z) < 30) || (W.shelters || []).some((c) => Math.hypot(c.x - x, c.z - z) < 20);
const f = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : String(v));

export class Debug {
  constructor(game) {
    this.game = game;
    this.on = false;
    this.el = document.createElement('pre');
    Object.assign(this.el.style, { position: 'fixed', right: '8px', top: '96px', width: '360px', maxHeight: '78vh', overflow: 'auto', margin: 0, padding: '8px 10px',
      background: 'rgba(10,7,4,0.82)', color: '#f3c98a', font: '11px/1.35 ui-monospace, Menlo, monospace', zIndex: 50, display: 'none', whiteSpace: 'pre-wrap', border: '1px solid #6a4a22' });
    document.body.appendChild(this.el);
    this.t = 0;
    this.layer = 0;
    this.layerCache = {};
    // with the inspector open, a click on the map takes you there
    const map = document.getElementById('map');
    map?.addEventListener('click', (e) => {
      if (!this.on) return;
      const r = map.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      const x = -HALF + u * HALF * 2, z = -HALF + v * HALF * 2;
      const game = this.game;
      game.player.spawn(Math.max(-HALF + 20, Math.min(HALF - 20, x)), Math.max(-HALF + 20, Math.min(HALF - 20, z)), game.player.yaw);
      game.closeMenus(); game.toast(`(debug) moved to ${x | 0}, ${z | 0}`);
    });
  }

  toggle() { this.on = !this.on; this.el.style.display = this.on ? 'block' : 'none'; }

  update(dt) {
    if (!this.on) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.25;
    this.el.textContent = this.report();
  }

  report() {
    const g = this.game, P = g.player, p = P.pos, env = g.env, i = {};
    const h = sample(p.x, p.z, i), k = cellIndex(p.x, p.z);
    const gx = (height(p.x + 1, p.z) - height(p.x - 1, p.z)) / 2, gz = (height(p.x, p.z + 1) - height(p.x, p.z - 1)) / 2;
    const slope = Math.atan(Math.hypot(gx, gz)) * 57.3;
    const rq = riverAt(p.x, p.z), w = waterAt(p.x, p.z);
    const layer = GEO ? GEO.layerAt(p.x, p.z, h) : -1;
    const fire = g.fire, ft = fire.fuelType ? fire.fuelType[k] : '?';
    const F = W.flood, sy = env.syn || {};
    const st = P.stats;
    const near = W.sites.map((s) => [Math.hypot(s.x - p.x, s.z - p.z), s]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(([d, s]) => `${s.kind}@${d.toFixed(0)}m`).join(' ');
    const deer = g.fauna.deer.filter((d) => d.state !== 'off').map((d) => d.state).join(',') || '-';
    const ps = g.post.stats || {};
    return [
      `── WORLD  seed ${g.seed}  pos ${f(p.x, 0)},${f(p.z, 0)}  y ${f(p.y, 1)}`,
      `terrain h ${f(h, 1)}  grid ${f(W.H[k], 1)}  slope ${f(slope, 0)}°  tpi ${f(W.tpi[k], 1)}  elev ${f(i.elev)}`,
      `rock ${ROCKN[layer] ?? '?'}  sedimentary ${f(GEO?.sed(p.x, p.z))}  fold ${f(GEO?.fold(p.x, p.z), 1)}m`,
      `moist ${f(i.moist)}  forest ${f(forestDensity(p.x, p.z))}  open ${f(openAt(p.x, p.z))}  canopy ${f(g.nav.canopy?.[k], 1)}m`,
      `trail ${f(trailDist(p.x, p.z), 1)}m  road ${f(i.road)}  lake ${i.lake}`,
      `── WATER  river d ${f(rq.d, 1)}  half-w ${f(rq.w)}  depth ${f(rq.depth)}  lvl ${f(rq.lvl, 1)}`,
      `  order ${rq.ord}  resp ${f(rq.resp)}  slope ${f(rq.slope, 3)}`,
      `  here: ${w ? `level ${f(w.level, 2)} speed ${f(w.speed)} ice ${f(w.ice, 1)}cm${w.lake ? ' (still)' : ''}` : 'dry ground'}`,
      `  flood fast ${f(F.fast)} bare ${f(F.bare)} slow ${f(F.slow)}  drought ${f(W.drought)}  rainAccum ${f(env.rainAccum)}`,
      `  this creek: ${((q) => `fast ${f(q.fast)} slow ${f(q.slow)} let go +${f(q.e)}m`)(floodAt(rq.ri, rq.i))}  rain over the range ${f(env.region.rain)} (${env.rainField.cells.length} cells), here ×${f(env.here.rain)}`,
      `── AIR  ${env.kind}  phase ${sy.phase ?? 'event'} ${f(sy.t, 0)}/${f(sy.dur, 0)}s  front ${f(env.front, 1)}°`,
      `  T here ${f(env.tempAt(p.y), 1)}°C  valley ${f(env.valleyTemp, 1)}°C  dryness ${f(env.dryness)}`,
      `  wind ${f(env.weather.wind)} gust ${f(env.gust)} speed ${f(env.windSpeed)} from ${f((((env.windAngle * 57.3) % 360) + 360) % 360, 0)}°  here ${f(g.windVec.x)},${f(g.windVec.z)} ×${f(g.terrainWind)}`,
      `  cloud ${f(env.weather.cloud)} rain ${f(env.weather.rain)} storm ${f(env.weather.storm)} fog ${f(env.weather.fog)}`,
      `  snow ${f(env.snowCover)} ice ${f(env.ice, 1)}cm glaze ${f(env.glaze)} frost ${f(env.frost)} moon ${f(env.moonLight)}`,
      `── FIRE  fuel ${FUELN[ft] ?? ft}  moisture ${fire.north ? f(fire.moisture(k)) : '?'}  burning ${fire.burning.size}  nearest ${f(fire.nearest, 0)}m`,
      `── LIFE  deer ${deer}  bear ${g.fauna.bear.state}  turkeys ${g.fauna.turkeys.filter((t) => t.state !== 'off').length}  trout ${g.fauna.trout.count} (creeks ${g.creek.census().trout} of ${g.creek.census().room})`,
      `── YOU  hp ${f(st.health, 0)} warm ${f(st.warmth, 0)} food ${f(st.hunger, 0)} water ${f(st.thirst, 0)} energy ${f(st.energy, 0)}`,
      `  wet ${f(P.wet)} chill ${f(g.chill, 0)} sick ${f(g.sick, 0)} noise ${f(P.noise)}${P.crouch ? ' crouched' : ''}${env.indoor ? ' indoors' : ''}${g.inCave ? ' in cave' : ''}`,
      `  holding ${g.hotbar?.held ?? '-'}  near: ${near}`,
      `── RENDER  ${f(1000 / g.frameEma, 0)}fps  gpu ${f(g.post.gpuMs, 1)}ms  draws ${ps.calls}  tris ${f((ps.tris || 0) / 1e6)}M`,
      `  programs ${g.renderer.info.programs.length}  geometries ${g.renderer.info.memory.geometries}  chunks ${g.chunks.chunks.size}  plants ${g.chunks.pool.stats.n} in ${g.chunks.pool.lists.size} lists (${g.chunks.pool.stats.ms.toFixed(1)} ms)`,
    ].join('\n');
  }

  // ---------------------------------------------------------------- map data layers
  static LAYERS = ['', 'geology', 'drainage', 'moisture', 'fuel', 'forest', 'temperature', 'reveal all'];
  layerImage(name) {
    if (name === 'temperature' || name === 'fuel') delete this.layerCache[name];
    if (this.layerCache[name]) return this.layerCache[name];
    const N = GRID, cv = document.createElement('canvas'); cv.width = N; cv.height = N;
    const c = cv.getContext('2d'), im = c.createImageData(N, N), g = this.game;
    const fire = g.fire; if (!fire.fuelType) fire.buildFuels();
    const lo = W.lo, hi = W.hi;
    let maxAcc = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, o = k * 4, x = -HALF + (i + 0.5) * CELL, z = -HALF + (j + 0.5) * CELL;
      let r = 0, gg = 0, b = 0, a = 170;
      if (name === 'geology') {
        const L = GEO.layerAt(x, z, W.H[k]);
        [r, gg, b] = [[220, 170, 90], [90, 80, 75], [200, 205, 215], [150, 120, 140]][L];
      } else if (name === 'moisture') { const m = W.moist[k]; r = 255 * (1 - m); gg = 140; b = 255 * m; }
      else if (name === 'fuel') { [r, gg, b] = [[60, 60, 60], [230, 210, 90], [200, 120, 40], [240, 70, 30], [170, 30, 90], [40, 140, 120]][fire.fuelType[k]]; }
      else if (name === 'forest') { const d = forestDensity(x, z); r = 40; gg = 60 + d * 190; b = 40; }
      else if (name === 'temperature') { const t = g.env.tempAt(W.H[k]); const u = Math.max(0, Math.min(1, (t + 10) / 40)); r = 255 * u; gg = 80; b = 255 * (1 - u); }
      else if (name === 'drainage') { a = 0; }
      im.data[o] = r; im.data[o + 1] = gg; im.data[o + 2] = b; im.data[o + 3] = a;
    }
    c.putImageData(im, 0, 0);
    if (name === 'drainage') {
      // rivers by Strahler order, waterfalls, dams, fords, crossings, caves, sinks
      const toP = (p) => [(p.x + HALF) / CELL, (p.z + HALF) / CELL];
      for (const r of W.rivers) { c.strokeStyle = `hsl(${200 - (r[0].ord || 1) * 15},90%,${45 + (r[0].ord || 1) * 6}%)`; c.lineWidth = Math.max(0.6, Math.min(4, r[Math.floor(r.length / 2)].w / 2)); c.beginPath(); r.forEach((p, i) => { const [x, y] = toP(p); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); }
      const dot = (list, col, rr = 3) => { c.fillStyle = col; for (const p of list || []) { const [x, y] = toP(p); c.beginPath(); c.arc(x, y, rr, 0, 7); c.fill(); } };
      dot(W.falls, '#fff'); dot(W.dams, '#f0f'); dot(W.fords, '#0f0'); dot(W.crossings, '#9f9', 1.5); dot(W.caves, '#f00'); dot(W.sinks, '#a00', 2);
    }
    return (this.layerCache[name] = cv);
  }

  // ---------------------------------------------------------------- the audit
  audit() {
    const g = this.game, R = [];
    const add = (name, ok, detail, level = 'fail') => R.push({ check: name, result: ok ? 'pass' : level, detail });
    // 1. rivers run downhill (water levels never rise downstream)
    let up = 0, upEx = null;
    for (const r of W.rivers) for (let i = 1; i < r.length; i++) if (r[i].lvl > r[i - 1].lvl + 0.01) { up++; upEx ||= [r[i].x | 0, r[i].z | 0]; }
    add('rivers flow downhill', up === 0, `${up} uphill steps${upEx ? ' e.g. ' + upEx : ''}`);
    // 2. drainage density in the regional range
    let L = 0; for (const r of W.rivers) for (let i = 1; i < r.length; i++) L += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
    const dd = L / 1000 / ((HALF * 2 / 1000) ** 2);
    add('drainage density 1.5–4 km/km²', dd > 1.5 && dd < 4, `${dd.toFixed(2)} km/km² over ${W.rivers.length} streams`, 'warn');
    // 3. buildings are not in water, not on steep ground
    const wet = [], steep = [];
    for (const s of W.sites) {
      if (!['homestead', 'ghosttown', 'town', 'shack', 'camp', 'still', 'start', 'lookout'].includes(s.kind)) continue;

      // (the ground round it, not a creek's channel that runs past or under the track: the buildings themselves are checked against the water above)
      let mn = 1e9, mx = -1e9; for (let a = 0; a < 8; a++) { const x = s.x + Math.cos(a) * 5, z = s.z + Math.sin(a) * 5, inf = {}; sample(x, z, inf); if (inf.riverD < 1.5) continue; const y = height(x, z); mn = Math.min(mn, y); mx = Math.max(mx, y); }
      if (mx - mn > 2.2) steep.push(`${s.kind}@${s.x | 0},${s.z | 0} (${(mx - mn).toFixed(1)}m)`);
    }
    // (the buildings themselves, room by room: a camp's centre may well be the creek its houses line)
    // (ground well above the floor is the hill over a rock shelter's back, and a creek may run there)
    for (const f of g.indoors) for (const [a, b] of [[0, 0], [-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
      const lx = a * f.hx, lz = b * f.hz, x = f.x + lx * f.ca - lz * f.sa, z = f.z + lx * f.sa + lz * f.ca, w = waterAt(x, z);
      if (w && w.level > groundAt(x, z) + 0.05 && groundAt(x, z) < groundAt(f.x, f.z) + 1.5) { wet.push(`room@${f.x | 0},${f.z | 0}`); break; }
    }
    add('no buildings standing in water', wet.length === 0, wet.slice(0, 5).join(' ') || `ok (${g.indoors.length} rooms)`);
    add('buildings on level ground', steep.length === 0, steep.slice(0, 5).join(' ') || 'ok', 'warn');
    // 4. caves are roofed by rock and open onto ground at their mouth
    const caveIssues = [];
    for (const C of g.caves) {
      if (C.tunnel || !C.under) continue;
      const mx = C.x - C.ux * 3, mz = C.z - C.uz * 3, f0 = C.under.at(-1).f;
      if (Math.abs(height(mx, mz) - f0) > 1.6) caveIssues.push(`mouth step ${(height(mx, mz) - f0).toFixed(1)}m @${C.x | 0},${C.z | 0}`);
      if (GEO.layerAt(C.x, C.z, f0 + 1) !== ROCK.LIMESTONE) caveIssues.push(`not in limestone @${C.x | 0},${C.z | 0}`);
    }
    for (const U of g.unders) { // every part of it, side ways and all (tools/undergen.mjs goes into more)
      const q = U.g; let thin = 99, tx = 0, tz = 0; for (let k = 0; k < q.wd.length; k += 3) if (q.wd[k] > 0.3 && q.al[k] > 4) { const x = q.x0 + (k % q.nx) * 0.4, z = q.z0 + ((k / q.nx) | 0) * 0.4, t = height(x, z) - q.C[k]; if (t < thin) { thin = t; tx = x; tz = z; } }
      if (thin < 0.6) caveIssues.push(`${U.kind} roof ${thin.toFixed(1)}m thick @${tx | 0},${tz | 0}`);
      if (U.len < (U.kind === 'mine' ? 30 : 20)) caveIssues.push(`${U.kind} only ${U.len | 0}m long @${U.x | 0},${U.z | 0}`);
    }
    add('caves and mines: limestone, roofed, walk-in mouths', caveIssues.length === 0, caveIssues.join('; ') || `${g.unders.filter((u) => u.kind === 'cave').length} caves, ${g.unders.filter((u) => u.kind === 'mine').length} mines ok`);
    // 5. crossings stand clear of the water at normal flow
    let drown = 0; for (const fl of g.floors) if (fl.cross) { const w = waterAt(fl.x, fl.z); if (w && w.level > fl.y - 0.02) drown++; }
    add('stepping stones / logs above water', drown === 0, `${drown} walking surfaces under water`, 'warn');
    // 6. lakes don't show on land
    let lakeLeak = 0; for (const Lk of W.lakes) for (const c of Lk.cells) { const x = -HALF + ((c % GRID) + 0.5) * CELL, z = -HALF + (((c / GRID) | 0) + 0.5) * CELL; for (const [dx, dz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) { const k2 = cellIndex(x + dx, z + dz); if (Lk.dam && (x + dx - W.reservoir.x) * W.reservoir.dx + (z + dz - W.reservoir.z) * W.reservoir.dz > -1) continue; if (W.lakeId[k2] < 0 && height(x + dx, z + dz) < Lk.level - 0.05) lakeLeak++; } }
    add('lake shores above water', lakeLeak === 0, `${lakeLeak} shore samples below lake level`, 'warn');
    // 7. roads keep a wagon grade and stay out of the water
    let maxG = 0, wetRoad = 0, gAt = '';
    for (const r of W.roads || []) for (let i = 0; i < r.length; i += 3) {
      // grade of the ground actually under the road, over a team's length (~20 m)
      let j = i, d = 0; while (j < r.length - 1 && d < 20) { d += Math.hypot(r[j + 1].x - r[j].x, r[j + 1].z - r[j].z); j++; }
      if (d > 15) { const gr = Math.abs(height(r[j].x, r[j].z) - height(r[i].x, r[i].z)) / d; if (gr > maxG) { maxG = gr; const rq = riverAt(r[i].x, r[i].z), ns = W.sites.map((s) => [Math.hypot(s.x - r[i].x, s.z - r[i].z), s.kind]).sort((a, b) => a[0] - b[0])[0]; gAt = `@${r[i].x | 0},${r[i].z | 0} bed${(r[i].h - height(r[i].x, r[i].z)).toFixed(1)}m river ${rq.d.toFixed(0)}m ${ns[1]} ${ns[0] | 0}m`; } }
      const w = waterAt(r[i].x, r[i].z);
      if (w && w.level > height(r[i].x, r[i].z) + 0.5 && !(r.drowned && w.lake) && !(W.fords || []).some((f) => Math.hypot(f.x - r[i].x, f.z - r[i].z) < 25) && !(W.bridge && Math.hypot(W.bridge.x - r[i].x, W.bridge.z - r[i].z) < 40) && !bridgeAt(r[i].x, r[i].z)) wetRoad++; // (over a road bridge the road is on its deck; the old road the company's lake drowned is meant to be under it)
    }
    add('roads ≤ 22% grade (20 m spans)', maxG < 0.22, `max ${(maxG * 100).toFixed(0)}% ${gAt} (${(W.roads || []).length} roads)`, 'warn');
    add('roads dry except at fords', wetRoad < 4, `${wetRoad} road points >0.5 m under water away from fords`, 'warn');
    // 8. trees are not standing in water or in buildings
    let treeWet = 0, treeHouse = 0, trees = 0;
    for (const a of g.colliders.map.values()) for (const c of a) {
      if (c.kind !== 0 || c.box || c.drowned || c.y0 !== undefined || c.r > 1.3 || c._audited === g.time) continue;
      c._audited = g.time; trees++;
      const w = waterAt(c.x, c.z); if (w && w.level > height(c.x, c.z) + 0.3) treeWet++;
    }
    add('no trees in deep water', treeWet <= Math.max(3, trees * 0.002), `${treeWet} of ${trees} trunks in water`, 'warn');
    // 9. the way out can be reached on foot (fords, bridges and crossings allowed; swimming not)
    const reach = this.reachable();
    add('railroad reachable on foot from the start', reach.ok, reach.detail);
    // 10. waterfalls and dams make sense
    const badFalls = (W.falls || []).filter((fl) => !fl.dam && (fl.top - fl.bottom < 3 || fl.area < 5)).length;
    add('waterfalls: real drops on real creeks', badFalls === 0, `${(W.falls || []).filter((f) => !f.dam).length} falls, ${badFalls} suspect`, 'warn');
    // 11. dams hold level pools: water upstream of a dam is flat and at the crest
    let damBad = 0;
    for (const d of W.dams || []) { const w = waterAt(d.x - d.dx * 6, d.z - d.dz * 6); if (!w || Math.abs(w.level - d.top) > 0.4 + (W.flood.slow + W.flood.fast)) damBad++; }
    add('dams back up level pools', damBad === 0, `${(W.dams || []).length} dams (${(W.dams || []).filter((d) => d.kind === 'mill').length} mill), ${damBad} without a pool`, 'warn');
    // 12. the tools in the hotbar can be found in this world
    const lootHas = (k) => W.sites.some((q) => q.loot && q.loot[k]) || g.inv.has(k);
    add('field glasses and a hatchet can be found', lootHas('glasses') && lootHas('hatchet'), `glasses ${lootHas('glasses') ? 'yes' : 'NO'}, hatchet ${lootHas('hatchet') ? 'yes' : 'NO'}`);
    // 13. karst springs run: water at every resurgence cave mouth
    const wetNear = (c) => { for (let a = 0; a < 12; a++) for (const r of [0, 2, 4, 6]) if (waterAt(c.x - c.ux * 1.5 + Math.cos(a / 2) * r, c.z - c.uz * 1.5 + Math.sin(a / 2) * r)) return true; return false; };
    const dry = (W.caves || []).filter((c) => c.spring && !wetNear(c)).length;
    add('spring caves have a creek at the mouth', dry === 0, `${(W.caves || []).filter((c) => c.spring).length} spring caves, ${dry} dry`, 'warn');
    // 14. the ground you see is the ground you stand on, and it has no sudden steps
    const gm = this.groundMismatch(40000);
    // (you, the plants and the stones stand on the drawn ground, groundAt(); this measures how far
    // height(), which buildings, water and the rules use, departs from it)
    add('drawn ground close to height()', gm.p99 < 0.5, `p50 ${gm.p50.toFixed(2)} m, p99 ${gm.p99.toFixed(2)} m, max ${gm.max.toFixed(1)} m; ${gm.over30} of ${gm.n} over 0.3 m`, 'warn');
    const st = this.steps(60000);
    add('no sudden steps in the ground (near streams)', st.over1 < st.n * 0.0004, `${st.over1} of ${st.n} 2 cm steps jump over 25 cm${st.at ? ' e.g. @' + st.at : ''}`, 'warn');
    // 15. the railroad runs edge to edge on its grade, its ties on the ground, on ballast over a small dip
    // (up to 0.3 m) or on a trestle beyond it (landmarks.js buildRailroad), never buried in the ground;
    // and it stays near the ground: no fill-and-trestle miles in the air, no cutting a hundred feet deep
    if (W.rail?.length > 1) {
      const R = W.rail, e0 = R[0], e1 = R[R.length - 1], edge = (p) => HALF - Math.max(Math.abs(p.x), Math.abs(p.z));
      let maxG = 0, buried = 0, high = 0, deep = 0, n = 0, at = '', thin = 0, tl = 0;
      for (let i = 1; i < R.length; i++) {
        const a = R[i - 1], b = R[i], L = Math.hypot(b.x - a.x, b.z - a.z); maxG = Math.max(maxG, Math.abs(b.h - a.h) / Math.max(L, 0.1));
        for (let s2 = 0; s2 < L; s2 += 2) {
          const f = s2 / L, x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, h = a.h + (b.h - a.h) * f, over = h - groundAt(x, z); n++;
          // in a tunnel: the hill must stand well clear of the bore's crown (6.2 m) all through
          if (a.tun && b.tun) { tl += 2; if (-over < 6.5 + 2 && !tunnelPortals().some((P) => Math.hypot(x - P.x, z - P.z) < 6)) { /* (at a portal the face is the cover's end) */ thin++; at ||= `${x | 0},${z | 0} (cover ${(-over - 6.2).toFixed(1)} m)`; } continue; }
          if (over < -0.3) buried++;
          const g0 = W.H[cellIndex(x, z)]; if (h - g0 > 25) { high++; at ||= `${x | 0},${z | 0}`; } if (g0 - h > 25) { deep++; at ||= `${x | 0},${z | 0}`; }
        }
      }
      add('railroad: edge to edge, on grade, near the ground, ties on ground, ballast or trestle', edge(e0) < 10 && edge(e1) < 10 && maxG < 0.021 && buried < n * 0.01 && high + deep < n * 0.02 && thin < 3, `ends ${edge(e0).toFixed(0)} m and ${edge(e1).toFixed(0)} m from the edge, ruling grade ${(maxG * 100).toFixed(1)}%, ${buried} of ${n} tie spots buried, ${high} over 25 m up, ${deep} in cuttings over 25 m; ${(W.tunnels || []).length} tunnels (${tl} m), ${thin} spots with under 2 m of rock over the bore${at ? ' e.g. @' + at : ''}`, 'warn');
    }
    // 16. the water you see is the water the game believes in: wherever the drawn surface stands
    // above the ground, waterAt() must agree. Tested on the rendered meshes, at normal flow and in flood.
    for (const [label, F] of [['normal flow', { fast: 0, slow: 0 }], ['flood', { fast: 1, slow: 1 }]]) {
      const ws = this.waterMismatch(F);
      add(`drawn water agrees with the game (${label})`, ws.bad === 0, `${ws.bad} of ${ws.n} samples float (worst ${ws.worst.toFixed(1)} m${ws.at ? ' @' + ws.at : ''})`, ws.bad > ws.n * 0.001 ? 'fail' : 'warn');
      const wi = this.waterInvisible(F);
      add(`the game's water is drawn (${label})`, wi.bad === 0, `${wi.bad} of ${wi.n} wet samples undrawn (worst ${wi.worst.toFixed(1)} m${wi.at ? ' @' + wi.at : ''})`, wi.bad > wi.n * 0.002 ? 'fail' : 'warn');
    }
    return R;
  }

  // The ground you see is the terrain lattice (CHUNK/SEG spacing, each square split along the
  // (i+1,j)-(i,j+1) diagonal); the ground you stand on, and that trees and houses are set on, is
  // height(). Where they differ your feet sink or hang in the air. Samples the whole world.
  groundMismatch(n = 120000, list = null) {
    const st = CHUNK / SEG, lat = (x, z) => {
      const gx = x / st, gz = z / st, i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
      const h00 = height(i * st, j * st), h10 = height((i + 1) * st, j * st), h01 = height(i * st, (j + 1) * st);
      if (fx + fz < 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
      const h11 = height((i + 1) * st, (j + 1) * st);
      return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
    };
    let rnd = 12345; const R = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    const errs = [], cat = {};
    for (let k = 0; k < n; k++) {
      // half anywhere, half near the things with sharp edges: roads, banks, homeplaces
      let x, z;
      if (k % 2) { x = (R() * 2 - 1) * (HALF - 20); z = (R() * 2 - 1) * (HALF - 20); }
      else {
        const pick = R();
        if (pick < 0.4 && W.roads?.length) { const r = W.roads[(R() * W.roads.length) | 0], p = r[(R() * r.length) | 0]; x = p.x + (R() - 0.5) * 16; z = p.z + (R() - 0.5) * 16; }
        else if (pick < 0.8) { const r = W.rivers[(R() * W.rivers.length) | 0], p = r[(R() * r.length) | 0]; x = p.x + (R() - 0.5) * (p.w * 2 + 20); z = p.z + (R() - 0.5) * (p.w * 2 + 20); }
        else { const s = W.sites[(R() * W.sites.length) | 0]; x = s.x + (R() - 0.5) * 70; z = s.z + (R() - 0.5) * 70; }
      }
      if (caveHole(x, z)) continue;
      const e = lat(x, z) - height(x, z), a = Math.abs(e);
      errs.push(a);
      if (a > 0.3) {
        const i = {}; sample(x, z, i);
        const why = i.road > 0.05 ? 'road' : i.riverD < 3 ? 'river bank' : (W.sinks || []).some((s) => Math.hypot(s.x - x, s.z - z) < s.r * 1.3) ? 'sinkhole' : (W.quarries || []).some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 8) ? 'quarry' : (g_caveNear(x, z)) ? 'cave' : W.pads.some((P) => P.flat && Math.hypot(P.x - x, P.z - z) < P.r + 16) ? 'pad edge' : 'open ground';
        cat[why] = (cat[why] || 0) + 1;
        if (list && list.length < 3000) list.push([x, z, e, why]);
      }
    }
    errs.sort((a, b) => a - b);
    return { n: errs.length, p50: errs[(errs.length * 0.5) | 0], p99: errs[(errs.length * 0.99) | 0], max: errs[errs.length - 1], over30: errs.filter((v) => v > 0.3).length, cat };
  }

  // sudden steps: pairs of points 2 cm apart near streams (where the ground is shaped by several
  // things at once) whose heights differ by over 25 cm: a seam, not a steep face
  steps(n = 60000) {
    let rnd = 777; const R = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    let m = 0, over1 = 0, at = '';
    for (let k = 0; k < n; k++) {
      const r = W.rivers[(R() * W.rivers.length) | 0], p = r[(R() * r.length) | 0];
      const x = p.x + (R() - 0.5) * (p.w * 2 + 60), z = p.z + (R() - 0.5) * (p.w * 2 + 60), a = R() * 6.283;
      if (caveHole(x, z)) continue;
      m++;
      // (a jump, not a face: a cliff, a gorge wall or a fall's amphitheatre is steep but continuous; a seam
      // between two things shaping the ground changes height even across 2 cm)
      if (Math.abs(height(x + Math.cos(a) * 0.02, z + Math.sin(a) * 0.02) - height(x, z)) > 0.25) { over1++; at ||= `${x | 0},${z | 0}`; }
    }
    return { n: m, over1, at };
  }

  // the other way round: wherever waterAt() says you'd be wading or swimming, is water drawn there?
  // Rasterises the drawn surface (2 m cells, highest sheet) and walks every stream's cross-sections.
  waterInvisible(F, list = null) {
    const saved = W.flood; W.flood = F;
    let n = 0, bad = 0, worst = 0, at = '';
    try {
      const look = this.waterTop(F);
      for (const r of W.rivers) for (let i = 1; i < r.length - 1; i += 2) {
        const p = r[i], a = r[i - 1], b = r[i + 1], tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / tl, nz = (b.x - a.x) / tl;
        for (const sd of [-1, 1]) for (let o = 0; o < p.reach + 10; o += 2) {
          const x = p.x + nx * o * sd, z = p.z + nz * o * sd;
          if (Math.abs(x) > HALF - 12 || Math.abs(z) > HALF - 12) continue;
          const w = waterAt(x, z); if (!w || w.lake) continue;
          const h = height(x, z); if (w.level - h < 0.4) continue; // only where you'd wade deep or swim
          n++;
          const y = look(x, z);
          if (y > w.level - 0.4) continue;
          bad++;
          if (list && list.length < 4000) list.push([x, z, w.level - Math.max(y, h)]);
          if (w.level - Math.max(y, h) > worst) { worst = w.level - Math.max(y, h); at = `${x | 0},${z | 0}`; }
        }
      }
    } finally { W.flood = saved; }
    return { n, bad, worst, at };
  }

  // the drawn water surface, rasterised (2 m cells, the highest sheet): look(x, z) gives its height
  // there (the highest in the 3×3 cells around), -1e4 where none is drawn
  waterTop(F) {
    const saved = W.flood; W.flood = F;
    const C = 2, NX = Math.ceil(HALF * 2 / C), top = new Float32Array(NX * NX).fill(-1e4);
    try {
      for (const m of this.game.water) {
        const P = m.geometry.attributes.position.array, B = m.geometry.attributes.aBank.array, K = whole(m.geometry.attributes.aRise), R = m.geometry.userData.src, I = m.geometry.index.array;
        const sy = (v) => { const y = P[v * 3 + 1] + (R[v * 2] < 0 ? riseK(K[v * 3], K[v * 3 + 1], K[v * 3 + 2], F) : riseAt(R[v * 2], R[v * 2 + 1], 0, K[v * 3], K[v * 3 + 1], K[v * 3 + 2], F)); return y < B[v * 2] ? Math.min(y, B[v * 2 + 1] - 1.2) : y; };
        for (let t = 0; t < I.length; t += 3) {
          const a = I[t], b = I[t + 1], c = I[t + 2];
          const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], cx = P[c * 3], cz = P[c * 3 + 2];
          const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(d) < 1e-6) continue;
          const ya = sy(a), yb = sy(b), yc = sy(c);
          // (a creek's ribbon can be narrower than a cell: its corners and middle mark their cells too)
          for (const [px, pz, py] of [[ax, az, ya], [bx, bz, yb], [cx, cz, yc], [(ax + bx + cx) / 3, (az + bz + cz) / 3, (ya + yb + yc) / 3]]) {
            const k = Math.floor((pz + HALF) / C) * NX + Math.floor((px + HALF) / C); if (k >= 0 && k < top.length && py > top[k]) top[k] = py;
          }
          const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) + HALF) / C)), i1 = Math.min(NX - 1, Math.floor((Math.max(ax, bx, cx) + HALF) / C));
          const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) + HALF) / C)), j1 = Math.min(NX - 1, Math.floor((Math.max(az, bz, cz) + HALF) / C));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const x = -HALF + (i + 0.5) * C, z = -HALF + (j + 0.5) * C;
            const l1 = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / d, l2 = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / d;
            if (l1 < -0.05 || l2 < -0.05 || l1 + l2 > 1.05) continue;
            const y = ya * (1 - l1 - l2) + yb * l1 + yc * l2, k = j * NX + i;
            if (y > top[k]) top[k] = y;
          }
        }
      }
    } finally { W.flood = saved; }
    // (tight: the one cell only)
    return (x, z, tight = false) => { let y = -1e4; const i = Math.floor((x + HALF) / C), j = Math.floor((z + HALF) / C), m = tight ? 0 : 1; for (let dj = -m; dj <= m; dj++) for (let di = -m; di <= m; di++) { const k = (j + dj) * NX + i + di; if (k >= 0 && k < top.length) y = Math.max(y, top[k]); } return y; };
  }

  // samples every water triangle as drawn and compares it with the terrain and with waterAt()
  waterMismatch(F, list = null) {
    const saved = W.flood; W.flood = F;
    let n = 0, bad = 0, worst = 0, at = '';
    try {
      for (const m of this.game.water) {
        const P = m.geometry.attributes.position.array, FL = m.geometry.attributes.aFlow.array, F2 = whole(m.geometry.attributes.aFlow2), I = m.geometry.index.array;
        const B = m.geometry.attributes.aBank.array;
        // exactly as the water shader places the vertex
        const K = whole(m.geometry.attributes.aRise), R = m.geometry.userData.src;
        const surf = (v) => { const y = P[v * 3 + 1] + (R[v * 2] < 0 ? riseK(K[v * 3], K[v * 3 + 1], K[v * 3 + 2], F) : riseAt(R[v * 2], R[v * 2 + 1], 0, K[v * 3], K[v * 3 + 1], K[v * 3 + 2], F)); return y < B[v * 2] ? Math.min(y, B[v * 2 + 1] - 1.2) : y; };
        for (let t = 0; t < I.length; t += 3) {
          const a = I[t], b = I[t + 1], c = I[t + 2];
          for (const [wa, wb, wc] of [[1 / 3, 1 / 3, 1 / 3], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7]]) {
            const x = P[a * 3] * wa + P[b * 3] * wb + P[c * 3] * wc, z = P[a * 3 + 2] * wa + P[b * 3 + 2] * wb + P[c * 3 + 2] * wc;
            const y = surf(a) * wa + surf(b) * wb + surf(c) * wc;
            const h = height(x, z); n++;
            if (y - h < 0.35) continue; // hidden by the ground, or a thin edge
            const w = waterAt(x, z);
            if (w && w.level > y - 0.6) continue;
            bad++;
            if (list && list.length < 4000) list.push([x, z, y - h]);
            if (y - h > worst) { worst = y - h; at = `${x | 0},${z | 0}`; }
          }
        }
      }
    } finally { W.flood = saved; }
    return { n, bad, worst, at };
  }

  // grid search from the start to the town with a walker's limits
  reachable() {
    const N = GRID, H = W.H, st = site('start'), tw = site('town');
    if (!st || !tw) return { ok: false, detail: 'no start or town' };
    const ci = (p) => Math.floor((p.z + HALF) / CELL) * N + Math.floor((p.x + HALF) / CELL);
    const ok = new Uint8Array(N * N);
    const passable = (k) => {
      if (W.lakeId[k] >= 0) return false;
      const x = -HALF + ((k % N) + 0.5) * CELL, z = -HALF + (((k / N) | 0) + 0.5) * CELL;
      const rq = riverAt(x, z);
      if (rq.d < 0 && rq.depth > 0.9) {
        // deep water: only at a ford, a bridge or a dry crossing
        const near = (list, r) => (list || []).some((p) => Math.hypot(p.x - x, p.z - z) < r);
        return near(W.fords, 14) || (W.bridge && Math.hypot(W.bridge.x - x, W.bridge.z - z) < W.bridge.w * 1.3 + 6) || near(W.crossings, 6);
      }
      return true;
    };
    const s0 = ci(st), t0 = ci(tw), q = [s0]; ok[s0] = 1;
    let head = 0;
    const D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (head < q.length) {
      const k = q[head++];
      if (k === t0) return { ok: true, detail: `reached; ${q.length} cells explored` };
      const x = k % N, y = (k / N) | 0;
      for (const [dx, dy] of D) {
        const nx = x + dx, ny = y + dy; if (nx < 1 || ny < 1 || nx >= N - 1 || ny >= N - 1) continue;
        const q2 = ny * N + nx; if (ok[q2]) continue;
        if ((H[q2] - H[k]) / CELL > 1.15) continue; // a cliff you can't climb (you can drop down)
        if (!passable(q2)) continue;
        ok[q2] = 1; q.push(q2);
      }
    }
    return { ok: false, detail: `blocked after ${q.length} cells (cliffs or deep water)` };
  }

  // run the atmosphere forward without rendering; returns a compact log
  sim(days = 4, step = 4) {
    const env = this.game.env, P = this.game.player, out = [];
    const agg = { tMin: 99, tMax: -99, rainH: 0, storms: 0, iceMax: 0, glazeMax: 0, frostMax: 0, floodMax: 0, droughtMax: 0, snowMax: 0, phases: {} };
    for (let s = 0; s < days * 1200; s += step) {
      env.update(step, P);
      const t = env.valleyTemp;
      agg.tMin = Math.min(agg.tMin, t); agg.tMax = Math.max(agg.tMax, t);
      if (env.weather.rain > 0.2) agg.rainH += step / 50;
      if (env.weather.storm > 0.5) agg.storms += step;
      agg.iceMax = Math.max(agg.iceMax, env.ice || 0); agg.glazeMax = Math.max(agg.glazeMax, env.glaze || 0); agg.frostMax = Math.max(agg.frostMax, env.frost || 0);
      agg.floodMax = Math.max(agg.floodMax, W.flood.slow + W.flood.fast); agg.droughtMax = Math.max(agg.droughtMax, W.drought || 0); agg.snowMax = Math.max(agg.snowMax, env.snowCover);
      if (env.syn) agg.phases[env.syn.phase] = (agg.phases[env.syn.phase] || 0) + 1;
    }
    out.push(agg);
    return agg;
  }
}
