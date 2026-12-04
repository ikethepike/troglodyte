import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { groundAt, waterAt } from '../world/worldgen.js';
import { STANDING, MATS as SMATS } from '../world/structure/structure.js';
import { obbTouch, obbAabb } from '../world/structure/obb.js';

// ------------------------------------------------------------------ a building coming down
// What decides that a member fails is the structure model (world/structure/structure.js: what holds what up,
// the braces of a wall, the rafters of a roof side; game/structures.js and the hazards: what a blow or the
// water or the fire breaks). What happens to the members that have failed is physics (Rapier): each is a
// rigid body, its own box and mass, joined to the members it was built into the way it was built: nailed
// framing on pins (a stud wall without its boards racks over into a parallelogram and goes down on its
// face, still in one piece till its nails pull), the parts of one roof side rigid to each other (it comes
// down as a slab), a wall that has racked pinned at its foot to the sill that still stands (it hinges over).
// A joint pulls apart when the two members it holds are pulled more than a few centimetres apart or twisted
// past a few tens of degrees: what is left of a building falls, tears, piles up, slides off the pile, comes
// to rest. What still stands is in the way (fixed bodies, their own boxes), and the ground (a height field
// over the place), and a tree falling through it (a moving capsule). Water lifts and carries the wood.
// When it has all come to rest the pieces are handed to game/debris.js as wreck, where they lie in a save.
const G = -9.81, DT = 1 / 30, MAXBODIES = 700, PIN = 0.09, TWIST = 0.9;
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

