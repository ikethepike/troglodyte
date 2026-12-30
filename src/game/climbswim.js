// Your own hands at the two things they do that need both of them: going up a tree, and swimming. What you were
// carrying is put away for it (`stow`, which player.js and hotbar.js lower it out of the picture by) and comes back after.
//
// Both are worked out in the world, not in the picture: a hand on a limb stays on that limb while you go up past it, and
// a hand in the water is at the water's own level whichever way you look.
//   the climb – limb over limb. Holds stand out of the bole in turn to its left and right, a pull apart, for the whole of
//               the way up; they are part of the tree (its material, its instance), so they lean with it in the wind. Every
//               pose is a function of how far up you are and nothing else, so coming down is the same thing backwards,
//               and you can change your mind half way.
//   the ladder – the same hands on a fire tower's rungs, and you really go up it: it is your feet that move, not only your
//               eye. Every pose is a function of how far along it you are, stepping on and off at either end with the rest.
//   the swim  – a breaststroke while you are going anywhere, a slow sculling while you are not.
import * as THREE from 'three';
import { merge, M } from '../world/geometries.js';
import { climbHolds } from '../world/flora.js';
import { gripHand, leftHand, openHand, openLeft, heldMaterial } from '../render/hands.js';
import { slim, weld } from '../util/packed.js';
import { MATS, G } from '../render/materials.js';
import { MASK_LAYER } from '../render/post.js';
import { clamp, lerp, smoothstep, mulberry32 } from '../util/noise.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), SIZE = 0.66; // (the hands are modelled half as large again as life)
const PULL = 1.15, UP_V = 3, DOWN_V = 3.6; // metres a pull, metres a second
const BACK = 0.5;                 // how far your eye keeps from the bark
const GRAB = 0.42;                // a hold is taken this far over your eye
const RUNGS = 0.6, ON = 0.6, OFF = 1.4; // a ladder: metres a pull; metres of stepping on at the foot, and off at the head
const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---- the stroke, for the right hand: when, how far out, over the water, and ahead; and how the hand is turned:
// (a) outward, (t) fingers up, (r) thumb down
const STROKE = [
  { p: 0.0, x: 0.10, y: 0.015, z: 0.80, a: 0.0, t: 0.05, r: 0.1 },    // reaching: both together ahead of you
  { p: 0.16, x: 0.11, y: 0.0, z: 0.84, a: 0.02, t: 0.0, r: 0.2 },     // and gliding
  { p: 0.4, x: 0.43, y: -0.03, z: 0.62, a: 0.5, t: -0.05, r: 0.75 },  // swept apart, pressing on the water
  { p: 0.58, x: 0.38, y: -0.2, z: 0.36, a: 0.1, t: -0.5, r: 0.5 },    // round and down
  { p: 0.72, x: 0.13, y: -0.19, z: 0.36, a: -0.45, t: -0.1, r: 0.0 },   // in under your chest
  { p: 0.86, x: 0.09, y: -0.03, z: 0.58, a: -0.12, t: 0.15, r: 0.0 }, // and shot forward
];
// (a smooth line through them, round and round)
function strokeAt(p, out) {
  const n = STROKE.length; let i = n - 1; while (i > 0 && STROKE[i].p > p) i--;
  const A = STROKE[i], B = STROKE[(i + 1) % n], Z = STROKE[(i + n - 1) % n], C = STROKE[(i + 2) % n], gap = (a, b) => (b.p - a.p + 1) % 1;
  const d = gap(A, B), t = (p - A.p) / d, d0 = gap(Z, A), d1 = gap(B, C), t2 = t * t, t3 = t2 * t;
  for (const k of ['x', 'y', 'z', 'a', 't', 'r']) {
    const ma = (B[k] - Z[k]) / (d0 + d) * d, mb = (C[k] - A[k]) / (d + d1) * d;
    out[k] = (2 * t3 - 3 * t2 + 1) * A[k] + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * B[k] + (t3 - t2) * mb;
  }
  return out;
}

