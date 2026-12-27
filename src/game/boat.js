// On the river. An old flat-bottomed johnboat lies pulled up on the bank of the big river in two places
// (found from the seed: a slow reach, a low bank). Pushed out, it rides the water that is drawn and goes
// where that water goes, at the speed the river model gives the spot it floats on (worldgen.js waterAt:
// Manning's equation on the local depth and slope, so the thread runs and the shallow edges and eddies
// hardly move). You add a pole to that: a little way on, and a heading.
//   - it grounds on bars and shoals and has to be shoved off; banks and rocks stop it;
//   - white water throws it about and ships water over the side; enough of that, or the lip of a fall,
//     and it goes over: you are in the river, and the boat fetches up on a bank somewhere below;
//   - ice holds it where it lies.
// The player is not rewritten for this: aboard, the boat's floor is the surface you stand on
// (main.js surfaceInfo), your feet are still (player.js), and the boat carries your position.
import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { gripHand, leftHand, heldMaterial } from '../render/hands.js';
import { W, waterAt, height } from '../world/worldgen.js';
import { resolveCircle } from '../util/spatial.js';
import { clamp, lerp } from '../util/noise.js';

const LEN = 3.7, BEAM = 1.15, DRAFT = 0.1, FLOOR = 0.06; // (m) the hull; how deep it sits; the floor above the water
const GREY = [0.29, 0.26, 0.22], DARK = [0.19, 0.165, 0.14], PALE = [0.35, 0.32, 0.27], POLE = [0.42, 0.3, 0.18];
const finite = (v) => Number.isFinite(v);

function hull() {
  const P = [], box = (w, h, l, col, m, v = 0.14) => P.push(prep(new THREE.BoxGeometry(w, h, l), col, m, v));
  // (the floor lies just above the waterline, so the drawn river never shows inside her; the hull goes on down below it)
  for (let i = 0; i < 4; i++) box(BEAM / 4 - 0.01, 0.035, LEN - 0.5, i % 2 ? GREY : PALE, M((i - 1.5) * BEAM / 4, FLOOR, 0.1)); // floor boards
  box(BEAM - 0.04, 0.03, LEN - 0.6, DARK, M(0, -DRAFT, 0.1), 0.05);                                                         // her bottom
  for (const s of [-1, 1]) { // sides: two strakes, flared a little, the upper one proud of the lower
    box(0.03, 0.26, LEN - 0.45, GREY, M(s * (BEAM / 2 + 0.005), 0.02, 0.1, 0, 0, -s * 0.12));
    box(0.03, 0.17, LEN - 0.4, PALE, M(s * (BEAM / 2 + 0.04), 0.2, 0.1, 0, 0, -s * 0.12));
    box(0.05, 0.03, LEN - 0.38, DARK, M(s * (BEAM / 2 + 0.055), 0.295, 0.1)); // the rail
  }
  box(BEAM + 0.1, 0.46, 0.04, GREY, M(0, 0.08, LEN / 2 - 0.1));                 // the transom
  box(BEAM + 0.06, 0.04, 0.78, PALE, M(0, 0.1, -LEN / 2 + 0.36, 0.5, 0, 0));   // the raked bow
  box(BEAM + 0.1, 0.05, 0.16, DARK, M(0, 0.29, -LEN / 2 + 0.06));               // its head board
  for (const z of [-0.75, 0.55, 1.35]) box(BEAM + 0.02, 0.035, 0.24, z > 1 ? DARK : GREY, M(0, 0.22, z)); // thwarts
  for (const z of [-1.1, -0.2, 0.9]) box(BEAM - 0.02, 0.05, 0.05, DARK, M(0, FLOOR + 0.04, z));           // ribs across the floor
  box(0.03, 0.03, 2.9, POLE, M(-BEAM / 2 + 0.2, FLOOR + 0.06, 0.2, 0, 0.03, 0), 0.05);                    // a spare pole, laid in her
  return merge(P);
}

export class Boat {
  constructor(game) { this.game = game; this.boats = []; this.aboard = null; this.push = 0; this.t = 0; }

