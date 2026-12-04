import RAPIER from '@dimforge/rapier3d-compat';

// The physics of buildings coming down (game/collapse.js keeps the rest): one Rapier world for each, stepped
// here off the main thread. The main thread says what is in it (bodies and their boxes, what stands in the way,
// the joints, a falling trunk) and asks for a step; this answers with where every body is and how fast it goes,
// tearing the joints that are pulled or twisted apart and keeping what was built into each other from pushing
// apart. Keys: a body is the main thread's number for it; a collider is its member's key.
const G = -9.81, DT = 1 / 30, PIN = 0.09, TWIST = 0.9, VMAX = 11, VUP = 2.5, WMAX = 8;
const ready = RAPIER.init();
const worlds = new Map();
const q = (a) => ({ x: a[0], y: a[1], z: a[2], w: a[3] });
const v = (a) => ({ x: a[0], y: a[1], z: a[2] });
// quaternion helpers (x, y, z, w arrays)
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qconj = (a) => [-a[0], -a[1], -a[2], a[3]];
const qrot = (a, p) => { const u = [a[0], a[1], a[2]], s = a[3], d = u[0] * p[0] + u[1] * p[1] + u[2] * p[2], c = [u[1] * p[2] - u[2] * p[1], u[2] * p[0] - u[0] * p[2], u[0] * p[1] - u[1] * p[0]], uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2]; return [0, 1, 2].map((k) => 2 * d * u[k] + (s * s - uu) * p[k] + 2 * s * c[k]); };
const pose = (b) => { const t = b.translation(), r = b.rotation(); return { p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] }; };
const at = (b, l) => { const P = pose(b), w = qrot(P.q, l); return [w[0] + P.p[0], w[1] + P.p[1], w[2] + P.p[2]]; };