// how far a tree leans over in the wind at a height up its own model: what the vertex shader does with it
// (render/materials.js BEGIN), for a hand to stay on a limb of it
const fr = (x) => x - Math.floor(x);
const h21 = (x, y) => { let a = fr(x * 123.34), b = fr(y * 456.21); const d = a * (a + 45.32) + b * (b + 45.32); a += d; b += d; return fr(a * b); };
const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = smooth(x - i), g = smooth(y - j); return lerp(lerp(h21(i, j), h21(i + 1, j), f), lerp(h21(i, j + 1), h21(i + 1, j + 1), f), g); };
export function lean(m, o, h, out) {
  const x = m[o + 12], z = m[o + 14], w = G.uWind.value, wo = G.uWindOff.value, gx = x * 0.03 - wo.x * 0.3, gz = z * 0.03 - wo.y * 0.3;
  const gust = smoothstep(0.2, 0.85, vn(gx, gz) * 0.7 + vn(gx * 2.3 + 7, gz * 2.3 + 7) * 0.3), ph = G.uTime.value * 1.25 + x * 0.11 + z * 0.13 + m[o + 7] * 6.2831;
  const k = (0.4 + gust * 0.95 + Math.sin(ph) * 0.3 + Math.sin(ph * 2.3) * 0.1) * h * h * 0.00095; // (MATS.tree's own sway)
  return out.set(w.x * k, 0, w.y * k);
}

export class ClimbSwim {
  constructor(game) {
    this.game = game;
    this.stow = 0;   // 0: what you hold is in your hands .. 1: it is put away
    this.climb = null; this.ladder = null;
    this.phase = 0; this.go = 0; this.lift = 0; this.nod = 0; this.inK = 0;
    const mesh = (parts) => { const m = new THREE.Mesh(weld(slim(merge(parts, false))), heldMaterial()); m.visible = false; m.layers.enable(MASK_LAYER); m.frustumCulled = false; game.scene.add(m); return m; };
    // on a limb that stands out to your side: thumb inward, the forearm hanging from it
    // (and the fist turned over it so that the wrist lies in line with the arm)
    const barR = M(0, 0, 0, 1.05, 0, Math.PI / 2), barL = M(0, 0, 0, 1.05, 0, -Math.PI / 2), eR = V(0.16, -0.86, 0.48), eL = V(-0.16, -0.86, 0.48);
    // [left, right]: closed on a limb; loosened, on its way to the next; open, for the water
    this.grip = [mesh(leftHand(0.036, { xf: barL, elbow: eL })), mesh(gripHand(0.036, { xf: barR, elbow: eR }))];
    this.loose = [mesh(leftHand(0.056, { xf: barL, elbow: eL })), mesh(gripHand(0.056, { xf: barR, elbow: eR }))];
    this.open = [mesh(openLeft()), mesh(openHand())];
    this.elbowA = Math.atan2(0.48, -0.86); // (which way the forearm leaves, about the limb)
    for (const L of [this.grip, this.loose, this.open]) for (const m of L) m.scale.setScalar(SIZE);
    this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._m = new THREE.Matrix4(); this._k = {};
  }

  hide() { for (const L of [this.grip, this.loose, this.open]) for (const m of L) m.visible = false; }
  // both hands wanted for something else than what they hold
  get busy() { return this.game.player.swimming || !!this.ladder || !!(this.climb && this.game.look?.phase !== 'top'); }

