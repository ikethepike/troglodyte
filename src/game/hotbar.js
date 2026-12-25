// What's in your hands. 1–5 (or the wheel) picks what the right hand holds; a lit torch or
// lantern moves to the left hand when the right takes a one-handed tool.
//   torch    – swing it (LMB) to drive animals off; F lights / snuffs
//   lantern  – LMB lights / puts it out; rain won't kill it
//   hatchet  – LMB chops: deadwood and dead lower limbs for sticks, a blaze in pine bark for
//              pitch, hemlock boughs, birch bark for tinder; a hole through ice to the water
//   glasses  – LMB raises the field glasses to your eyes (zoom); Q while raised scouts far further
//   hands    – nothing: quiet and free. LMB throws a carried stone (game/forage.js)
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
const RESINOUS = new Set(['whitepine', 'pitchpine', 'spruce', 'whitepine_o', 'pitchpine_o', 'spruce_o']);
const HEMLOCK = new Set(['hemlock', 'hemlock_o']);
const BIRCH = new Set(['birch', 'birch_o']);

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
    this.swingT = 0;
    this.build();
    this.buildUI();
  }

  build() {
    const cam = this.game.camera;
    const WOOD = [0.42, 0.29, 0.17], STEEL = [0.42, 0.42, 0.44], EDGE = [0.75, 0.74, 0.72], SKIN = [0.7, 0.52, 0.38], SLEEVE = [0.34, 0.22, 0.13];
    const BRASS = [0.45, 0.36, 0.18], LEATHER = [0.16, 0.11, 0.08], GLASS = [0.25, 0.32, 0.36];
    const mat = heldMaterial;
    // hatchet in a fist
    const H = [];
    H.push(...gripHand(0.026, { xf: M(0, -0.14, 0) })); // (render/hands.js)
    H.push(prep(new THREE.CylinderGeometry(0.022, 0.028, 0.62, 7), WOOD, M(0, 0.06, 0)));
    H.push(prep(new THREE.BoxGeometry(0.05, 0.075, 0.05), STEEL, M(0, 0.34, 0)));           // eye
    H.push(prep(new THREE.BoxGeometry(0.17, 0.06, 0.022), STEEL, M(0.1, 0.33, 0)));         // cheek
    H.push(prep(new THREE.BoxGeometry(0.02, 0.12, 0.02), EDGE, M(0.19, 0.33, 0)));          // bit
    H.push(prep(new THREE.BoxGeometry(0.045, 0.06, 0.045), STEEL, M(-0.045, 0.34, 0)));      // poll
    this.hatchet = new THREE.Mesh(merge(H, false), mat());
    this.hatchet.scale.setScalar(0.33);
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
    this.held = id; this.raised = false; this.swingT = 0.25;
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
      case 'hands': return g.forage.throwStone(); // (a carried stone, thrown along your eye)
      default: return;
    }
  }

  chop() {
    const g = this.game, P = g.player;
    if (!P.thrust()) return;
    g.audio?.chop?.();
    P.stats.stamina = Math.max(0, P.stats.stamina - 6);
    const o = g.camera.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(g.camera.quaternion);
    // something to drive off?
    g.fauna.thrust(o, f);
    // the nearest trunk in front of you
    let best = null, bd = 1e9;
    g.colliders.query(P.pos.x, P.pos.z, 3.2, (c) => {
      if (c.kind !== 2) return;
      const dx = c.x - o.x, dz = c.z - o.z, along = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
      const fl = Math.hypot(f.x, f.z) || 1;
      if (along / fl > 0.2 && along / fl < 2.4 && side / fl < 0.7 && along < bd) { bd = along; best = c; }
    });
    if (best) {
      g.later(0.12, () => g.audio?.thunk?.());
      best.chops = (best.chops || 0) + 1;
      if (best.chops % 2) return; // two strokes for every yield
      const taken = best.taken || 0;
      if (taken >= 3) { g.toast('There\'s nothing more worth having from this one.'); return; }
      best.taken = taken + 1;
      const t = best.t || '';
      if (t === 'snag') { g.inv.add('sticks', 2); if (Math.random() < 0.5) g.inv.add('tinder', 1); g.toast('Dry, seasoned wood off the dead tree. +2 sticks' + (g.inv.count('tinder') ? ', punk for tinder' : '') + '.'); }
      else if (RESINOUS.has(t)) { if (taken === 0) { g.inv.add('resin', 1); g.toast('You blaze the bark. Pitch beads up in the cut, thick and sharp-smelling. +1 pine pitch.'); } else { g.inv.add('sticks', 1); g.toast('A dead lower limb. +1 stick.'); } }
      else if (HEMLOCK.has(t)) { g.inv.add('boughs', 2); g.toast('You lop a few low hemlock boughs. +2 boughs.'); }
      else if (BIRCH.has(t)) { g.inv.add('tinder', 1); g.toast('Curls of birch bark: it burns even wet. +1 tinder.'); }
      else { g.inv.add('sticks', 1); g.toast(taken === 0 ? 'Green wood won\'t burn, but there\'s a dead limb low down. +1 stick.' : 'A dead limb. +1 stick.'); }
      g.ui.update?.(0);
      return;
    }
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
    const tw = env.valleyTemp;
    p *= (hr > 5 && hr < 8.5) || (hr > 17 && hr < 20.5) ? 1.6 : (hr > 11 && hr < 15.5 && env.season === 'summer') ? 0.55 : 1;
    p *= env.season === 'winter' ? 0.5 : tw > 24 ? 0.6 : 1;                         // warm water holds little oxygen
    p *= 1 - Math.min(0.7, (g.runoff.at(r.ri, r.i).fast + (W.flood.slow || 0)) * 0.6);   // muddy flood water: they can't see the bait
    p *= env.weather.storm > 0.5 ? 0.5 : env.weather.rain > 0.2 ? 1.25 : 1;       // a light rain washes in food
    p *= 1 - (g.fishedOut?.(spot.x, spot.z) || 0);
    // how many there are to catch: a creek killed out by ash or a hot summer has none, whatever the hour (creek.js)
    const thick = g.creek.thick(spot.x, spot.z); p *= Math.min(1.1, thick * 1.25);
    this.fishing = true;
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
    // hatchet: a chopping arc
    this.hatchet.visible = this.held === 'hatchet' && !hide;
    if (this.hatchet.visible) {
      this.hatchet.position.set(0.22 + bx * 0.4, -0.215 + by * 0.3 - sw + th * 0.05, -0.42 - th * 0.12);
      this.hatchet.rotation.set(-0.25 - th * 1.3 + (1 - th) * 0.2 * (P.thrustT > 0.17 ? -1 : 0), 0.2, 0.3 - th * 0.2);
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
    const hasStone = this.held === 'hands' && g.inv.has('stone');
    this.stoneHand.visible = this.held === 'hands' && !hide && (hasStone || P.thrustT > 0) && !g.boat?.aboard;
    if (this.stoneHand.visible) {
      this.stone.visible = hasStone && th < 0.5; // (it leaves the hand at the top of the throw; the next one comes up after)
      this.stoneHand.position.set(0.23 + bx * 0.4 - th * 0.05, -0.2 + by * 0.3 - sw + th * 0.13, -0.4 - th * 0.22);
      this.stoneHand.rotation.set(-0.15 - th * 1.25, 0.2, 0.25 - th * 0.2);
    }
    if (this._t === undefined || (this._t -= dt) < 0) { this._t = 0.3; this.refresh(); }
  }

  toJSON() { return this.held; }
}