  // where the boats lie: the longest river, a third and two-thirds of the way down, at the slowest wide
  // reach near there with a bank low enough to drag a boat up
  place() {
    const trunk = W.rivers.reduce((b, r) => (r.length > (b?.length || 0) ? r : b), null), out = [];
    if (!trunk || trunk.length < 20) return out;
    for (const f of [0.34, 0.66]) {
      let best = null;
      const i0 = Math.floor(trunk.length * f), span = Math.floor(trunk.length * 0.12);
      for (let i = Math.max(4, i0 - span); i < Math.min(trunk.length - 6, i0 + span); i++) {
        const q = trunk[i], q2 = trunk[i + 1];
        if (Math.abs(q.x) > 1850 || Math.abs(q.z) > 1850) continue;
        let fall = false, white = 0; for (let k = -5; k <= 5; k++) if (trunk[i + k]?.fall) fall = true;
        for (let k = 4; k <= 40; k += 4) { const p = trunk[i + k], pw = p && waterAt(p.x, p.z); if (pw && (pw.speed ?? 0) > 1.2) white = 1; } // (not put in just above white water)
        const w = waterAt(q.x, q.z); if (fall || !w || w.lake || w.w < 3 || !(w.level - height(q.x, q.z) > 0.5)) continue;
        const L = Math.hypot(q2.x - q.x, q2.z - q.z) || 1, nx = -(q2.z - q.z) / L, nz = (q2.x - q.x) / L;
        for (const s of [-1, 1]) for (let d = 1; d < w.w + 14; d += 0.4) {
          const x = q.x + nx * s * d, z = q.z + nz * s * d, h = height(x, z);
          if (h < w.level + 0.12) continue;
          const rise = height(x + nx * s * 2, z + nz * s * 2) - h; // (a bank you could drag a boat up)
          const score = (w.vel ?? 1) + white * 2 + Math.max(0, rise - 0.5) * 3 + Math.abs(i - i0) / span * 0.3;
          if (rise < 1.4 && (!best || score < best.score)) best = { score, x, z, yaw: Math.atan2(-nx * s, -nz * s) + 0.5 }; // bow up the bank, askew
          break;
        }
      }
      if (best) out.push(best);
    }
    return out;
  }

