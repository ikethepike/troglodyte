// What a flying eye can do to the country under it. While you fly (V, or Fly Through) the hotbar becomes
// a row of powers, and a mark lies on the ground where you look:
//   1 Fire       – click sets the ground under the mark alight; right-click puts out what burns round it
//   2 Lightning  – a bolt into the mark (it may start a fire, as any strike may)
//   3 Weather    – click brings on the next weather, right-click the one before; it comes in over seconds
//   4 Landslide  – the waiting hollow under the mark lets go (its outline is drawn before you do it)
//   5 Flood      – click sends the creeks and rivers up a step, right-click drains them
//   6 Time       – hold to run the clock (right button: run it faster)
//   7 Season     – click: the next season; right-click: the one before
//   8 Reveal     – click: the whole country goes on your map, every place on it named
// 1–9 or the wheel picks, a click uses. On a touch screen a tap on a power uses it at the middle of the
// screen (held, for Time).
// Nothing here is drawn or decided on its own: each power pushes the world's own systems (wildfire.js,
// environment.js, slides.js, the flood stage in W.flood), and they do the rest as they would anyway: the
// fire runs by the fuel, the wind and the slope, the slide dams the creek it comes down on.
import { words, padEnd } from './padwords.js';
import * as THREE from 'three';
import { W, groundAt, riverRaw, waterAt, cellIndex, GRID, CELL, HALF } from '../world/worldgen.js';
import { slideDist } from '../world/slides.js';
import { clamp } from '../util/noise.js';

export const POWERS = [
  { id: 'fire', name: 'Fire' },
  { id: 'bolt', name: 'Lightning' },
  { id: 'weather', name: 'Weather' },
  { id: 'slide', name: 'Landslide' },
  { id: 'flood', name: 'Flood' },
  { id: 'time', name: 'Time' },
  { id: 'season', name: 'Season' },
  { id: 'reveal', name: 'Reveal' },
  { id: 'twister', name: 'Tornado' },
];
// the weathers, in the order a click steps through them
const SKIES = [
  { id: 'clear', name: 'clear skies' },
  { id: 'fog', name: 'fog' },
  { id: 'overcast', name: 'overcast' },
  { id: 'rain', name: 'rain' },
  { id: 'storm', name: 'a thunderstorm' },
  { id: 'gale', name: 'a gale' },
  { id: 'snow', name: 'snow' },
  { id: 'tempest', name: 'a great storm' },
  { id: 'whiteout', name: 'a great blizzard' },
  { id: 'hail', name: 'a hailstorm' },
  { id: 'icestorm', name: 'an ice storm' },
];
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const FIRE_R = 16, QUENCH_R = 40, SLIDE_REACH = 70, RANGE = 1800;

