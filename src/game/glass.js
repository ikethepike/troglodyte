// The field glasses, up at your eyes (the thing itself and the raising of it: hotbar.js).
//   power   – a turret of three eyepieces, 4, 6 and 10 power: the wheel turns it. More shows further and less of it,
//             and shows your hands' shaking as well
//   survey  – what they are for: the whole volume of country in the view, up, down and across, goes on your map. It
//             rolls out from you to the skyline in under half a second along every line you look down, so the land is painted
//             as you pan. A shallow fold is filled in; a deep hollow behind a ridge stays blank until you find a place that
//             looks into it. A far glimpse gives you the lie of the land round it
//   steady  – they are held in your hands: wind, cold, a climb or a run just now make them swim. Crouching braces
//             them, and Shift holds your breath, for as long as you can
//   scale   – a ranging scale etched in the glass, ten mils to a stroke (a thing one metre high fills one mil at a km)
//   sight   – right-click reads the scale against what is in the middle: about how far and which way, and pencils it on
//             the map. It is laid off from where you THINK you are (main.js reck), so it is out by as much as you are
//   beast   – an animal held in the middle is named, with what it is about
import { words } from './padwords.js';
import * as THREE from 'three';
import { W, CELL, HALF, cellIndex, height } from '../world/worldgen.js';
import { clamp, lerp } from '../util/noise.js';
import { siteName } from './sitenames.js';
import { dirWord } from './navigation.js';

export const POWERS = [4, 6, 10];
const TAN = Math.tan(37 * Math.PI / 180); // (half the naked eye's 74°)
const ROLL = 14000;                       // how fast the survey runs out along a line of sight at 6 power (m/s)
const DEEP = 25;                          // ground hidden by no more than this you can fill in for yourself (m)
const SPREAD = 45;                        // what a glimpse gives you round it: metres to each km off
const BINS = 1440;                        // the lines round the compass, a quarter of a degree each
const BREATH = 6;                         // how long you can hold it (s)
const DOING = {
  graze: 'grazing', alert: 'head up, listening', bedded: 'lying up', flee: 'running', travel: 'on the move', spar: 'sparring', paw: 'pawing a scrape',
  forage: 'feeding', feed: 'feeding', eat: 'feeding', strut: 'strutting', perch: 'up on a limb', fly: 'on the wing', run: 'running', up: 'up a tree', climb: 'climbing', den: 'asleep',
  huff: 'watching you', charge: 'coming for you', leave: 'moving off', stalk: 'stalking', chase: 'running something down', rush: 'running something down', drive: 'running something off',
  listen: 'listening', watch: 'watching', look: 'watching', trot: 'trotting', walk: 'on the move', follow: 'close at heel',
};
const _d = new THREE.Vector3(), _q = new THREE.Vector3();
// a distance as a person would say it
export const far = (d) => (d < 100 ? `${Math.round(d / 5) * 5} m` : d < 1000 ? `${Math.round(d / 25) * 25} m` : `${(d / 1000).toFixed(1)} km`);

export class Glass {
  constructor(game) {
    this.game = game; this.i = 1; this.power = POWERS[1];
    this.swayX = this.swayY = 0; this.t = 0; this.held = 0; this.blown = 0; this.calm = 0;
    this.beast = null; this.beastT = 0; this.look = 0; this.raises = 0; this.wasUp = false;
    this.run = new Float32Array(BINS); this.top = new Float32Array(BINS); this.done = null; this.cells = 0; // (how far out along each line; the cells dealt with; new ones this time up)
    const hud = document.getElementById('hud');
    this.scale = document.createElement('canvas'); this.scale.id = 'glassScale';
    this.el = document.createElement('div'); this.el.id = 'glassSays'; this.el.className = 'ink';
    this.nameEl = document.createElement('b'); this.lineEl = document.createElement('small'); this.el.append(this.nameEl, this.lineEl);
    hud.append(this.scale, this.el);
    addEventListener('resize', () => { this.drawn = 0; });
  }

  get fov() { return 2 * Math.atan(TAN / this.power) * 180 / Math.PI; }
  get half() { return Math.atan(1.49 * TAN / this.power); } // half the width of the field (two circles side by side: hotbar.js drawOverlay)
  get boost() { return Math.sqrt(this.power / POWERS[1]); } // how much further a stronger eyepiece makes things out
  // how far the air lets you make anything out through them (m; past three or four kilometres the country is drawn as a flat
  // wash, with nothing in it to read)
  reach() {
    const e = this.game.env, w = e.weather;
    return (e.dayFactor < 0.2 ? 300 + (e.moonIllum ?? 0.5) * 1500 : 3500 * (1 - (w.fog || 0) * 0.85) * (1 - (w.rain || 0) * 0.55)) * this.boost;
  }

