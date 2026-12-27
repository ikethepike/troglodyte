import * as THREE from 'three';
import { groundAt, waterNear } from '../world/worldgen.js';
import { boxCollider } from '../util/spatial.js';
import { rockTop, fileTop } from '../world/rocktops.js';
import { merge } from '../world/geometries.js';
import { MATS as SMATS, STANDING, compact } from '../world/structure/structure.js';
import { obbAabb, obbCorners, segObb, obbContainsXZ, obbTouch, obbOfGeometry } from '../world/structure/obb.js';

// What comes down: every member that falls out of a building (a rafter, a course of shakes, a door, a stone
// of the chimney) becomes a piece that falls, strikes, tumbles and comes to rest: on the ground, on the floor
// or the wall-top still standing under it, or, in floodwater, floated off downstream (wood floats: about half
// under) to be left on the bars and in the brush when the water goes down. A piece is a box (the member's)
// with a body: a mass, a spin, the eight corners that strike. There's no physics engine; a few impulses at
// the corners and a lot of friction make wreckage that settles the way wreckage does. At rest the pieces of
// one building are merged into its wreck, and the big ones lie in your way (low ones you step over).
const MAXLIVE = 90, G = 9.8;
const BOX = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3], ONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _r = new THREE.Vector3(), _n = new THREE.Vector3(), _c = [], _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class Debris {
  constructor(game) {
    this.game = game; this.live = []; this.wrecks = new Map(); this.heap = null; this.hurtCool = 0;
  }
  // a member of S falls out of it, with whatever it was given (a velocity, a spin)
  spawn(S, m, vel = null, spin = null) {
    const c = m.obb.c, g = m.geo.clone(); g.translate(-c.x, -c.y, -c.z);
    const M = S.M, pos = c.clone().applyMatrix4(M), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M));
    this.add({ S, m, g, mat: S.mat, pos, q, u: m.obb.u, h: m.obb.h, mass: m.mass, wood: (SMATS[m.mat]?.rho ?? 500) < 950, vel, spin, burn: m.burn > 0 });
  }
  // what went together (a wall racked over, a roof side come down as a slab) falls as one body: its box from
  // the spread of all its parts, given a start over about its foot, outward (out: the way it goes)
  spawnCluster(S, ms, out) {
    const parts = ms.map((m) => m.geo), g = merge(parts.map((x) => x.clone()), false);
    const o = obbOfGeometry(g); g.translate(-o.c.x, -o.c.y, -o.c.z); g.computeVertexNormals();
    const M = S.M, pos = o.c.clone().applyMatrix4(M), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M));
    const mass = ms.reduce((a, m) => a + m.mass, 0);
    // (tipping: about the horizontal line square to the way it goes; a slab mostly drops, a wall goes over)
    const wall = ms.some((m) => m.kind === 'stud' || m.kind === 'log'), axis = new THREE.Vector3(out.z, 0, -out.x);
    const spin = axis.multiplyScalar(wall ? 0.9 : 0.35), vel = out.clone().multiplyScalar(wall ? 0.3 : 0.6);
    const p = this.add({ S, m: null, cluster: ms, g, mat: S.mat, pos, q, u: o.u, h: o.h, mass, wood: true, vel, spin, burn: ms.some((m) => m.burn > 0) });
    p.oc = o.c.clone();
    return p;
  }
  // laid where it fell, years ago (world/structure/age.js): on its flat, off the walls a little
  lay(S, m, rnd) {
    const c = m.obb.c, g = m.geo.clone(); g.translate(-c.x, -c.y, -c.z);
    const pos = S.toWorld(c.clone()), qS = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(S.M));
    this.layPiece({ S, m, g, mat: S.mat, pos, qS, u: m.obb.u, h: m.obb.h, mass: m.mass, outward: m.layer === 'outer' ? 0.9 : 0.25, center: S.center }, rnd);
  }
  // (as a thing dropped lies: along something like the way it was built, an upright the way it went over; on whatever
  // is highest under it either side of its middle, so it slopes with the ground, leans on the heap or on the top of a wall)
  layPiece(o, rnd) {
    const h = o.h, k = h[0] >= h[1] && h[0] >= h[2] ? 0 : h[1] >= h[2] ? 1 : 2, a = (k + 1) % 3, b = (k + 2) % 3, t = h[a] <= h[b] ? a : b, w = t === a ? b : a;
    const tries = (o.tries = (o.tries || 0) + 1), pos = o.pos.clone(), away = new THREE.Vector3(pos.x - o.center.x, 0, pos.z - o.center.z); if (away.lengthSq() > 1e-4) away.normalize();
    pos.addScaledVector(away, o.outward * rnd()).add(new THREE.Vector3((rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.4));
    const was = o.u[k].clone().applyQuaternion(o.qS), up = Math.abs(was.y) > 0.8, turn = (rnd() + rnd() - 1) * (0.5 + tries * 0.35);
    const yaw = (up ? Math.atan2(away.z, away.x) : Math.atan2(was.z, was.x)) + turn, cx = Math.cos(yaw), cz = Math.sin(yaw);
    // (the first try may come to rest on the top of anything still standing; after that, floors and what is lower)
    const low = tries > 1 || rnd() < 0.4, H = h[k], n = Math.max(1, Math.min(5, Math.ceil(H / 0.45))), L = [], R = [];
    let pitch = 0, roll = 0, y = 0;
    for (let pass = 0; pass < 2; pass++) {
      const c = Math.cos(pitch); let y0 = -1e9, m = 0, tilt = 0;
      for (let i = -n; i <= n; i++) {
        const s = i / n * H * c, x = pos.x + cx * s, z = pos.z + cz * s, W = pass ? h[w] * 0.9 : 0; // (first along its middle, then along both edges)
        L[i + n] = this.under(o.S, x - cz * W, z + cx * W, o.pos.y, o.m, low); R[i + n] = pass ? this.under(o.S, x + cz * W, z - cx * W, o.pos.y, o.m, low) : L[i + n];
      }
      const T = (i) => Math.max(L[i + n], R[i + n]), d = H * c / n;
      for (let i = -n; i <= 0; i++) for (let j = i ? 0 : 1; j <= n; j++) { const g = (T(j) - T(i)) / (j - i), v = T(i) - g * i; if (v > y0) { y0 = v; m = g / d; tilt = (L[i + n] - R[i + n] + L[j + n] - R[j + n]) / 2; } }
      pitch = Math.atan(m); roll = Math.max(-0.35, Math.min(0.35, Math.atan(tilt / (1.8 * h[w] + 0.02)))); y = y0;
    }
    // (too steep to stay: it would have slid down)
    const steep = Math.abs(pitch) > (low ? 0.6 : 0.95);
    const X = new THREE.Vector3(cx * Math.cos(pitch), Math.sin(pitch), cz * Math.cos(pitch)), Y0 = new THREE.Vector3(-cx * Math.sin(pitch), Math.cos(pitch), -cz * Math.sin(pitch)), Z0 = new THREE.Vector3().crossVectors(X, Y0);
    const N = Y0.multiplyScalar(Math.cos(roll)).addScaledVector(Z0, Math.sin(roll)), Z = new THREE.Vector3().crossVectors(X, N);
    if (rnd() < 0.5) { N.negate(); Z.negate(); } // (either face up)
    const from = new THREE.Matrix4().makeBasis(o.u[k], o.u[t], new THREE.Vector3().crossVectors(o.u[k], o.u[t])), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, N, Z).multiply(from.transpose()));
    pos.y = y + h[t] / Math.max(0.5, Math.abs(N.y)) + 0.004;
    const p = { S: o.S, m: o.m, g: o.g, mat: o.mat, pos, q, u: o.u, h, mass: o.mass, burn: 0 };
    // (not through a wall or a bed: turned another way, or a little nearer the middle of the room; else it went to rot)
    if (steep || this.clips(p)) {
      if (tries < 8) { o.outward *= 0.6; if (tries > 2) o.pos = o.pos.clone().lerp(o.center, 0.12 * rnd()).setY(o.pos.y); return this.layPiece(o, rnd); }
      if (o.m) o.m.state = 2; return;
    }
    p.mesh = new THREE.Mesh(o.g, o.mat); p.mesh.position.copy(pos); p.mesh.quaternion.copy(q);
    this.heapAdd(p);
    this.rest(p);
  }
  // what a laid piece comes down on: as support, and the pieces laid before it (kept only while a building is being aged)
  under(S, x, z, y, self, low) {
    let top = this.support(x, z, y, self, low);
    const L = this.heap?.get(Math.floor(x * 2) * 65536 + Math.floor(z * 2)); if (!L) return top;
    let most = top; for (const B of L) { if (B.top <= most) continue; _a.set(x, y + 0.3, z); _b.set(x, top, z); const t = segObb(B, _a, _b); if (t >= 0) most = Math.max(most, y + 0.3 + (top - y - 0.3) * t); }
    return top + (most - top) * 0.7; // (a heap beds down into itself)
  }
  heapAdd(p) {
    if (!this.heap) return;
    const B = { c: p.pos, u: p.u.map((u) => u.clone().applyQuaternion(p.q)), h: p.h }, A = obbAabb(B); B.top = A.y1;
    for (let i = Math.floor(A.x0 * 2); i <= Math.floor(A.x1 * 2); i++) for (let j = Math.floor(A.z0 * 2); j <= Math.floor(A.z1 * 2); j++) { if (!obbContainsXZ(B, (i + 0.5) / 2, (j + 0.5) / 2, 0.36)) continue; const key = i * 65536 + j, L = this.heap.get(key); if (L) L.push(B); else this.heap.set(key, [B]); }
  }
  // back where it lay when the game was saved
  placeAt(S, m, pose) {
    const c = m.obb.c, g = m.geo.clone(); g.translate(-c.x, -c.y, -c.z);
    const pos = new THREE.Vector3(pose[0], pose[1], pose[2]), q = new THREE.Quaternion(pose[3], pose[4], pose[5], pose[6]);
    const p = { S, m, g, mat: S.mat, pos, q, u: m.obb.u, h: m.obb.h, mass: m.mass, burn: 0 };
    p.mesh = new THREE.Mesh(g, S.mat); p.mesh.position.copy(pos); p.mesh.quaternion.copy(q);
    this.rest(p);
  }
  // does a piece at rest cut into anything still standing? (more than a couple of centimetres)
  clips(p) {
    const box = { c: p.pos, u: p.u.map((u) => u.clone().applyQuaternion(p.q)), h: p.h.map((v) => Math.max(0.005, v - 0.025)) };
    let hit = false;
    this.game.structures?.near(p.pos.x, p.pos.z, Math.max(...p.h) + 1, (S) => {
      if (hit) return;
      const Mi = S.Mi, rq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(Mi));
      const lb = { c: S.toLocal(box.c.clone()), u: box.u.map((u) => u.clone().applyQuaternion(rq)), h: box.h };
      const seen = new Set(), pts = [lb.c, ...obbCorners(lb, [])];
      // (and along its length: a long piece crosses members its ends and middle don't)
      const k = lb.h[0] >= lb.h[1] && lb.h[0] >= lb.h[2] ? 0 : lb.h[1] >= lb.h[2] ? 1 : 2, n = Math.ceil(lb.h[k] / 0.2);
      for (let q = -n; q <= n; q++) pts.push(lb.c.clone().addScaledVector(lb.u[k], (q / n) * lb.h[k]));
      for (const cc of pts) for (const i of S.restCell2(cc.x, cc.z)) {
        if (seen.has(i)) continue; seen.add(i);
        const m = S.members[i]; if (m.state !== STANDING || m === p.m) continue;
        if (obbTouch(lb, m.obb, 0)) { hit = true; return; }
      }
    });
    return hit;
  }
  // a door torn off its hinges
  dropDoor(D, rnd = null) {
    if (D.gone) return; D.gone = true;
    const g = this.game, i = (g.doors || []).indexOf(D); if (i >= 0) g.doors.splice(i, 1);
    g.colliders.remove(D.collider); g.interactables.remove(D.interact);
    const geo = D.mesh.geometry.clone(); geo.computeBoundingBox(); const c = new THREE.Vector3(); geo.boundingBox.getCenter(c);
    const s = new THREE.Vector3(); geo.boundingBox.getSize(s); geo.translate(-c.x, -c.y, -c.z);
    D.mesh.updateMatrixWorld(); const pos = c.clone().applyMatrix4(D.mesh.matrixWorld), q = D.mesh.getWorldQuaternion(new THREE.Quaternion());
    g.scene.remove(D.mesh);
    if (rnd) { const S = D.S; this.layPiece({ S: S || null, m: null, g: geo, mat: D.mesh.material, pos, qS: q, u: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)], h: [s.x / 2, s.y / 2, s.z / 2], mass: 25, outward: 0.5, center: S ? S.center : pos }, rnd); return; }
    this.add({ S: D.S || null, m: null, g: geo, mat: D.mesh.material, pos, q, u: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)], h: [s.x / 2, s.y / 2, s.z / 2], mass: 25, wood: true, vel: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5), spin: new THREE.Vector3(0.5, 0, 0.3) });
  }
  add(o) {
    const mesh = new THREE.Mesh(o.g, o.mat); mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.copy(o.pos); mesh.quaternion.copy(o.q); this.game.scene.add(mesh);
    const h = o.h, I = o.mass * (h[0] * h[0] + h[1] * h[1] + h[2] * h[2]) / 3 + 1e-3;
    const p = { ...o, mesh, vel: o.vel ? o.vel.clone() : new THREE.Vector3(), spin: o.spin ? o.spin.clone() : new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4), I, t: 0, still: 0, hit: false, contact: false };
    // too many in the air at once: the oldest come to rest where they are going
    if (this.live.length >= MAXLIVE) this.settleNow(this.live.shift());
    this.live.push(p);
    return p;
  }
  // where a falling corner meets something: the ground as drawn, the water's floor, or the top of a member
  // still standing in a building under it
  support(x, z, y, self, low = false) {
    const FLOORY = low ? { floor: 1, sill: 1, foundation: 1, pier: 1, hearth: 1, trough: 1, stair: 1 } : null;
    let top = groundAt(x, z);
    const g = this.game;
    g.structures?.near(x, z, 2, (S) => {
      if (!S.mesh || !S.restCells) S.restGrid?.();
      const cell = S.restCell?.(x, z); if (!cell) return;
      const lp = S.toLocal(_a.set(x, y + 0.05, z)), lq = S.toLocal(_b.set(x, top - 0.05, z));
      for (const i of cell) {
        const m = S.members[i]; if (m.state !== STANDING || m === self || FLOORY && !FLOORY[m.kind]) continue;
        const t = segObb(m.obb, lp, lq); if (t < 0) continue;
        const yy = lp.y + (lq.y - lp.y) * t, wy = S.toWorld(_a.set(lp.x, yy, lp.z)).y; if (wy > top) top = wy;
      }
    });
    return top;
  }
  // a point (world) inside a member still standing: the shortest way out of it, in the world, or null
  pushOut(pt, self) {
    let best = null, bl = 1e9;
    this.game.structures?.near(pt.x, pt.z, 1.5, (S) => {
      const lp = S.toLocal(_a.copy(pt));
      for (const i of S.restCell2(lp.x, lp.z)) {
        const m = S.members[i]; if (m.state !== STANDING || m === self) continue;
        const o = m.obb; _r.subVectors(lp, o.c);
        let k = -1, pen = 1e9, sg = 1;
        for (let a = 0; a < 3; a++) { const d = _r.dot(o.u[a]), pa = o.h[a] - Math.abs(d); if (pa <= 0.004) { k = -2; break; } if (pa < pen) { pen = pa; k = a; sg = d < 0 ? -1 : 1; } }
        if (k < 0 || pen > 0.6 || pen >= bl) continue;
        bl = pen; best = o.u[k].clone().multiplyScalar(sg * (pen + 0.004)).transformDirection(S.M).multiplyScalar(pen + 0.004);
      }
    });
    return best;
  }
  step(p, dt) {
    p.t += dt;
    const g = this.game;
    p.vel.y -= G * dt;
    // in water: wood floats (half under) and goes with the current; the rest sinks and is shoved along the bottom
    const w = waterNear(p.pos.x, p.pos.z), ext = p.h[0] * Math.abs(p.u[0].y) + p.h[1] * Math.abs(p.u[1].y) + p.h[2] * Math.abs(p.u[2].y);
    p.wet = false;
    if (w && w.level > p.pos.y - ext) {
      p.wet = true;
      const sub = Math.min(1, (w.level - (p.pos.y - ext)) / (2 * ext + 1e-3));
      const rho = (p.m ? SMATS[p.m.mat]?.rho : 450) ?? 450;
      p.vel.y += G * sub * Math.min(2.2, 1000 / rho) * dt;
      const l = Math.hypot(w.fx, w.fz) || 1, sp = (w.vel ?? w.speed ?? 0) * (p.wood ? 1 : 0.25);
      const k = Math.min(1, dt * (p.wood ? 1.4 : 0.5) * sub * 2);
      p.vel.x += (w.fx / l * sp - p.vel.x) * k; p.vel.z += (w.fz / l * sp - p.vel.z) * k; p.vel.y *= 1 - Math.min(1, dt * 2.5 * sub);
      p.spin.multiplyScalar(1 - Math.min(1, dt * 1.5));
      if (p.burn) p.burn = 0; // (the water puts it out)
    }
    p.pos.addScaledVector(p.vel, dt);
    const wl = p.spin.length();
    if (wl > 1e-5) { _q.setFromAxisAngle(_v.copy(p.spin).multiplyScalar(1 / wl), wl * dt); p.q.premultiply(_q).normalize(); }
    // the corners: what strikes, gets pushed out, and takes an impulse there
    const box = { c: p.pos, u: p.u.map((u) => u.clone().applyQuaternion(p.q)), h: p.h };
    obbCorners(box, _c);
    p.contact = false;
    let deepest = 0;
    for (const c of _c) {
      const top = this.support(c.x, c.z, c.y + 0.3, p.m);
      const pen = top - c.y; if (pen <= 0) continue;
      p.contact = true; deepest = Math.max(deepest, pen);
      _r.subVectors(c, p.pos);
      _v.crossVectors(p.spin, _r).add(p.vel); // the corner's velocity
      if (_v.y < 0) {
        _n.set(0, 1, 0); const rn = _a.crossVectors(_r, _n);
        const j = -(1 + 0.18) * _v.y / (1 / p.mass + rn.lengthSq() / p.I) / 4;
        p.vel.y += j / p.mass;
        p.spin.addScaledVector(rn, j / p.I);
        // a hard strike on what's below: a weak member gives way under a heavy piece
        if (-_v.y > 4 && p.mass > 30) this.strikeBelow(c, p, -_v.y);
      }
    }
    // the walls and what else still stands: pushed out of it, the speed into it lost
    {
      const pts = [..._c, p.pos];
      for (const c of pts) {
        const push = this.pushOut(c, p.m); if (!push) continue;
        p.pos.add(push); _n.copy(push).normalize(); const vn = p.vel.dot(_n); if (vn < 0) p.vel.addScaledVector(_n, -1.2 * vn);
        p.vel.multiplyScalar(0.85); p.spin.multiplyScalar(0.8); p.contact = p.contact || push.y > 0.5 * push.length();
        break; // (one a step: the next step finds the next)
      }
    }
    if (p.contact) {
      p.pos.y += deepest;
      const fr = Math.min(1, dt * (p.wet ? 1.5 : 7));
      p.vel.x *= 1 - fr; p.vel.z *= 1 - fr; p.spin.multiplyScalar(1 - Math.min(1, dt * 3.5));
    }
    p.mesh.position.copy(p.pos); p.mesh.quaternion.copy(p.q);
    // does it come down on you?
    const P = g.player?.pos;
    if (P && !p.hit && p.vel.length() > 3.5 && p.mass > 8) {
      const d = _v.set(P.x, Math.min(Math.max(p.pos.y, P.y + 0.3), P.y + 1.7), P.z).distanceTo(p.pos);
      if (d < Math.max(p.h[0], p.h[1], p.h[2]) * 0.6 + 0.35) {
        p.hit = true;
        const dmg = Math.min(70, 4 + p.mass * p.vel.length() * 0.025);
        g.player.hurt(dmg, 'collapse'); g.toast?.(dmg > 25 ? 'Something heavy comes down on you out of the dark of the house.' : 'A board falls across your shoulders.');
      }
    }
    const moving = p.vel.length() > 0.2 || p.spin.length() > 0.35;
    p.still = moving || !p.contact ? 0 : p.still + dt;
    if (p.contact) p.touched = (p.touched || 0) + dt; // (propped on something and rocking: after a while it has found its rest)
    return p.still > 0.5 || p.touched > (p.wet ? 30 : 5) || p.t > (p.wet ? 240 : 25) || p.pos.y < -500;
  }
  // a heavy piece falling on a building breaks what it lands on, if that is weak enough
  strikeBelow(c, p, v) {
    this.game.structures?.near(c.x, c.z, 1.5, (S) => {
      const lp = S.toLocal(_a.copy(c));
      for (const m of S.members) {
        if (m.state !== STANDING || m === p.m || m.anchor) continue;
        if (!obbContainsXZ(m.obb, lp.x, lp.z, 0.05) || Math.abs(m.obb.c.y + m.obb.h[1] - lp.y) > 0.4) continue;
        const e = 0.5 * p.mass * v * v;
        if (e > 900 * m.strength * Math.max(0.15, m.cond) * Math.max(0.3, m.mass / 20)) { S.fall(m, 'struck', p.vel.clone().multiplyScalar(0.5)); S.settle('struck'); }
        return;
      }
    });
  }
  update(dt) {
    const n = Math.min(4, Math.ceil(dt / (1 / 60)));
    for (let k = this.live.length - 1; k >= 0; k--) {
      const p = this.live[k];
      let done = false;
      for (let s = 0; s < n && !done; s++) done = this.step(p, dt / n);
      if (done) { this.live.splice(k, 1); this.rest(p); }
    }
  }
  settleNow(p) {
    // (no time to watch it fall: straight down to what's under it)
    const box = { c: p.pos, u: p.u.map((u) => u.clone().applyQuaternion(p.q)), h: p.h }; obbCorners(box, _c);
    let lo = 1e9, top = -1e9; for (const c of _c) { lo = Math.min(lo, c.y); top = Math.max(top, this.support(c.x, c.z, c.y, p.m)); }
    p.pos.y += Math.max(0, top - lo); p.mesh.position.copy(p.pos);
    this.rest(p);
  }
  // at rest: into its building's wreck (one mesh), in your way if it is big
  rest(p) {
    const g = this.game, key = p.S || 'loose';
    let W = this.wrecks.get(key);
    if (!W) { W = { pieces: [], mesh: null, o: p.pos.clone(), mat: p.mat }; this.wrecks.set(key, W); }
    p.mesh.updateMatrix();
    // (under what is left of its roof: no snow on it)
    let cov = 0; if (p.S?.coveredAt) { const lp = p.S.toLocal(p.pos.clone()); cov = p.S.coveredAt(lp, lp.y + Math.max(...p.h)) ? 1 : 0; }
    W.pieces.push({ g: p.m ? null : p.g, k: p.m, // (a member's own shape is its structure's to keep)
      m: p.mesh.matrix.clone(), mi: p.m ? p.m.i : -1, burn: p.burn, cov });
    g.scene.remove(p.mesh);
    if (p.m) p.m.rest = { p: p.pos.toArray().map((v) => +v.toFixed(3)), q: p.q.toArray().map((v) => +v.toFixed(4)) };
    // (a body of many: each part where it lies in it, for a save)
    if (p.cluster) for (const m of p.cluster) { const w = m.obb.c.clone().sub(p.oc).applyQuaternion(p.q).add(p.pos); m.rest = { p: w.toArray().map((v) => +v.toFixed(3)), q: p.q.toArray().map((v) => +v.toFixed(4)) }; }
    W.dirty = true;
    // a big piece lying high enough to be in your way
    const box = { c: p.pos, u: p.u.map((u) => u.clone().applyQuaternion(p.q)), h: p.h }; obbCorners(box, _c);
    let y1 = -1e9; for (const c of _c) y1 = Math.max(y1, c.y);
    const gy = groundAt(p.pos.x, p.pos.z), L = 2 * Math.max(p.h[0], p.h[1], p.h[2]);
    // (for you, the piece as it lies, or each member of a body of many: ground to stand on, a side that stops you -
    // world/rocktops.js. A board on edge is thinner than a cell: it is made as wide as one, never thicker than it is)
    for (const m of p.cluster || [null]) {
      const h = m ? m.obb.h : p.h, at = m ? _v.fromArray(m.rest.p) : _v.copy(p.pos), e = (m ? m.obb.u : p.u).map((u, k) => { const w = u.clone().applyQuaternion(p.q); return w.multiplyScalar(Math.abs(w.y) < 0.6 ? Math.max(h[k], 0.11) : h[k]); });
      if (2 * Math.max(...h) < 0.8 || at.y + e.reduce((n, v) => n + Math.abs(v.y), 0) - groundAt(at.x, at.z) < 0.08) continue;
      const cor = []; for (let k = 0; k < 8; k++) { _r.copy(at); for (let q = 0; q < 3; q++) _r.addScaledVector(e[q], k >> q & 1 ? 1 : -1); cor.push(_r.x, _r.y, _r.z); }
      fileTop(g, rockTop({ p: cor, i: BOX }, ONE, 0, groundAt, true, true), W.tops ||= []);
    }
    if (L > 1.2 && y1 - gy > 0.55) {
      const ax = box.u[p.h[0] >= p.h[2] ? 0 : 2], yaw = Math.atan2(ax.x, ax.z);
      const col = boxCollider(p.pos.x, p.pos.z, 0.15, Math.max(0.2, L / 2 - 0.1), -yaw, gy - 1, y1); col.topped = true;
      g.colliders.insert(col); (W.cols ||= []).push(col);
    }
  }
  // A building's wreck is one mesh, made again when pieces have come to rest in it: while it is near enough to see, as
  // the buildings are (render/farland.js). Every wreck in the world made in the first frame of play was memory a phone
  // hadn't got. The nearest go first, a few milliseconds' worth a frame.
  flush() {
    const E = this.game.camera.position, S = this.game.far.sight, todo = [];
    for (const W of this.wrecks.values()) {
      if (W.n !== W.pieces.length) { W.n = W.pieces.length; W.r = 1; for (const k of W.pieces) { const e = k.m.elements; W.r = Math.max(W.r, Math.hypot(e[12] - W.o.x, e[13] - W.o.y, e[14] - W.o.z) + 2); } }
      const d = Math.hypot(W.o.x - E.x, W.o.z - E.z), lim = S(W.r);
      if (d > lim * 1.08) this.drop(W); else if (d < lim && (W.dirty || !W.mesh)) todo.push([d, W]);
    }
    if (!todo.length) return;
    todo.sort((a, b) => a[0] - b[0]); const t0 = performance.now(), most = Math.max(3, this.game.frameEma * 0.1);
    for (const [, W] of todo) { this.mesh(W); if (performance.now() - t0 > most) break; }
  }
  restored() { for (const W of this.wrecks.values()) this.drop(W); } // (made again from their pieces: game/structures.js)
  drop(W) { if (!W.mesh) return; this.game.scene.remove(W.mesh); W.mesh.geometry.dispose(); W.mesh = null; }
  mesh(W) {
    W.dirty = false;
    const geo = compact(W.pieces.map((k) => {
      const m = k.m.clone(); if (k.k) m.multiply(_m.makeTranslation(-k.k.obb.c.x, -k.k.obb.c.y, -k.k.obb.c.z));
      return { g: k.k ? k.k.view : k.g, uv: k.k?.uv, cov: k.cov, m: m.premultiply(_m.makeTranslation(-W.o.x, -W.o.y, -W.o.z)) };
    }));
    geo.computeBoundingSphere();
    if (!W.mesh) { W.mesh = new THREE.Mesh(geo, W.mat); W.mesh.position.copy(W.o); W.mesh.castShadow = W.mesh.receiveShadow = true; W.mesh.userData.wreck = true; this.game.scene.add(W.mesh); }
    else { W.mesh.geometry.dispose(); W.mesh.geometry = geo; }
  }
}
