import * as THREE from 'three';
import { W, surgeOn, groundAt, nearestWaterDist, waterNear } from '../world/worldgen.js';
import { STANDING, MATS as SMATS } from '../world/structure/structure.js';
import { obbAabb } from '../world/structure/obb.js';

// ------------------------------------------------------------------ floodwater and what stands in it
// When the creek comes up round a building (waterAt: the flood's own stage, its current), the water works on
// every member it reaches: it pushes on what stands across it (½ρCv², on the member's face under water),
// scours round the piers till they go, and where it stands over the floor it lifts the floorboards and
// floats out what was in the rooms. A frame house is a box of dry wood: when the water under it would
// float more than it weighs and what it stands on, it lifts off its piers and goes off down the flood whole,
// turning, until it grounds on a bar or strikes the bank, and there it breaks up. What floats goes on with
// the water (game/debris.js) and is left in the drift when the flood goes down.
const RHO = 1000;
const _v = new THREE.Vector3(), _q = new THREE.Quaternion();

export class FloodWreck {
  constructor(game) { this.game = game; this.clock = 0; this.wet = null; this.rafts = []; }
  // which buildings stand anywhere near water (once): only they are watched
  // (a few each frame while the creek is down; all at once if a flood comes first)
  watch(all = true) {
    const L = this.game.structures.list; this.wq ??= 0; this.wl ??= [];
    for (let k = 0; this.wq < L.length && (all || k < 6); k++, this.wq++) { const S = L[this.wq], c = S.center; if (!S.firm && nearestWaterDist(c.x, c.z) < S.radius + 45) this.wl.push(S); }
    if (this.wq >= L.length) this.wet = this.wl;
  }
  update(dt) {
    const g = this.game, F = W.flood;
    for (const R of this.rafts) this.drift(R, dt);
    this.rafts = this.rafts.filter((R) => !R.done);
    // only when the creek is up (a flood, or a breach surge coming down): at its own stage the water that
    // runs past a dock's legs or through a yard's branch is no harm to anything
    if (F.fast + F.slow + (F.bare || 0) * (W.burnMax || 0) < 0.02 && !surgeOn()) { this.idle = true; if (!this.wet) this.watch(false); return; }
    if (!this.wet) this.watch();
    this.clock += dt;
    if (this.idle) { this.idle = false; for (const S of this.wet) S._fw = this.clock; }
    // a few at a time, round the list, within a budget each frame: each one worked for the time since it last was
    const t0 = performance.now(), n = this.wet.length;
    for (let k = 0; k < n && performance.now() - t0 < 1.5; k++) {
      const S = this.wet[this.i = ((this.i ?? -1) + 1) % n];
      if (S.floating || S.gone) continue;
      if (S._fw == null) { S._fw = this.clock; continue; }
      const el = Math.min(2, this.clock - S._fw); if (el < 0.4) continue;
      S._fw = this.clock; this.work(S, el);
    }
  }
  // the water at a point of a building, in the world: { depth over y, v (m/s), dir }
  water(x, z) {
    const C = this.cache; let key;
    if (C) { key = Math.round(x) * 65536 + Math.round(z); if (C.has(key)) return C.get(key); }
    const w = waterNear(x, z); const l = w && (Math.hypot(w.fx, w.fz) || 1), o = w ? { level: w.level, v: w.vel ?? w.speed ?? 0, dx: w.fx / l, dz: w.fz / l } : null;
    if (C) C.set(key, o);
    return o;
  }
  work(S, dt) {
    const g = this.game, c = S.center, r = S.radius;
    // a quick look first: is there water round its foot at all?
    let any = false; for (const [a, b] of [[0, 0], [r * 0.6, 0], [-r * 0.6, 0], [0, r * 0.6], [0, -r * 0.6]]) { const w = this.water(c.x + a, c.z + b); if (w && w.level > groundAt(c.x + a, c.z + b) + 0.05) { any = true; break; } }
    if (!any) return;
    S.prepare(); this.cache = new Map();
    const M = S.M; let buoy = 0, weight = 0, floorDepth = 0, n = 0;
    const broke = [];
    for (const m of S.members) {
      if (m.state !== STANDING) continue;
      const A = obbAabb(m.obb), wc = _v.copy(m.obb.c).applyMatrix4(M), lo = wc.y - (A.y1 - A.y0) / 2, hi = wc.y + (A.y1 - A.y0) / 2;
      const rho = SMATS[m.mat]?.rho ?? 500;
      weight += m.mass;
      const w = this.water(wc.x, wc.z); if (!w || w.level <= lo) continue;
      const sub = Math.min(1, (w.level - lo) / Math.max(0.05, hi - lo));
      if (rho < 950) buoy += m.mass * (RHO / rho) * sub * (m.layer === 'content' ? 0 : 1); // (what's tight enough to float the house: its frame and walls; not loose things)
      if (m.kind === 'floor' || m.kind === 'sill') { floorDepth = Math.max(floorDepth, w.level - hi); n++; }
      // the push across it (drag on the face under water) and, for wood under water that holds nothing up,
      // the lift of the water under it: the nails work loose under it, second by second, till it goes
      const face = (A.y1 - A.y0) * sub * Math.max(A.x1 - A.x0, A.z1 - A.z0, 0.2), v = w.v * 1.6;
      let F = 0.5 * RHO * 1.2 * face * v * v;
      if (rho < 950 && !m.carries) F += Math.max(0, RHO / rho - 1) * m.mass * 9.8 * sub;
      // scour: the current digs round a pier's foot (and a sill's) till it goes
      if (m.anchor && m.mat === 'stone') { m.cond -= dt * w.v * Math.max(0, w.level - lo) * 0.012; if (m.cond < 0.1) broke.push([m, w]); continue; }
      m.cond -= dt * F / g.structures.toughness(m) * 0.6;
      if (m.cond < 0.1) broke.push([m, w]);
    }
    this.cache = null;
    for (const [m, w] of broke) S.fall(m, 'flood', new THREE.Vector3(w.dx * w.v * 0.7, 0.3, w.dz * w.v * 0.7));
    if (broke.length) { S.settle('flood'); if (!S.floodTold && Math.hypot(c.x - g.player.pos.x, c.z - g.player.pos.z) < 120) { S.floodTold = true; g.tell?.('the flood got into an old house and took the floor out of it.', 'flood'); } }
    // off its piers: the water under it would float more than it weighs (and its piers are going)
    const piers = S.members.filter((m) => m.anchor && m.state === STANDING && m.mat === 'stone' && m.kind !== 'chimney').length;
    if (floorDepth > 0.35 && buoy > weight * (0.85 + piers * 0.04) && S.members.filter((m) => m.state === STANDING).length > 40) this.lift(S);
  }
  // the house goes off its piers, whole: what's stone stays (the piers, the chimney), the rest floats
  lift(S) {
    const g = this.game;
    S.floating = true;
    // the stone stays where it is: piers and chimney courses go to the wreck where they stand
    for (const m of S.members) if (m.state === STANDING && (m.mat === 'stone' || m.mat === 'brick')) { m.state = 3; m.stays = true; }
    // what you walked on and sheltered in: gone with it
    S.prepare();
    for (const L of S.cols || []) if (L.on) { g.colliders.remove(L.col); L.on = false; }
    for (const L of S.floorL || []) if (L.on) { const i = g.floors.indexOf(L.f); if (i >= 0) g.floors.splice(i, 1); L.on = false; }
    for (const R of S.rooms || []) if (R.on) { R.on = false; const i = g.indoors.indexOf(R.f); if (i >= 0) g.indoors.splice(i, 1); for (let k = g.shelters.length - 1; k >= 0; k--) if (g.inside([R.f], g.shelters[k].x, g.shelters[k].z)) g.shelters.splice(k, 1); g.interactables.query(R.f.x, R.f.z, R.f.br + 0.5, (o) => { if ((o.kind === 'sleep' || o.kind === 'loot' || o.kind === 'hearth') && g.inside([R.f], o.x, o.z)) g.interactables.remove(o); }); }
    for (const D of [...(g.doors || [])]) if (D.S === S) g.debris.dropDoor(D);
    // the stone left standing: its own structure would be cleaner, but it is enough to leave it drawn
    const stay = S.members.filter((m) => m.stays);
    if (stay.length) { const T = new THREE.Mesh(S.mergedOf(stay), S.mat); T.matrix.copy(S.M); T.matrixAutoUpdate = false; T.matrixWorldNeedsUpdate = true; T.castShadow = T.receiveShadow = true; g.scene.add(T); S.stayMesh = T; }
    S.remesh();
    const M = S.M.clone(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); M.decompose(pos, q, sc);
    this.rafts.push({ S, pos, q, vel: new THREE.Vector3(), spin: (Math.random() - 0.5) * 0.25, t: 0, draft: 0.4 });
    g.audio?.crash?.(); g.moment?.('collapse');
    if (Math.hypot(pos.x - g.player.pos.x, pos.z - g.player.pos.z) < 200) { g.toast?.('With a groan the whole house lifts off its piers and goes off down the flood.'); g.tell?.('you watched the flood lift an old house off its piers and carry it away.', 'flood'); }
  }
  drift(R, dt) {
    const S = R.S, w = this.water(R.pos.x, R.pos.z), g = this.game;
    R.t += dt;
    if (w) {
      R.vel.x += (w.dx * w.v * 0.8 - R.vel.x) * Math.min(1, dt * 0.6); R.vel.z += (w.dz * w.v * 0.8 - R.vel.z) * Math.min(1, dt * 0.6);
      R.pos.y += (w.level - R.draft - (R.pos.y + 0.5)) * Math.min(1, dt * 1.5);
    } else { R.vel.multiplyScalar(1 - Math.min(1, dt * 3)); R.pos.y -= dt * 2; }
    R.pos.addScaledVector(R.vel, dt);
    _q.setFromAxisAngle(_v.set(0, 1, 0), R.spin * dt); R.q.premultiply(_q);
    // a slow roll in the current
    const roll = Math.sin(R.t * 0.9) * 0.04;
    S.mesh.matrix.compose(R.pos, R.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_v.set(1, 0, 0), roll)), new THREE.Vector3(1, 1, 1));
    S.mesh.matrixWorldNeedsUpdate = true;
    // grounded (the water under it too shallow for it), or against the bank: it breaks up there
    const gy = groundAt(R.pos.x, R.pos.z), shallow = !w || w.level - gy < 0.6;
    if (shallow || R.t > 90) {
      R.done = true; S.floating = false; S.grounded = true; S.moved = true; g.structures.move(S);
      g.structures.hit({ p: R.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), dir: R.vel.clone().setY(-0.5), energy: 4e4 + R.vel.length() * 2e4, radius: S.radius * 0.8, cause: 'flood' });
      g.audio?.crash?.();
    }
  }
}
