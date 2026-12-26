// The cable car: a box on a pulley, hung from a wire rope over the big river (world/ruins.js puts up the posts, the
// cable and the stands). You sit in it and pull yourself over, hand over hand, along a line strung beside you. It
// runs down to the middle by itself and has to be hauled up the far side; it swings in a wind; a line runs both
// ways, so one left on the far bank can be fetched. If a tree takes the cable down, the car goes with it.
import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { W, groundAt } from '../world/worldgen.js';
import { STANDING } from '../world/structure/structure.js';
import { clamp, lerp } from '../util/noise.js';

const HANG = 2.72, GREY = [0.44, 0.41, 0.36], DARK = [0.27, 0.24, 0.2], RUST = [0.4, 0.23, 0.14]; // (m from the cable down to the box's floor)
function car() {
  const P = [], box = (w, h, d, c, x, y, z, rx = 0, rz = 0) => P.push(prep(new THREE.BoxGeometry(w, h, d), c, M(x, y, z, rx, 0, rz), 0.14));
  for (let k = 0; k < 5; k++) box(0.23, 0.035, 0.84, k % 2 ? GREY : DARK, -0.48 + k * 0.24, -0.02, 0);
  for (const z of [-0.43, 0.43]) for (const y of [0.13, 0.33]) box(1.24, 0.17, 0.03, GREY, 0, y, z);
  for (const x of [-0.61, 0.61]) box(0.03, 0.2, 0.86, DARK, x, 0.1, 0);
  box(0.24, 0.035, 0.84, DARK, -0.3, 0.3, 0); // the seat
  for (const x of [-0.55, 0.55]) { for (const z of [-0.43, 0.43]) box(0.05, HANG - 0.32, 0.05, DARK, x, (HANG - 0.32) / 2, z * 0.98); box(0.07, 0.07, 0.95, DARK, x, HANG - 0.32, 0); box(0.03, 0.3, 0.05, RUST, x, HANG - 0.17, 0); P.push(prep(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 10), RUST, M(x, HANG + 0.03, 0, Math.PI / 2), 0.1)); }
  return merge(P);
}