  // ------------------------------------------------------------------------------------------ the climb
  // tree: its collider (world/chunks.js), lift: how far your eye goes up. Returns the climb for main.js's look-out to run.
  start(tree, lift) {
    const g = this.game, P = g.player;
    // (the view was turned to the tree by the note about it: that is over, and you were looking where you were before it)
    const Gl = g.glance; if (Gl) { g.glance = null; P.yaw = Gl.yaw0; P.pitch = Gl.pitch0; const r = document.getElementById('glanceRing'); if (r) r.style.opacity = 0; }
    const m = tree.mat, o = tree.mo, T = g.flora.near[tree.t].userData.trunk;
    const X = new THREE.Matrix4().fromArray(m, o), e = X.elements; e[3] = e[7] = e[11] = 0; e[15] = 1; // (the last row carries the plant's own numbers)
    const sy = Math.hypot(e[4], e[5], e[6]), sr = Math.hypot(e[0], e[1], e[2]), y0 = e[13];
    // the bole at a height over its foot: its middle, in the world, and how thick it is
    const at = (y, out) => {
      const h = clamp(y / sy, 0, T[T.length - 1][1].y); let q = T[T.length - 1]; for (const s of T) if (h <= s[1].y) { q = s; break; }
      const f = clamp((h - q[0].y) / Math.max(1e-3, q[1].y - q[0].y), 0, 1);
      out.copy(q[0]).lerp(q[1], f).applyMatrix4(X); return (q[2] + (q[3] - q[2]) * f) * sr;
    };
    const n = Math.max(2, Math.round(lift / PULL)), S = lift / n, eye0 = P.pos.y + (P.eyeH ?? P.height) - y0; // (your eye over the tree's foot)
    const away = V(P.pos.x - e[12], 0, P.pos.z - e[14]); if (away.lengthSq() < 1e-4) away.set(Math.sin(P.yaw), 0, Math.cos(P.yaw)); away.normalize();
    const side = V(away.z, 0, -away.x); // (to your right, facing the bole)
    const rnd = mulberry32((Math.abs(e[12] * 31 + e[14] * 17) | 0) + 1), holds = [], geo = [], inv = X.clone().invert(), c = V();
    for (let k = 0; k <= n + 1; k++) {
      const s = k % 2 ? 1 : -1, y = eye0 + (k + 0.02) * S + GRAB + (rnd() - 0.5) * 0.12, r = at(y, c), th = Math.asin(Math.min(0.9, 0.13 / Math.max(r, 0.02)));
      const foot = c.clone().addScaledVector(away, Math.cos(th) * r * 0.85).addScaledVector(side, s * Math.sin(th) * r * 0.85);
      const d = side.clone().multiplyScalar(s).addScaledVector(away, 0.3 + rnd() * 0.25).addScaledVector(UP, 0.1 + rnd() * 0.14).normalize();
      const p = foot.clone().addScaledVector(d, 0.2);
      // (which way the hand sits on it: across the limb, along it, and toward you)
      const ax = d.clone().multiplyScalar(s), az = away.clone().addScaledVector(ax, -away.dot(ax)).normalize(), ay = az.clone().cross(ax);
      holds.push({ p, h: (p.y - y0) / sy, q: new THREE.Quaternion().setFromRotationMatrix(this._m.makeBasis(ax, ay, az)) });
      geo.push({ a: foot.clone().applyMatrix4(inv), b: foot.clone().addScaledVector(d, 0.36 + rnd() * 0.22).applyMatrix4(inv), r: 0.026 / sr });
    }
    // the holds: this one tree's own dead limbs, an instance of its own standing just where it does
    const I = new THREE.InstancedMesh(climbHolds(geo), MATS.tree, 1); I.instanceMatrix.array.set(m.subarray(o, o + 16)); I.instanceMatrix.array[3] = G.uTime.value; I.instanceMatrix.array[11] = 0; // (inked in as you start: materials.js iSpawn, iMode)
    I.setColorAt(0, new THREE.Color().fromArray(tree.tint || [1, 1, 1], tree.tint ? (o / 16) * 3 : 0));
    I.frustumCulled = false; I.receiveShadow = true; g.scene.add(I);
    this.endClimb();
    const C = this.climb = { n, S, lift, at, y0, sy, eye0, away, side, holds, mesh: I, m, o, last: 0, eye: P.eyeH ?? P.height, face: Math.atan2(away.x, away.z), yaw0: P.yaw, pitch0: P.pitch, turned: false, led: true, up: lift / UP_V, down: lift / DOWN_V };
    // (at the top you turn to where you were looking; if that was at the bark, you turn your back to it)
    if (Math.abs(wrap(C.yaw0 - C.face)) < 1.1) { C.yaw0 = C.face + Math.PI; C.pitch0 = -0.05; }
    g.hotbar.raised = false;
    return C;
  }
  endClimb() {
    const C = this.climb; if (!C) return;
    this.game.scene.remove(C.mesh); C.mesh.geometry.dispose(); C.mesh.dispose(); this.climb = null;
    const P = this.game.player; P.climbRoll = 0;
    for (const L of [this.grip, this.loose]) for (const m of L) m.visible = false;
  }
  // a hand on the mouse: from then on you look where you like
  free() { if (this.climb) this.climb.led = false; if (this.ladder) this.ladder.led = false; }