function icon(id) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.strokeStyle = '#f39a2c'; x.fillStyle = '#f39a2c'; x.lineWidth = 3.2; x.lineCap = 'round'; x.lineJoin = 'round';
  const path = (pts) => { x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); };
  if (id === 'fire') {
    x.beginPath(); x.moveTo(32, 58); x.bezierCurveTo(14, 56, 12, 38, 22, 28); x.bezierCurveTo(22, 36, 26, 38, 28, 38); x.bezierCurveTo(24, 24, 32, 12, 38, 6);
    x.bezierCurveTo(38, 20, 52, 26, 50, 42); x.bezierCurveTo(49, 52, 42, 58, 32, 58); x.stroke();
    x.beginPath(); x.moveTo(32, 56); x.bezierCurveTo(24, 54, 25, 44, 31, 38); x.bezierCurveTo(32, 46, 40, 46, 38, 52); x.stroke();
  } else if (id === 'bolt') {
    path([[38, 4], [20, 34], [33, 34], [24, 60], [46, 26], [33, 26], [42, 4]]);
  } else if (id === 'weather') {
    x.beginPath(); x.moveTo(14, 36); x.bezierCurveTo(6, 36, 6, 24, 15, 23); x.bezierCurveTo(16, 12, 30, 9, 35, 18); x.bezierCurveTo(42, 12, 54, 18, 51, 27); x.bezierCurveTo(60, 28, 58, 38, 50, 36); x.closePath(); x.stroke();
    x.lineWidth = 2.4; for (const [a, b] of [[18, 44], [30, 44], [42, 44], [24, 52], [36, 52]]) path([[a, b], [a - 3, b + 6]]);
  } else if (id === 'twister') {
    for (const [y, a, o] of [[10, 24, 0], [20, 18, 2], [30, 12, 4], [40, 8, 2], [49, 4.5, -2]]) { x.beginPath(); x.ellipse(32 + o, y, a, 4, 0, 0, 7); x.stroke(); } x.lineWidth = 2.4; path([[16, 59], [24, 56], [34, 59], [46, 56]]);
  } else if (id === 'slide') {
    path([[4, 14], [22, 20], [40, 40], [60, 52]]); x.lineWidth = 2.2; path([[4, 60], [60, 60]]);
    for (const [a, b, r] of [[30, 40, 4], [40, 50, 5], [50, 56, 3], [22, 30, 3]]) { x.beginPath(); x.arc(a, b, r, 0, 7); x.stroke(); }
  } else if (id === 'flood') {
    for (const y of [24, 38, 52]) { x.beginPath(); x.moveTo(6, y); for (let i = 0; i < 4; i++) x.quadraticCurveTo(6 + i * 13 + 6.5, y - 7, 6 + (i + 1) * 13, y); x.stroke(); }
    x.lineWidth = 2.2; path([[32, 4], [32, 14]]); path([[27, 9], [32, 4], [37, 9]]);
  } else if (id === 'time') {
    x.beginPath(); x.arc(32, 34, 22, 0, 7); x.stroke(); path([[32, 34], [32, 18]]); path([[32, 34], [43, 40]]);
    x.lineWidth = 2.2; path([[28, 6], [36, 6]]); path([[32, 6], [32, 12]]);
  } else if (id === 'reveal') {
    // an open eye
    x.beginPath(); x.moveTo(4, 32); x.quadraticCurveTo(32, 6, 60, 32); x.quadraticCurveTo(32, 58, 4, 32); x.stroke();
    x.beginPath(); x.arc(32, 32, 9, 0, 7); x.stroke(); x.beginPath(); x.arc(32, 32, 3.5, 0, 7); x.fill();
  } else {
    // a leaf, its stem and veins
    x.beginPath(); x.moveTo(14, 52); x.bezierCurveTo(10, 26, 30, 8, 54, 8); x.bezierCurveTo(56, 34, 38, 54, 14, 52); x.stroke();
    x.lineWidth = 2.2; path([[8, 60], [16, 50], [44, 18]]); path([[26, 38], [26, 26]]); path([[34, 28], [42, 30]]); path([[30, 34], [40, 40]]);
  }
  return c;
}

const _d = new THREE.Vector3(), _p = new THREE.Vector3();
const NPT = 120; // the most points the mark's outline takes

export class Powers {
  constructor(game) {
    this.game = game;
    this.sel = 0;
    this.sky = -1;      // where the weather stands in SKIES (-1: the world's own)
    this.hint = '';
    this.mark = null;   // { x, y, z, d } on the ground (or the water) where you look
    this.timeRate = 0;
    this.buildMark();
    this.buildUI();
  }