export class Collapse {
  constructor(game) {
    this.game = game; this.ready = false; this.events = [];
    RAPIER.init().then(() => { this.ready = true; }).catch((e) => console.warn('rapier', e));
  }
  // one physics world for each building coming down (it lives until the last of it comes to rest)
  event(S) {
    let E = this.events.find((e) => e.S === S);
    if (E) return E;
    const world = new RAPIER.World({ x: 0, y: G, z: 0 });
    world.timestep = DT;
    world.integrationParameters.numSolverIterations = 8;
    E = { S, world, bodies: new Map(), statics: new Map(), joints: [], pins: new Map(), noContact: new Set(), t: 0, acc: 0, quiet: 0, extra: [] };
    // the ground under and round the building: a height field (rebuilt if the ground moves under it: a slide)
    this.ground(E);
    E.hooks = { filterContactPair: (c1, c2) => (E.noContact.has(c1 < c2 ? c1 + ',' + c2 : c2 + ',' + c1) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE), filterIntersectionPair: () => true };
    this.events.push(E);
    return E;
  }
  ground(E) {
    const S = E.S, c = S.center, R = S.radius + 14, n = 48, step = (2 * R) / n;
    if (E.groundBody) E.world.removeRigidBody(E.groundBody);
    const h = new Float32Array((n + 1) * (n + 1));
    // (Rapier's height field: rows along x, columns along z, column-major)
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) h[i * (n + 1) + j] = groundAt(c.x - R + i * step, c.z - R + j * step) - c.y;
    const body = E.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, c.y, c.z));
    E.world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, h, { x: 2 * R, y: 1, z: 2 * R }).setFriction(0.9), body);
    E.groundBody = body;
  }
  // the box of a member in the world: centre, rotation (the member's own axes in the building's frame)
  pose(S, m) {
    const M = S.M, c = m.obb.c.clone().applyMatrix4(M), qS = new THREE.Quaternion().setFromRotationMatrix(_m.extractRotation(M));
    const qL = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(m.obb.u[0], m.obb.u[1], m.obb.u[2]));
    return { c, q: qS.clone().multiply(qL), qL, qS };
  }
  collider(m, shrink = 0.012) {
    const h = m.obb.h.map((v) => Math.max(0.006, v - shrink));
    const vol = 8 * h[0] * h[1] * h[2];
    return RAPIER.ColliderDesc.cuboid(h[0], h[1], h[2]).setDensity(Math.max(30, Math.max(4, m.mass) / vol)) // (nothing lighter than a few kilos: a sliver between heavy timbers is flung otherwise).setFriction(0.75).setRestitution(0.05).setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
  }
  // a member still standing near what is coming down: in the way, and a thing to be pinned to
  fixed(E, m) {
    let F = E.statics.get(m);
    if (F) return F;
    const p = this.pose(E.S, m);
    const body = E.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.c.x, p.c.y, p.c.z).setRotation(p.q));
    const col = E.world.createCollider(this.collider(m, 0.004), body);
    F = { m, body, col }; E.statics.set(m, F);
    return F;
  }
  // members of S set going. mode: 'loose' (their support gone: they fall, joined to each other as built),
  // 'rack' (an assembly that has lost its bracing: joined as built, and pinned to what still stands of the
  // building where they touch it), 'struck' (one member knocked out, with a velocity)
  add(S, ms, mode = 'loose', vel = null, spin = null) {
    if (!this.ready) return false;
    const E = this.event(S), D = this.game.debris;
    // a racked assembly takes with it what rests on it (and what rests on that): the roof over a wall that
    // goes over comes down with it, still nailed together, pinned where it meets what still stands
    if (mode === 'rack') {
      const seen = new Set(ms), q = [...ms];
      for (let k = 0; k < q.length && seen.size < 450; k++) {
        const a = q[k];
        for (const j of a.links || []) {
          const n = S.members[j];
          if (seen.has(n) || n.state !== STANDING || n.anchor || n.mat === 'stone' || n.mat === 'brick' || n.obb.c.y <= a.obb.c.y + 0.05) continue;
          seen.add(n); q.push(n); n.state = 1; n.cause = 'carried'; S.dirty = true;
        }
      }
      ms = [...seen];
    }
    const fresh = [];
    // (what is rigid in itself goes as one body of many boxes: a roof side, a pen's log wall; framing nailed
    // together goes member by member, on pins, so it can rack)
    const compounds = new Map();
    for (const m of ms) {
      if (E.bodies.has(m)) continue;
      const F = E.statics.get(m); if (F) { E.world.removeRigidBody(F.body); E.statics.delete(m); }
      const key = m.group && (m.group[0] === 'r' || m.group[0] === 's' || m.kind === 'log' || m.kind === 'daub') && mode !== 'struck' ? m.group : null;
      if (key) { let L = compounds.get(key); if (!L) compounds.set(key, L = []); L.push(m); } else compounds.set(m, [m]);
    }
    for (const [, L] of compounds) {
      if (E.bodies.size >= MAXBODIES) { for (const m of L) D?.spawn(S, m, vel, spin); continue; } // (past what is worth simulating: the old way)
      // the body: at the middle of its members, turned as the building is
      const c = new THREE.Vector3(); for (const m of L) c.add(this.pose(S, m).c); c.multiplyScalar(1 / L.length);
      const qS = new THREE.Quaternion().setFromRotationMatrix(_m.extractRotation(S.M)), qSi = qS.clone().invert();
      const body = E.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(c.x, c.y, c.z).setRotation(qS).setLinearDamping(0.25).setAngularDamping(1.2).setCcdEnabled(L.length === 1 && L[0].long > 2));
      const m0 = L[0], v0 = vel || m0._vel, w0 = spin || m0._spin;
      if (v0) body.setLinvel({ x: v0.x, y: v0.y, z: v0.z }, true);
      if (w0) body.setAngvel({ x: w0.x, y: w0.y, z: w0.z }, true);
      for (const m of L) {
        m._vel = m._spin = null;
        const p = this.pose(S, m), lt = p.c.clone().sub(c).applyQuaternion(qSi), lq = qSi.clone().multiply(p.q);
        const col = E.world.createCollider(this.collider(m).setTranslation(lt.x, lt.y, lt.z).setRotation(lq), body);
        const g = m.geo.clone(); g.translate(-m.obb.c.x, -m.obb.c.y, -m.obb.c.z);
        const mesh = new THREE.Mesh(g, S.mat); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
        this.game.scene.add(mesh);
        // (the member's place in its body, and its mesh's turn from its box's axes)
        const B = { m, body, col, mesh, lt, lq, qLi: p.qL.clone().invert(), wood: (SMATS[m.mat]?.rho ?? 500) < 950, hit: false, compound: L.length > 1 };
        E.bodies.set(m, B); fresh.push(B);
      }
    }
    if (!fresh.length) return true;
    // the joints: to each other as built; for a racked assembly, to what still stands where it touches it
    const joined = new Set();
    for (const B of fresh) {
      const m = B.m;
      for (const j of m.links || []) {
        const n = S.members[j];
        const other = E.bodies.get(n);
        const key = Math.min(m.i, n.i) * 100003 + Math.max(m.i, n.i);
        if (joined.has(key)) continue;
        if (other) {
          if (other.body === B.body) continue; // (the same body)
          if (mode === 'struck') { this.overlap(E, B.col, other.col, m, n); continue; } // (knocked clean out)
          joined.add(key);
          this.join(E, B, other, m, n);
        } else if (n.state === STANDING) {
          const F = this.fixed(E, n);
          this.overlap(E, B.col, F.col, m, n);
          // (a racked assembly is pinned at its foot: at most two pins a body, to what holds it below, of another
          // assembly: a hinge line, not a vice that the solver fights)
          if (mode === 'rack' && (n.anchor || n.obb.c.y < m.obb.c.y) && n.group !== m.group) {
            const pins = (E.pins.get(B.body) || 0); if (pins < 2) { E.pins.set(B.body, pins + 1); joined.add(key); this.join(E, B, F, m, n); }
          }
        }
      }
      // what stands round it, in its way (the boxes all along it), so it falls against the house, not through it;
      // and whatever it starts out inside of (built into, lapped over) it is not pushed out of
      const A = obbAabb(m.obb), seen = new Set();
      for (let x = A.x0; x <= A.x1 + 0.25; x += 0.5) for (let z = A.z0; z <= A.z1 + 0.25; z += 0.5) for (const i of S.restCell2(Math.min(x, A.x1), Math.min(z, A.z1))) {
        if (seen.has(i)) continue; seen.add(i);
        const n = S.members[i]; if (n === m) continue;
        const nb = E.bodies.get(n);
        if (nb) this.overlap(E, B.col, nb.col, m, n);
        else if (n.state === STANDING) { const F = this.fixed(E, n); this.overlap(E, B.col, F.col, m, n); }
      }
    }
    return true;
  }
  // members built into each other (lapped, let in, notched) start out overlapping: they are not to push apart
  overlap(E, c1, c2, m, n) {
    if (!obbTouch(m.obb, n.obb, 0.012)) return; // (overlapping, or near enough to be wedged in at the start)
    const a = c1.handle, b = c2.handle; E.noContact.add(a < b ? a + ',' + b : b + ',' + a); // (handles aren't small integers: a string key)
  }
  join(E, A, B, m, n) {
    // where they meet: the middle of the two boxes' overlap, near enough
    const pa = this.pose(E.S, m), pb = this.pose(E.S, n);
    const c = pa.c.clone().lerp(pb.c, 0.5);
    // (pinned, or rigid: the parts of one roof side, the logs of a pen, a sash in its frame)
    const rigid = m.group && m.group === n.group && (m.group[0] === 'r' || m.group[0] === 's' || m.kind === 'log' || n.kind === 'log') || m.kind === 'sash' || n.kind === 'sash' || m.kind === 'glass' || n.kind === 'glass';
    const ba = A.body, bb = B.body;
    const la = this.local(ba, c), lb = this.local(bb, c);
    let data;
    if (rigid) {
      const qa = ba.rotation(), qb = bb.rotation();
      const ra = new THREE.Quaternion(qa.x, qa.y, qa.z, qa.w).invert(), rb = new THREE.Quaternion(qb.x, qb.y, qb.z, qb.w).invert();
      data = RAPIER.JointData.fixed(la, { x: ra.x, y: ra.y, z: ra.z, w: ra.w }, lb, { x: rb.x, y: rb.y, z: rb.z, w: rb.w });
    } else data = RAPIER.JointData.spherical(la, lb);
    const j = E.world.createImpulseJoint(data, ba, bb, true);
    j.setContactsEnabled(false);
    const strength = Math.max(0.15, Math.min(m.cond, n.cond)) * (rigid ? 1 : 0.8);
    E.joints.push({ j, a: ba, b: bb, la, lb, rigid, q0: this.relQ(ba, bb), strength });
  }
  local(body, w) { const t = body.translation(), r = body.rotation(); return _v.set(w.x - t.x, w.y - t.y, w.z - t.z).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w).invert()).clone(); }
  relQ(a, b) { const ra = a.rotation(), rb = b.rotation(); return new THREE.Quaternion(ra.x, ra.y, ra.z, ra.w).invert().multiply(new THREE.Quaternion(rb.x, rb.y, rb.z, rb.w)); }
  world(body, l) { const t = body.translation(), r = body.rotation(); return new THREE.Vector3(l.x, l.y, l.z).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w)).add(new THREE.Vector3(t.x, t.y, t.z)); }
  // a moving obstacle: the trunk of a tree coming down (world/aftermath.js), as a capsule from a to b
  trunk(S, key, a, b, r) {
    if (!this.ready) return;
    const E = this.events.find((e) => e.S === S); if (!E) return;
    let T = E.extra.find((x) => x.key === key);
    const mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a), L = dir.length(); dir.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    if (!T) {
      const body = E.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(mid.x, mid.y, mid.z).setRotation(q));
      E.world.createCollider(RAPIER.ColliderDesc.capsule(Math.max(0.1, L / 2 - r), r).setFriction(0.8), body);
      T = { key, body }; E.extra.push(T);
    } else { T.body.setNextKinematicTranslation(mid); T.body.setNextKinematicRotation(q); }
  }
  update(dt) {
    if (!this.ready || !this.events.length) return;
    const g = this.game, P = g.player?.pos;
    for (const E of [...this.events]) {
      E.acc += Math.min(dt, 0.1);
      let steps = 0;
      while (E.acc >= DT && steps < 4) {
        E.acc -= DT; steps++; E.t += DT;
        this.water(E);
        E.world.step(undefined, E.hooks);
        this.tear(E);
        // (nothing in a falling building goes faster than a fall from its roof: a body flung out of a jam is
        // a solver's error, not a thing that happens)
        for (const B of E.bodies.values()) { const v = B.body.linvel(); if (v.y > 2.5) { v.y = 2.5; B.body.setLinvel(v, true); } const sp = Math.hypot(v.x, v.y, v.z); if (sp > 11) B.body.setLinvel({ x: v.x * 11 / sp, y: v.y * 11 / sp, z: v.z * 11 / sp }, true); const w = B.body.angvel(), ws = Math.hypot(w.x, w.y, w.z); if (ws > 8) B.body.setAngvel({ x: w.x * 8 / ws, y: w.y * 8 / ws, z: w.z * 8 / ws }, true); }
      }
      // the meshes where their bodies are
      let moving = 0;
      for (const B of E.bodies.values()) {
        const t = B.body.translation(), r = B.body.rotation(), bq = new THREE.Quaternion(r.x, r.y, r.z, r.w);
        const wp = B.lt.clone().applyQuaternion(bq).add(_v.set(t.x, t.y, t.z)), wq = bq.clone().multiply(B.lq);
        _q.copy(wq).multiply(B.qLi);
        B.mesh.matrix.compose(wp, _q, new THREE.Vector3(1, 1, 1)); B.mesh.matrixWorldNeedsUpdate = true; B.wp = wp; B.wq = wq;
        const lv = B.body.linvel(), sp = Math.hypot(lv.x, lv.y, lv.z);
        if (!B.body.isSleeping() && sp > 0.08) moving++;
        // (it comes down on you)
        if (P && !B.hit && sp > 3 && B.m.mass > 8 && Math.hypot(wp.x - P.x, wp.z - P.z) < Math.max(...B.m.obb.h) * 0.7 + 0.4 && wp.y > P.y - 0.2 && wp.y < P.y + 2) {
          B.hit = true; const dmg = Math.min(70, 4 + B.m.mass * sp * 0.02); g.player.hurt(dmg, 'collapse');
        }
        if (wp.y < -400) moving = 0;
      }
      E.quiet = moving ? 0 : E.quiet + dt;
      if (E.quiet > 1.5 || E.t > 40) this.settleOut(E);
    }
  }
  // water under them: wood floats (about half under) and goes with the current
  water(E) {
    const done = new Set();
    for (const B of E.bodies.values()) {
      if (done.has(B.body)) continue; done.add(B.body);
      if (B.wet) { B.body.resetForces(true); B.wet = false; } // (Rapier keeps a force till it is reset)
      const t = B.body.translation(), w = waterAt(t.x, t.z); if (!w) continue;
      const ext = Math.max(...B.m.obb.h) * 0.5, sub = Math.min(1, Math.max(0, (w.level - (t.y - ext)) / (2 * ext)));
      if (sub <= 0) continue;
      const mass = B.body.mass(), rho = SMATS[B.m.mat]?.rho ?? 500, l = Math.hypot(w.fx, w.fz) || 1, v = (w.vel ?? w.speed ?? 0), lv = B.body.linvel();
      B.body.addForce({ x: 0, y: -G * mass * sub * Math.min(2.2, 1000 / rho), z: 0 }, true);
      const k = mass * 1.2 * sub;
      B.body.addForce({ x: (w.fx / l * v - lv.x) * k, y: -lv.y * k * 0.5, z: (w.fz / l * v - lv.z) * k }, true);
      B.wet = true;
    }
  }
  // joints pulled apart or twisted past what the nails will take: gone
  tear(E) {
    for (let k = E.joints.length - 1; k >= 0; k--) {
      const J = E.joints[k];
      if (!J.j.isValid()) { E.joints.splice(k, 1); continue; }
      const pa = this.world(J.a, J.la), pb = this.world(J.b, J.lb), stretch = pa.distanceTo(pb);
      let twist = 0;
      if (J.rigid) { const rq = this.relQ(J.a, J.b); twist = 2 * Math.acos(Math.min(1, Math.abs(rq.dot(J.q0)))); }
      if (stretch > PIN * J.strength || twist > TWIST * J.strength) { E.world.removeImpulseJoint(J.j, true); E.joints.splice(k, 1); }
    }
  }
  // all of it at rest: into the wreck, as pieces (game/debris.js)
  settleOut(E) {
    const D = this.game.debris, S = E.S;
    for (const B of E.bodies.values()) {
      const t = B.body.translation(), r = B.body.rotation(), bq = new THREE.Quaternion(r.x, r.y, r.z, r.w);
      const wp = B.lt.clone().applyQuaternion(bq).add(new THREE.Vector3(t.x, t.y, t.z)), q = bq.clone().multiply(B.lq).multiply(B.qLi);
      const p = { S, m: B.m, g: B.mesh.geometry, mat: S.mat, pos: wp, q, u: B.m.obb.u, h: B.m.obb.h, mass: B.m.mass, burn: 0, mesh: B.mesh };
      B.mesh.matrixAutoUpdate = true; B.mesh.position.copy(p.pos); B.mesh.quaternion.copy(q);
      this.game.scene.remove(B.mesh);
      if (wp.y > -400) D?.rest(p);
    }
    E.world.free();
    this.events.splice(this.events.indexOf(E), 1);
  }
}
