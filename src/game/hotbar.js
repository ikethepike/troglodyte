// What's in your hands. 1–5 (or the wheel) picks what the right hand holds; a lit torch or
// lantern moves to the left hand when the right takes a one-handed tool.
//   torch    – swing it (LMB) to drive animals off, or put it to leaves, brush, boards or a cold fire to
//              light them (game/tools.js); F lights / snuffs
//   lantern  – LMB lights / puts it out; rain won't kill it
//   hatchet  – LMB chops (hold it to go on): fells trees and cuts them up, lops limbs, clears brush,
//              splits deadwood (game/tools.js); a hole through ice to the water
//   glasses  – LMB raises the field glasses to your eyes (zoom); Q while raised scouts far further
//   hands    – nothing: quiet and free. LMB throws a carried stone (game/forage.js), or, empty, takes hold
//              of what is in front of you. At a fire it beats or stamps it out, or throws the bucket (game/firefight.js)
import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { gripHand, leftHand, heldMaterial } from '../render/hands.js';
import { lerp, clamp, smoothstep } from '../util/noise.js';
import { W, waterAt, height, riverAt, waterSource } from '../world/worldgen.js';

export const SLOTS = [
  { id: 'torch', name: 'Torch' },
  { id: 'lantern', name: 'Lantern', item: 'lantern' },
  { id: 'hatchet', name: 'Hatchet', item: 'hatchet' },
  { id: 'glasses', name: 'Field Glasses', item: 'glasses' },
  { id: 'hands', name: 'Bare Hands' },
  { id: 'line', name: 'Pole & Line', item: 'cordage' },
];
const CHOP = 0.62, LAND = 0.27; // a stroke of the hatchet, and when in it the bit lands (s)

function icon(id) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.strokeStyle = '#f39a2c'; x.fillStyle = '#f39a2c'; x.lineWidth = 3.2; x.lineCap = 'round'; x.lineJoin = 'round';
  const path = (pts) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); };
  if (id === 'torch') {
    path([[22, 56], [38, 24]]);
    x.lineWidth = 5; path([[35, 30], [41, 18]]); x.lineWidth = 2.4;
    x.beginPath(); x.moveTo(40, 18); x.bezierCurveTo(30, 12, 40, 6, 42, 2); x.bezierCurveTo(46, 8, 54, 12, 44, 18); x.closePath(); x.stroke();
  } else if (id === 'lantern') {
    x.beginPath(); x.arc(32, 16, 8, Math.PI, 0); x.stroke();
    x.strokeRect(21, 22, 22, 4); x.strokeRect(21, 50, 22, 4);
    path([[23, 26], [21, 50]]); path([[41, 26], [43, 50]]);
    x.beginPath(); x.ellipse(32, 38, 5, 8, 0, 0, 7); x.stroke();
  } else if (id === 'hatchet') {
    path([[18, 58], [40, 12]]);
    x.beginPath(); x.moveTo(34, 16); x.lineTo(52, 8); x.quadraticCurveTo(58, 20, 50, 30); x.lineTo(32, 26); x.closePath(); x.stroke();
  } else if (id === 'glasses') {
    x.beginPath(); x.arc(20, 38, 11, 0, 7); x.stroke(); x.beginPath(); x.arc(44, 38, 11, 0, 7); x.stroke();
    x.strokeRect(14, 14, 12, 16); x.strokeRect(38, 14, 12, 16); path([[26, 22], [38, 22]]);
  } else if (id === 'line') {
    path([[14, 58], [52, 8]]); x.lineWidth = 1.4; x.beginPath(); x.moveTo(52, 8); x.quadraticCurveTo(58, 30, 50, 52); x.stroke();
    x.beginPath(); x.arc(50, 55, 3, 0, 7); x.stroke();
  } else {
    // an open hand
    x.beginPath(); x.moveTo(20, 58); x.quadraticCurveTo(14, 40, 16, 30); x.lineTo(21, 30); x.lineTo(22, 40);
    for (const [fx, top] of [[24, 10], [32, 6], [40, 9], [47, 16]]) { x.lineTo(fx - 2, top + 6); x.quadraticCurveTo(fx + 1, top - 3, fx + 3, top + 6); }
    x.lineTo(49, 38); x.quadraticCurveTo(48, 54, 40, 58); x.stroke();
  }
  return c;
}