  // ---------------------------------------------------------------- the mark on the ground
  // A ribbon laid over the ground (or the water): a ring for what you would light or strike, the outline
  // of the hollow that would go. Wider the further off it is, so it reads from high up.
  buildMark() {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(NPT * 2 * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const idx = []; for (let i = 0; i < NPT - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    // (the frame is exposed about four times over in post.js, so the colour is set dark to come out as the
    // HUD's orange; a second, fainter pass shows it through the canopy and over a knob in the way)
    this.markMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false });
    this.markMesh = new THREE.Mesh(g, this.markMat);
    const ghost = new THREE.Mesh(g, this.ghostMat); ghost.frustumCulled = false; ghost.renderOrder = 6;
    this.markMesh.add(ghost);
    this.markMesh.frustumCulled = false; this.markMesh.renderOrder = 5; this.markMesh.visible = false;
    this.game.scene.add(this.markMesh);
  }
  // lay the ribbon along a closed outline of [x, z] points
  drape(pts, w) {
    const n = Math.min(NPT - 1, pts.length), P = this.pos;
    const lift = 0.5 + (this.mark?.d || 0) * 0.003;
    const ht = (x, z) => { const wa = waterAt(x, z); return Math.max(groundAt(x, z), wa ? wa.level : -1e9) + lift; };
    for (let i = 0; i <= n; i++) {
      const [x, z] = pts[i % n], [xa, za] = pts[(i + n - 1) % n], [xb, zb] = pts[(i + 1) % n];
      let nx = -(zb - za), nz = xb - xa; const l = Math.hypot(nx, nz) || 1; nx = nx / l * w / 2; nz = nz / l * w / 2;
      P.set([x - nx, ht(x - nx, z - nz), z - nz, x + nx, ht(x + nx, z + nz), z + nz], i * 6);
    }
    this.markMesh.geometry.setDrawRange(0, n * 6);
    this.markMesh.geometry.attributes.position.needsUpdate = true;
    this.markMesh.visible = true;
  }
  ring(x, z, r, w) { const pts = []; for (let i = 0; i < 64; i++) { const a = i / 64 * Math.PI * 2; pts.push([x + Math.cos(a) * r, z + Math.sin(a) * r]); } this.drape(pts, w); }
  // the hollow that would go: its fall line out to the end of the run-out, as wide as the toe spreads
  // (world/slides.js slideDist's capsule)
  hollow(S, w) {
    const r = S.w * 0.675, L = Math.max(0, S.Ls + S.Ld - r), pts = [];
    for (let i = 0; i <= 28; i++) { const a = Math.PI / 2 + i / 28 * Math.PI, u = Math.cos(a) * r, v = Math.sin(a) * r; pts.push([u, v]); }       // the crown's round head, upslope
    for (let i = 0; i <= 28; i++) { const a = -Math.PI / 2 + i / 28 * Math.PI, u = L + Math.cos(a) * r, v = Math.sin(a) * r; pts.push([u, v]); } // the toe's round front
    this.drape(pts.map(([u, v]) => [S.x + S.ux * u - S.uz * v, S.z + S.uz * u + S.ux * v]), w);
  }

