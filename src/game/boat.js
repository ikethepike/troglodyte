// On the river. An old flat-bottomed johnboat lies pulled up on the bank of the big river in two places
// (found from the seed: a slow reach, a low bank). Pushed out, it rides the water that is drawn and goes
// where that water goes, at the speed the river model gives the spot it floats on (worldgen.js waterAt:
// Manning's equation on the local depth and slope, so the thread runs and the shallow edges and eddies
// hardly move). You add a pole to that: a little way on, and a heading.
//   - it grounds on bars and shoals and has to be shoved off; banks and rocks stop it;
//   - white water throws it about and ships water over the side; enough of that, or the lip of a fall,
//     and it goes over: you are in the river, and the boat fetches up on a bank somewhere below;
//   - a bank turns it along itself, and a tree down across the current (strainers.js) holds it;
//   - ice holds it where it lies;
//   - a rock met at speed, or a shoal in fast water, splits a plank. Split, she leaks, and it is the pole or the bailing, not
//     both; pulled up, she is patched with pitch and a rag or bark. Hit again and again unmended, she breaks up for good;
//   - pulled up, it is tied to a tree if there is one in reach of its line. Tied, it rides out high water where it is;
//     not tied, the river takes it when it comes up that far, and leaves it on some bank below.
// The player is not rewritten for this: aboard, the boat's floor is the surface you stand on
// (main.js surfaceInfo), your feet are still (player.js), and the boat carries your position.
import * as THREE from 'three';
import { slim, weld } from '../util/packed.js';
import { prep, merge, M } from '../world/geometries.js';
import { gripHand, leftHand, heldMaterial } from '../render/hands.js';
import { HALF, W, waterAt, height } from '../world/worldgen.js';
import { resolveCircle } from '../util/spatial.js';
import { clamp, lerp } from '../util/noise.js';