  turn(dir) {
    const i = clamp(this.i + dir, 0, POWERS.length - 1);
    if (i !== this.i) { this.i = i; this.game.audio?.rustle?.(); }
  }

  // r: how far up they are (0 to 1)
  update(dt, r) {
    const g = this.game, P = g.player, st = P.stats, up = r > 0.6;
    this.power = lerp(this.power, POWERS[this.i], 1 - Math.exp(-dt * 10));
    if (Math.abs(this.power - POWERS[this.i]) < 0.005) this.power = POWERS[this.i];
    if (up && !this.wasUp) { this.raises++; this.cells = 0; this.run.fill(0); this.done?.fill(0); }
    this.wasUp = up;
    // your hands, and your breath
    const still = Math.hypot(P.vel.x, P.vel.z) < 0.4, hold = up && still && this.blown <= 0 && g.input.key('ShiftLeft');
    this.held = hold ? this.held + dt : Math.max(0, this.held - dt * 2);
    if (this.held >= BREATH) { this.blown = 3; this.held = 0; }
    this.blown = Math.max(0, this.blown - dt);
    this.calm = lerp(this.calm, hold ? 1 : 0, 1 - Math.exp(-dt * 6));
    const amp = 0.004 * r * (1 + (g.env.weather.wind || 0) * 0.5 + (1 - clamp(st.stamina / 100, 0, 1)) * 1.5 + (st.warmth < 30 ? 0.8 : 0))
      * (P.crouch && !g.riding ? 0.45 : 1) * (still ? 1 : 1.8) * (this.blown > 0 ? 2 : 1) * (1 - this.calm * 0.88);
    this.t += dt; const t = this.t;
    this.swayX = amp * (Math.sin(t * 0.83) * 0.6 + Math.sin(t * 1.91 + 1) * 0.3 + Math.sin(t * 7.3) * 0.07);
    this.swayY = amp * (Math.sin(t * 1.21 + 2) * 0.6 + Math.sin(t * 2.33) * 0.25 + Math.sin(t * 8.9) * 0.07);

    this.scale.style.opacity = this.el.style.opacity = up ? (r - 0.6) / 0.4 : 0;
    if (!up) { this.beast = null; this.beastT = 0; this.name(''); return; }
    if (this.drawn !== this.power) this.drawScale();
    if ((this.look -= dt) <= 0) {
      this.look = 0.2;
      const b = this.beastInView();
      this.beastT = b && b.A === this.beast ? this.beastT + 0.2 : 0; this.beast = b?.A || null;
      this.name(b && this.beastT >= 0.4 ? `${b.name}${b.doing ? ', ' + b.doing : ''} · ${far(b.d)}` : '');
      const how = this.blown > 0 ? 'getting your breath' : this.held > 0 ? 'holding your breath' : this.raises <= 3 ? words('wheel: power · right-click: mark · Shift: steady') : '';
      const line = `${POWERS[this.i]} power${this.cells * CELL * CELL >= 5000 ? ` · ${(this.cells * CELL * CELL / 1e6).toFixed(2)} km² new on your map` : ''}${how ? ' · ' + how : ''}`; if (this.lineEl.textContent !== line) this.lineEl.textContent = line;
    }
  }
  name(s) { if (this.nameEl.textContent !== s) this.nameEl.textContent = s; }