  // where the middle of the view meets the ground or the water
  aim() {
    const cam = this.game.camera; cam.getWorldDirection(_d); const o = cam.position;
    const above = (t) => { _p.copy(o).addScaledVector(_d, t); const wa = waterAt(_p.x, _p.z); return _p.y - Math.max(groundAt(_p.x, _p.z), wa ? wa.level : -1e9); };
    let t = 0.5, a = above(t);
    if (a < 0) return null;
    while (t < RANGE) {
      const t2 = t + 1 + t * 0.012, a2 = above(t2);
      if (Math.abs(_p.x) > HALF || Math.abs(_p.z) > HALF) return null;
      if (a2 < 0) {
        let lo = t, hi = t2; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (above(m) < 0) hi = m; else lo = m; }
        _p.copy(o).addScaledVector(_d, lo);
        const wa = waterAt(_p.x, _p.z);
        return { x: _p.x, y: _p.y, z: _p.z, d: lo, water: !!(wa && wa.level > groundAt(_p.x, _p.z) + 0.05) };
      }
      t = t2; a = a2;
    }
    return null;
  }

  // ---------------------------------------------------------------- the bar
  buildUI() {
    const bar = this.el = document.createElement('div');
    bar.id = 'powers'; bar.className = 'ink';
    this.hintEl = document.createElement('div'); this.hintEl.id = 'powerHint';
    this.slotEls = POWERS.map((s, i) => {
      const d = document.createElement('div'); d.className = 'slot';
      const k = document.createElement('span'); k.className = 'key'; k.textContent = i + 1;
      const n = document.createElement('span'); n.className = 'name'; n.textContent = s.name;
      d.append(icon(s.id), k, n);
      // a finger (or a click with the mouse free) on a power uses it at the middle of the screen; Time runs
      // while it is held
      d.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.select(i); this.held = { i, alt: e.button === 2 }; if (s.id !== 'time') this.use(e.button === 2); });
      bar.appendChild(d);
      return d;
    });
    const up = () => { this.held = null; };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    bar.prepend(this.hintEl, padEnd('{LB}')); bar.append(padEnd('{RB}'));
    document.getElementById('hud').appendChild(bar);
    this.refresh();
  }
  select(i) { this.sel = (i + POWERS.length) % POWERS.length; this.refresh(); }
  refresh() { this.slotEls.forEach((d, i) => d.classList.toggle('on', i === this.sel)); }
  get id() { return POWERS[this.sel].id; }

  // ---------------------------------------------------------------- each frame you fly
  update(dt) {
    const g = this.game, inp = g.input;
    if (!g.fly) { this.markMesh.visible = false; return; }
    for (let i = 0; i < POWERS.length; i++) if (inp.pressed('Digit' + (i + 1))) this.select(i);
    if (inp.wheel && g.aimed) this.select(this.sel + Math.sign(inp.wheel));
    const M = this.mark = this.aim();
    // Time runs while it is held: the mouse (pointer captured), or a finger on its slot
    const holding = this.id === 'time' && ((g.aimed && (inp.mouse[0] || inp.mouse[2])) || this.held?.i === this.sel);
    const fast = inp.mouse[2] || this.held?.alt;
    this.timeRate = holding ? Math.min(fast ? 8 : 3, this.timeRate + dt * (fast ? 6 : 2)) : 0;
    if (this.timeRate > 0) this.runClock(dt * this.timeRate);
    else if (g.aimed && (inp.mouseHit[0] || inp.mouseHit[2])) this.use(inp.mouseHit[2]);
    this.show(dt);
  }

  // the mark and the line over the bar: what a click would do here
  show(dt) {
    const g = this.game, M = this.mark, id = this.id, env = g.env;
    this.pulse = (this.pulse || 0) + dt;
    const w = M ? clamp(M.d * 0.006, 0.7, 9) : 1;
    let hint = '', vis = false;
    let grey = false;
    if (id === 'fire') {
      if (M) { this.ring(M.x, M.z, Math.max(FIRE_R, M.d * 0.012), w); vis = true; hint = this.fireWord(M); }
      else hint = 'Look at the ground to set it alight.';
    } else if (id === 'bolt') {
      if (M) { this.ring(M.x, M.z, Math.max(4, M.d * 0.008), w); vis = true; hint = 'Click: a bolt out of the sky, here.'; }
      else hint = 'Look at the ground to call the lightning down on it.';
    } else if (id === 'slide') {
      const T = M && this.hollowAt(M.x, M.z);
      if (T) { this.hollow(T.S, w); vis = true; hint = T.why || 'Click: this hollow lets go, down the line drawn.'; grey = !!T.why; }
      else if (M) { this.ring(M.x, M.z, Math.max(6, M.d * 0.01), w); vis = true; grey = true; hint = 'No hollow here deep enough in soil to go. Look for the steep heads of the creeks.'; }
      else hint = 'Look at a steep hollow.';
    } else if (id === 'twister') {
      if (g.twister.on) hint = 'It is down. Right-click: send it back up.'; else if (M) { this.ring(M.x, M.z, Math.max(45, M.d * 0.012), w); vis = true; hint = 'Click: the cloud comes down here, and goes north-east.'; } else hint = 'Look at the ground where it should come down.';
    } else if (id === 'weather') {
      const cur = SKIES[this.sky] ? SKIES[this.sky].name : 'the weather as it comes';
      hint = `Now ${cur}. Click: ${SKIES[(this.sky + 1) % SKIES.length].name}.`;
    } else if (id === 'flood') {
      const F = W.flood, st = (F.fast || 0) * 0.5 + (F.slow || 0), R = W.reservoir;
      if (R && M && !g.jams.dam?.gone && Math.hypot(M.x - R.x, M.z - R.z) < 45) hint = 'Click: the company dam goes, and the lake with it.'; else hint = (st > 1.3 ? 'The rivers are as high as they go.' : st > 0.7 ? 'The rivers are in flood. Click: higher.' : st > 0.25 ? 'The water is up. Click: higher.' : 'The rivers at their ordinary stage. Click: send them up.') + ' Right-click: let them down.';
    } else if (id === 'time') {
      hint = `${env.clock}, day ${env.day}. Hold to run the clock (right button: faster).`;
    } else if (id === 'season') {
      const s = SEASONS.indexOf(g.season);
      hint = `${g.season[0].toUpperCase() + g.season.slice(1)}. Click: ${SEASONS[(s + 1) % 4]}. Right-click: ${SEASONS[(s + 3) % 4]}.`;
    } else if (id === 'reveal') {
      hint = this.revealed ? 'The whole country is on your map.' : 'Click: the whole country goes on your map.';
    }
    this.markMesh.visible = vis;
    const k = 0.75 + Math.sin(this.pulse * 4) * 0.25;
    if (grey) this.markMat.color.setRGB(0.16 * k, 0.15 * k, 0.14 * k); else this.markMat.color.setRGB(0.34 * k, 0.15 * k, 0.03 * k);
    this.ghostMat.color.copy(this.markMat.color);
    hint = words(hint);
    if (hint !== this.hint) { this.hint = hint; this.hintEl.textContent = hint; }
  }

  fireWord(M) {
    const f = this.game.fire; if (!f.fuelType) f.buildFuels();
    if (M.water) return 'Water. Nothing to burn.';
    if (f.burning.size && [...f.burning.values()].some((b) => Math.hypot(b.x - M.x, b.z - M.z) < QUENCH_R)) return 'Burning. Right-click: put it out.';
    // how fast it would go there now, down the wind and up the hill (m/s: wildfire.js drive)
    const wv = this.game.env.air?.at(M.x, M.z) || this.game.windVec || { x: 0, z: 0 }, wx = wv.x, wz = wv.z;
    let fuel = 0, burnt = 0, run = 0;
    for (const k of this.cellsNear(M.x, M.z, FIRE_R)) {
      if (f.state[k] === 2) burnt++;
      const t = f.fuel(k); if (!t) continue; fuel++;
      const bed = f.bed(k, t); if (bed.R0 > 0) run = Math.max(run, bed.R0 * f.drive(k, bed, wx, wz).k);
    }
    if (!fuel) return burnt ? 'Burnt over. Nothing left here to burn.' : 'Bare rock or road. Nothing here to carry a fire.';
    const m = run * 60, says = m >= 10 ? Math.round(m) : m.toFixed(1);
    return m > 8 ? `Click: set it alight. It would run here, ${says} m a minute.`
      : m > 0 ? `Click: set it alight. It would creep, ${says} m a minute, unless a wind gets up behind it.`
        : 'Click: set it alight, though it is too wet to carry. It will go out where it stands.';
  }
  cellsNear(x, z, r) {
    const out = [];
    for (let dz = -r; dz <= r; dz += CELL) for (let dx = -r; dx <= r; dx += CELL) if (dx * dx + dz * dz <= r * r) { const k = cellIndex(x + dx, z + dz); if (!out.includes(k)) out.push(k); }
    return out;
  }
  // the waiting hollow nearest the mark (within reach of it), and why it can't go if it can't
  hollowAt(x, z) {
    const sl = this.game.slides, sites = W.slideSites || [];
    let best = null, bd = SLIDE_REACH;
    for (let k = 0; k < sites.length; k++) {
      if (sl.gone.some((q) => q.k === k)) continue;
      const d = slideDist(sites[k], x, z); if (d < bd) { bd = d; best = k; }
    }
    if (best === null) return null;
    const S = sites[best];
    let why = '';
    if (sl.ev || sl.bev) why = 'Wait: the last one is still coming down.';
    else if (!sl.clear(S)) why = slideDist(S, this.game.player.pos.x, this.game.player.pos.z) < 30 ? 'You are over it. Back off to bring it down.' : 'Someone has made camp on it.';
    return { k: best, S, why };
  }

  // ---------------------------------------------------------------- doing it
  use(alt = false) {
    const g = this.game, M = this.mark, id = this.id;
    if (id === 'fire') { if (M) alt ? this.quench(M) : this.light(M); }
    else if (id === 'bolt') { if (M) g.env.strike(g.player, { x: M.x, z: M.z, d: M.d }); }
    else if (id === 'slide') {
      const T = M && this.hollowAt(M.x, M.z);
      if (T && !T.why) g.slides.go(T.k);
    } else if (id === 'weather') this.setSky(this.sky + (alt ? -1 : 1));
    else if (id === 'twister') { if (alt) g.twister.lift(); else if (M && !g.twister.on) { if (!g.twister.at(M.x, M.z)) g.toast('Too near the edge of the country.'); else if (g.env.weather.storm < 0.5) { this.setSky(SKIES.findIndex((s) => s.id === 'storm')); } } }
    else if (id === 'flood') { const R = W.reservoir, D = g.jams.dam; if (!alt && M && D && !D.gone && Math.hypot(M.x - R.x, M.z - R.z) < 45) D.fail(); else this.flood(alt ? -1 : 1); }
    else if (id === 'season') this.turnSeason(alt ? -1 : 1);
    else if (id === 'reveal') this.revealAll();
  }

  // every cell on the map, every place on it known (the sightings and the way out with them)
  revealAll() {
    const g = this.game;
    g.nav.seen.fill(1); this.revealed = true;
    for (const s of W.sites) g.discovered.add(s.id);
    g.toast('The whole country lies open in your head: every ridge, creek and hollow, and the way out.');
  }

  // what will burn round the mark catches; if it is all too wet, it is lit anyway and goes out where it
  // stands (the fire spreads only as the fuels let it: wildfire.js)
  light(M) {
    const f = this.game.fire, ks = this.cellsNear(M.x, M.z, FIRE_R);
    let n = 0;
    for (const k of ks) { const x = -HALF + ((k % GRID) + 0.5) * CELL, z = -HALF + (((k / GRID) | 0) + 0.5) * CELL; if (f.ignite(x, z)) n++; }
    if (!n) for (const k of ks) { if (!f.fuel(k)) continue; const x = -HALF + ((k % GRID) + 0.5) * CELL, z = -HALF + (((k / GRID) | 0) + 0.5) * CELL; if (f.ignite(x, z, true)) n++; }
    if (n) this.game.audio?.crash?.();
    return n;
  }
  // what burns near the mark dies to black ground
  quench(M) {
    const f = this.game.fire; let n = 0;
    for (const [k, b] of f.burning) if (Math.hypot(b.x - M.x, b.z - M.z) < QUENCH_R) { f.burning.delete(k); f.state[k] = 2; f.scar(k, b); this.game.blowdown.burn(k); this.game.chunks.charCell(k); n++; }
    if (n) f.draw();
    return n;
  }

  // the weather: set, and brought in over a few seconds rather than the minute it would take on its own; it
  // holds a good while before the fronts take it back
  setSky(i) {
    const env = this.game.env, n = SKIES.length;
    this.sky = ((i % n) + n) % n;
    const s = SKIES[this.sky];
    if (this.snap !== undefined && s.id !== 'snow' && s.id !== 'whiteout' && s.id !== 'icestorm') { env.front = this.snap; this.snap = undefined; }
    if (s.id === 'gale') { env.setWeatherTarget('overcast'); Object.assign(env.target, { wind: 1.25, cloud: 0.65, rain: 0.05, fog: 0 }); env.kind = 'overcast'; }
    else if (s.id === 'snow') {
      // a cold snap: the valleys drop well below freezing, so it snows all the way down
      if (this.snap === undefined) this.snap = env.front;
      env.front += -4 - env.valleyTemp;
      env.setWeatherTarget('rain'); Object.assign(env.target, { rain: 0.6, wind: 0.35, cloud: 0.95, fog: 0.35 });
    } else if (s.id === 'whiteout') { if (this.snap === undefined) this.snap = env.front; env.front += -14 - env.valleyTemp; env.setWeatherTarget('whiteout'); }
    else if (s.id === 'icestorm') { if (this.snap === undefined) this.snap = env.front; env.front += -1.5 - env.valleyTemp; env.setWeatherTarget('icestorm'); }
    else env.setWeatherTarget(s.id);
    env.nextWeather = 900; env.rush = 8;
    this.game.toast({ clear: 'The clouds break up and blow away.', fog: 'Fog comes up out of the hollows.', overcast: 'The sky greys over.', rain: 'It comes on to rain.', storm: 'Thunderheads pile up and the light goes green.', tempest: 'The whole sky comes down at once.', whiteout: 'The far side of the world goes, and then the near side.', hail: 'The light goes green, and the sky starts throwing stones.', icestorm: 'It comes on to rain, and the rain freezes where it lands.', gale: 'The wind gets up and roars in the ridges.', snow: 'The cold comes down hard, and it begins to snow.' }[s.id]);
  }

  // the creeks and the big river, up or down a step: the flood stage (W.flood) is eased there over some
  // seconds, the ground soaked to match so the rain that follows runs off; then it goes down on its own
  flood(dir) {
    const F = W.flood, env = this.game.env;
    const st = (F.fast || 0) * 0.5 + (F.slow || 0);
    if (dir > 0) { const M = this.mark; if (M) { const r = riverRaw(M.x, M.z); if (r.d < 150) this.game.freshet.send(r.ri, r.i, 0.8); }
      this.floodTo = { fast: clamp((F.fast || 0) + 0.45, 0, 1.4), slow: clamp(st + 0.35, 0, 1.2), t: 10 }; env.rainAccum = Math.max(env.rainAccum, 3.5); this.game.toast(st > 0.7 ? 'The rivers come up brown and roaring, over their banks.' : 'The creeks rise, and run brown and loud.'); }
    else { this.floodTo = { fast: 0, slow: Math.max(0, (F.slow || 0) - 0.5), t: 10 }; env.rainAccum = Math.min(env.rainAccum, 0.5); this.game.runoff.hydro.calm(); this.game.freshet.fronts = []; this.game.toast('The water drops back into its channels.'); }
  }
  // (each frame: environment.js has had its turn; ease the stage toward where it was sent)
  tickFlood(dt) {
    const T = this.floodTo; if (!T) return;
    const F = W.flood, k = Math.min(1, dt / 2.5);
    F.fast += (T.fast - F.fast) * k; F.slow += (T.slow - F.slow) * k;
    if ((T.t -= dt) <= 0) this.floodTo = null;
  }

  // the clock run on: hours an each second; dawn and dusk are met as they would be
  runClock(hours) {
    const g = this.game, env = g.env, t0 = env.time;
    env.time += hours / 24;
    if (env.time >= 1) { env.time -= 1; env.day++; }
    const crossed = (at) => (t0 < at && (env.time >= at || env.time < t0)) || (env.time < t0 && env.time >= at);
    if (crossed(env.sunrise)) g.onDawn?.();
    if (crossed(env.sunset)) g.onDusk?.();
  }

  // the year turned to the next season (or back): the woods take its colours, and winter its snow and ice
  turnSeason(dir) {
    const g = this.game, env = g.env, s = SEASONS[(SEASONS.indexOf(g.season) + dir + 4) % 4];
    env.setSeason(s, 0.5);
    if (s === 'winter') { env.snowCover = Math.max(env.snowCover, 0.6); env.ice = Math.max(env.ice || 0, 6); }
    else if (env.valleyTemp > 2) { env.snowCover *= s === 'spring' ? 0.3 : 0; if (s !== 'spring') env.ice = 0; } // (unless a cold snap holds it)
    g.onSeason(s);
  }
}