  // ----------------------------------------------------------------------------------------- the ladder
  // D: a ladder (world/landmarks.js buildLookout). Can you take hold of it from here, at its foot (up) or its head?
  atLadder(D, up) {
    const P = this.game.player, p = P.pos, dx = p.x - D.x, dz = p.z - D.z, o = dx * D.out.x + dz * D.out.z, s = Math.abs(dx * D.side.x + dz * D.side.z);
    if (P.swimming || P.slide || this.game.riding) return false;
    return up ? o > 0.2 && o < 2 && s < 1.4 && Math.abs(p.y - D.y0) < 1.6 : o < 0 && o > -2 && s < 1.2 && Math.abs(p.y - D.y1) < 0.6;
  }
  startLadder(D, up) {
    const g = this.game, P = g.player; if (this.ladder || g.look) return;
    g.glance = null; const ring = document.getElementById('glanceRing'); if (ring) ring.style.opacity = 0;
    // along it, in metres: on at the foot, the rungs, and off over the head of it
    const y0 = D.y0 + 0.25, y1 = D.y1 - 0.3, lift = y1 - y0, n = Math.max(2, Math.round(lift / RUNGS)), S = lift / n, holds = [], face = Math.atan2(D.out.x, D.out.z);
    const last = D.rungs[D.rungs.length - 1].y, basis = (ax) => { const ay = V().crossVectors(D.out, ax); return new THREE.Quaternion().setFromRotationMatrix(this._m.makeBasis(ax, ay, D.out)); };
    const qR = basis(D.side), qU = [basis(V(0, 1, 0)), basis(V(0, -1, 0))]; // (on a rung; on a rail, thumb up, left and right)
    for (let k = 0; k <= n + 1; k++) {
      const s = k % 2, d = s ? 1 : -1, y = y0 + P.height + k * S + GRAB; let p, q;
      if (y < last + 0.1) { let r = null; for (const e of D.rungs) if (e.up() && (!r || Math.abs(e.y - y) < Math.abs(r.y - y))) r = e; p = V(D.x, r.y, D.z).addScaledVector(D.side, d * 0.19); q = qR; }
      else { p = V(D.x, Math.min(y, D.rail - 0.12), D.z).addScaledVector(D.side, d * D.hw); q = qU[s]; } // (past the top rung, up the rails)
      holds.push({ p, q });
    }
    const C = this.ladder = { D, n, S, y0, y1, holds, away: D.out, side: D.side, face, dir: up ? 1 : -1, at: up ? 0 : ON + lift + OFF, end: ON + lift + OFF, lift, led: true, last: up ? 0 : n, ease: 0, off: V() };
    C.off.copy(P.pos).sub(this.onLadder(C, V())); // (from where you stood, over the first moment)
    P.vel.set(0, 0, 0); P.onGround = false; P.fallStartY = null; g.hotbar.raised = false;
  }
  // where your feet are, that far along it
  onLadder(C, out) {
    const D = C.D, h = C.at - ON, hang = _a.set(D.x, 0, D.z).addScaledVector(D.out, BACK);
    if (h < 0) { const t = smooth(C.at / ON); return out.set(lerp(D.foot.x, hang.x, t), lerp(D.y0, C.y0, t), lerp(D.foot.z, hang.z, t)); }
    if (h > C.lift) { const t = (h - C.lift) / OFF, e = smooth(clamp((t - 0.25) / 0.75, 0, 1)); return out.set(lerp(hang.x, D.top.x, e), lerp(C.y1, D.y1, smooth(clamp(t / 0.45, 0, 1))), lerp(hang.z, D.top.z, e)); }
    const ph = h / C.S, k = Math.floor(ph), f = ph - k, sway = Math.sin(ph * Math.PI) * 0.03;
    return out.set(hang.x - D.side.x * sway, C.y0 + C.S * (k + f - Math.sin(f * 2 * Math.PI) / (2 * Math.PI) * 0.6), hang.z - D.side.z * sway);
  }
  turnBack() { if (this.ladder) this.ladder.dir *= -1; }
  offLadder() {
    if (!this.ladder) return; this.ladder = null; this.game.player.climbRoll = 0;
    for (const L of [this.grip, this.loose]) for (const m of L) m.visible = false;
  }
  // both hands off it: you go
  letGo() {
    const C = this.ladder, P = this.game.player; if (!C) return; this.offLadder();
    if (C.at > ON && C.at < C.end - OFF * 0.6) P.vel.set(C.away.x * 1.2, 0, C.away.z * 1.2);
    P.onGround = false; P.fallStartY = P.pos.y;
  }
  // a step along it, from player.js: where your feet come to, or null if you are not on one (any more)
  stepLadder(dt, input) {
    const C = this.ladder, g = this.game, P = g.player; if (!C) return null;
    if (!C.D.sound()) { this.letGo(); g.toast('The ladder goes out from under your hands.'); return null; }
    if (input.pressed('Space')) { this.letGo(); return null; }
    if (input.key('KeyW') || input.key('ArrowUp')) C.dir = 1; else if (input.key('KeyS') || input.key('ArrowDown')) C.dir = -1;
    const st = P.stats, on = C.at > ON && C.at < C.end - OFF;
    let v = C.dir > 0 ? 1.55 : 1.9; v *= (1 - 0.45 * (P.numb || 0)) * (P.sprain > 0 ? 0.6 : 1) * (st.stamina < 6 ? 0.5 : 1);
    if (C.dir > 0 && on) st.stamina = Math.max(0, st.stamina - 19 * dt); // (and your breath comes back all the while: player.js)
    C.at = clamp(C.at + C.dir * v * dt, 0, C.end);
    const ph = clamp((C.at - ON) / C.S, 0, C.n), k = Math.floor(ph); C.ph = ph;
    if (k !== C.last) { C.last = k; if (on) { g.audio?.hold?.(0.3 + Math.random() * 0.15); if (Math.random() < 0.12) g.audio?.creak?.(); } }
    P.climbRoll = on ? Math.sin(ph * Math.PI) * 0.02 : 0;
    if (C.led) { const e = 1 - Math.exp(-dt * 6), d = wrap(C.face - P.yaw) * e, pitch = !on ? 0 : C.dir > 0 ? 0.22 : -0.45; P.yaw += d; P.yawAcc += d; P.pitch += (pitch - P.pitch) * e; }
    C.ease = Math.min(1, C.ease + dt / 0.55);
    const p = this.onLadder(C, this._p ||= V()).addScaledVector(C.off, 1 - smooth(C.ease));
    if (C.ease >= 1 && (C.at <= 0 && C.dir < 0 || C.at >= C.end && C.dir > 0)) this.offLadder();
    return p;
  }

