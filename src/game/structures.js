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
  // ---------------------------------------------------------------- kept in a save
  // The world makes every building the same way every time (the years included), so only what has happened
  // to one since is kept: which members are down or gone, how burnt, where each piece came to rest, and where a
  // house the flood carried off now lies.
  toJSON() {
    const out = {};
    for (const S of this.list) {
      if (!S.gen) continue;
      const ch = [];
      S.members.forEach((m, i) => { const st = m.state === 3 ? 0 : m.state; if (st !== S.gen[i] || m.char > (S.genChar?.[i] ?? 0) + 0.05) ch.push([i, st, +m.char.toFixed(2), m.rest && st === 1 ? [...m.rest.p, ...m.rest.q] : 0]); });
      if (!ch.length && !S.moved) continue;
      out[S.id] = { c: ch, M: S.moved ? Array.from(S.mesh.matrix.elements, (v) => +v.toFixed(4)) : 0 };
    }
    return out;
  }
  // (old: from before what is searched was a thing of its own, structure/stash.js. A house's timbers have the numbers they
  // had, its furniture hasn't: what was done to that is let go, sooner than done to something else)
  fromJSON(d, old = false) {
    if (!d) return;
    const g = this.game;
    for (const [id, o] of Object.entries(d)) {
      const S = this.byId(id); if (!S) continue;
      S.prepare();
      if (o.M) { S.mesh.matrix.fromArray(o.M); S.mesh.matrixWorldNeedsUpdate = true; S.moved = true; this.move(S); }
      S.quiet = true; S.quietFell = [];
      const rnd = ((t) => () => (t = (t * 16807) % 2147483647) / 2147483647)(7); S.ageRnd = rnd;
      const furn = old && S.members.some((m) => m.stash);
      for (const [i, st, char, pose] of o.c) {
        const m = S.members[i]; if (!m || old && furn && m.layer === 'content' && m.kind !== 'stair') continue;
        if (char) { m.char = char; S.charMember?.(m); }
        if (st === 2) { m.state = 2; S.dirty = true; }
        else if (st === 1 && m.state === 0) { m.state = 1; S.dirty = true; if (pose) g.debris?.placeAt(S, m, pose); else g.debris?.lay(S, m, rnd); }
      }
      S.settle('load');
      for (const m of S.quietFell) if (m.state === 1) g.debris?.lay(S, m, rnd);
      S.quiet = false; S.quietFell = null;
      S.derive(); S.remesh(); S.ageRnd = null;
    }
  }
  // before a frame is drawn: whatever is in sight has its mesh (what is too far to see has none: render/farland.js)
  sync() { for (const S of this.list) if (!S.built && S.mesh?.visible) S.build(); }
  // the graphics card has lost everything (a phone does this to a page left in the background), and the meshes keep
  // no copy of what they sent it: made again
  restored() {
    for (const S of this.list) {
      if (S.built) { S.unbuild(); S.build(); }
      if (S.stayMesh) { S.stayMesh.geometry.dispose(); S.stayMesh.geometry = S.mergedOf(S.members.filter((m) => m.stays)); } // (the stone the flood left: game/floodwreck.js)
    }
  }
  update(dt) {
    for (const S of this.list) if (S.pend?.length) S.flush(); // (anything let go outside a settle)
    // the buildings that have changed are drawn again: as many as fit in a millisecond and a half a frame
    // (always one), so a dawn's rot or a gale over a whole camp doesn't land in a single frame
    const t0 = performance.now();
    for (const S of this.list) if (S.dirty) { S.remesh(); if (performance.now() - t0 > 1.5) break; }
    this.game.debris?.update(dt);
    this.game.debris?.flush();
  }
}