onmessage = async (e) => {
  await ready;
  const m = e.data, W = worlds.get(m.id);
  switch (m.t) {
    case 'new': {
      const world = new RAPIER.World({ x: 0, y: G, z: 0 });
      world.timestep = DT; world.integrationParameters.numSolverIterations = 8;
      const S = { world, bodies: new Map(), order: [], cols: new Map(), fixedBody: null, pinBodies: new Map(), joints: [], noc: new Set(), trunks: new Map(), acc: 0 };
      S.hooks = { filterContactPair: (c1, c2) => { S.hc = (S.hc || 0) + 1; if (S.noc.has(c1 < c2 ? c1 + ',' + c2 : c2 + ',' + c1)) { S.hf = (S.hf || 0) + 1; return null; } return RAPIER.SolverFlags.COMPUTE_IMPULSE; }, filterIntersectionPair: () => true };
      S.fixedBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      S.eq = new RAPIER.EventQueue(true); // (Rapier only calls the contact hooks when it is given an event queue)
      worlds.set(m.id, S); S.grounds = [];
      if (m.ground) ground(S, m.ground, true);
      break;
    }
    case 'ground': if (W) { if (m.grounds) { for (const b of W.grounds) W.world.removeRigidBody(b); W.grounds = []; for (const g of m.grounds) ground(W, g, true); } else ground(W, m.ground, m.add); } break;
    case 'add': if (W) add(W, m); break;
    case 'trunk': if (W) trunk(W, m); break;
    case 'step': if (W) step(W, m); else postMessage({ t: 'state', id: m.id, gone: true }); break;
    case 'free': if (W) { W.eq.free(); W.world.free(); worlds.delete(m.id); } break;
  }
};
function ground(S, g, add) {
  if (!add) { for (const b of S.grounds) S.world.removeRigidBody(b); S.grounds = []; }
  const body = S.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(g.cx, g.cy, g.cz));
  S.world.createCollider(RAPIER.ColliderDesc.heightfield(g.n, g.n, g.h, { x: 2 * g.R, y: 1, z: 2 * g.R }).setFriction(0.9), body);
  S.grounds.push(body);
}
function colDesc(c) {
  return RAPIER.ColliderDesc.cuboid(c.h[0], c.h[1], c.h[2]).setTranslation(c.t[0], c.t[1], c.t[2]).setRotation(q(c.r)).setDensity(c.d || 300).setFriction(0.75).setRestitution(0.05).setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
}
function add(S, m) {
  // what stands in the way leaves it first (a standing member now let go)
  for (const k of m.unfix || []) { const c = S.cols.get(k); if (c) { S.world.removeCollider(c, true); S.cols.delete(k); } const pb = S.pinBodies.get(k); if (pb) { S.world.removeRigidBody(pb); S.pinBodies.delete(k); } }
  // what stands in the way: colliders on the one fixed body (a body of its own only where something is pinned to it)
  for (const s of m.statics || []) {
    if (S.cols.has(s.k)) continue;
    const c = S.world.createCollider(colDesc({ h: s.h, t: s.p, r: s.q, d: 500 }), S.fixedBody);
    S.cols.set(s.k, c);
  }
  for (const b of m.bodies || []) {
    const body = S.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(b.p[0], b.p[1], b.p[2]).setRotation(q(b.q)).setLinearDamping(0.25).setAngularDamping(1.2).setCcdEnabled(!!b.ccd));
    if (b.v) body.setLinvel(v(b.v), true);
    if (b.w) body.setAngvel(v(b.w), true);
    for (const c of b.cols) S.cols.set(c.k, S.world.createCollider(colDesc(c), body));
    S.bodies.set(b.k, body); S.order.push(b.k);
  }
  for (const [a, b] of m.noc || []) { const ca = S.cols.get(a), cb = S.cols.get(b); if (!ca || !cb) continue; const x = ca.handle, y = cb.handle; S.noc.add(x < y ? x + ',' + y : y + ',' + x); }
  for (const j of m.joints || []) {
    const ba = S.bodies.get(j.a), bb = j.fixedTo != null ? pinBody(S, j.fixedTo) : S.bodies.get(j.b);
    if (!ba || !bb) continue;
    // the anchors: where they meet, in each body's own frame
    const Pa = pose(ba), Pb = pose(bb), la = qrot(qconj(Pa.q), [j.c[0] - Pa.p[0], j.c[1] - Pa.p[1], j.c[2] - Pa.p[2]]), lb = qrot(qconj(Pb.q), [j.c[0] - Pb.p[0], j.c[1] - Pb.p[1], j.c[2] - Pb.p[2]]);
    const data = j.rigid ? RAPIER.JointData.fixed(v(la), q(qconj(Pa.q)), v(lb), q(qconj(Pb.q))) : RAPIER.JointData.spherical(v(la), v(lb));
    const joint = S.world.createImpulseJoint(data, ba, bb, true);
    joint.setContactsEnabled(false);
    S.joints.push({ joint, a: ba, b: bb, la, lb, rigid: j.rigid, q0: qmul(qconj(Pa.q), Pb.q), s: j.s });
  }
}
// a body of its own for a standing member something is pinned to (fixed, where it stands)
function pinBody(S, f) {
  let b = S.pinBodies.get(f.k);
  if (!b) { b = S.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(f.p[0], f.p[1], f.p[2])); S.pinBodies.set(f.k, b); }
  return b;
}
function trunk(S, m) {
  let T = S.trunks.get(m.k);
  if (!T) {
    T = S.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(m.p[0], m.p[1], m.p[2]).setRotation(q(m.q)));
    S.world.createCollider(RAPIER.ColliderDesc.capsule(m.half, m.r).setFriction(0.8), T);
    S.trunks.set(m.k, T);
  } else { T.setNextKinematicTranslation(v(m.p)); T.setNextKinematicRotation(q(m.q)); }
}
function step(S, m) {
  // the forces the main thread worked out (water), till the next step
  for (const [k, f] of m.forces || []) { const b = S.bodies.get(k); if (b) { b.resetForces(true); b.addForce(v(f), true); } }
  S.acc += Math.min(0.1, m.dt);
  let n = 0;
  while (S.acc >= DT && n < 2) {
    S.acc -= DT; n++;
    S.world.step(S.eq, S.hooks); S.eq.clear();
    tear(S);
    for (const b of S.bodies.values()) {
      const lv = b.linvel(); let ch = false;
      if (lv.y > VUP) { lv.y = VUP; ch = true; }
      const sp = Math.hypot(lv.x, lv.y, lv.z); if (sp > VMAX) { lv.x *= VMAX / sp; lv.y *= VMAX / sp; lv.z *= VMAX / sp; ch = true; }
      if (ch) b.setLinvel(lv, true);
      const w = b.angvel(), ws = Math.hypot(w.x, w.y, w.z); if (ws > WMAX) b.setAngvel({ x: w.x * WMAX / ws, y: w.y * WMAX / ws, z: w.z * WMAX / ws }, true);
    }
  }
  // where everything is: [x y z qx qy qz qw vx vy vz] a body, in the order they were added
  const out = new Float32Array(S.order.length * 10); let moving = 0;
  S.order.forEach((k, i) => {
    const b = S.bodies.get(k), t = b.translation(), r = b.rotation(), lv = b.linvel(), o = i * 10;
    out[o] = t.x; out[o + 1] = t.y; out[o + 2] = t.z; out[o + 3] = r.x; out[o + 4] = r.y; out[o + 5] = r.z; out[o + 6] = r.w; out[o + 7] = lv.x; out[o + 8] = lv.y; out[o + 9] = lv.z;
    if (!b.isSleeping() && Math.hypot(lv.x, lv.y, lv.z) > 0.08) moving++;
  });
  postMessage({ t: 'state', id: m.id, n: S.order.length, xf: out, moving, joints: S.joints.length, hc: S.hc || 0, hf: S.hf || 0, noc: S.noc.size }, [out.buffer]);
}
function tear(S) {
  for (let k = S.joints.length - 1; k >= 0; k--) {
    const J = S.joints[k];
    if (!J.joint.isValid()) { S.joints.splice(k, 1); continue; }
    const pa = at(J.a, J.la), pb = at(J.b, J.lb), stretch = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
    let twist = 0;
    if (J.rigid) { const rq = qmul(qconj(pose(J.a).q), pose(J.b).q), d = Math.abs(rq[0] * J.q0[0] + rq[1] * J.q0[1] + rq[2] * J.q0[2] + rq[3] * J.q0[3]); twist = 2 * Math.acos(Math.min(1, d)); }
    if (stretch > PIN * J.s || twist > TWIST * J.s) { S.world.removeImpulseJoint(J.joint, true); S.joints.splice(k, 1); }
  }
}