  init() {
    const g = this.game, geo = hull(), mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const b of this.boats) { g.scene.remove(b.mesh); g.interactables.remove(b.io); }
    this.boats = this.place().map((p, id) => {
      const b = { id, x: p.x, z: p.z, yaw: p.yaw, y: height(p.x, p.z), afloat: false, adrift: 0, bilge: 0, ux: 0, uz: 0, mesh: new THREE.Mesh(geo, mat) };
      b.io = { x: b.x, y: b.y + 0.4, z: b.z, r: 2.2, kind: 'boat', boat: b };
      g.scene.add(b.mesh); g.interactables.insert(b.io);
      return b;
    });
    this.aboard = null;
    if (!this.vm) { // the pole in both hands, as you see it from the boat
      const P = [prep(new THREE.CylinderGeometry(0.02, 0.026, 7.4, 7), POLE, M(0, -1.9, 0), 0.06)];
      P.push(...gripHand(0.024, { elbow: new THREE.Vector3(0.35, -0.6, 0.72) }), ...leftHand(0.024, { xf: M(0, 0.5, 0), elbow: new THREE.Vector3(-0.55, -0.82, 0.18) }));
      this.vm = new THREE.Mesh(merge(P, false), heldMaterial()); this.vm.scale.setScalar(0.4); this.vm.visible = false; this.vm.frustumCulled = false; g.camera.add(this.vm);
    }
    for (const b of this.boats) this.set(b);
  }

  // put the drawn boat and its handle where the boat is
  set(b) {
    const g = this.game, w = b.afloat ? waterAt(b.x, b.z) : null;
    if (w) b.y = w.level;
    const t = this.t, live = b.afloat ? 1 : 0;
    b.mesh.position.set(b.x, b.y + (b.afloat ? Math.sin(t * 1.3 + b.id) * 0.012 : 0.1), b.z);
    b.mesh.rotation.set(live ? Math.sin(t * 0.9) * 0.012 : 0.06, b.yaw, live ? Math.sin(t * 1.15 + 1) * 0.02 + (b.lean || 0) : 0.05, 'YXZ');
    if (Math.hypot(b.io.x - b.x, b.io.z - b.z) > 0.5) { g.interactables.remove(b.io); b.io.x = b.x; b.io.z = b.z; b.io.y = b.y + 0.4; g.interactables.insert(b.io); }
  }

  label(o) { return o.kind === 'boat' ? (o.boat.afloat ? 'Wade out and climb into the boat' : 'Push the boat out and step in') : null; }
  prompt() { return this.bank() ? 'Step out and pull the boat up' : this.aboard.aground ? 'Aground. Push off with the pole (W)' : ''; }

  interact(o) {
    if (o.kind !== 'boat') return false;
    const g = this.game, b = o.boat, P = g.player;
    if (!b.afloat) { // find water that will float her, close by
      let best = null;
      for (const need of [0.7, 0.3]) for (let r = 1; r <= 9 && !best; r += 0.75) for (let a = 0; a < 16; a++) { // (well out if she can be got there, else whatever floats her)
        const x = b.x + Math.cos(a / 16 * 6.283) * r, z = b.z + Math.sin(a / 16 * 6.283) * r, w = waterAt(x, z);
        if (w && w.level - height(x, z) > need) { best = { x, z, w }; break; }
      }
      if (!best) { g.toast('No water near enough to float her. The river has dropped away from the boat.'); return true; }
      if (best.w.ice >= 1.5) { g.toast('The river is iced over. The boat stays where it lies until the thaw.'); return true; }
      b.x = best.x; b.z = best.z; b.yaw = Math.atan2(-(best.w.fx || 0), -(best.w.fz || -1)); // (bow downstream)
      g.audio?.splash?.();
      g.toast('You shove her down the bank and step in over the side. She floats.');
    } else g.toast('You wade out, get a leg over the side and roll in.');
    b.afloat = true; b.adrift = 0; b.ux = b.uz = 0; b.aground = false;
    this.aboard = b; P.yaw = b.yaw; P.vel.set(0, 0, 0);
    g.learn?.('boat');
    this.set(b); this.seat();
    return true;
  }

  // the bank you could step out onto from here, if there is one in reach
  bank() {
    const b = this.aboard; if (!b) return null;
    const w = waterAt(b.x, b.z), lvl = w ? w.level : b.y;
    for (let r = 1.2; r <= 4.2; r += 0.6) for (let a = 0; a < 12; a++) {
      const x = b.x + Math.cos(a / 12 * 6.283) * r, z = b.z + Math.sin(a / 12 * 6.283) * r, h = height(x, z);
      if (h > lvl + 0.1 && h < lvl + 1.6 && !(waterAt(x, z)?.level > h)) return { x, z, h, r };
    }
    return null;
  }
  land() {
    const g = this.game, b = this.aboard, P = g.player, k = this.bank();
    if (!b) return;
    if (!k) { g.toast(b.aground ? 'She is hard aground out here, and it is a wade to either bank. Shove off, or bring her in closer.' : 'No bank in reach. Bring her in closer.'); return; }
    // the boat goes up onto the edge, you a step beyond it
    const dx = k.x - b.x, dz = k.z - b.z, L = Math.hypot(dx, dz) || 1;
    let t = 0; while (t < L && !(height(b.x + dx / L * t, b.z + dz / L * t) > (waterAt(b.x, b.z)?.level ?? b.y) + 0.02)) t += 0.2;
    b.x += dx / L * (t + 0.5); b.z += dz / L * (t + 0.5); b.y = height(b.x, b.z); b.yaw = Math.atan2(-dx, -dz) + 0.4; b.afloat = false; b.ux = b.uz = 0; b.bilge = 0;
    this.aboard = null; this.vm.visible = false;
    P.pos.set(k.x + dx / L * 0.6, 0, k.z + dz / L * 0.6); if (!(height(P.pos.x, P.pos.z) > k.h - 0.3)) P.pos.set(k.x, 0, k.z); P.pos.y = height(P.pos.x, P.pos.z);
    g.toast('You step out and drag her up clear of the water.');
    this.set(b);
  }

  // where you sit: a little aft of the middle, on the floor of the boat
  seat() {
    const b = this.aboard, P = this.game.player;
    this.deckY = b.y + 0.12; // (sitting on the thwart: your eye a little over a metre off the water)
    P.pos.x = b.x + Math.sin(b.yaw) * 0.45; P.pos.z = b.z + Math.cos(b.yaw) * 0.45; P.pos.y = this.deckY; P.vel.set(0, 0, 0); P.onGround = true;
  }

  over(b, why) {
    const g = this.game, P = g.player;
    this.aboard = null; this.vm.visible = false; b.adrift = 1e-3; b.bilge = 0; b.ux = b.uz = 0;
    P.pos.y = b.y - 0.6; P.wet = 1; g.audio?.splash?.(); g.shake = Math.max(g.shake || 0, 0.25);
    g.toast(why + ' You are in the river.');
    g.later?.(3, () => g.toast('The boat goes on down without you, bottom up.'));
    g.learn?.('boatover');
  }

  // before the player moves
  update(dt, input) {
    const g = this.game, P = g.player; this.t += dt;
    for (const b of this.boats) if (b.adrift) this.drift(b, dt);
    const b = this.aboard;
    if (!b) { this.vm.visible = false; return; }
    if (P.dead) { this.aboard = null; b.adrift = 1e-3; return; }
    const key = (k, k2) => (input?.key(k) || input?.key(k2)) ? 1 : 0;
    const fwd = key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown') * 0.6, turn = key('KeyA', 'ArrowLeft') - key('KeyD', 'ArrowRight');
    const w = waterAt(b.x, b.z), depth = w ? w.level - height(b.x, b.z) : 0;
    const iced = w && w.ice >= 1.5;
    if (iced && !b.iced) g.toast('Ice has her. She will not move again until it goes out.');
    b.iced = iced;
    // the pole: a shove every couple of seconds while you lean on it; it finds no bottom in deep water
    const reach = depth < 2.6 ? 1 : 0.45; // (then it is only a paddle)
    this.push = fwd ? (this.push + dt / 2.1) % 1 : 0;
    const stroke = fwd ? Math.max(0, Math.sin(this.push * 6.283)) : 0;
    if (fwd && this.push < dt / 2.1 * 1.01) { if (g.audio?.ready) g.audio.bubble(300 + Math.random() * 200, 0.12, null, 0, 0.09); P.stats.stamina = Math.max(0, P.stats.stamina - 0.6); }
    const dy = turn * dt * (0.5 + 0.35 * reach) * (iced ? 0 : 1);
    b.yaw += dy; P.yaw += dy; b.lean = lerp(b.lean || 0, -turn * 0.03, Math.min(1, dt * 3));
    const hx = -Math.sin(b.yaw), hz = -Math.cos(b.yaw);
    const aground = !w || depth < DRAFT + 0.04;
    if (aground !== !!b.aground) { b.aground = aground; if (aground) { g.toast('She grinds onto the gravel and stops.'); g.learn?.('aground'); g.audio?.thud?.(); b.ux = b.uz = 0; } }
    if (iced) { b.ux = b.uz = 0; }
    else if (aground) { // shoved along the bottom, a hand's width at a time
      b.ux = hx * fwd * stroke * 0.9; b.uz = hz * fwd * stroke * 0.9;
      if (fwd) P.stats.stamina = Math.max(0, P.stats.stamina - dt * 1.5);
    } else {
      const acc = fwd * stroke * 1.5 * reach * (P.stats.stamina > 3 ? 1 : 0.4);
      b.ux += hx * acc * dt; b.uz += hz * acc * dt;
      // the water's hold on the hull: strong across it, light along it
      const al = b.ux * hx + b.uz * hz, sx = b.ux - hx * al, sz = b.uz - hz * al, ka = Math.exp(-dt * 0.45), ks = Math.exp(-dt * 2.2);
      const a2 = clamp(al * ka, -0.9, 1.7);
      b.ux = hx * a2 + sx * ks; b.uz = hz * a2 + sz * ks;
    }
    const cv = iced || !w ? 0 : (w.vel ?? 0) * (aground ? 0 : 1), cx = (w?.fx || 0), cz = (w?.fz || 0), cl = Math.hypot(cx, cz) || 1;
    let vx = b.ux + cx / cl * cv, vz = b.uz + cz / cl * cv;
    b.speed = Math.hypot(vx, vz); b.current = cv;
    // move, if there is water to move onto; rocks and trunks stop her
    const can = (x, z) => { const q = waterAt(x, z); return q && q.level - height(x, z) > (aground ? 0.03 : DRAFT - 0.02); };
    let nx = b.x + vx * dt, nz = b.z + vz * dt;
    if (!can(nx, nz)) {
      if (can(nx, b.z)) { nz = b.z; b.uz *= 0.3; } else if (can(b.x, nz)) { nx = b.x; b.ux *= 0.3; } else { nx = b.x; nz = b.z; }
      if (b.speed > 0.8 && !b.bumpT) { g.audio?.thud?.(); b.bumpT = 1; }
      if (nx === b.x && nz === b.z && !aground) { b.ux *= 0.2; b.uz *= 0.2; }
    }
    b.bumpT = Math.max(0, (b.bumpT || 0) - dt);
    const rc = resolveCircle(g.colliders, nx, nz, 0.8, b.y);
    if (rc && finite(rc.x) && finite(rc.z) && (rc.x !== nx || rc.z !== nz)) { if (can(rc.x, rc.z)) { nx = rc.x; nz = rc.z; } else { nx = b.x; nz = b.z; } b.ux *= 0.5; b.uz *= 0.5; }
    // a tree down across the current stops her; if there is weight in the water behind her, it lays her over against it
    const tree = g.strainers.boat(b, nx, nz, cv, dt);
    if (tree?.roll) { b.pinT = 0; b.x = tree.x; b.z = tree.z; return this.over(b, 'The current lays her broadside on the fallen tree and rolls her under it.'); }
    if (tree) { nx = tree.x; nz = tree.z; if (!can(nx, nz)) { nx = b.x; nz = b.z; } if (!b.treeT || g.time - b.treeT > 15) { b.treeT = g.time; g.audio?.thud?.(); g.toast('She fetches up in the branches of a fallen tree. Work her round the end of it, quick.'); } }
    if (Math.abs(nx) < 2030 && Math.abs(nz) < 2030) { b.x = nx; b.z = nz; }
    // white water: thrown about, and shipping it; a fall, or a boat full of river, puts you in
    const rough = iced || !w ? 0 : clamp(((w.speed ?? 0) - 1.25) / 1.2, 0, 1) * clamp(cv / 1.2, 0, 1);
    if (rough > 0) {
      const kick = (Math.random() - 0.5) * rough * 1.6 * dt * 6; b.yaw += kick; P.yaw += kick * 0.6;
      b.bilge += dt * rough * rough * 0.06; g.shake = Math.max(g.shake || 0, rough * 0.05);
      if (!b.roughT || g.time - b.roughT > 30) { b.roughT = g.time; g.toast('White water. She bucks and slews, and it comes in over the side.'); g.learn?.('whitewater'); }
      if (Math.random() < dt * rough * 0.5) g.audio?.splash?.();
    } else b.bilge = Math.max(0, b.bilge - dt * 0.02); // (you bail with your hands when it is quiet)
    const seg = w && w.ri != null ? W.rivers[w.ri]?.[w.i] : null, lip = seg?.fall || (w && w.ri != null && W.rivers[w.ri]?.[w.i + 1]?.fall && cv > 0.6);
    this.set(b);
    if (lip && seg?.fall) { P.hurt?.(12 + Math.random() * 10, 'fall'); return this.over(b, 'The river drops out from under the boat and she goes over the fall.'); }
    if (b.bilge >= 1) return this.over(b, 'She fills, wallows, and rolls.');
    if (b.bilge > 0.6 && (!b.bilgeT || g.time - b.bilgeT > 20)) { b.bilgeT = g.time; g.toast('She is half full of water and answers slowly. Get her out of this.'); }
    this.seat();
    // the pole in your hands, when they are free
    const hb = g.hotbar, free = !hb || hb.held === 'hands';
    this.vm.visible = free && !g.hideVM;
    if (this.vm.visible) {
      const s = stroke, bx = P.bobX || 0, by = P.bobY || 0;
      this.vm.position.set(0.36 + bx * 0.4, -0.3 + by * 0.3 - s * 0.07, -0.55 + s * 0.1);
      this.vm.rotation.set(-0.3 + s * 0.35, 0.0, 0.22);
    }
  }
  // after the player has set the camera: the boat's rock comes through to your eye
  late() {
    const b = this.aboard; if (!b) return;
    const cam = this.game.camera; cam.rotation.z += b.mesh.rotation.z * 0.8; cam.position.y += Math.sin(this.t * 1.3 + b.id) * 0.012;
  }

  // an empty boat goes where the river takes it, until it grounds or the river slackens under it
  drift(b, dt) {
    const w = waterAt(b.x, b.z), depth = w ? w.level - height(b.x, b.z) : 0;
    b.adrift += dt;
    const stop = () => { // fetches up: on the nearest ground
      let best = null;
      for (let r = 0.5; r <= 14 && !best; r += 0.5) for (let a = 0; a < 16; a++) { const x = b.x + Math.cos(a / 16 * 6.283) * r, z = b.z + Math.sin(a / 16 * 6.283) * r, h = height(x, z); if (h > (w?.level ?? b.y) + 0.05 && !(waterAt(x, z)?.level > h)) { best = { x, z, h }; break; } }
      if (best) { b.x = best.x; b.z = best.z; b.y = best.h; b.afloat = false; } // (else she lies afloat in the slack, to be waded out to)
      b.adrift = 0; b.ux = b.uz = 0; this.set(b);
    };
    if (!w || depth < DRAFT + 0.05 || w.ice >= 1.5 || b.adrift > 240) return stop();
    const v = w.vel ?? 0, cl = Math.hypot(w.fx || 0, w.fz || 0) || 1;
    if (v < 0.12 && b.adrift > 20) return stop();
    const nx = b.x + (w.fx || 0) / cl * v * dt, nz = b.z + (w.fz || 0) / cl * v * dt, q = waterAt(nx, nz);
    if (!q || q.level - height(nx, nz) < DRAFT || Math.abs(nx) > 2020 || Math.abs(nz) > 2020) return stop();
    b.x = nx; b.z = nz; b.yaw += dt * 0.25; this.set(b);
  }

  toJSON() { return { b: this.boats.map((b) => [Math.round(b.x * 100) / 100, Math.round(b.z * 100) / 100, Math.round(b.yaw * 100) / 100, b.afloat ? 1 : 0, Math.round(b.bilge * 100) / 100]), on: this.aboard ? this.aboard.id : -1 }; }
  fromJSON(d) {
    this.aboard = null; if (this.vm) this.vm.visible = false;
    if (!d || !d.b) { for (const b of this.boats) this.set(b); return; }
    d.b.forEach((s, i) => { const b = this.boats[i]; if (!b || !s.every(finite)) return; b.x = s[0]; b.z = s[1]; b.yaw = s[2]; b.afloat = !!s[3]; b.bilge = s[4] || 0; b.adrift = 0; b.aground = false; b.ux = b.uz = 0; if (!b.afloat) b.y = height(b.x, b.z); this.set(b); });
    const on = this.boats[d.on]; if (on && on.afloat) { this.aboard = on; this.seat(); }
  }
}
