import * as THREE from 'three';
import { height, CHUNK, SEG, waterNear } from '../world/worldgen.js';
import { STANDING, MATS as SMATS } from '../world/structure/structure.js';
import { obbTouch, obbAabb } from '../world/structure/obb.js';

// ------------------------------------------------------------------ a building coming down
// What decides that a member fails is the structure model (world/structure/structure.js: what holds what up,
// the load through the frame, the braces of a wall; game/structures.js and the hazards: what a blow or the
// water or the fire breaks). What happens to the members that have failed is physics (Rapier, stepped in
// game/collapseWorker.js, off this thread): each is a rigid body joined to the members it was built into the
// way it was built — nailed framing on pins (a stud wall without its boards racks over into a parallelogram
// and goes down in one piece till its nails pull), a roof side or a pen's log wall one body of many boxes
// (it comes down as a slab), a wall that has racked pinned at its foot to what still stands and taking what
// it carried with it. A joint pulls apart when the members it holds are pulled a few centimetres apart or
// twisted past a few tens of degrees. What still stands is in the way, and the ground, and a tree falling
// through it; water lifts and carries the wood. When it has all come to rest the pieces are handed to
// game/debris.js as wreck, where they lie in a save.
const MAXBODIES = 450, KEYSTATIC = 1 << 20;
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);
let EID = 1;