  // a step of it. L: main.js's look-out ({ up: 0..1, phase }). Moves L.up on, and sets where your eye is off your feet.
  step(L, dt) {
    const C = this.climb, P = this.game.player, going = L.phase !== 'top';
    if (going) {
      // (off the ground, and into the crown, slower)
      const ends = Math.min(1, 0.3 + Math.min(L.up, 1 - L.up) * C.n * 0.7);
      L.up = clamp(L.up + (L.phase === 'up' ? dt / C.up : -dt / C.down) * ends * (1 - 0.45 * (P.numb || 0)), 0, 1);
    }
    const ph = L.up * C.n, k = Math.floor(ph), low = ph, high = C.n - ph; // (pulls done, and pulls from either end)
    if (going && k !== C.last) { C.last = k; if (low > 0.4 && high > 0.4) { this.game.audio?.hold?.(0.35 + Math.random() * 0.2); if (Math.random() < 0.3) this.game.audio?.brush?.(); } }
    // up in heaves: each pull takes you, and the reach for the next lets you hang
    const f = ph - k, y = C.S * (k + f - Math.sin(f * 2 * Math.PI) / (2 * Math.PI) * 0.6);
    const near = smooth(clamp(low / 0.8, 0, 1)) * smooth(clamp(high / 0.9, 0, 1)); // (in at the bark, between stepping up to it and leaning out at the top)
    const c = this._c ||= V(), l = this._l ||= V(), r = C.at(C.eye0 + y, c); lean(C.m, C.o, (C.eye0 + y) / C.sy, l);
    const sway = Math.sin(ph * Math.PI); // (over toward the hand that has you)
    P.liftY = y + (C.eye - (P.eyeH ?? P.height)) * near; // (started crouched, you straighten up on the way)
    P.swayX = (c.x + l.x + C.away.x * (r + BACK) - C.side.x * sway * 0.035 - P.pos.x) * near;
    P.swayZ = (c.z + l.z + C.away.z * (r + BACK) - C.side.z * sway * 0.035 - P.pos.z) * near;
    P.climbRoll = sway * 0.028 * near;
    // your eyes go to the work, up it or down it, and out over the country when you are there
    if (going || L.t < 0.8) {
      const top = high < 1.3 && L.phase !== 'down', yaw = top ? C.yaw0 : C.face, pitch = top ? C.pitch0 : low < 0.8 && L.phase === 'down' ? 0 : L.phase === 'up' ? 0.2 : -0.3;
      if (C.led) { const e = 1 - Math.exp(-dt * (top ? 5 : 6)); const d = wrap(yaw - P.yaw) * e; P.yaw += d; P.yawAcc += d; P.pitch += (pitch - P.pitch) * e; }
    }
    // up in the crown you see past the limbs about you, and the crowns at arm's length (they are under you). Not before:
    // it is the tree you are holding on to
    G.uHideR.value = 16 * smoothstep(0.9, 0.1, high);
    L.held = near;
  }