export class Hotbar {
  constructor(game) {
    this.game = game;
    this.held = 'torch';
    this.raise = 0; this.raised = false;
    this.swingT = 0; this.chopT = 0;
    this.build();
    this.buildUI();
  }

  build() {
    const cam = this.game.camera;
    const WOOD = [0.42, 0.29, 0.17];
    const BRASS = [0.45, 0.36, 0.18], LEATHER = [0.16, 0.11, 0.08], GLASS = [0.25, 0.32, 0.36];
    const mat = heldMaterial;
    // hatchet in a fist
    const H = [];
    H.push(...gripHand(0.026, { xf: M(0, -0.14, 0) })); // (render/hands.js)
    // the haft: hickory, oval, bellied forward below the eye and swept back to a fawn's foot at the end
    const HICK = [0.6, 0.42, 0.24];
    const hx = (y) => 0.03 * Math.sin((y + 0.36) * 4.2) - 0.012, ring = [[-0.40, 0.034, 0.024], [-0.37, 0.038, 0.026], [-0.31, 0.027, 0.021], [-0.2, 0.026, 0.02], [0, 0.026, 0.02], [0.2, 0.028, 0.02], [0.34, 0.03, 0.019], [0.47, 0.03, 0.018]];
    const S = 14, hp = [], hi = [];
    ring.forEach(([y, rx, rz], j) => { for (let k = 0; k < S; k++) { const a = k / S * Math.PI * 2; hp.push((j < 2 ? -0.018 * (2 - j) : 0) + hx(y) - hx(-0.14) + Math.cos(a) * rx, y, Math.sin(a) * rz); if (j) { const q = (j - 1) * S + k, n = (j - 1) * S + (k + 1) % S; hi.push(q, q + S, n, n, q + S, n + S); } } });
    for (const [j, up] of [[0, 0], [ring.length - 1, 1]]) for (let k = 1; k < S - 1; k++) { const b = j * S; up ? hi.push(b, b + k + 1, b + k) : hi.push(b, b + k, b + k + 1); }
    const haft = new THREE.BufferGeometry(); haft.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); haft.setIndex(hi); haft.computeVertexNormals();
    // the head: one forging, drawn as sections from the poll through the eye and the cheeks out to the bit, which
    // flares down in a beard and is ground bright along its curved edge. [out from the eye, bottom, top, half thickness]
    const HY = 0.4, sec = [[-0.105, -0.05, 0.048, 0.031], [-0.09, -0.056, 0.054, 0.036], [-0.04, -0.056, 0.054, 0.039], [0.035, -0.055, 0.054, 0.036], [0.075, -0.056, 0.055, 0.025], [0.13, -0.078, 0.062, 0.015], [0.178, -0.112, 0.073, 0.0085], [0.196, -0.12, 0.077, 0.006], [0.212, -0.124, 0.08, 0.0008]];
    const K = 6, face = (from, to, col) => { // (the edge bows out in the middle; each side smooth, the top and bottom flat)
      const p = [], pt = (i, k, z) => { const [x, y0, y1, t] = sec[i], v = k / K, bow = Math.max(0, (x - 0.1) / 0.112) * 0.028 * (1 - (2 * v - 1) ** 2); return [x + bow, y0 + (y1 - y0) * v, z * t]; };
      const quad = (a, b, c, d) => p.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let i = from; i < to; i++) {
        for (let k = 0; k < K; k++) { quad(pt(i, k, 1), pt(i + 1, k, 1), pt(i + 1, k + 1, 1), pt(i, k + 1, 1)); quad(pt(i, k, -1), pt(i, k + 1, -1), pt(i + 1, k + 1, -1), pt(i + 1, k, -1)); }
        quad(pt(i, K, 1), pt(i + 1, K, 1), pt(i + 1, K, -1), pt(i, K, -1)); quad(pt(i, 0, 1), pt(i, 0, -1), pt(i + 1, 0, -1), pt(i + 1, 0, 1));
      }
      if (from === 0) for (let k = 0; k < K; k++) quad(pt(0, k, 1), pt(0, k + 1, 1), pt(0, k + 1, -1), pt(0, k, -1));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
      return prep(g, col, M(hx(HY) - hx(-0.14), HY, 0, 0, 0, 0, 1.3, 1.3, 1.1), 0.03);
    };
    // (the whole axe turned in the fist so the bit looks across and ahead of you: the blade is what you see)
    const turn = M(0, 0, 0, 0, 2.62, 0), axe = [prep(haft, HICK, null, 0.05), face(0, 6, [0.2, 0.2, 0.215]), face(6, 8, [0.72, 0.72, 0.7]), prep(new THREE.BoxGeometry(0.034, 0.012, 0.007), [0.75, 0.6, 0.38], M(hx(0.47) - hx(-0.14), 0.472, 0))];
    for (const q of axe) { q.applyMatrix4(turn); H.push(q); }
    this.hatchet = new THREE.Mesh(merge(H, false), mat());
    this.hatchet.scale.setScalar(0.4);
    this.hatchet.visible = false;
    cam.add(this.hatchet);
    // field glasses: two brass-and-leather barrels, a hinge, hands either side
    const B = [];
    for (const sx of [-1, 1]) {
      B.push(prep(new THREE.CylinderGeometry(0.034, 0.03, 0.12, 10), LEATHER, M(sx * 0.042, 0, 0, Math.PI / 2, 0, 0)));
      B.push(prep(new THREE.CylinderGeometry(0.038, 0.038, 0.02, 10), BRASS, M(sx * 0.042, 0, -0.065, Math.PI / 2, 0, 0)));
      B.push(prep(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 10), BRASS, M(sx * 0.042, 0, 0.065, Math.PI / 2, 0, 0)));
      B.push(prep(new THREE.CircleGeometry(0.03, 10), GLASS, M(sx * 0.042, 0, -0.076, Math.PI, 0, 0)));
    }
    B.push(prep(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 6), BRASS, M(0, 0.01, 0, Math.PI / 2, 0, 0)));
    // a hand round each barrel, fingers over the top and the thumb beneath
    B.push(...gripHand(0.036, { xf: M(0.042, 0, 0.01, Math.PI / 2, 0, 0, 0.55, 0.55, 0.55), elbow: new THREE.Vector3(0.45, -0.8, 0.4) }), ...leftHand(0.036, { xf: M(-0.042, 0, 0.01, Math.PI / 2, 0, 0, 0.55, 0.55, 0.55), elbow: new THREE.Vector3(-0.45, -0.8, 0.4) }));
    this.glasses = new THREE.Mesh(merge(B, false), mat());
    this.glasses.visible = false;
    cam.add(this.glasses);
    // a cut willow pole with a hand line
    const R = [prep(new THREE.CylinderGeometry(0.012, 0.025, 1.9, 5), WOOD, M(0, 0.85, 0)), ...gripHand(0.024, { xf: M(0, -0.05, 0) }), prep(new THREE.CylinderGeometry(0.003, 0.003, 1.2, 3), [0.8, 0.78, 0.7], M(0, 1.2, 0.15, 0.35, 0, 0))];
    this.pole = new THREE.Mesh(merge(R, false), mat());
    this.pole.scale.setScalar(0.4); this.pole.visible = false; cam.add(this.pole);
    // a carried stone, in your bare hand, ready to throw
    this.stoneHand = new THREE.Mesh(merge(gripHand(0.046), false), mat()); this.stoneHand.scale.setScalar(0.36); this.stoneHand.visible = false; cam.add(this.stoneHand);
    this.stone = new THREE.Mesh(merge([prep(new THREE.IcosahedronGeometry(0.062, 1), [0.4, 0.38, 0.35], M(0, 0.005, 0, 0.3, 0.2, 0, 1, 1.25, 0.95), 0.12)]), mat()); this.stoneHand.add(this.stone);
    // an evergreen bough, to beat a fire out with; a bark bucket, full
    const GREEN = [0.13, 0.24, 0.12], Q = [prep(new THREE.CylinderGeometry(0.012, 0.024, 1.3, 5), WOOD, M(0, 0.5, 0)), ...gripHand(0.024, { xf: M(0, -0.05, 0) })];
    for (let i = 0; i < 14; i++) { const u = i / 13, s = i % 2 ? 1 : -1, l = 0.34 - u * 0.2; Q.push(prep(new THREE.ConeGeometry(0.055, l, 4), GREEN, M(s * l * 0.42, 0.42 + u * 0.72, 0, 0, 0, -s * 0.95, 1, 1, 0.35), 0.12)); }
    this.bough = new THREE.Mesh(merge(Q, false), mat()); this.bough.scale.setScalar(0.4); this.bough.visible = false; cam.add(this.bough);
    const BARK = [0.4, 0.27, 0.16], U = [prep(new THREE.CylinderGeometry(0.17, 0.12, 0.3, 10, 1, true), BARK, M(0, -0.2, 0), 0.08), prep(new THREE.CylinderGeometry(0.155, 0.155, 0.01, 10), [0.2, 0.3, 0.34], M(0, -0.09, 0)), prep(new THREE.TorusGeometry(0.16, 0.009, 4, 10, Math.PI), BARK, M(0, -0.06, 0)), ...gripHand(0.02, { xf: M(0, 0.1, 0) })];
    this.pail = new THREE.Mesh(merge(U, false), mat()); this.pail.scale.setScalar(0.5); this.pail.visible = false; cam.add(this.pail);
    // the view through the glasses: two overlapping circles
    const ov = this.overlay = document.createElement('canvas');
    Object.assign(ov.style, { position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', opacity: 0, zIndex: 4 });
    document.body.appendChild(ov);
    this.drawOverlay();
    addEventListener('resize', () => this.drawOverlay());
  }

  drawOverlay() {
    const ov = this.overlay, w = (ov.width = innerWidth), h = (ov.height = innerHeight), x = ov.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = 'destination-out';
    const r = h * 0.46;
    for (const cx of [w / 2 - r * 0.62, w / 2 + r * 0.62]) {
      const g = x.createRadialGradient(cx, h / 2, r * 0.82, cx, h / 2, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.beginPath(); x.arc(cx, h / 2, r, 0, 7); x.fill();
    }
    x.globalCompositeOperation = 'source-over';
  }

  buildUI() {
    const bar = this.el = document.createElement('div');
    bar.id = 'hotbar'; bar.className = 'ink';
    this.slotEls = SLOTS.map((s, i) => {
      const d = document.createElement('div'); d.className = 'slot';
      const k = document.createElement('span'); k.className = 'key'; k.textContent = i + 1;
      const n = document.createElement('span'); n.className = 'name'; n.textContent = s.name;
      d.append(icon(s.id), k, n);
      bar.appendChild(d);
      return d;
    });
    document.getElementById('hud').appendChild(bar);
    this.refresh();
  }

  owned(id) { const s = SLOTS.find((q) => q.id === id); return !s.item || this.game.inv.has(s.item); }

  refresh() {
    SLOTS.forEach((s, i) => {
      const e = this.slotEls[i];
      e.classList.toggle('on', s.id === this.held);
      e.classList.toggle('none', !this.owned(s.id));
      e.classList.toggle('lit', (s.id === 'torch' && this.game.player.torchLit) || (s.id === 'lantern' && this.game.player.lanternLit));
    });
  }

  select(id, quiet = false) {
    if (!this.owned(id)) { if (!quiet) this.game.toast(`You have no ${SLOTS.find((s) => s.id === id).name.toLowerCase()}.`); return; }
    if (this.held === id) return;
    this.held = id; this.raised = false; this.swingT = 0.25; this.chopT = 0;
    this.game.audio?.rustle?.();
    this.refresh();
  }
  cycle(dir) {
    let i = SLOTS.findIndex((s) => s.id === this.held);
    for (let n = 0; n < SLOTS.length; n++) { i = (i + dir + SLOTS.length) % SLOTS.length; if (this.owned(SLOTS[i].id)) return this.select(SLOTS[i].id); }
  }

  // left click
  use() {
    const g = this.game, P = g.player;
    if (g.climbswim.busy) return; // (up a tree or in deep water you have no hand free)
    switch (this.held) {
      case 'torch': return g.thrust();
      case 'lantern': return g.toggleLantern();
      case 'glasses': this.raised = !this.raised; return;
      case 'hatchet': return this.chop();
      case 'line': return this.fish();
      case 'hands': if (g.firefight.strike()) return; return g.forage.throwStone(); // (a carried stone, thrown along your eye)
      default: return;
    }
  }

  // the swing: up, over, and the bit lands a quarter of a second in (update)
  chop() {
    const g = this.game, P = g.player;
    if (this.chopT > 0 || P.dead || g.climbswim.busy) return; // (nor hanging on a trunk, or in the water)
    if (P.stats.stamina < 4) { if (!(this.winded > g.time)) { this.winded = g.time + 4; g.toast('Your arms are done. Get your wind back.'); } return; }
    this.chopT = CHOP; this.landed = false;
    P.stats.stamina = Math.max(0, P.stats.stamina - 4);
    g.audio?.whoosh?.(false);
  }
  land() {
    const g = this.game;
    const o = g.camera.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(g.camera.quaternion);
    // something to drive off?
    g.fauna.thrust(o, f);
    if (g.tools.strike()) return; // (a tree, a limb, a log, brush, a board: game/tools.js)
    // ice under the bit?
    for (let d = 1.2; d < 3.2; d += 0.5) {
      const x = o.x + f.x * d, z = o.z + f.z * d, w = waterAt(x, z);
      if (w && w.ice > 0.5 && o.y + f.y * d < w.level + 1.2) {
        g.iceChops = (g.iceChops || 0) + 1;
        const need = Math.ceil(w.ice / 6);
        if (g.iceChops < need) { g.toast(`Chips of ice fly. (${w.ice.toFixed(0)} cm thick)`); return; }
        g.iceChops = 0;
        g.iceHole = { x, z, until: g.time + 600 };
        g.toast('You chop through to black water. Cold, clean enough to drink — and a hole to stay clear of.');
        return;
      }
    }
  }

  // fishing: where the trout are is where the river makes deep, cool, oxygenated water
  fish() {
    const g = this.game, P = g.player, env = g.env;
    if (g.look || this.fishing) return;
    const f = { x: -Math.sin(P.yaw), z: -Math.cos(P.yaw) };
    let spot = null;
    for (let d = 2; d < 7; d += 0.5) { const x = P.pos.x + f.x * d, z = P.pos.z + f.z * d, w = waterAt(x, z); if (w && w.level > height(x, z) + 0.25) { spot = { x, z, w }; break; } }
    if (!spot) { g.toast('Nothing to cast into. Find water deep enough to hold a fish.'); return; }
    if (spot.w.ice > 3 && !(g.iceHole && Math.hypot(g.iceHole.x - spot.x, g.iceHole.z - spot.z) < 3 && g.time < g.iceHole.until)) { g.toast('Ice. Chop a hole first.'); return; }
    const src = waterSource(spot.x, spot.z, spot.w), r = riverAt(spot.x, spot.z), hr = env.time * 24;
    let p = { spring: 0.12, brook: 0.18, creek: 0.28, river: 0.32, millpond: 0.38, beaver: 0.32, pond: 0.3, quarry: 0.04, flood: 0.06, ash: 0.02 }[src.kind] ?? 0.2;
    let why = '';
    // the pool on the outside of a bend, scoured deep: where a trout lies
    const pool = r.curv * r.side < -0.15 && !r.pool;
    if (pool) { p *= 1.7; why = 'You work the deep water under the cut bank.'; }
    // trout up and feeding on a hatch take almost anything put over them (render/hatch.js)
    const rising = g.hatch?.risingAt(spot.x, spot.z) || 0;
    if (rising > 0.12) { p *= 1 + 1.6 * rising; why = 'Rings on the water: they are up and feeding. You drop the bait above the nearest rise.'; }
    // trout on the gravel are not hungry, but they are many, and they strike at what comes between them
    const bed = g.creek.bedNear(spot.x, spot.z, 9); if (bed) { p *= 1.5; why = 'They lie side by side over the gravel, red as leaves. You drift the bait down among them.'; }
    const tw = env.valleyTemp;
    p *= (hr > 5 && hr < 8.5) || (hr > 17 && hr < 20.5) ? 1.6 : (hr > 11 && hr < 15.5 && env.season === 'summer') ? 0.55 : 1;
    p *= env.season === 'winter' ? 0.5 : tw > 24 ? 0.6 : 1;                         // warm water holds little oxygen
    p *= 1 - Math.min(0.7, ((q) => q.fast + q.slow)(g.runoff.at(r.ri, r.i)) * 0.6);   // muddy flood water: they can't see the bait
    p *= env.weather.storm > 0.5 ? 0.5 : env.weather.rain > 0.2 ? 1.25 : 1;       // a light rain washes in food
    p *= 1 - (g.fishedOut?.(spot.x, spot.z) || 0);
    // how many there are to catch: a creek killed out by ash or a hot summer has none, whatever the hour (creek.js)
    const thick = g.creek.thick(spot.x, spot.z); p *= Math.min(1.1, thick * 1.25);
    this.fishing = true; P.thrustT = 0.35; g.audio?.whoosh?.(false);
    g.toast(why || 'You bait the hook with a grub from a rotten log and settle in to wait.');
    g.fadeTo(() => {
      this.fishing = false;
      const mins = 25 + Math.random() * 35;
      env.time += mins / 1440;
      P.stats.warmth = Math.max(0, P.stats.warmth - (tw < 8 ? 6 : 1));
      g.markFished?.(spot.x, spot.z);
      if (Math.random() < p) {
        const n = Math.random() < 0.25 ? 2 : 1;
        g.inv.add('fish', n); g.creek.take(spot.x, spot.z, n);
        if (pool) g.learn?.('pool');
        if (rising > 0.12) g.learn?.('hatch');
        g.toast(n > 1 ? `Two brook trout in ${mins | 0} minutes, speckled red and blue.` : `A brook trout after ${mins | 0} minutes: small, cold, beautiful.`);
      } else { if (thick < 0.15) { g.learn?.('creeklife'); g.toast(`${mins | 0} minutes and not a touch. No shadow moves in the pool, nothing turns over a leaf. There are no fish in this water.`); return; } if (p < 0.12) g.learn?.('nofish'); g.toast(`${mins | 0} minutes and nothing but nibbles. ${p < 0.12 ? 'Wrong water, or wrong time.' : 'Maybe somewhere deeper, or at dusk.'}`); }
    }, 1.2);
  }

  update(dt) {
    const g = this.game, P = g.player, cam = g.camera;
    if (!this.owned(this.held)) this.held = 'hands';
    this.swingT = Math.max(0, this.swingT - dt);
    const cs = g.climbswim, away = smoothstep(0, 1, cs.stow), hide = g.hideVM || away > 0.98; // (put away while your hands are at something else: climbswim.js)
    if (this.held !== 'glasses' || cs.busy) this.raised = false;
    this.raise = clamp(this.raise + (this.raised ? dt : -dt) * 4, 0, 1);
    const r = smoothstep(0, 1, this.raise);
    // zoom: about 5x through the glasses
    const fov = lerp(74, 15, r);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    g.lookScale = fov / 74;
    this.overlay.style.opacity = r > 0.6 ? (r - 0.6) / 0.4 : 0;
    const bx = P.bobX || 0, by = P.bobY || 0, sw = away * 0.45 + (this.swingT > 0 ? Math.sin(this.swingT / 0.25 * Math.PI) * 0.08 : 0);
    const th = P.thrustT > 0 ? Math.sin((1 - P.thrustT / 0.35) * Math.PI) : 0;
    // hatchet: drawn back over the shoulder, down hard, a beat bitten into the wood, and back
    if (this.chopT > 0) {
      this.chopT = Math.max(0, this.chopT - dt);
      if (!this.landed && CHOP - this.chopT >= LAND) { this.landed = true; if (this.held === 'hatchet') this.land(); }
    }
    this.hatchet.visible = this.held === 'hatchet' && !hide;
    if (this.hatchet.visible) {
      const u = this.chopT > 0 ? CHOP - this.chopT : CHOP, up = smoothstep(0, LAND * 0.6, u) * (1 - smoothstep(LAND * 0.6, LAND, u)), dn = smoothstep(LAND * 0.6, LAND, u) * (1 - smoothstep(LAND + 0.09, CHOP, u));
      this.hatchet.position.set(0.23 + bx * 0.4 + up * 0.04 - dn * 0.13, -0.235 + by * 0.3 - sw + up * 0.13 + dn * 0.05, -0.44 + up * 0.05 - dn * 0.13);
      this.hatchet.rotation.set(-0.22 + up * 0.75 - dn * 0.8, 0.12 + dn * 0.15, 0.16 - up * 0.3 + dn * 0.3);
    }
    // glasses: low in the right hand, or up at your eyes
    this.glasses.visible = this.held === 'glasses' && !hide && r < 0.95;
    if (this.glasses.visible) {
      this.glasses.position.set(lerp(0.17, 0, r) + bx * 0.3, lerp(-0.2, -0.01, r) + by * 0.3 - sw, lerp(-0.36, -0.12, r));
      this.glasses.rotation.set(lerp(-0.5, 0, r), lerp(0.3, 0, r), lerp(0.25, 0, r));
    }
    this.pole.visible = this.held === 'line' && !hide;
    if (this.pole.visible) { this.pole.position.set(0.2 + bx * 0.4, -0.235 + by * 0.3 - sw, -0.42); this.pole.rotation.set(-0.5 - th * 0.6, 0.1, 0.25); }
    // bare hands show only when there is a stone in them (and through the throw of the last one)
    const pail = this.held === 'hands' && g.inv.has('bucketful'), bough = !pail && this.held === 'hands' && !!g.firefight.target && g.inv.has('boughs');
    this.pail.visible = pail && !hide; this.bough.visible = bough && !hide;
    if (pail) { this.pail.position.set(0.24 + bx * 0.4 - th * 0.08, -0.2 + by * 0.3 - sw + th * 0.1, -0.46 - th * 0.2); this.pail.rotation.set(-th * 1.1, 0.2, 0); }
    if (bough) { this.bough.position.set(0.2 + bx * 0.4, -0.2 + by * 0.3 - sw + th * 0.06, -0.42 - th * 0.12); this.bough.rotation.set(-0.35 - th * 1.1, 0.1, 0.2); }
    const hasStone = this.held === 'hands' && !pail && !bough && g.inv.has('stone');
    this.stoneHand.visible = this.held === 'hands' && !hide && !pail && !bough && (hasStone || P.thrustT > 0) && !g.boat?.aboard;
    if (this.stoneHand.visible) {
      this.stone.visible = hasStone && th < 0.5; // (it leaves the hand at the top of the throw; the next one comes up after)
      this.stoneHand.position.set(0.23 + bx * 0.4 - th * 0.05, -0.2 + by * 0.3 - sw + th * 0.13, -0.4 - th * 0.22);
      this.stoneHand.rotation.set(-0.15 - th * 1.25, 0.2, 0.25 - th * 0.2);
    }
    if (this._t === undefined || (this._t -= dt) < 0) { this._t = 0.3; this.refresh(); }
  }

  toJSON() { return this.held; }
}