export class Collapse {
  constructor(game) {
    this.game = game; this.events = [];
    this.worker = new Worker(new URL('./collapseWorker.js', import.meta.url), { type: 'module' });
    this.worker.addEventListener('error', (e) => console.error('collapse worker:', e.message || e.type));
    this.worker.onmessage = (e) => this.onState(e.data);
    this.ready = true;
  }
  post(m, tr) { this.worker.postMessage(m, tr || []); }
  event(S) {
    let E = this.events.find((e) => e.S === S);
    if (E) return E;
    E = { id: EID++, S, bodies: new Map(), byKey: [], keys: [], statics: new Set(), pins: new Map(), t: 0, quiet: 0, waiting: false, nb: 0, joints: 0, patches: [] };
    this.post({ t: 'new', id: E.id });
    this.events.push(E);
    return E;
  }
  // The ground under what comes down: a patch of it round where the pieces are (a 'building' can be a whole row
  // of the camp's houses, a hundred metres across; one board falling needs the ground under it, not under all),
  // and another patch if later pieces fall beyond it.
  groundFor(E, pts) {
    if (!pts.length) return;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, R = Math.min(30, Math.max(16, Math.hypot(x1 - x0, z1 - z0) / 2 + 14));
    if (E.patches.some((P) => Math.max(Math.abs(P.cx - cx), Math.abs(P.cz - cz)) + R * 0.6 < P.R)) return;
    const P = this.patch(cx, cz, R); E.patches.push(P);
    this.post({ t: 'ground', id: E.id, add: true, ground: P.g });
  }
  // (on the terrain's own lattice, where the ground is drawn from: one height a vertex, and the same
  // triangles' corners as the ground you see)
  patch(x, z, R0) {
    const L = CHUNK / SEG, i0 = Math.floor((x - R0) / L), j0 = Math.floor((z - R0) / L), n = Math.ceil(2 * R0 / L) + 1, R = n * L / 2, cx = i0 * L + R, cz = j0 * L + R;
    const cy = height(cx, cz), h = new Float32Array((n + 1) * (n + 1));
    // (Rapier's height field: columns along x, rows along z, column-major)
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) h[i * (n + 1) + j] = height((i0 + i) * L, (j0 + j) * L) - cy;
    return { cx, cz, R, R0, g: { n, R, cx, cy, cz, h } };
  }
  // the ground moved under it (a slide): the height fields again, of the patches the slide reaches (box: its
  // x0, x1, z0, z1; without one, all of them)
  regroundAll(box = null) {
    const near = (P) => !box || !(P.cx + P.R < box.x0 - 10 || P.cx - P.R > box.x1 + 10 || P.cz + P.R < box.z0 - 10 || P.cz - P.R > box.z1 + 10);
    for (const E of this.events) {
      if (!E.patches.some(near)) continue;
      E.patches = E.patches.map((P) => near(P) ? this.patch(P.cx, P.cz, P.R0) : P);
      this.post({ t: 'ground', id: E.id, grounds: E.patches.map((P) => P.g) });
    }
  }
  // the box of a member in the world
  pose(S, m) {
    if (this._pc && this._pc.has(m)) return this._pc.get(m);
    const r = this._pose(S, m); if (this._pc) this._pc.set(m, r); return r;
  }
  _pose(S, m) {
    const M = S.M, c = m.obb.c.clone().applyMatrix4(M), qS = new THREE.Quaternion().setFromRotationMatrix(_m.extractRotation(M));
    const qL = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(m.obb.u[0], m.obb.u[1], m.obb.u[2]));
    return { c, q: qS.clone().multiply(qL), qL, qS };
  }
  half(m, shrink) { return m.obb.h.map((v) => Math.max(0.006, v - shrink)); }
  density(m, h) { return Math.max(30, Math.max(4, m.mass) / (8 * h[0] * h[1] * h[2])); } // (nothing lighter than a few kilos: a sliver between heavy timbers is flung otherwise)
  // where two members meet: the middle of where their boxes come closest (structure space → world)
  contact(S, a, b) {
    const ca = clampTo(a.obb, b.obb.c), cb = clampTo(b.obb, ca), cc = clampTo(a.obb, cb);
    return cb.add(cc).multiplyScalar(0.5).applyMatrix4(S.M);
  }
  // members of S set going. mode: 'loose' (their support gone: they fall, joined to each other as built),
  // 'rack' (an assembly that has lost its bracing: joined as built, pinned to what still stands at its foot,
  // and what it carried goes with it), 'struck' (knocked clean out, with a velocity)
  add(S, ms, mode = 'loose', vel = null, spin = null) {
    this._pc = new Map(); // (each member's place in the world, worked out once in a call)
    try { return this._add(S, ms, mode, vel, spin); } finally { this._pc = null; }
  }
  _add(S, ms, mode, vel, spin) {
    const E = this.event(S), D = this.game.debris;
    if (mode === 'rack') {
      const seen = new Set(ms), q = [...ms];
      for (let k = 0; k < q.length && seen.size < 380; k++) {
        const a = q[k];
        for (const j of a.links || []) {
          const n = S.members[j];
          if (seen.has(n) || n.state !== STANDING || n.anchor || n.mat === 'stone' || n.mat === 'brick' || n.obb.c.y <= a.obb.c.y + 0.05) continue;
          seen.add(n); q.push(n); n.state = 1; n.cause = 'carried'; S.dirty = true;
        }
      }
      ms = [...seen];
    }
    const msg = { t: 'add', id: E.id, bodies: [], statics: [], joints: [], noc: [], unfix: [] };
    const fresh = [];
    // (what is rigid in itself goes as one body of many boxes; framing nailed together member by member, on pins)
    const groups = new Map();
    for (const m of ms) {
      if (E.bodies.has(m)) continue;
      if (E.statics.has(m.i)) { msg.unfix.push(KEYSTATIC + m.i); E.statics.delete(m.i); }
      const key = mode !== 'struck' && m.group && (m.group[0] === 'r' || m.group[0] === 's' || m.kind === 'log' || m.kind === 'daub') ? m.group : null;
      if (key) { let L = groups.get(key); if (!L) groups.set(key, L = []); L.push(m); } else groups.set(m, [m]);
    }
    const qS = new THREE.Quaternion().setFromRotationMatrix(_m.extractRotation(S.M)), qSi = qS.clone().invert();
    for (const [, L] of groups) {
      if (E.nb >= MAXBODIES) { for (const m of L) { m._vel = m._spin = null; D?.spawn(S, m, vel, spin); } continue; } // (past what is worth simulating: the old way)
      const c = new THREE.Vector3(); for (const m of L) c.add(this.pose(S, m).c); c.multiplyScalar(1 / L.length);
      const bk = E.nb++, m0 = L[0], v0 = vel || m0._vel, w0 = spin || m0._spin;
      const body = { k: bk, p: c.toArray(), q: qS.toArray(), v: v0 ? [v0.x, v0.y, v0.z] : null, w: w0 ? [w0.x, w0.y, w0.z] : null, ccd: L.length === 1 && m0.long > 2, cols: [] };
      for (const m of L) {
        m._vel = m._spin = null;
        const p = this.pose(S, m), lt = p.c.clone().sub(c).applyQuaternion(qSi), lq = qSi.clone().multiply(p.q), h = this.half(m, 0.012);
        body.cols.push({ k: m.i, h, t: lt.toArray(), r: lq.toArray(), d: this.density(m, h) });
        const g = m.geo.clone(); g.translate(-m.obb.c.x, -m.obb.c.y, -m.obb.c.z);
        const mesh = new THREE.Mesh(g, S.mat); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
        this.game.scene.add(mesh);
        const B = { m, bk, mesh, lt, lq, qLi: p.qL.clone().invert(), hit: false };
        E.bodies.set(m, B); fresh.push(B);
        (E.byKey[bk] ||= []).push(B);
      }
      E.keys[bk] = { p: c.clone(), q: qS.clone(), v: new THREE.Vector3(), mass: L.reduce((a, m) => a + m.mass, 0), m: m0, ext: Math.max(...m0.obb.h) * 0.5 };
      msg.bodies.push(body);
    }
    // the joints, and what stands in the way
    const joined = new Set(), wantStatic = (n) => { if (E.statics.has(n.i)) return; E.statics.add(n.i); const p = this.pose(S, n); msg.statics.push({ k: KEYSTATIC + n.i, h: this.half(n, 0.004), p: p.c.toArray(), q: p.q.toArray() }); };
    for (const B of fresh) {
      const m = B.m;
      for (const j of m.links || []) {
        const n = S.members[j], key = Math.min(m.i, n.i) * 100003 + Math.max(m.i, n.i);
        if (joined.has(key)) continue;
        const O = E.bodies.get(n);
        if (O) {
          if (O.bk === B.bk) continue;
          if (obbTouch(m.obb, n.obb, 0.012)) msg.noc.push([m.i, n.i]);
          if (mode === 'struck') continue; // (knocked clean out)
          joined.add(key);
          // (framing is nailed: pins, so it racks; what is rigid in itself is already one body. Only a sash and its
          // glass hold square)
          const rigid = (m.kind === 'glass' && n.kind === 'sash') || (n.kind === 'glass' && m.kind === 'sash');
          msg.joints.push({ a: B.bk, b: O.bk, c: this.contact(S, m, n).toArray(), rigid, s: Math.max(0.15, Math.min(m.cond, n.cond)) });
        } else if (n.state === STANDING) {
          wantStatic(n);
          if (obbTouch(m.obb, n.obb, 0.012)) msg.noc.push([m.i, KEYSTATIC + n.i]);
          // (a racked assembly is pinned at its foot: at most two pins a body, to what holds it below, of another assembly)
          if (mode === 'rack' && (n.anchor || n.obb.c.y < m.obb.c.y) && n.group !== m.group && (E.pins.get(B.bk) || 0) < 2) {
            E.pins.set(B.bk, (E.pins.get(B.bk) || 0) + 1); joined.add(key);
            msg.joints.push({ a: B.bk, fixedTo: { k: KEYSTATIC + n.i, p: this.pose(S, n).c.toArray() }, c: this.contact(S, m, n).toArray(), rigid: false, s: Math.max(0.15, Math.min(m.cond, n.cond)) });
          }
        }
      }
      // what stands all along it, in its way; and whatever it starts out inside of, not pushed out of
      const A = obbAabb(m.obb), seen = new Set();
      for (let x = A.x0; x <= A.x1 + 0.25; x += 0.5) for (let z = A.z0; z <= A.z1 + 0.25; z += 0.5) for (const i of S.restCell2(Math.min(x, A.x1), Math.min(z, A.z1))) {
        if (seen.has(i)) continue; seen.add(i);
        const n = S.members[i]; if (n === m) continue;
        const O = E.bodies.get(n);
        if (O) { if (O.bk !== B.bk && obbTouch(m.obb, n.obb, 0.012)) msg.noc.push([m.i, n.i]); }
        else if (n.state === STANDING) { wantStatic(n); if (obbTouch(m.obb, n.obb, 0.012)) msg.noc.push([m.i, KEYSTATIC + n.i]); }
      }
    }
    this.groundFor(E, fresh.map((B) => this.pose(S, B.m).c));
    if (this.debug?.noJoints) msg.joints = [];
    if (this.debug?.noStatics) { msg.statics = []; }
    this.post(msg);
    return true;
  }
  // a moving obstacle: the trunk of a tree coming down (world/aftermath.js), a capsule from a to b
  trunk(S, key, a, b, r) {
    const E = this.events.find((e) => e.S === S); if (!E) return;
    const mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a), L = dir.length(); dir.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.post({ t: 'trunk', id: E.id, k: typeof key === 'string' ? hashKey(key) : key, p: mid.toArray(), q: q.toArray(), half: Math.max(0.1, L / 2 - r), r });
  }
  update(dt) {
    for (const E of this.events) {
      E.t += dt;
      if (E.waiting) continue;
      // the water on what floats: worked out here, from where things were last step (a step behind)
      const forces = [];
      E.keys.forEach((K, bk) => {
        if (!K) return;
        const w = waterNear(K.p.x, K.p.z); if (!w || w.level < K.p.y - K.ext) return;
        const sub = Math.min(1, Math.max(0, (w.level - (K.p.y - K.ext)) / (2 * K.ext + 1e-3))); if (sub <= 0) return;
        const rho = SMATS[K.m.mat]?.rho ?? 500, l = Math.hypot(w.fx, w.fz) || 1, sp = (w.vel ?? w.speed ?? 0), k = K.mass * 1.2 * sub;
        forces.push([bk, [(w.fx / l * sp - K.v.x) * k, 9.81 * K.mass * sub * Math.min(2.2, 1000 / rho) - K.v.y * k * 0.5, (w.fz / l * sp - K.v.z) * k]]);
      });
      E.waiting = true;
      this.post({ t: 'step', id: E.id, dt, forces });
    }
  }
  onState(s) {
    if (s.t !== 'state') return;
    const E = this.events.find((e) => e.id === s.id); if (!E) return;
    E.waiting = false; if (s.gone) return;
    const xf = s.xf; E.joints = s.joints; E.hooks = [s.hc, s.hf, s.noc];
    const P = this.game.player?.pos;
    for (let i = 0; i < s.n; i++) {
      const K = E.keys[i]; if (!K) continue;
      const o = i * 10; K.p.set(xf[o], xf[o + 1], xf[o + 2]); K.q.set(xf[o + 3], xf[o + 4], xf[o + 5], xf[o + 6]); K.v.set(xf[o + 7], xf[o + 8], xf[o + 9]);
      // the meshes where their bodies are; and anything coming down on you
      const sp = K.v.length();
      // (gone out towards the edge of the ground laid for it: more ground, before it drops through the world)
      if (sp > 0.3 && !E.patches.some((Q) => Math.max(Math.abs(Q.cx - K.p.x), Math.abs(Q.cz - K.p.z)) < Q.R - 6)) this.groundFor(E, [K.p]);
      for (const B of E.byKey[i] || []) {
        const wp = B.lt.clone().applyQuaternion(K.q).add(K.p), wq = K.q.clone().multiply(B.lq);
        B.mesh.matrix.compose(wp, _q.copy(wq).multiply(B.qLi), ONE); B.mesh.matrixWorldNeedsUpdate = true; B.wp = wp; B.wq = wq;
        if (P && !B.hit && sp > 3 && B.m.mass > 8 && Math.hypot(wp.x - P.x, wp.z - P.z) < Math.max(...B.m.obb.h) * 0.7 + 0.4 && wp.y > P.y - 0.2 && wp.y < P.y + 2) {
          B.hit = true; this.game.player.hurt(Math.min(70, 4 + B.m.mass * sp * 0.02), 'collapse');
        }
      }
    }
    E.quiet = s.moving ? 0 : E.quiet + 1 / 30;
    if (E.quiet > 1.5 || E.t > 40) this.settleOut(E);
  }
  // all of it at rest: into the wreck, as pieces (game/debris.js)
  settleOut(E) {
    const D = this.game.debris, S = E.S;
    let back = 0;
    for (const B of E.bodies.values()) {
      this.game.scene.remove(B.mesh);
      if (!B.wp || B.wp.y < -400) continue;
      // (it never went anywhere: held where it was by what it is nailed to. It stands again, and the assembly
      // it belongs to is not asked to rack again till the building is struck anew)
      const p0 = this.pose(S, B.m), q0 = p0.q, moved = B.wp.distanceTo(p0.c), turned = 2 * Math.acos(Math.min(1, Math.abs(B.wq.dot(q0))));
      if (moved < 0.06 && turned < 0.05) { B.m.state = 0; B.m.cause = null; B.m.held = true; back++; continue; }
      const q = B.wq.clone().multiply(B.qLi);
      B.mesh.matrixAutoUpdate = true; B.mesh.position.copy(B.wp); B.mesh.quaternion.copy(q);
      D?.rest({ S, m: B.m, g: B.mesh.geometry, mat: S.mat, pos: B.wp.clone(), q, u: B.m.obb.u, h: B.m.obb.h, mass: B.m.mass, burn: 0, mesh: B.mesh });
    }
    if (back) { S.dirty = true; S._groups = null; S.derive(); }
    this.post({ t: 'free', id: E.id });
    this.events.splice(this.events.indexOf(E), 1);
  }
}
// the nearest point of a box (structure space) to a point
function clampTo(o, p) {
  const d = p.clone().sub(o.c), out = o.c.clone();
  for (let k = 0; k < 3; k++) out.addScaledVector(o.u[k], Math.max(-o.h[k], Math.min(o.h[k], d.dot(o.u[k]))));
  return out;
}
function hashKey(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