  // where a hand is at ph pulls up: on its hold, or between that and the next (whichever way you are going)
  placeClimb() {
    const C = this.climb, L = this.game.look, ph = L.up * C.n;
    this.placeHands(C, ph, L.phase === 'top' ? 0 : Math.min(smooth(clamp(ph / 0.5, 0, 1)), smooth(clamp((C.n - ph - 0.35) / 0.8, 0, 1))));
  }
  placeLadder() {
    const C = this.ladder;
    this.placeHands(C, C.ph || 0, Math.min(smooth(clamp((C.at - ON * 0.3) / (ON * 0.6), 0, 1)), smooth(clamp((C.end - OFF * 0.35 - C.at) / 0.45, 0, 1))));
  }
  placeHands(C, ph, show) {
    const cam = this.game.camera, sway = (A) => (C.m ? lean(C.m, C.o, A.h, _a) : _a.set(0, 0, 0)); // (a tree's holds move with it)
    for (let s = 0; s < 2; s++) {
      const G0 = this.grip[s], L0 = this.loose[s]; G0.visible = L0.visible = false;
      if (show <= 0.01) continue;
      // hand s has the holds k = s, s+2, ...: it takes k as you come to k pulls up, has it for a little over one
      // pull, and in the rest of the next goes on to k + 2
      let k = 2 * Math.floor((ph - s) / 2) + s; const w = ph - k, t = smooth(clamp((w - 1.08) / 0.84, 0, 1));
      const A = C.holds[Math.max(s, k)], B = C.holds[Math.min(k + 2, C.holds.length - (C.holds.length % 2 === s ? 2 : 1))] || A;
      const m = t > 0.1 && t < 0.9 ? L0 : G0, a = Math.sin(t * Math.PI);
      m.visible = true;
      m.position.copy(A.p).add(sway(A)).lerp(_b.copy(B.p).add(sway(B)), t);
      m.position.addScaledVector(C.away, a * 0.1).addScaledVector(C.side, (s ? 1 : -1) * a * 0.05);
      m.position.y -= (1 - show) * 0.9;
      m.quaternion.copy(A.q).slerp(B.q, t);
      // the forearm to your shoulder: hung from the hold as you reach, over it as you come up past
      _a.set(0.2 * (s ? 1 : -1), 0, 0).applyAxisAngle(UP, C.face).add(cam.position).addScaledVector(C.away, 0.1); _a.y -= 0.3;
      _a.sub(m.position).applyQuaternion(_q.copy(m.quaternion).invert());
      const want = wrap(Math.atan2(_a.z, _a.y) - this.elbowA);
      m.quaternion.multiply(_q.setFromAxisAngle(_b.set(1, 0, 0), clamp(want, -1.0, 0.5)));
    }
  }