const LEN = 3.7, BEAM = 1.15, DRAFT = 0.1, FLOOR = 0.06; // (m) the hull; how deep it sits; the floor above the water
const GREY = [0.29, 0.26, 0.22], DARK = [0.19, 0.165, 0.14], PALE = [0.35, 0.32, 0.27], POLE = [0.42, 0.3, 0.18];
const LINE = 12, UP = 0.22; // (m) the length of her line; how deep the water has to be round her, pulled up, to lift her
const deep = (x, z) => { const w = waterAt(x, z); return w ? w.level - height(x, z) : -1; };
const ROCK = 1.35, SHOAL = 1.7, WORST = 0.34, SPLIT = 0.08; // (m/s) what she takes without harm, off a rock and off the bottom; the most one blow does (of 1); under this she is sound
// the water that will float her, close by (well out if she can be got there, else whatever floats her)
const putIn = (x0, z0) => { for (const need of [0.7, 0.3]) for (let r = 1; r <= 9; r += 0.75) for (let a = 0; a < 16; a++) {
  const x = x0 + Math.cos(a / 16 * 6.283) * r, z = z0 + Math.sin(a / 16 * 6.283) * r, w = waterAt(x, z); if (w && w.level - height(x, z) > need) return { x, z, w }; } return null; };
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
    // (put in here and let go, does the river take her off, or set her straight down on the next bar? forty metres of it, from where she floats)
    const clear = (x0, z0) => { const q = putIn(x0, z0); if (!q) return false; let { x, z } = q;
      for (let k = 0; k < 40; k++) { const w = waterAt(x, z), l = w && Math.hypot(w.fx, w.fz); if (!l || deep(x, z) < DRAFT + 0.12) return false; x += w.fx / l; z += w.fz / l; } return true; };
    for (const f of [0.34, 0.66]) {
      let best = null;
      const i0 = Math.floor(trunk.length * f), span = Math.floor(trunk.length * 0.12);
      for (let i = Math.max(4, i0 - span); i < Math.min(trunk.length - 6, i0 + span); i++) {
        const q = trunk[i], q2 = trunk[i + 1];
        if (Math.abs(q.x) > HALF - 200 || Math.abs(q.z) > HALF - 200) continue;
        let fall = false, white = 0; for (let k = -5; k <= 5; k++) if (trunk[i + k]?.fall) fall = true;
        for (let k = 4; k <= 40; k += 4) { const p = trunk[i + k], pw = p && waterAt(p.x, p.z); if (pw && (pw.speed ?? 0) > 1.2) white = 1; } // (not put in just above white water)
        const w = waterAt(q.x, q.z); if (fall || !w || w.lake || w.w < 3 || !(w.level - height(q.x, q.z) > 0.5)) continue;
        const L = Math.hypot(q2.x - q.x, q2.z - q.z) || 1, nx = -(q2.z - q.z) / L, nz = (q2.x - q.x) / L;
        for (const s of [-1, 1]) for (let d = 1; d < w.w + 14; d += 0.4) {
          const x = q.x + nx * s * d, z = q.z + nz * s * d, h = height(x, z);
          if (h < w.level + 0.12) continue;
          const rise = height(x + nx * s * 2, z + nz * s * 2) - h; // (a bank you could drag a boat up)
          const score = (w.vel ?? 1) + white * 2 + Math.max(0, rise - 0.5) * 3 + Math.abs(i - i0) / span * 0.3;
          if (rise < 1.4 && (!best || score < best.score || !best.free)) { const free = clear(x, z); if (best && (free === best.free ? score >= best.score : !free)) break; best = { free, score, x, z, yaw: Math.atan2(-nx * s, -nz * s) + 0.5 }; } // bow up the bank, askew
          break;
        }
      }
      if (best) out.push(best);
    }
    return out;
  }

  init() {
    const g = this.game, geo = hull(), line = prep(new THREE.CylinderGeometry(0.014, 0.014, 1, 4), PALE, M(0, 0.5, 0)), post = prep(new THREE.CylinderGeometry(0.045, 0.05, 0.9, 6), GREY, M(0, 0.1, 0)),
      pool = new THREE.PlaneGeometry(BEAM - 0.04, LEN - 0.5).rotateX(-Math.PI / 2), wet = new THREE.MeshLambertMaterial({ color: 0x2c3436 }), // (what she has shipped, over her floor boards; and the split in her side)
      crack = merge([[0, 0.05, 0.5, 0.5], [0.05, 0.1, 0.35, -0.35], [-0.03, 0.02, 0.3, 0.9]].map(([y, w, l, z]) => prep(new THREE.BoxGeometry(0.09, 0.022 + w * 0.2, l), [0.05, 0.045, 0.04], M(BEAM / 2 + 0.03, 0.16 + y, -0.9 + z * 0.5, z * 0.25, 0, -0.12)))),
      mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const b of this.boats) { if (b.bits) g.scene.remove(b.bits); g.scene.remove(b.mesh, b.rope, b.post); g.interactables.remove(b.io); }
    this.boats = this.place().map((p, id) => {
      const b = { id, x: p.x, z: p.z, yaw: p.yaw, y: height(p.x, p.z), afloat: false, adrift: 0, bilge: 0, hole: 0, wreck: null, ux: 0, uz: 0, mesh: new THREE.Mesh(geo, mat), rope: new THREE.Mesh(line, mat), post: new THREE.Mesh(post, mat), pool: new THREE.Mesh(pool, wet), crack: new THREE.Mesh(crack, mat) };
      b.mesh.add(b.pool, b.crack);
      b.tie = this.stake(b);
      b.io = { x: b.x, y: b.y + 0.4, z: b.z, r: 2.2, kind: 'boat', boat: b };
      g.scene.add(b.mesh, b.rope, b.post); g.interactables.insert(b.io);
      return b;
    });
    this.aboard = null;
    if (!this.vm) { // the pole in both hands, as you see it from the boat
      const P = [prep(new THREE.CylinderGeometry(0.02, 0.026, 7.4, 7), POLE, M(0, -1.9, 0), 0.06)];
      P.push(...gripHand(0.024, { elbow: new THREE.Vector3(0.35, -0.6, 0.72) }), ...leftHand(0.024, { xf: M(0, 0.5, 0), elbow: new THREE.Vector3(-0.55, -0.82, 0.18) }));
      this.vm = new THREE.Mesh(weld(slim(merge(P, false))), heldMaterial()); this.vm.scale.setScalar(0.4); this.vm.visible = false; this.vm.frustumCulled = false; g.camera.add(this.vm);
    }
    for (const b of this.boats) this.set(b);
  }

  // where she is tied when a walk begins: to a stake in the bank above her (the trees there are not made yet)
  stake(b) { const x = b.x - Math.sin(b.yaw) * 4.5, z = b.z - Math.cos(b.yaw) * 4.5; return [x, z, height(x, z) + 0.25]; }
  // what there is to tie her to from here: a tree or a post, within reach of her line
  tree(b) {
    let best = null, bd = LINE; const y = height(b.x, b.z);
    this.game.colliders.query(b.x, b.z, LINE, (c) => { if (c.kind === 2 || c.kind === 1 || c.box || c.r > 1.2 || c.under || (c.y1 !== undefined && c.y1 < y + 2)) return; const d = Math.hypot(c.x - b.x, c.z - b.z); if (d < bd && deep(c.x, c.z) <= 0) { bd = d; best = c; } });
    return best ? [best.x, best.z, height(best.x, best.z) + 0.6] : null;
  }

  // put the drawn boat and its handle where the boat is
  set(b) {
    if (b.wreck) return;
    const g = this.game, w = b.afloat ? waterAt(b.x, b.z) : null;
    if (w) b.y = w.level;
    const t = this.t, m = b.mesh, sy = Math.sin(b.yaw), cy = Math.cos(b.yaw), hb = b.bilge * 0.09;
    if (b.afloat) { m.position.set(b.x, b.y + Math.sin(t * 1.3 + b.id) * 0.012 - hb, b.z); m.rotation.set(Math.sin(t * 0.9) * 0.012, b.yaw, Math.sin(t * 1.15 + 1) * 0.02 + (b.lean || 0) * (1 + b.bilge), 'YXZ'); }
    else { // pulled up, she lies as the ground lies under her: bow (-z), stern, and side to side
      const f = height(b.x - sy * 1.5, b.z - cy * 1.5), a = height(b.x + sy * 1.5, b.z + cy * 1.5), R = height(b.x + cy * 0.5, b.z - sy * 0.5), L = height(b.x - cy * 0.5, b.z + sy * 0.5);
      m.position.set(b.x, Math.max((f + a) / 2, (R + L) / 2, b.y) + (b.turned ? 0.3 : 0.12), b.z); m.rotation.set(clamp(Math.atan2(f - a, 3), -0.5, 0.5), b.yaw, clamp(Math.atan2(R - L, 1), -0.4, 0.4), 'YXZ');
    }
    if (b.turned) m.rotateZ(Math.PI);
    b.pool.visible = b.bilge > 0.03 && !b.turned; b.pool.position.set(0, FLOOR + 0.02 + b.bilge * 0.17, 0.1); b.crack.visible = b.hole > SPLIT;
    const k = b.rope; k.visible = !!b.tie && this.aboard !== b; b.post.visible = k.visible && b.tie[2] - height(b.tie[0], b.tie[1]) < 0.4; // (a stake, or a tree)
    if (b.post.visible) b.post.position.set(b.tie[0], b.tie[2] - 0.1, b.tie[1]);
    if (k.visible) { const v = new THREE.Vector3(0, 0.24, -LEN / 2 + 0.06).applyEuler(m.rotation).add(m.position), d = new THREE.Vector3(b.tie[0], b.tie[2], b.tie[1]).sub(v), l = d.length() || 1; k.position.copy(v); k.scale.set(1, l, 1); k.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(l)); }
    if (Math.hypot(b.io.x - b.x, b.io.z - b.z) > 0.5) { g.interactables.remove(b.io); b.io.x = b.x; b.io.z = b.z; b.io.y = b.y + 0.4; g.interactables.insert(b.io); }
  }

  label(o) { return o.kind === 'boat' ? (this.mend(o.boat) ? `Patch her split side (pitch and ${this.mend(o.boat) === 'cloth' ? 'a rag' : 'bark'})` : o.boat.hole > SPLIT && !o.boat.afloat ? 'Push the boat out and step in · split: she wants pitch, and a rag or bark' : o.boat.turned ? 'Right the boat, push her out and step in' : o.boat.afloat ? 'Wade out and climb into the boat' : 'Push the boat out and step in') : null; }
  prompt() {
    const keys = this.told > 0 ? '' : 'W poles, S backs her, A and D turn';
    if (this.aboard.hole > SPLIT && this.aboard.bilge > 0.12 && !this.bank()) return 'She is leaking. Rest the pole and you bail';
    return this.bank() ? 'Step out and pull the boat up' + (keys && ' · ' + keys) : this.aboard.aground ? 'Aground. Push off with the pole (W)' : keys;
  }

  interact(o) {
    if (o.kind !== 'boat') return false;
    const g = this.game, b = o.boat, P = g.player;
    if (b.wreck) return true;
    const patch = this.mend(b);
    if (patch) {
      g.inv.remove('resin', 1); g.inv.remove(patch, 1); b.hole = Math.max(0, b.hole - 0.4); if (b.hole < SPLIT) b.hole = 0; g.env.time += 20 / 1440; g.audio?.craft?.();
      g.toast(`You work the pitch soft, press the ${patch === 'cloth' ? 'rag' : 'bark'} into the split with it and smear more over. Twenty minutes. ` + (b.hole ? 'It is a help, but there is more of her open yet.' : 'She will hold.')); this.set(b); return true;
    }
    if (!b.afloat) { // find water that will float her, close by
      const best = putIn(b.x, b.z);
      if (!best) { g.toast('No water near enough to float her. The river has dropped away from the boat.'); return true; }
      if (best.w.ice >= 1.5) { g.toast('The river is iced over. The boat stays where it lies until the thaw.'); return true; }
      b.x = best.x; b.z = best.z; b.yaw = Math.atan2(-(best.w.fx || 0), -(best.w.fz || -1)); // (bow downstream)
      g.audio?.splash?.();
      g.toast(b.hole > SPLIT ? 'You shove her down the bank and step in over the side. She floats, and the river starts to come in at the split.' : 'You shove her down the bank and step in over the side. She floats.');
    } else g.toast('You wade out, get a leg over the side and roll in.');
    b.afloat = true; b.adrift = 0; b.ux = b.uz = b.ax = b.az = 0; b.aground = b.turned = false; b.tie = null; if (this.told === undefined) this.told = -20; // (the keys, on the prompt, till you have used them a while)
    this.aboard = b; P.yaw = b.yaw; P.vel.set(0, 0, 0);
    g.learn?.('boat');
    this.set(b); this.seat();
    return true;
  }

  // the bank you could step out onto from here, if there is one in reach: the nearest, but sooner one you are looking at
  bank() {
    const b = this.aboard; if (!b) return null;
    const w = waterAt(b.x, b.z), lvl = w ? w.level : b.y, y = this.game.player.yaw; let best = null, bs = 1e9;
    for (let a = 0; a < 16; a++) { const c = Math.cos(a / 16 * 6.283), s = Math.sin(a / 16 * 6.283); for (let r = 1.2; r <= 4.2; r += 0.6) {
      const x = b.x + c * r, z = b.z + s * r, h = height(x, z); if (!(h > lvl + 0.1 && h < lvl + 1.6 && deep(x, z) <= 0)) continue;
      const q = r - 1.6 * (-Math.sin(y) * c - Math.cos(y) * s); if (q < bs) { bs = q; best = { x, z, h, r }; } break;
    } }
    return best;
  }
  land() {
    const g = this.game, b = this.aboard, P = g.player, k = this.bank();
    if (!b) return;
    if (!k) { g.toast(b.aground ? 'She is hard aground out here, and it is a wade to either bank. Shove off, or bring her in closer.' : 'No bank in reach. Bring her in closer.'); return; }
    // the boat goes up onto the edge, and on till she is a hand clear of the water if the bank allows; you a step beyond her
    const dx = (k.x - b.x) / k.r, dz = (k.z - b.z) / k.r, lvl = waterAt(b.x, b.z)?.level ?? b.y, x0 = b.x, z0 = b.z, H = (t) => height(x0 + dx * t, z0 + dz * t);
    let t = 0; while (t < k.r && !(H(t) > lvl + 0.02)) t += 0.2; const e = t; t += 0.5;
    while (t < e + 3 && H(t) < lvl + 0.3 && H(t + 0.2) < H(t) + 0.2 && deep(x0 + dx * (t + 0.2), z0 + dz * (t + 0.2)) <= 0) t += 0.2;
    b.x = x0 + dx * t; b.z = z0 + dz * t; b.y = height(b.x, b.z); b.yaw = Math.atan2(-dx, -dz) + 0.4; b.afloat = b.aground = false; b.ux = b.uz = 0; b.bilge = 0; b.lean = 0;
    this.aboard = null; this.vm.visible = false; b.tie = this.tree(b);
    // (beside her bow, not in her)
    P.pos.set(b.x + dx * 0.9 - dz * 1.2, 0, b.z + dz * 0.9 + dx * 1.2); if (!(height(P.pos.x, P.pos.z) > lvl + 0.05) || Math.abs(height(P.pos.x, P.pos.z) - b.y) > 1 || deep(P.pos.x, P.pos.z) > 0) P.pos.set(k.x, 0, k.z); P.pos.y = height(P.pos.x, P.pos.z);
    g.toast(b.tie ? 'You step out, drag her up clear of the water and tie her off.' : 'You step out and drag her up. There is nothing here her line will reach: if the river comes up, it will have her.'); if (!b.tie) g.learn?.('boattie');
    this.set(b);
  }

  // where you sit: a little aft of the middle, on the floor of the boat
  seat() {
    const b = this.aboard, P = this.game.player;
    this.deckY = b.y + 0.12; // (sitting on the thwart: your eye a little over a metre off the water)
    P.pos.x = b.x + Math.sin(b.yaw) * 0.45; P.pos.z = b.z + Math.cos(b.yaw) * 0.45; P.pos.y = this.deckY; P.vel.set(0, 0, 0); P.onGround = true;
  }

  over(b, why) {
    const g = this.game, P = g.player; if (b.wreck) return;
    this.aboard = null; this.vm.visible = false; b.adrift = 1e-3; b.bilge = 0; b.ux = b.uz = 0; b.turned = true;
    P.pos.y = b.y - 0.6; P.wet = 1; g.audio?.splash?.(); g.shake = Math.max(g.shake || 0, 0.25);
    g.toast(why + ' You are in the river.');
    g.later?.(3, () => g.toast('The boat goes on down without you, bottom up.'));
    g.learn?.('boatover');
  }

  // what there is to patch her with, if she wants it and lies where you can get at her: 'cloth', 'tinder' or nothing
  mend(b) { const I = this.game.inv; return b.hole > SPLIT && !b.afloat && !b.wreck && I.has('resin') ? (I.has('cloth') ? 'cloth' : I.has('tinder') ? 'tinder' : null) : null; }

  // a blow, k (of 1): a split plank, or one more. True if it was the one that broke her up
  blow(b, k, on) {
    const g = this.game; if (b.blowT > g.time) return false; b.blowT = g.time + 4;
    const was = b.hole, n = was + Math.min(WORST, k); g.shake = Math.max(g.shake || 0, 0.12 + k * 0.5); g.audio?.thud?.(); g.audio?.crack?.();
    if (n >= 1) { this.wreck(b, on); return true; }
    b.hole = n; g.learn?.('boatholed');
    g.toast(n > 0.66 ? `${on} More of her goes. She is coming apart under you: one more like that is the last. Get her to a bank!` : was > SPLIT ? `${on} The split runs on down her side, and the river comes in faster.` : n > SPLIT ? `${on} A plank splits, and the river starts to come in.` : `${on} She shudders, and holds.`, n > 0.66);
    return false;
  }
  // she is gone: you are in the river, and what is left of her is boards along the banks below
  wreck(b, on) {
    const g = this.game, bits = [], w = waterAt(b.x, b.z), riv = W.rivers[w?.ri];
    for (let k = 0, i = w?.i ?? 0, gone = 0; riv && bits.length < 9 && gone < 420 && i < riv.length - 2; i++) {
      const p = riv[i], q = riv[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z) || 1; gone += l; if (gone < k * 22) continue; k++;
      const s = Math.random() < 0.5 ? -1 : 1, nx = -(q.z - p.z) / l * s, nz = (q.x - p.x) / l * s;
      for (let d = 1; d < p.w + 12; d += 0.4) { const x = p.x + nx * d, z = p.z + nz * d; if (deep(x, z) <= 0.02 && height(x, z) >= p.lvl - 0.3) { bits.push([x, z, Math.atan2(q.x - p.x, q.z - p.z) + Math.random() - 0.5].map((v) => Math.round(v * 100) / 100)); break; } }
    }
    const mine = this.aboard === b; b.wreck = bits; this.wrecked(b); g.audio?.splash?.(); g.learn?.('boatwreck');
    if (!mine) return;
    const P = g.player; this.aboard = null; this.vm.visible = false; P.pos.y = b.y - 0.6; P.wet = 1; g.toast(`${on} She opens from end to end and breaks up under you. You are in the river.`, true); g.tell?.('the old johnboat broke up under you.', 'hurt');
  }
  // take her out of the world, or put her back (a save loaded from before)
  wrecked(b) {
    const g = this.game; if (b.bits) { g.scene.remove(b.bits); b.bits.geometry.dispose(); b.bits = null; } b.mesh.visible = !b.wreck; g.interactables.remove(b.io);
    if (!b.wreck) { g.interactables.insert(b.io); return; }
    b.rope.visible = b.post.visible = false; b.afloat = b.turned = false; b.adrift = 0; b.tie = null; b.ux = b.uz = 0;
    if (!b.wreck.length) return;
    const P = b.wreck.flatMap(([x, z, y], i) => { const at = (dx, l, w, a, col) => prep(new THREE.BoxGeometry(w, 0.03, l), col, M(x + dx, height(x + dx, z) + 0.05, z, 0.05, y + a, 0.06)); return i % 3 ? [at(0, 1.1 + (i % 4) * 0.35, 0.2, 0, i % 2 ? GREY : PALE)] : [at(0, 1.7, 0.24, 0, PALE), at(0.35, 1.0, 0.16, 0.7, GREY), at(-0.3, 0.7, 0.05, -0.5, DARK)]; });
    b.bits = new THREE.Mesh(merge(P), b.mesh.material); g.scene.add(b.bits); P.forEach((q) => q.dispose());
  }

  // before the player moves
  update(dt, input) {
    const g = this.game, P = g.player; this.t += dt;
    for (const b of this.boats) if (b.adrift && !b.wreck) this.drift(b, dt);
    this.lying(dt);
    const b = this.aboard;
    if (!b) { this.vm.visible = false; return; }
    if (P.dead) { this.aboard = null; b.adrift = 1e-3; return; }
    const key = (k, k2) => (input?.key(k) || input?.key(k2)) ? 1 : 0;
    const fwd = key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown') * 0.6, turn = key('KeyA', 'ArrowLeft') - key('KeyD', 'ArrowRight'); if (this.told <= 0 && (fwd || turn)) this.told += dt;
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
    if (aground !== !!b.aground) { b.aground = aground; if (aground) {
      const v = Math.hypot(b.ax || 0, b.az || 0); b.ux = b.uz = 0; g.learn?.('aground');
      if (v > SHOAL && (w?.speed ?? 0) > 1.2) { if (this.blow(b, 0.1 + (v - SHOAL) * 0.2, 'She is driven onto the shoal.')) return; } else { g.toast('She grinds onto the gravel and stops.'); g.audio?.thud?.(); } } }
    // (her bow comes round off a bank as you lean on the pole, till it points a little out from it, unless you are turning her yourself)
    const swing = (o) => { const h = hx * o.x + hz * o.z; if (turn || fwd <= 0 || h > 0.4 || !(o.x || o.z)) return; let c = hz * o.x - hx * o.z; if (h < -0.95) c = (hz * (w?.fx || 0) - hx * (w?.fz || 0)); // (square on to it: round downstream)
      const d = (c < 0 ? -1 : 1) * Math.min(1, 0.7 - h) * 0.6 * dt; b.yaw += d; P.yaw += d; };
    if (iced) { b.ux = b.uz = 0; }
    else if (aground) { // shoved along the bottom, a hand's width at a time: the way she points, and off toward deeper water
      const o = this.off(b), k = fwd * stroke * 0.9, a = Math.abs(fwd) * stroke * 1.15; swing(o); b.ux = hx * k + o.x * a; b.uz = hz * k + o.z * a;
      if (fwd) P.stats.stamina = Math.max(0, P.stats.stamina - dt * 1.5);
    } else {
      if (depth < 0.35 && fwd > 0) swing(this.off(b));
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
    // move, if there is water to move onto; a bank turns her along itself, rocks and trunks stop whichever end of her meets them
    const can = (x, z) => deep(x, z) > (aground ? 0.03 : DRAFT - 0.02);
    let nx = b.x + vx * dt, nz = b.z + vz * dt;
    if (!can(nx, nz)) {
      const o = this.off(b), into = Math.min(0, vx * o.x + vz * o.z), sx = vx - o.x * into, sz = vz - o.z * into;
      if (b.speed > 0.8 && !b.bumpT) { g.audio?.thud?.(); b.bumpT = 1; }
      nx = b.x + (sx + o.x * 0.12) * dt; nz = b.z + (sz + o.z * 0.12) * dt; if (!can(nx, nz)) { nx = b.x + o.x * 0.25 * dt; nz = b.z + o.z * 0.25 * dt; if (!can(nx, nz)) { nx = b.x; nz = b.z; } }
      const q = Math.min(0, b.ux * o.x + b.uz * o.z); b.ux -= o.x * q; b.uz -= o.z * q;
      swing(o);
    }
    b.bumpT = Math.max(0, (b.bumpT || 0) - dt);
    for (const e of [-1.25, 0, 1.25]) { const ex = hx * e, ez = hz * e, rc = resolveCircle(g.colliders, nx + ex, nz + ez, 0.6, b.y - 0.48 - DRAFT); // (and a rock only awash, if it is up as far as her bottom)
      if (!rc || !finite(rc.x) || !finite(rc.z)) continue;
      const mx = rc.x - nx - ex, mz = rc.z - nz - ez, ml = Math.hypot(mx, mz); if (ml < 1e-4) continue;
      const hit = -((b.ax || 0) * mx + (b.az || 0) * mz) / ml; // (what way she really had on: held against it by the river is not hitting it)
      if (hit > ROCK && this.blow(b, 0.1 + (hit - ROCK) * 0.22, 'She strikes a rock.')) return;
      const d = e ? clamp((ez * mx - ex * mz) / (e * e), -0.04, 0.04) * 0.5 : 0; b.yaw += d; P.yaw += d * 0.6; // (caught by one end, she swings on it)
      if (can(nx + mx, nz + mz)) { nx += mx; nz += mz; } else { nx = b.x; nz = b.z; } if (b.speed > 0.8 && !b.bumpT) { g.audio?.thud?.(); b.bumpT = 1; } const f = Math.exp(-dt * 8); b.ux *= f; b.uz *= f; }
    // a tree down across the current stops her; if there is weight in the water behind her, it lays her over against it
    const tree = g.strainers.boat(b, nx, nz, cv, dt);
    if (tree?.roll) { b.pinT = 0; b.x = tree.x; b.z = tree.z; b.blowT = 0; if (this.blow(b, 0.2, 'The current lays her broadside on the fallen tree.')) return; return this.over(b, 'The current lays her broadside on the fallen tree and rolls her under it.'); }
    if (tree) { nx = tree.x; nz = tree.z; if (!can(nx, nz)) { nx = b.x; nz = b.z; } if (!b.treeT || g.time - b.treeT > 15) { b.treeT = g.time; g.audio?.thud?.(); g.toast('She fetches up in the branches of a fallen tree. Work her round the end of it, quick.'); } }
    if (Math.abs(nx) < HALF - 18 && Math.abs(nz) < HALF - 18) { /* (the way she has on: a rock's shove aside is none of it) */ const k = Math.min(1, dt * 8), q = Math.hypot(nx - b.x, nz - b.z), i = Math.min(1 / Math.max(dt, 1e-3), b.speed / Math.max(q, 1e-6)); b.ax = lerp(b.ax || 0, (nx - b.x) * i, k); b.az = lerp(b.az || 0, (nz - b.z) * i, k); b.x = nx; b.z = nz; }
    // white water: thrown about, and shipping it; a fall, or a boat full of river, puts you in
    const rough = iced || !w ? 0 : clamp(((w.speed ?? 0) - 1.25) / 1.2, 0, 1) * clamp(cv / 1.2, 0, 1);
    if (rough > 0) {
      const kick = (Math.random() - 0.5) * rough * 1.6 * dt * 6; b.yaw += kick; P.yaw += kick * 0.6;
      b.bilge += dt * rough * rough * 0.06; g.shake = Math.max(g.shake || 0, rough * 0.05);
      if (!b.roughT || g.time - b.roughT > 30) { b.roughT = g.time; g.toast('White water. She bucks and slews, and it comes in over the side.'); g.learn?.('whitewater'); }
      if (Math.random() < dt * rough * 0.5) g.audio?.splash?.();
    } else b.bilge = Math.max(0, b.bilge - dt * (g.inv.has('tincan') ? 0.05 : 0.02) * (fwd || turn ? (b.hole > SPLIT ? 0.2 : 0.6) : 1)); // (you bail when it is quiet, with your hands or a can, and better with the pole down)
    if (b.hole > SPLIT && !aground && !iced) b.bilge += dt * b.hole * 0.035;
    const seg = w && w.ri != null ? W.rivers[w.ri]?.[w.i] : null, lip = seg?.fall || (w && w.ri != null && W.rivers[w.ri]?.[w.i + 1]?.fall && cv > 0.6);
    this.set(b);
    if (lip && seg?.fall) { P.hurt?.(12 + Math.random() * 10, 'fall'); b.blowT = 0; if (this.blow(b, 1, 'She goes over the fall.')) return; return this.over(b, 'The river drops out from under the boat and she goes over the fall.'); }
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

  // toward deeper water from where she is, a unit vector (nothing, on a level bottom)
  off(b) {
    let x = 0, z = 0; for (const r of [0.8, 2]) { for (let a = 0; a < 8; a++) { const c = Math.cos(a * 0.7854), s = Math.sin(a * 0.7854), d = clamp(deep(b.x + c * r, b.z + s * r), -0.5, 1.2); x += c * d; z += s * d; } if (Math.hypot(x, z) > 0.15) break; }
    const l = Math.hypot(x, z); return l > 0.02 ? { x: x / l, z: z / l } : { x: 0, z: 0 };
  }

  // the boats nobody is in. The river comes up round one that was pulled up: tied, she lifts and lies to her line, and
  // settles again as it goes down; not tied, it has her
  lying(dt) {
    if ((this.lieT = (this.lieT || 0) - dt) > 0) return; this.lieT = 1; const g = this.game, P = g.player.pos;
    for (const b of this.boats) { if (b === this.aboard || b.adrift || b.turned || b.wreck) continue;
      const d = deep(b.x, b.z);
      if (!b.afloat && d > UP) { b.afloat = true; if (!b.tie) { b.adrift = 1e-3; if (Math.hypot(P.x - b.x, P.z - b.z) < 60) g.toast('The river has come up under the boat, and lifts her off the bank and away.'); } this.set(b); }
      else if (b.afloat && b.tie && d < DRAFT) { b.afloat = false; b.y = height(b.x, b.z); this.set(b); }
      else if (b.afloat) this.set(b);
    }
  }

  // an empty boat goes where the river takes it, until it grounds or the river slackens under it
  drift(b, dt) {
    const w = waterAt(b.x, b.z), depth = w ? w.level - height(b.x, b.z) : 0;
    b.adrift += dt;
    const stop = () => { // fetches up: on the nearest ground
      let best = null;
      for (let r = 0.5; r <= 14 && !best; r += 0.5) for (let a = 0; a < 16; a++) { const x = b.x + Math.cos(a / 16 * 6.283) * r, z = b.z + Math.sin(a / 16 * 6.283) * r, h = height(x, z); if (h > (w?.level ?? b.y) + 0.05 && !(waterAt(x, z)?.level > h)) { best = { x, z, h }; break; } }
      if (best) { b.x = best.x; b.z = best.z; b.y = best.h; b.afloat = false; } // (else she lies afloat in the slack, to be waded out to)
      b.adrift = 0; b.ux = b.uz = 0; b.tie = null; this.set(b);
    };
    if (!w || depth < DRAFT || w.ice >= 1.5 || b.adrift > 240) return stop();
    const v = w.vel ?? 0, cl = Math.hypot(w.fx || 0, w.fz || 0) || 1;
    if (v < 0.12 && b.adrift > 75) return stop();
    const go = v * clamp((depth - DRAFT) / 0.6, 0.1, 1); let nx = b.x + (w.fx || 0) / cl * go * dt, nz = b.z + (w.fz || 0) / cl * go * dt; // (barely afloat, she drags)
    // (she works out off the shallows into the stream, and it is a minute or so before a bank keeps her)
    const thin = (x, z) => !(deep(x, z) >= DRAFT + 0.05), early = b.adrift < 75, c = W.rivers[w.ri]?.[w.i];
    if (early && c && (depth < 0.9 || v < 0.3)) { const l = Math.hypot(c.x - b.x, c.z - b.z); if (l > 2) { nx += (c.x - b.x) / l * 0.5 * dt; nz += (c.z - b.z) / l * 0.5 * dt; } }
    if (early && thin(nx, nz)) { const o = this.off(b); nx = b.x + o.x * 0.35 * dt; nz = b.z + o.z * 0.35 * dt; if (thin(nx, nz)) { nx = b.x; nz = b.z; } }
    const t = this.game.strainers.empty(b, nx, nz, dt); if (t) { nx = t.x; nz = t.z; } // (a fallen tree combs her out along it till she is round the end)
    if (thin(nx, nz) || Math.abs(nx) > HALF - 28 || Math.abs(nz) > HALF - 28) { if (!early) return stop(); nx = b.x; nz = b.z; }
    b.x = nx; b.z = nz; b.yaw += dt * 0.25; this.set(b);
  }

  toJSON() { return { b: this.boats.map((b) => [Math.round(b.x * 100) / 100, Math.round(b.z * 100) / 100, Math.round(b.yaw * 100) / 100, b.afloat ? 1 : 0, Math.round(b.bilge * 100) / 100, b.turned ? 1 : 0, b.adrift ? 1 : 0, ...(b.tie || []).map((v) => Math.round(v * 100) / 100)]), hole: this.boats.map((b) => Math.round(b.hole * 100) / 100), wreck: this.boats.map((b) => b.wreck), on: this.aboard ? this.aboard.id : -1 }; }
  fromJSON(d) {
    this.aboard = null; if (this.vm) this.vm.visible = false;
    if (!d || !d.b) { for (const b of this.boats) this.set(b); return; }
    d.b.forEach((s, i) => { const b = this.boats[i]; if (!b || !s.every(finite)) return; b.x = s[0]; b.z = s[1]; b.yaw = s[2]; b.afloat = !!s[3]; b.bilge = s[4] || 0; b.turned = !!s[5]; b.adrift = s[6] ? 1e-3 : 0; b.tie = s.length > 9 ? [s[7], s[8], s[9]] : s.length > 5 ? null : this.tree(b) || (s[3] ? null : this.stake(b)); /* (a save from before her line: tied) */ b.aground = false; b.ux = b.uz = 0; if (!b.afloat) b.y = height(b.x, b.z);
      b.hole = +d.hole?.[i] || 0; b.blowT = 0; const was = b.wreck; b.wreck = d.wreck?.[i] || null; if (was || b.wreck) this.wrecked(b); this.set(b); });
    const on = this.boats[d.on]; if (on && on.afloat && !on.wreck) { this.aboard = on; this.seat(); }
  }
}