export class CableCar {
  constructor(game) { this.game = game; this.car = null; this.aboard = null; }
  init() {
    const g = this.game, s = W.sites.find((q) => q.kind === 'cablecar' && q.ride);
    if (this.car) { g.scene.remove(this.car.mesh); for (const o of this.car.io) g.interactables.remove(o); }
    this.car = null; this.aboard = null; if (!s) return;
    const R = s.ride, c = this.car = { R, x: R.start ? R.x1 : R.x0, v: 0, haul: 0, sway: 0, down: false, mesh: new THREE.Mesh(car(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })) };
    c.io = R.ends.map((e, i) => { const o = { x: e.p.x, y: e.p.y + 0.9, z: e.p.z, r: 1.9, kind: 'cablecar', end: i }; g.interactables.insert(o); return o; });
    g.scene.add(c.mesh); this.set();
  }
  get cut() { const R = this.car?.R; return !!R && R.S.members[R.cable].state !== STANDING; }
  near(i) { const c = this.car, R = c.R; return Math.abs(c.x - (i ? R.x1 : R.x0)) < 0.9; }
  set() {
    const c = this.car, p = c.R.at(c.x).p; c.y = p.y - HANG;
    if (c.down) { const w = c.lie; c.mesh.position.set(w.x, w.y, w.z); c.mesh.rotation.set(1.1, c.R.yaw, 0.4, 'YXZ'); return; }
    c.mesh.rotation.set(c.sway, c.R.yaw, 0, 'YXZ');
    const o = new THREE.Vector3(0, -HANG, 0).applyEuler(c.mesh.rotation); c.mesh.position.set(p.x + o.x, p.y + o.y, p.z + o.z); // (it swings from the cable)
  }
  label(o) {
    if (o.kind !== 'cablecar') return null;
    return this.cut || this.car.down ? 'The cable is down' : this.near(o.end) ? 'Get into the cable car' : this.car.haul ? 'The car is coming' : 'Haul the cable car over';
  }
  prompt() { return this.landing() != null ? 'Climb out onto the stand' : Math.abs(this.car.v) < 0.05 ? 'Pull yourself along (W, S)' : ''; }
  landing() { return this.near(0) ? 0 : this.near(1) ? 1 : null; }
  interact(o) {
    if (o.kind !== 'cablecar') return false;
    const g = this.game, c = this.car, P = g.player;
    if (this.cut || c.down) { g.toast('The cable lies in the river. Nobody is going over this way again.'); return true; }
    if (!this.near(o.end)) { if (!c.haul) { c.haul = o.end ? 1 : -1; g.audio?.creak?.(); g.toast('You pull on the line. Out over the river the box jerks, and comes.'); } return true; }
    this.aboard = c; c.haul = 0; c.v = 0; P.vel.set(0, 0, 0);
    const d = o.end ? -1 : 1; P.yaw = Math.atan2(-Math.cos(c.R.yaw) * d, Math.sin(c.R.yaw) * d); // (looking the way you are going)
    g.audio?.creak?.(); g.learn?.('cablecar'); this.set(); this.seat(); return true;
  }
  land() {
    const g = this.game, i = this.landing(), P = g.player; if (i == null) { g.toast('There is nothing under you but the river. Pull for one side or the other.'); return; }
    const e = this.car.R.ends[i]; this.aboard = null; this.car.v = 0; P.pos.copy(e.p); P.pos.y = e.y + 0.02; P.vel.set(0, 0, 0); P.onGround = true;
  }
  seat() { const c = this.car, P = this.game.player; this.deckY = c.y + 0.1; P.pos.set(c.mesh.position.x, this.deckY, c.mesh.position.z); P.vel.set(0, 0, 0); P.onGround = true; }
  update(dt, input) {
    const c = this.car; if (!c || c.down) return;
    const g = this.game, P = g.player, R = c.R, on = this.aboard === c;
    if (P.dead) this.aboard = null;
    if (this.cut) { // (the cable has gone, and it with it)
      c.down = true; const p = R.at(c.x).p; c.lie = { x: p.x, z: p.z, y: groundAt(p.x, p.z) + 0.3 };
      if (on) { this.aboard = null; P.onGround = false; P.fallStartY = P.pos.y; g.audio?.crash?.(); g.toast('The cable goes, and you go with it.'); }
      this.set(); return;
    }
    const mid = (R.x0 + R.x1) / 2, half = (R.x1 - R.x0) / 2, wind = (g.env?.weather?.wind || 0) + (g.env?.weather?.storm || 0) * 0.6;
    if (on) {
      const k = (a, b) => (input?.key(a) || input?.key(b) ? 1 : 0), f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown');
      const face = -Math.sin(P.yaw) * Math.cos(R.yaw) + Math.cos(P.yaw) * Math.sin(R.yaw) >= 0 ? 1 : -1, pull = f * face;
      this.t = f ? (this.t || 0) + dt : 0; const grip = Math.max(0, Math.sin(this.t * 4.2)), tired = P.stats.stamina < 4 ? 0.4 : 1;
      c.v += (pull * grip * 2.6 * tired - (c.x - mid) / half * 0.12) * dt; c.v *= Math.exp(-dt * (f ? 0.9 : 1.6)); // (the sag of the cable draws it to the middle)
      if (f) P.stats.stamina = Math.max(0, P.stats.stamina - dt * 3.2);
      if (f && Math.floor(this.t * 4.2 / 6.283) !== Math.floor((this.t - dt) * 4.2 / 6.283)) g.audio?.creak?.();
    } else if (c.haul) { c.v = c.haul * 1.1; if (this.near(c.haul > 0 ? 1 : 0)) { c.haul = 0; c.v = 0; g.audio?.thunk?.(); } } else { c.v = 0; }
    c.x = clamp(c.x + c.v * dt, R.x0, R.x1); if (c.x === R.x0 || c.x === R.x1) c.v = 0;
    c.clock = (c.clock || 0) + dt; c.sway = lerp(c.sway, Math.sin(c.clock * 1.55) * (0.012 + wind * 0.07) * (this.near(0) || this.near(1) ? 0.3 : 1), Math.min(1, dt * 2));
    this.set(); if (on) this.seat();
  }
  late() { if (this.aboard) this.game.camera.rotation.z += this.car.sway * 0.8; }
  toJSON() { const c = this.car; return c ? { x: Math.round(c.x * 100) / 100, on: this.aboard ? 1 : 0, d: c.down ? 1 : 0 } : null; }
  fromJSON(d) {
    const c = this.car; this.aboard = null; if (!c) return;
    c.down = false; c.haul = 0; c.v = 0; if (d && Number.isFinite(d.x)) c.x = clamp(d.x, c.R.x0, c.R.x1);
    if (d?.d) { const p = c.R.at(c.x).p; c.down = true; c.lie = { x: p.x, z: p.z, y: groundAt(p.x, p.z) + 0.3 }; }
    this.set(); if (d?.on && !c.down) { this.aboard = c; this.seat(); }
  }
}