  // The survey: every line of sight that comes into the field is sent out over the ground and the crowns, and runs on to
  // the skyline though you have panned past it. What it meets that is also within the field's height (or a little over or
  // under it: you nod) goes on the map. Returns the cells that came new.
  survey(dt, eyeY) {
    const g = this.game, nav = g.nav, P = g.player, H = W.H, C = nav.canopy, end = this.reach(), half = this.half, vh = Math.atan(0.92 * TAN / this.power);
    if (this.done?.length !== nav.seen.length) this.done = new Uint8Array(nav.seen.length);
    if (this.ox === undefined || Math.hypot(P.pos.x - this.ox, P.pos.z - this.oz) > 6 || Math.abs(eyeY - this.oy) > 2 || this.op !== this.i || Math.abs(P.pitch - this.pitch) > vh * 0.25) { // (from a new place, or looking higher or lower, they go out afresh)
      this.ox = P.pos.x; this.oz = P.pos.z; this.oy = eyeY; this.op = this.i; this.pitch = P.pitch; this.run.fill(0);
    }
    const eye = Math.max(eyeY, H[cellIndex(this.ox, this.oz)] + 1.5), step = Math.PI * 2 / BINS;
    const lo = Math.tan(clamp(this.pitch - vh * 2.5, -1.5, 1.5)), hi = Math.tan(clamp(this.pitch + vh * 1.5, -1.5, 1.5));
    for (let b = Math.ceil((-P.yaw - half) / step); b <= (-P.yaw + half) / step; b++) { const k = ((b % BINS) + BINS) % BINS; if (!this.run[k]) { this.run[k] = CELL; this.top[k] = -1e9; } }
    let n = 0;
    for (let k = 0; k < BINS; k++) {
      let s = this.run[k]; if (!s || s > end) continue; // (not looked down yet, or run out)
      const dx = Math.sin(k * step), dz = -Math.cos(k * step), to = Math.min(end, s + ROLL * this.boost * dt); let top = this.top[k];
      for (; s <= to; s += CELL) {
        const x = this.ox + dx * s, z = this.oz + dz * s; if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) { s = 1e9; break; }
        const c = cellIndex(x, z), t = (H[c] + (s > 16 ? C[c] : 0) - eye) / s;
        if (t + DEEP / s >= top && t >= lo && t <= hi) { const r = clamp(Math.floor(s / 1000 * SPREAD / CELL), 0, 20); const q = r > 5 ? cellIndex(x - x % 32, z - z % 32) : c; if (this.done[q] <= r) { this.done[q] = r + 1; n += nav.fix(c, r); } } // (far off, one glimpse does for its neighbours: 32 m)
        if (t > top && s > 14) top = t;
      }
      this.run[k] = s; this.top[k] = top;
    }
    this.cells += n;
    return n;
  }

  drawScale() {
    const c = this.scale, dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(innerHeight * 0.7), h = 60; this.drawn = this.power;
    c.width = w * dpr; c.height = h * dpr; c.style.width = w + 'px'; c.style.height = h + 'px';
    const x = c.getContext('2d'); x.scale(dpr, dpr);
    const mil = innerHeight / 2 / Math.tan(this.fov * Math.PI / 360) / 1000, n = Math.min(8, Math.floor((w / 2 - 14) / (mil * 10)));
    const lines = () => {
      x.beginPath(); x.moveTo(w / 2 - n * mil * 10, h / 2); x.lineTo(w / 2 - 9, h / 2); x.moveTo(w / 2 + 9, h / 2); x.lineTo(w / 2 + n * mil * 10, h / 2);
      for (let i = -n * 2; i <= n * 2; i++) { if (!i) continue; const X = w / 2 + i * mil * 5, l = i % 2 ? 4 : 9; x.moveTo(X, h / 2); x.lineTo(X, h / 2 - l); }
      x.stroke();
    };
    x.strokeStyle = 'rgba(255,240,210,0.35)'; x.lineWidth = 3; lines(); x.strokeStyle = 'rgba(15,8,4,0.8)'; x.lineWidth = 1; lines(); // (dark, with a pale edge: seen on snow and on black woods)
    x.font = '13px "IM Fell English", serif'; x.textAlign = 'center'; x.lineWidth = 3; x.strokeStyle = 'rgba(255,240,210,0.35)'; x.fillStyle = 'rgba(15,8,4,0.9)';
    for (let i = -n; i <= n; i++) { if (!i) continue; const X = w / 2 + i * mil * 10; x.strokeText(Math.abs(i), X, h / 2 + 15); x.fillText(Math.abs(i), X, h / 2 + 15); }
  }

  // the first thing the middle of the view comes to: the ground, or far off the crowns of the woods over it. null: sky
  cast(maxD = 6000) {
    const cam = this.game.camera, o = cam.position, d = cam.getWorldDirection(_d), C = this.game.nav.canopy;
    const under = (s) => { const x = o.x + d.x * s, z = o.z + d.z * s; return o.y + d.y * s < height(x, z) + (s > 120 ? C[cellIndex(x, z)] : 0); };
    for (let s = 2, s0 = 0; s < maxD; s0 = s, s += Math.max(1, Math.min(CELL, s * 0.01))) {
      if (Math.abs(o.x + d.x * s) > HALF - 4 || Math.abs(o.z + d.z * s) > HALF - 4) return null;
      if (!under(s)) continue;
      for (let k = 0; k < 8; k++) { const m = (s0 + s) / 2; if (under(m)) s = m; else s0 = m; }
      return { x: o.x + d.x * s, z: o.z + d.z * s, d: s * Math.hypot(d.x, d.z) };
    }
    return null;
  }

  // read the scale against it, and pencil it in
  sight() {
    const g = this.game, P = g.player.pos;
    if (g.inUnder || g.inCave) return;
    const h = this.cast();
    if (!h) { g.toast('Nothing there to sight on but sky.'); return; }
    if (h.d > this.reach()) { g.toast(g.env.dayFactor < 0.2 ? 'Too dark to judge how far that is.' : 'Too thick to judge how far that is.'); return; }
    if (h.d < 40) { g.toast('That is right in front of you.'); return; }
    // (a reading, not a measurement: out by a few parts in a hundred, less with a strong glass held steady)
    const slop = (0.05 - 0.02 * this.calm) * Math.sqrt(POWERS[0] / this.power), d = h.d * (1 + (Math.random() * 2 - 1) * slop);
    const a = Math.atan2(h.x - P.x, h.z - P.z) + (Math.random() * 2 - 1) * 0.012;
    let s = null, bd = Math.max(45, h.d * 0.03);
    for (const q of W.sites) { if (!g.discovered.has(q.id)) continue; const e = Math.hypot(q.x - h.x, q.z - h.z); if (e < bd) { bd = e; s = q; } }
    const R = g.reck, lim = (v) => Math.round(clamp(v, -HALF, HALF)), m = { x: lim((R?.ex ?? P.x) + Math.sin(a) * d), z: lim((R?.ez ?? P.z) + Math.cos(a) * d) };
    (g.marks ||= []).push(m); if (g.marks.length > 40) g.marks.shift();
    g.audio?.rustle?.();
    g.toast(`${(s && siteName(s)) || (h.d > 120 && g.nav.canopy[cellIndex(h.x, h.z)] > 8 ? 'Woods' : 'Open ground')}, about ${far(d)} to the ${dirWord(h.x - P.x, h.z - P.z)}. You pencil it on the map.`);
    return m;
  }

  // the animal nearest the middle of the view, if there is one there and nothing between
  beastInView() {
    const g = this.game, F = g.fauna, o = g.camera.position, d = g.camera.getWorldDirection(_d); let best = null, ba = 0.16 / this.power;
    const lim = this.reach() * 0.3;
    const ask = (A, name, h) => {
      if (!A || !A.m || !A.m.visible || A.state === 'off' || A.state === 'dead') return;
      _q.set(A.pos.x, A.m.position.y + h, A.pos.z).sub(o); const dist = _q.length(); if (dist > lim || dist < 3) return;
      const a = Math.acos(clamp(_q.dot(d) / dist, -1, 1)); if (a > ba || !this.clear(o, _q, dist)) return;
      ba = a; best = { A, name, d: dist, doing: DOING[A.state] || '' };
    };
    for (const D of F.deer) { const k = D.m?.userData.kind; ask(D, k === 'buck' ? 'A buck' : k === 'fawn' ? 'A fawn' : 'A doe', 0.8); }
    for (const T of F.turkeys) ask(T, T.kind === 'tom' ? 'A gobbler' : T.kind === 'poult' ? 'A turkey poult' : 'A turkey hen', 0.4);
    for (const C of F.coyotes) ask(C, 'A coyote', 0.45);
    for (const C of F.cubs) ask(C, 'A bear cub', 0.3);
    ask(F.bear, F.bear.cubs > 0 ? 'A sow bear, with cubs' : 'A black bear', 0.6);
    ask(g.hunters?.cat, 'A bobcat', 0.35); ask(g.hunters?.fox, 'A fox', 0.25);
    return best;
  }
  // nothing solid from the eye along v: no rise in the ground, no trunk
  clear(o, v, dist) {
    const n = Math.ceil(dist / 5), l = Math.hypot(v.x, v.z) || 1; let ok = true;
    for (let i = 1; i < n && ok; i++) {
      const f = i / n, x = o.x + v.x * f, z = o.z + v.z * f; if (o.y + v.y * f < height(x, z)) return false;
      this.game.colliders.query(x, z, 4, (c) => {
        if (c.kind !== 2 || !c.r) return;
        const dx = c.x - o.x, dz = c.z - o.z, al = (dx * v.x + dz * v.z) / l;
        if (al > 0.5 && al < l - 1 && Math.abs(dx * v.z - dz * v.x) / l < c.r) ok = false;
      });
    }
    return ok;
  }
}