  // ------------------------------------------------------------------------------------------- the swim
  // from player.js, while you are in over your depth: how hard you are swimming (0..1) and the water's level.
  // Returns how your pace goes with the stroke (1 on the whole).
  swim(dt, hard, level) {
    this.level = level; this.go += (hard - this.go) * Math.min(1, dt * 3);
    const was = this.phase, g = this.game; this.phase = (this.phase + dt / lerp(2.6, 1.55, this.go)) % 1;
    const p = this.phase, past = (q) => (was < q && p >= q) || (p < was && (p >= q || was < q));
    if (past(0.3)) { this.break = true; g.audio?.stroke?.(0.35 + this.go * 0.65); }
    if (past(0.92) && this.go > 0.4) this.break = true;
    const u = 2 * Math.PI;
    this.lift = lerp(Math.sin(p * u) * 0.018, -Math.cos((p - 0.12) * u) * 0.05, this.go); // (up as your hands press down and in, and under again to your chin in the glide)
    this.nod = this.go * Math.cos((p - 0.62) * u) * 0.022;
    return 1 + this.go * 0.24 * Math.cos((p - 0.6) * u);
  }
  placeSwim() {
    const P = this.game.player, cam = this.game.camera, yaw = P.yaw, sn = Math.sin(yaw), cs = Math.cos(yaw), K = strokeAt(this.phase, this._k), u = this.phase * 2 * Math.PI;
    const w = smooth(this.inK), fly = this.go;
    for (let s = 0; s < 2; s++) {
      const m = this.open[s], d = s ? 1 : -1; m.visible = w > 0.02;
      if (!m.visible) continue;
      // sculling: small flat rounds at either side of you, the palms feathering
      const x = lerp(0.33 + Math.cos(u + s * 0.4) * 0.1, K.x, fly), y = lerp(0.0 + Math.sin(u * 2 + s) * 0.018, K.y, fly), z = lerp(0.62 + Math.sin(u + s * 0.4) * 0.06, K.z, fly);
      const a = lerp(0.12, K.a, fly), t = lerp(0.08, K.t, fly), r = lerp(Math.sin(u + s * 0.4) * 0.3, K.r, fly);
      m.position.set(cam.position.x + cs * x * d - sn * z, this.level + y - (1 - w) * 0.35, cam.position.z - sn * x * d - cs * z);
      m.quaternion.setFromEuler(this._e.set(t, yaw - a * d, r * d));
      if (this.break) this.game.hatch?.ring(m.position.x, this.level, m.position.z, 0.3 + fly * 0.35); // (where a hand breaks the water)
    }
    this.break = false;
  }

  // after the player has set the camera
  update(dt) {
    const g = this.game, P = g.player, out = g.fly || g.hideVM || P.dead || !!g.debugCam;
    const swim = P.swimming && !P.dead && !g.fly && !g.look; // (nor if the water has come up round the tree you are in)
    this.inK = clamp(this.inK + (swim && this.stow > 0.5 ? dt : -dt) * 3.2, 0, 1);
    this.stow = clamp(this.stow + (this.busy && !g.fly ? dt : -dt) * 4, 0, 1);
    if (!swim) this.go = Math.max(0, this.go - dt * 2);
    if (out) return this.hide();
    if (this.climb && g.look) this.placeClimb(); else if (this.ladder) this.placeLadder();
    if (this.inK > 0) this.placeSwim(); else for (const m of this.open) m.visible = false;
  }
}
const _a = V(), _b = V(), _q = new THREE.Quaternion();
