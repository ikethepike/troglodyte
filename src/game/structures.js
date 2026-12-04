import * as THREE from 'three';
import { SpatialHash } from '../util/spatial.js';
import { STANDING } from '../world/structure/structure.js';
import { obbDist, segObb } from '../world/structure/obb.js';

// Every structure in the world (world/structure/structure.js), found by where it stands, and the one way
// anything damages one: a blow at a point (a falling piece, a tree's crown), a blow along a line (a trunk
// coming down across a roof), a push over the whole of it (floodwater, a slide's toe). Each breaks the members
// it is too much for, they fall, and the building settles: what has lost its way to the ground follows them.
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3();
export class Structures {
  constructor(game) {
    this.game = game; this.list = []; this.hash = new SpatialHash(24);
  }
  add(S) {
    this.list.push(S);
    const c = S.center; this.hash.insert(S.hashE = { x: c.x, z: c.z, r: S.radius + 1, S });
  }
  // where it stands has changed (a house carried off by the flood)
  move(S) { if (S.hashE) this.hash.remove(S.hashE); const c = S.center; this.hash.insert(S.hashE = { x: c.x, z: c.z, r: S.radius + 1, S }); S.restCells = S.restCells; }
  near(x, z, r, fn) { this.hash.query(x, z, r, (o) => { if (Math.hypot(o.x - x, o.z - z) < o.r + r) fn(o.S); }); }
  byId(id) { return this.list.find((S) => S.id === id); }
  // how hard a member is to break: the energy (J) that snaps it, by what it is, how big and how sound
  toughness(m) { return 380 * m.strength * Math.max(0.08, m.cond) ** 1.3 * Math.sqrt(Math.max(1, m.mass)); }
  // a blow at a point: the energy spread over the members within reach, the nearest taking most
  hit({ p, dir = null, energy, radius = 0.8, cause = 'struck' }) {
    const out = [];
    this.near(p.x, p.z, radius + 1, (S) => {
      S.prepare();
      const lp = S.toLocal(p, _p), got = [];
      let wsum = 0;
      for (const m of S.members) { if (m.state !== STANDING) continue; const d = obbDist(m.obb, lp); if (d < radius) { const w = 1 - d / radius; got.push([m, w]); wsum += w; } }
      const broke = [];
      for (const [m, w] of got) if (energy * w / wsum > this.toughness(m)) broke.push(m);
      this.breakAll(S, broke, dir, energy, cause, out);
    });
    return out;
  }
  // a blow along a line (a falling trunk, from a to b, so thick): everything it passes through takes a share
  sweep({ a, b, radius = 0.4, energy, dir = null, cause = 'tree' }) {
    const out = [], len = a.distanceTo(b), mid = _p.addVectors(a, b).multiplyScalar(0.5).clone();
    this.near(mid.x, mid.z, len / 2 + radius + 1, (S) => {
      S.prepare();
      const la = S.toLocal(a, new THREE.Vector3()), lb = S.toLocal(b, new THREE.Vector3());
      const got = []; for (const m of S.members) if (m.state === STANDING && segObb(m.obb, la, lb, radius) >= 0) got.push(m);
      if (!got.length) return;
      // the first struck take the most; what lies further along the line less (the trunk is slowed)
      got.sort((m, n) => m.obb.c.distanceTo(la) - n.obb.c.distanceTo(la));
      let e = energy; const broke = [];
      for (const m of got) { const t = this.toughness(m); if (e * 0.5 > t) { broke.push(m); e -= t * 0.6; } else e -= t * 0.15; if (e <= 0) break; }
      this.breakAll(S, broke, dir, energy, cause, out);
      out.stopped = e <= 0;
    });
    return out;
  }
  // a push over the whole structure: fn(member, worldCentre) → a force (J of work it would do) and its direction
  push(S, fn, cause) {
    S.prepare();
    const broke = [];
    for (const m of S.members) {
      if (m.state !== STANDING) continue;
      const f = fn(m, S.toWorld(m.obb.c, _a)); if (!f) continue;
      if (f.e > this.toughness(m)) broke.push([m, f.dir]);
    }
    for (const [m, d] of broke) S.fall(m, cause, d ? d.clone().multiplyScalar(1.2) : null);
    const fell = S.settle(cause);
    return broke.length + fell.length;
  }
  breakAll(S, broke, dir, energy, cause, out) {
    if (!broke.length) return;
    const v = dir ? _b.copy(dir).normalize().multiplyScalar(Math.min(6, Math.sqrt(energy / 400))) : null;
    for (const m of broke) { S.fall(m, cause, v ? v.clone().add(new THREE.Vector3((Math.random() - 0.5), Math.random() * 0.5, (Math.random() - 0.5))) : null, new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3)); out.push(m); }
    const fell = S.settle(cause); out.push(...fell);
    this.game.audio?.crash?.();
  }
  update(dt) {
    // the buildings that have changed are drawn again (a few a frame)
    let budget = 3;
    for (const S of this.list) if (S.dirty && budget-- > 0) S.remesh();
    this.game.debris?.update(dt);
    this.game.debris?.flush();
  }
}
