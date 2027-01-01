// The map: a sheet of paper you hold while the country goes on round you. It is not a page of the book and nothing
// stops for it.
//   spread (M)   up before you, the pointer on the paper: drag it, wheel in and out, mark it. Walk, and it comes
//                down into your lap so that you see over the top of it. Drag the country behind it to turn your head.
//   in hand (N)  folded small in the corner, following where you reckon you are, and you play as ever.
// It is drawn in two layers: the ground (render/mapground.js) and, over it, everything with a name or a line.
// It holds only what you have seen (navigation.js), and what you see while it is out is inked in as you watch. It
// does not know where you are, only where you reckon you are (main.js reckon): the arrow, the end of your trail, and
// every distance and bearing it gives are by that reckoning.
import { W, GRID, CELL, HALF, cellIndex } from '../world/worldgen.js';
import { MapGround } from '../render/mapground.js';
import { kbd, padSpan, words } from './padwords.js';
import { SIGNS, PENCIL, INK, signOf, drawSign, signSVG } from './mapsigns.js';
import { siteName } from './sitenames.js';
import { dirWord } from './navigation.js';

const PAPER = '#e2cb9d', PEN = '#2b1a10', RED = '#a8260f', LEAD = '#3d3a3c';
const KINDW = [['town', 'ghosttown', 'factory', 'homestead', 'schoolhouse', 'church', 'tobaccobarn', 'mill', 'cokeovens', 'shack', 'camp', 'still', 'carbank', 'start'], ['bridge', 'ford', 'cablecar', 'fallenbridge'], ['lookout', 'overlook'], ['spring', 'falls', 'beaver', 'reservoir', 'splashdam'], ['cave', 'shelter', 'quarry']];
const KINDN = ['Roofs', 'Ways over', 'High places', 'Water', 'Rock'];
const BAD = new Set(['hurt', 'bear', 'slide', 'flood']);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), hyp = Math.hypot;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const howFar = (d) => (d < 1000 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : `${(d / 1000).toFixed(1)} km`);
// (a place's name as it is written on a map: short)
export const placeName = (s) => { const n = (siteName(s) || 'A place').replace(/^(An?|The) /, '').replace(/^(Abandoned|Old|Tumbledown|Empty|Hollow) /i, '').replace(/, fallen in$| \(railroad\)$/, ''); return n[0].toUpperCase() + n.slice(1); };
const seenAt = (seen, x, z) => Math.abs(x) < HALF && Math.abs(z) < HALF && seen[cellIndex(x, z)] === 1;

export class MapSheet {
  constructor(ui) {
    this.ui = ui; this.game = ui.game;
    this.spread = false; this.folded = false; // (spread before you; folded in your hand)
    this.cam = { x: 0, z: 0, mpp: 2.4 }; this.to = { x: 0, z: 0, mpp: 2.4 }; this.foldMpp = 1.6;
    this.follow = true; this.dip = 0; this.w = this.h = 0; this.dpr = 1;
    this.pick = null; this.over = null; this.placed = [];
    this.fingers = new Map(); this.scan = 0; this.dirty = true;
    const el = this.el = document.getElementById('mapScreen');
    el.innerHTML = `<div class="sheet"><header><h2>The Backcountry</h2><p id="mapWhere"></p><button data-map="fold" title="Fold it small and keep it in your hand">Keep in hand ${kbd('N', '{Y}')}</button><button data-map="shut">Put away ${kbd('M', '{B}')}</button></header>
      <div class="field"><canvas id="mapGround"></canvas><canvas id="map"></canvas><div class="dusk"></div>
        <nav class="tools"><button data-map="in" title="Closer (+)">+</button><button data-map="out" title="Further off (−)">−</button><button data-map="here" title="Back to where you reckon you are (H)">${signSVG(['M12 3v4M12 17v4M3 12h4M17 12h4', '#M12 7l4 9.5-4-2.2-4 2.2z'])}</button><button data-map="all" title="The whole sheet (0)">${signSVG(['M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6'])}</button></nav>
        <div id="mapCard" class="hidden"></div></div>
      <aside><div id="mapList" class="scroll"></div></aside>
      <footer><span class="forkeys">drag to move · wheel to look closer · click to pencil a mark · right-click to rub one out · walk with WASD, drag the country to look round</span>${padSpan('right stick to move · {RT} to look closer, {LT} further off · {X} back to where you are · left stick to walk')}</footer></div>`;
    this.sheet = el.firstElementChild; this.field = el.querySelector('.field'); this.cv = document.getElementById('map'); this.gcv = document.getElementById('mapGround');
    this.card = document.getElementById('mapCard'); this.list = document.getElementById('mapList'); this.dusk = el.querySelector('.dusk');
    this.bind();
    addEventListener('resize', () => { if (this.out) this.layout(); });
    document.fonts?.ready?.then(() => { this.dirty = true; });
  }
  get out() { return this.spread || this.folded; }

  // ------------------------------------------------------------ taking it out and putting it away
  open() {
    const g = this.game;
    if (this.folded) this.el.classList.remove('folded');
    this.spread = true; this.ui.mode = 'map'; this.follow = true; this.hp = g.player.stats.health;
    g.hotbar?.lower?.(); // (you cannot look through the glasses and at the map)
    this.el.classList.remove('hidden'); document.body.classList.add('mapping');
    this.wake(); this.fillList(true);
  }
  // put away whatever is over it: called by whatever else takes the screen as well
  shut() {
    if (!this.spread) return;
    this.spread = false; this.drag = null; this.fingers.clear(); this.cv.classList.remove('held'); this.turning = false; // (put away under your finger: it will not be told of the finger lifting)
    this.closeCard(); this.over = null; if (this.ui.mode === 'map') this.ui.mode = null;
    document.body.classList.remove('mapping'); this.el.classList.remove('low');
    if (this.folded) { this.el.classList.add('folded'); this.wake(); } else this.el.classList.add('hidden');
  }
  // out of your hands for good, spread or folded (you have died: nothing goes on to put it away)
  drop() { this.folded = false; this.shut(); this.el.classList.remove('folded', 'away'); this.el.classList.add('hidden'); }
  fold(on = !this.folded) {
    this.folded = on;
    if (on) { if (this.spread) this.game.closeMenus(); this.el.classList.remove('hidden'); this.el.classList.add('folded'); this.wake(); }
    else { this.el.classList.remove('folded'); if (!this.spread) this.el.classList.add('hidden'); else this.wake(); }
  }
  wake() {
    this.ground ||= new MapGround(this.gcv); this.ground.onRestore = () => this.wake();
    this.ground.land(); this.takeIn(0, true); this.build();
    this.layout();
    const e = this.reckoned(); Object.assign(this.to, { x: e.x, z: e.z, mpp: clamp(this.spread ? this.zoom || 2.4 : this.foldMpp, 0.3, this.whole()) }); Object.assign(this.cam, this.to);
  }
  layout() {
    this.w = this.field.clientWidth; this.h = this.field.clientHeight; this.dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of [this.cv, this.gcv]) { const w = Math.max(1, Math.round(this.w * this.dpr)), h = Math.max(1, Math.round(this.h * this.dpr)); if (c.width !== w) c.width = w; if (c.height !== h) c.height = h; }
    this.to.mpp = clamp(this.to.mpp, 0.3, this.whole()); this.dirty = true;
  }
  whole() { return HALF * 2.06 / Math.max(1, Math.min(this.w, this.h)); } // (metres to a pixel with all of it in view)

  // ------------------------------------------------------------ what the sheet holds
  reckoned() { const R = this.game.reck, P = this.game.player.pos; return R ? { x: R.ex, z: R.ez } : { x: P.x, z: P.z }; }
  unsure() { return this.game.reckonR?.() ?? 0; }
  // the seen country onto the sheet: what is new to it is inked in over a second or so (at once when it is the
  // first look since the game began), and what has burned since is burned on it
  takeIn(dt, first = false) {
    const g = this.game, seen = g.nav.seen, D = this.ground.lay, F = g.fire?.state, sev = g.fire?.sev, fresh = this.sheetOf !== W; let moved = fresh || first;
    if (fresh) {
      this.sheetOf = W; const C = g.nav.canopy;
      for (let k = 0; k < seen.length; k++) { D[k * 4] = clamp(C[k] / 25, 0, 1) * 255; D[k * 4 + 1] = W.lakeId[k] >= 0 ? 255 : 0; D[k * 4 + 2] = seen[k] * 255; }
      this.findTops();
    }
    const add = Math.round(dt * 210); let grew = fresh;
    for (let k = 0, o = 2; k < seen.length; k++, o += 4) {
      if (seen[k] && D[o] < 255) { if (!D[o]) grew = true; D[o] = Math.min(255, D[o] + Math.max(1, add)); moved = true; }
      if (F) { const f = seen[k] ? (F[k] === 1 ? 255 : F[k] === 2 ? 70 + (sev ? sev[k] >> 2 : 40) : 0) : 0; if (D[o + 1] !== f) { D[o + 1] = f; moved = true; } }
    }
    if (moved) { this.ground.cover(); this.dirty = true; }
    return grew;
  }
  // the tops of the country, for their heights
  findTops() {
    const H = W.H, R = 26, tops = [];
    for (let j = 6; j < GRID - 6; j += 2) for (let i = 6; i < GRID - 6; i += 2) {
      const h = H[j * GRID + i]; let top = h > W.lo + 60;
      for (let b = -R; top && b <= R; b += 2) for (let a = -R; a <= R; a += 2) { const x = i + a, y = j + b; if ((a || b) && a * a + b * b <= R * R && x >= 0 && y >= 0 && x < GRID && y < GRID && H[y * GRID + x] >= h) { top = false; break; } }
      if (top) tops.push({ x: -HALF + (i + 0.5) * CELL, z: -HALF + (j + 0.5) * CELL, h });
    }
    this.tops = tops.sort((a, b) => b.h - a.h);
  }
  // Every line there could be on it, cut once for the world: finely for close to, coarsely for far off, each point with
  // the cell it is in.
  cutLines() {
    const still = (p) => p && Math.abs(p.x) < HALF && Math.abs(p.z) < HALF && W.lakeId[cellIndex(p.x, p.z)] >= 0, drowned = (r, i) => still(r[i]) && still(r[i - 5]) && still(r[i + 5]); // (a creek is not drawn through a pond)
    const out = this.feats = [], add = (name, pts, ok) => {
      for (const [lod, step] of [['', 0], ['Far', 12]]) {
        const run = []; let last = null;
        pts.forEach((p, i) => { if (last && i < pts.length - 1 && hyp(p.x - last.x, p.z - last.z) < step) return; last = p; run.push(p.x, p.z, Math.abs(p.x) < HALF && Math.abs(p.z) < HALF && (!ok || ok(p, i)) && !(name[0] === 'c' && drowned(pts, i)) ? cellIndex(p.x, p.z) : -1); });
        out.push([name + lod, run]);
      }
    };
    // creeks by how wide they run, so that a river swells down its length (each width laps a little over the next)
    this.wide = [0, 0.8, 1.4, 2.4, 4, 7, 12, 20, 34];
    for (const r of W.rivers) { const K = r.map((p) => { let n = 0; while (n < 8 && p.w >= this.wide[n + 1]) n++; return n; }); for (const n of new Set(K)) add('creek' + n, r, (p, i) => { for (let j = Math.max(0, i - 7); j <= i + 7 && j < K.length; j++) if (K[j] === n) return true; return false; }); }
    for (const t of W.roads || []) add('road', t);
    for (const t of W.trails || []) add('trail', t);
    if (W.rail?.length > 1) { add('rail', W.rail, (p) => !p.tun); if (W.rail.some((p) => p.tun)) add('tunnel', W.rail, (p, i) => p.tun || W.rail[i + 1]?.tun || W.rail[i - 1]?.tun); }
    if (W.power) { const pts = []; W.power.pts.forEach((p, i, A) => { const q = A[i + 1]; pts.push(p); if (q) for (let d = 16, l = hyp(q.x - p.x, q.z - p.z); d < l; d += 16) pts.push({ x: p.x + (q.x - p.x) * d / l, z: p.z + (q.z - p.z) * d / l }); }); add('power', pts); }
  }
  // and those of them that lie in country you have seen
  build() {
    const seen = this.game.nav.seen, L = this.lines = {}; if (this.feats?.of !== W) { this.cutLines(); this.feats.of = W; }
    for (const [name, R] of this.feats) { const P = L[name] ||= new Path2D(); let pen = false; for (let i = 0; i < R.length; i += 3) { const on = R[i + 2] >= 0 && seen[R[i + 2]] === 1; if (on) { if (pen) P.lineTo(R[i], R[i + 1]); else P.moveTo(R[i], R[i + 1]); } pen = on; } }
    this.dirty = true;
  }
  sites() { const g = this.game; return W.sites.filter((s) => SIGNS[signOf(s)] && (g.discovered.has(s.id) || s.kind === 'start')); }
  // your trail as you believe you walked it: true as far as the last place you were sure of, and from there bent, more
  // the further on, to end where you reckon you are (the sheet cannot show you what you do not know)
  trail() {
    const g = this.game, T = g.trail, P = g.player.pos, e = this.reckoned(), since = Math.max(1, g.reck?.since || 0), out = [[e.x, e.z, 0]];
    let d = 0, x = P.x, z = P.z;
    for (let i = T.length - 1; i >= 0; i--) { const t = T[i], s = hyp(t[0] - x, t[1] - z); d += s; x = t[0]; z = t[1]; const f = Math.max(0, 1 - d / since); out.push([x + (e.x - P.x) * f, z + (e.z - P.z) * f, t[2] || 0, s > 60]); }
    return out;
  }

  // ------------------------------------------------------------ every frame
  update(dt) {
    const g = this.game, P = g.player, inp = g.input, e = this.reckoned(), ui = this.ui;
    this.watchCourse();
    if (!this.out) return;
    if (this.spread && (P.stats.health < this.hp - 2 || P.slide || P.dead || g.climbswim?.busy)) { g.closeMenus(); return; } // (struck, or both hands wanted: it is down before you know)
    this.hp = P.stats.health;
    // walking, it comes down into your lap; folded in hand, it drops away while you run or have both hands full
    const typing = document.activeElement?.closest?.('#mapCard'), going = !typing && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => inp.key(k));
    this.goT = going ? 0.9 : Math.max(0, (this.goT || 0) - dt); const low = this.spread && (this.drag ? this.el.classList.contains('low') : this.goT > 0); // (it does not shift under a finger)
    if (low !== this.el.classList.contains('low')) { this.el.classList.toggle('low', low); }
    this.dip += ((low ? 1 : 0) - this.dip) * Math.min(1, dt * 7);
    const away = this.folded && !this.spread && this.putBy(dt);
    if (away !== this.el.classList.contains('away')) this.el.classList.toggle('away', away);
    if (away) return;
    // keys: closer and further off
    const z = (inp.key('Equal') || inp.key('NumpadAdd') || inp.key('BracketRight') ? 1 : 0) - (inp.key('Minus') || inp.key('NumpadSubtract') || inp.key('BracketLeft') ? 1 : 0);
    if (z) this.zoomBy(Math.exp(-z * dt * 2.2));
    if (this.spread) { if (inp.pressed('KeyH')) this.home(); if (inp.pressed('Digit0') && !g.debug?.on) this.showAll(); }
    // take in what is new (and see what has burned) a dozen times a second at most
    if ((this.scan -= dt) <= 0) { this.scan = 0.08; this.grown ||= this.takeIn(0.08); if ((this.lineT = (this.lineT || 0) - 0.08) <= 0 && this.grown) { this.lineT = 0.4; this.grown = false; this.build(); } }
    // the eye goes where it is sent
    if (this.follow) { this.to.x = e.x; this.to.z = e.z + (this.spread ? this.dip * this.h * 0.24 * this.to.mpp : 0); }
    const c = this.cam, t = this.to, q = 1 - Math.exp(-dt * (this.drag ? 40 : 11)), l0 = Math.log(c.mpp), l1 = Math.log(t.mpp);
    const still = Math.abs(l1 - l0) < 1e-4 && hyp(t.x - c.x, t.z - c.z) < c.mpp * 0.25;
    if (!still) { c.mpp = Math.exp(l0 + (l1 - l0) * q); if (this.anchor) { const A = this.anchor; c.x = A.x - (A.px - this.w / 2) * c.mpp; c.z = A.z - (A.py - this.h / 2) * c.mpp; } else { c.x += (t.x - c.x) * q; c.z += (t.z - c.z) * q; } this.dirty = true; } else this.anchor = null;
    // anything on it that has moved since it was drawn
    const key = `${(e.x / c.mpp).toFixed(0)},${(e.z / c.mpp).toFixed(0)},${(P.yaw * 30).toFixed(0)},${g.discovered.size},${(g.marks || []).length},${(g.story || []).length},${g.fires.filter((f) => f.burn > 0).length},${Math.round(this.unsure() / 4)},${g.debug?.layer || 0}`;
    if (key !== this.key) { this.key = key; this.dirty = true; }
    this.paintT = (this.paintT || 0) - dt;
    if (this.dirty && (this.spread || this.paintT <= 0)) { this.paintT = 0.05; this.dirty = false; this.paint(); }
    if (this.spread && (this.wordT = (this.wordT || 0) - dt) <= 0) { this.wordT = 0.5; this.words(); this.fillList(); }
    this.light();
  }
  // Folded, whether it is out of the way. What fills your hands or the screen takes it at once; a run or a swim only once
  // you are at it, and it comes back only when you have been done a while: your speed goes up and down with the ground, the
  // breath and every bush, and the sheet must not go up and down with it.
  putBy(dt) {
    const g = this.game, P = g.player, was = this.by, menu = !!this.ui.mode || P.dead, hands = (g.climbswim?.busy && !P.swimming) || g.hotbar?.raise > 0.4;
    const run = P.swimming || (g.input.key('ShiftLeft') && hyp(P.vel.x, P.vel.z) > (was ? 2 : 3) && !g.fly);
    this.runT = run ? (this.runT || 0) + dt : 0;
    if (menu || hands || this.runT > 0.35) { this.by = true; this.backT = menu && (!was || this.backT <= 0.25) ? 0.25 : 1; }
    else if (was && run) this.backT = 1;
    else if (was && (this.backT -= dt) <= 0) this.by = false;
    return !!this.by;
  }
  // it is lit by whatever lights you: by the day, or by the torch or lantern in your hand
  light() {
    const g = this.game, day = g.inCave ? 0 : clamp(g.env.dayFactor * 1.15, 0, 1), lamp = clamp(g.player.lightLevel || 0, 0, 1) * (1 - day), fire = g.nearFire?.(5) ? 0.8 * (1 - day) : 0, lit = Math.max(lamp, fire);
    const dark = (1 - day) * (0.66 - lit * 0.36), warm = lit * (0.92 + 0.08 * Math.sin(g.time * 9) * Math.sin(g.time * 5.3)), k = dark.toFixed(2) + warm.toFixed(2), now = performance.now();
    if (k === this.lightKey || now - (this.lightT || 0) < 90) return; this.lightT = now; // (the whole sheet is painted again for it: no oftener than a flame needs)
    this.lightKey = k;
    this.el.style.setProperty('--dark', dark.toFixed(2)); this.el.style.setProperty('--warm', warm.toFixed(2));
  }
  words() {
    const g = this.game, r = this.unsure(), t = g.knowsWayOut() ? W.sites.find((s) => s.kind === 'town') : null, e = this.reckoned();
    const s = (r < 20 ? 'You are sure of where you stand' : `You are somewhere within ${Math.round(r / 10) * 10} m of the arrow`) + ' · ' + (t ? `the railroad: ${howFar(hyp(t.x - e.x, t.z - e.z))} ${dirWord(t.x - e.x, t.z - e.z)}` : 'the railroad: not yet sighted');
    if (s !== this.said) document.getElementById('mapWhere').textContent = this.said = s;
  }

  // ------------------------------------------------------------ the drawing of it
  at(x, z) { const c = this.cam; return [(x - c.x) / c.mpp + this.w / 2, (z - c.z) / c.mpp + this.h / 2]; }
  from(px, py) { const c = this.cam; return { x: c.x + (px - this.w / 2) * c.mpp, z: c.z + (py - this.h / 2) * c.mpp }; }
  paint() {
    const g = this.game, c = this.cv.getContext('2d'), C = this.cam, m = C.mpp, w = this.w, h = this.h, L = this.lines, dl = g.debug?.layer || 0, LN = g.debug?.constructor.LAYERS || [], small = !this.spread;
    this.ground.draw(C.x, C.z, m, this.dpr, dl && LN[dl] === 'reveal all');
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, w, h);
    const world = () => c.setTransform(this.dpr / m, 0, 0, this.dpr / m, (w / 2 - C.x / m) * this.dpr, (h / 2 - C.z / m) * this.dpr), flat = () => c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    world(); c.lineCap = c.lineJoin = 'round';
    if (dl && LN[dl] !== 'reveal all') { c.imageSmoothingEnabled = true; c.drawImage(g.debug.layerImage(LN[dl]), -HALF, -HALF, HALF * 2, HALF * 2); }
    const far = m > 1.6 ? 'Far' : '', pen = (name, ink, px, dash) => { const P = L[name + far]; if (!P) return; c.strokeStyle = ink; c.lineWidth = px * m; c.setLineDash(dash ? dash.map((d) => d * m) : []); c.stroke(P); };
    // the kilometre squares, in pencil
    c.strokeStyle = 'rgba(60,45,35,0.17)'; c.lineWidth = m; c.beginPath(); for (let k = -2; k <= 2; k++) { c.moveTo(k * 1000, -HALF); c.lineTo(k * 1000, HALF); c.moveTo(-HALF, k * 1000); c.lineTo(HALF, k * 1000); } c.stroke();
    // the creeks: a line that swells with the water, and two banks with the water between once there is room
    const wet = this.wide.map((v, n) => { const px = (v || 0.4) * 1.25 / m; return [n, n < 2 ? clamp(1.5 / m, 0.35, 1) : 1, Math.max(px, [0.7, 0.9, 1.15, 1.5, 2, 2.6, 3.4, 4.2, 5][n])]; });
    for (const [n, a, px] of wet) if (a > 0.36 || n > 1) pen('creek' + n, `rgba(24,74,100,${a})`, px + (px > 2.6 ? 1.6 : 0));
    for (const [n, , px] of wet) if (px > 2.6) pen('creek' + n, '#8fbccb', px - 0.4);
    pen('trail', 'rgba(84,48,22,0.8)', clamp(1.5 / Math.sqrt(m), 0.8, 1.5), [4, 3.4]);
    if (m > 3.2) pen('road', 'rgba(74,44,24,0.9)', 1.5); else { const r = clamp(4.4 / Math.sqrt(m), 2.8, 5.2); pen('road', PEN, r); pen('road', '#ead6a8', r - 1.7); }
    pen('power', 'rgba(43,26,16,0.7)', 0.8); pen('power', 'rgba(43,26,16,0.85)', 4, [1, 13]);
    pen('rail', PEN, m > 3.2 ? 1.5 : 2); pen('rail', PEN, m > 3.2 ? 5.5 : 7, [1.3, 6]); pen('tunnel', PEN, 2, [5, 5]);
    // the edge of the sheet, ruled twice
    c.setLineDash([]); c.strokeStyle = PEN; c.lineWidth = 2.4 * m; c.strokeRect(-HALF, -HALF, HALF * 2, HALF * 2); c.lineWidth = 0.8 * m; { const o = 5 * m; c.strokeRect(-HALF - o, -HALF - o, HALF * 2 + o * 2, HALF * 2 + o * 2); }
    // where you have walked: brown by day, blue in the dark, broken in the rain
    const T = this.trail(); c.lineWidth = 2.1 * m;
    for (const [f, ink, dash] of [[0, 'rgba(150,52,18,0.85)', [6, 4]], [1, 'rgba(38,58,130,0.85)', [6, 4]], [2, 'rgba(96,84,84,0.9)', [1.5, 4.5]], [3, 'rgba(50,60,104,0.9)', [1.5, 4.5]]]) {
      c.beginPath(); let on = false; for (let i = 1; i < T.length; i++) { const a = T[i - 1], b = T[i]; if ((a[2] || 0) !== f || b[3]) { on = false; continue; } if (!on) c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); on = true; }
      c.strokeStyle = ink; c.setLineDash(dash.map((d) => d * m)); c.stroke();
    }
    c.setLineDash([]); flat(); c.lineCap = 'round';
    this.placed = []; const boxes = small ? [] : [[w - 48, 8, w, 72], [w - 52, h - 180, w, h], [0, h - 44, 200, h]]; // (the north arrow's room, the buttons' and the scale's)
    const e = this.reckoned(), [px, py] = this.at(e.x, e.z), r = this.unsure() / m;
    this.paintTops(c, boxes, small);
    // what happened, and where
    if (m < 5 || !small) for (const s of g.story || []) if (s.kind !== 'note' && s.kind !== 'begin') { const [x, y] = this.at(s.x, s.z); if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue; c.fillStyle = BAD.has(s.kind) ? RED : '#8a4a12'; c.strokeStyle = PAPER; c.lineWidth = 3; c.beginPath(); for (let i = 0; i < 8; i++) { const R = i % 2 ? 1.8 : 5.5, a = i * Math.PI / 4; c.lineTo(x + Math.sin(a) * R, y - Math.cos(a) * R); } c.closePath(); c.stroke(); c.fill(); this.placed.push({ x, y, r: 8, what: 'story', q: s }); }
    // the way you mean to go
    if (g.course) { const [x, y] = this.at(g.course.x, g.course.z); c.strokeStyle = RED; c.lineWidth = 1.8; c.setLineDash([9, 5]); c.beginPath(); c.moveTo(px, py); c.lineTo(x, y); c.stroke(); c.setLineDash([]); c.beginPath(); c.arc(x, y, 17, 0.3, 6.5); c.stroke(); }
    this.paintPlaces(c, boxes, small);
    for (const f of g.fires) if (f.burn > 0 && (!f.folk || f.folk.met)) { const [x, y] = this.at(f.x, f.z); drawSign(c, ['#M12 1.5q1 4.5 4 7t2 6q-1 6-6 6.5t-6-6.5q0-4 3-6.5 1 2 2 1.500Q10 6 12 1.5z'], x, y, 16, '#c8480c', PAPER, 2); }
    // your pencil
    c.textAlign = 'center';
    for (const k of g.marks || []) { const [x, y] = this.at(k.x, k.z); if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue; drawSign(c, (PENCIL[k.sign] || PENCIL.x)[1], x, y, 17, LEAD, PAPER, 1.6); this.placed.push({ x, y, r: 12, what: 'mark', q: k }); if (k.note && !small) this.write(c, k.note, x, y + 21, 'italic 15px "IM Fell English", serif', LEAD); }
    // and you: the ground you are somewhere inside, and the arrow at the middle of it
    if (r > 15) { c.fillStyle = 'rgba(168,38,15,0.07)'; c.strokeStyle = 'rgba(168,38,15,0.75)'; c.lineWidth = 1.5; c.setLineDash([3, 5]); c.beginPath(); c.arc(px, py, r, 0, 7); c.fill(); c.stroke(); c.setLineDash([]); }
    c.save(); c.translate(px, py); c.rotate(-g.player.yaw); c.beginPath(); c.moveTo(0, -15); c.lineTo(-9.5, 11); c.lineTo(0, 5.5); c.lineTo(9.5, 11); c.closePath(); c.lineJoin = 'round'; c.strokeStyle = PAPER; c.lineWidth = 6; c.stroke(); c.strokeStyle = '#5c0f04'; c.lineWidth = 1.6; c.fillStyle = '#cf3a12'; c.fill(); c.stroke(); c.restore();
    // off the edge of what is in view: a hand pointing back to you
    if (!small && (px < 0 || py < 0 || px > w || py > h)) { const a = Math.atan2(py - h / 2, px - w / 2), k = Math.min((w / 2 - 26) / Math.abs(Math.cos(a) || 1e-6), (h / 2 - 26) / Math.abs(Math.sin(a) || 1e-6)); c.save(); c.translate(w / 2 + Math.cos(a) * k, h / 2 + Math.sin(a) * k); c.rotate(a); c.beginPath(); c.moveTo(13, 0); c.lineTo(-6, -8); c.lineTo(-6, 8); c.closePath(); c.strokeStyle = PAPER; c.lineWidth = 5; c.stroke(); c.fillStyle = '#cf3a12'; c.fill(); c.restore(); }
    this.paintScale(c, small);
    if (dl) { c.textAlign = 'left'; this.write(c, `debug layer ${dl}: ${LN[dl]}   (1–7 layers, 0 off)`, 14, 24, '16px "IM Fell English", serif', '#0a4a4a'); }
  }
  write(c, t, x, y, font, ink, wide = 4) { c.font = font; c.lineJoin = 'round'; c.strokeStyle = 'rgba(226,203,157,0.88)'; c.lineWidth = wide; c.strokeText(t, x, y); c.fillStyle = ink; c.fillText(t, x, y); }
  paintTops(c, boxes, small) {
    if (small) return; const seen = this.game.nav.seen, m = this.cam.mpp; c.textAlign = 'left'; let n = 0;
    for (const t of this.tops) {
      if (!seenAt(seen, t.x, t.z)) continue; const [x, y] = this.at(t.x, t.z); if (x < 0 || y < 0 || x > this.w || y > this.h) continue;
      if (m > 4 && ++n > 12) break;
      this.write(c, `${Math.round(t.h)} m`, x + 7, y + 4, 'italic 13px "IM Fell English", serif', '#5a3214', 3); c.beginPath(); c.moveTo(x, y - 4.5); c.lineTo(x - 4.5, y + 3.5); c.lineTo(x + 4.5, y + 3.5); c.closePath(); c.fillStyle = '#5a3214'; c.fill(); boxes.push([x - 5, y - 8, x + 40, y + 7]);
    }
  }
  // The places. The greater take their room first; a lesser one with no room left is a dot in its own colour until you
  // look closer, and a name goes in only where it covers nothing.
  paintPlaces(c, boxes, small) {
    const m = this.cam.mpp, w = this.w, h = this.h, big = small ? 19 : clamp(31 - m * 2.1, 18, 29), hit = (b) => boxes.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
    const L = this.sites().map((s) => ({ s, k: signOf(s), S: SIGNS[signOf(s)], p: this.at(s.x, s.z) })).filter(({ p }) => p[0] > -30 && p[1] > -30 && p[0] < w + 30 && p[1] < h + 30);
    const chosen = (q) => q.s === this.pick?.q || q.s === this.over?.q; L.sort((a, b) => chosen(b) - chosen(a) || b.S[1] - a.S[1]);
    const names = [];
    for (const q of L) {
      const [x, y] = q.p, z = big * (0.8 + q.S[1] * 0.035) * (chosen(q) ? 1.18 : 1), R = z * 0.5, b = [x - R * 0.8, y - R * 0.8, x + R * 0.8, y + R * 0.8];
      if (!chosen(q) && b[2] < w - 40 && hit(b)) { c.fillStyle = INK[q.S[0]]; c.strokeStyle = PAPER; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 3.4, 0, 7); c.stroke(); c.fill(); this.placed.push({ x, y, r: 7, what: 'site', q: q.s }); continue; }
      boxes.push(b); names.push([q, x, y, R]); this.placed.push({ x, y, r: R + 3, what: 'site', q: q.s });
    }
    for (const [q, x, y] of names) drawSign(c, q.S[3], x, y, big * (0.8 + q.S[1] * 0.035) * (chosen(q) ? 1.18 : 1), INK[q.S[0]], PAPER, 2.6);
    if (small && m > 2.5) return;
    const enough = m > 4.4 ? 6 : m > 3.2 ? 5 : 0; // (with the whole sheet before you, only the names you would steer by; a hand on a sign gives you any)
    for (const [q, x, y, R] of names) {
      if (q.S[1] < enough && !chosen(q)) continue;
      const s = 12.5 + q.S[1] * 0.55, font = q.k === 'town' || q.k === 'ghosttown' ? `${s + 1}px "IM Fell English SC", serif` : `italic ${s}px "IM Fell English", serif`, t = placeName(q.s); c.font = font; const l = c.measureText(t).width;
      for (const [al, tx, ty] of [['left', x + R + 4, y + s * 0.33], ['right', x - R - 4, y + s * 0.33], ['center', x, y + R + s], ['center', x, y - R - 4]]) {
        const x0 = al === 'left' ? tx : al === 'right' ? tx - l : tx - l / 2, b = [x0 - 2, ty - s * 0.8, x0 + l + 2, ty + s * 0.28]; if (!chosen(q) && (hit(b) || x0 < 4 || x0 + l > w - 4)) continue;
        boxes.push(b); c.textAlign = al; this.write(c, t, tx, ty, font, INK[q.S[0]]); break;
      }
    }
  }
  paintScale(c, small) {
    const m = this.cam.mpp, want = (small ? 80 : 170) * m, ten = 10 ** Math.floor(Math.log10(want)), n = [5, 2, 1].find((k) => k * ten <= want) * ten, l = n / m, x = small ? 10 : 18, y = this.h - (small ? 10 : 18);
    c.strokeStyle = 'rgba(226,203,157,0.85)'; c.lineWidth = 9; c.beginPath(); c.moveTo(x, y); c.lineTo(x + l, y); c.stroke();
    c.lineCap = 'butt'; for (let i = 0; i < 4; i++) { c.fillStyle = i % 2 ? PAPER : PEN; c.fillRect(x + l * i / 4, y - 2.5, l / 4, 5); } c.strokeStyle = PEN; c.lineWidth = 1; c.strokeRect(x, y - 2.5, l, 5);
    c.textAlign = 'left'; this.write(c, n >= 1000 ? `${n / 1000} km` : `${n} m`, x, y - 8, `${small ? 12 : 14}px "IM Fell English", serif`, PEN, 3);
    const nx = this.w - (small ? 16 : 28), ny = small ? 24 : 40, k = small ? 0.6 : 1; c.lineCap = 'round'; c.beginPath(); c.moveTo(nx, ny - 20 * k); c.lineTo(nx - 6 * k, ny + 8 * k); c.lineTo(nx, ny + 3 * k); c.lineTo(nx + 6 * k, ny + 8 * k); c.closePath(); c.strokeStyle = PAPER; c.lineWidth = 4; c.stroke(); c.fillStyle = PEN; c.fill();
    if (!small) { c.textAlign = 'center'; this.write(c, 'N', nx, ny + 24, '17px "IM Fell English SC", serif', PEN); }
  }

  // ------------------------------------------------------------ the hand on it
  zoomBy(k, px = null, py = null) {
    const t = this.to, was = t.mpp; t.mpp = clamp(was * k, 0.3, this.whole());
    if (this.spread) this.zoom = t.mpp; else this.foldMpp = t.mpp;
    if (px === null || this.follow) this.anchor = null; else { const p = this.from(px, py); this.anchor = { x: p.x, z: p.z, px, py }; t.x = p.x - (px - this.w / 2) * t.mpp; t.z = p.z - (py - this.h / 2) * t.mpp; }
    this.dirty = true;
  }
  goTo(x, z, mpp) { this.follow = false; this.anchor = null; Object.assign(this.to, { x, z }); if (mpp) this.to.mpp = this.zoom = clamp(mpp, 0.3, this.whole()); }
  home() { this.follow = true; this.anchor = null; }
  showAll() { this.goTo(0, 0, 1e9); }
  hitAt(x, y) { let best = null, bd = 1e9; for (const p of this.placed) { const d = hyp(p.x - x, p.y - y); if (d < p.r + 3 && d < bd) { bd = d; best = p; } } return best; }
  bind() {
    const cv = this.cv, spot = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * this.w / r.width, (e.clientY - r.top) * this.h / r.height]; }, fingers = this.fingers;
    cv.addEventListener('pointerdown', (e) => {
      if (!this.spread || e.button) return; const [x, y] = spot(e); fingers.set(e.pointerId, [x, y]); try { cv.setPointerCapture(e.pointerId); } catch (_) { /* (gone already) */ }
      document.activeElement?.blur?.(); this.drag = { x, y, x0: x, y0: y, far: fingers.size > 1 };
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.spread) return; const [x, y] = spot(e);
      if (!fingers.has(e.pointerId)) { this.hover(x, y); return; }
      if (fingers.size === 2) { const a = [...fingers.values()], d0 = hyp(a[0][0] - a[1][0], a[0][1] - a[1][1]); fingers.set(e.pointerId, [x, y]); const b = [...fingers.values()], d1 = hyp(b[0][0] - b[1][0], b[0][1] - b[1][1]); this.follow = false; this.zoomBy(d0 / Math.max(1, d1), (b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2); return; }
      fingers.set(e.pointerId, [x, y]); const D = this.drag; if (!D) return;
      if (!D.far && hyp(x - D.x0, y - D.y0) < 5) return;
      if (!D.far) { D.far = true; this.follow = false; this.anchor = null; Object.assign(this.to, { x: this.cam.x, z: this.cam.z }); cv.classList.add('held'); }
      const lim = HALF; this.to.x = clamp(this.to.x - (x - D.x) * this.cam.mpp, -lim, lim); this.to.z = clamp(this.to.z - (y - D.y) * this.cam.mpp, -lim, lim); D.x = x; D.y = y;
    });
    const up = (e) => { const had = fingers.delete(e.pointerId), D = this.drag; if (!had) return; if (fingers.size) { const [x, y] = [...fingers.values()][0]; this.drag = { x, y, x0: x, y0: y, far: true }; return; } // (one finger of two lifted: go on from the other)
      this.drag = null; cv.classList.remove('held'); if (e.type === 'pointerup' && D && !D.far && this.spread) this.tap(...spot(e)); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => this.hover(-99, -99));
    cv.addEventListener('contextmenu', (e) => { const p = this.hitAt(...spot(e)); if (p?.what === 'mark') this.rub(p.q); else { const L = (this.game.marks || []).map((q) => { const [x, y] = this.at(q.x, q.z), s = spot(e); return [hyp(x - s[0], y - s[1]), q]; }).sort((a, b) => a[0] - b[0])[0]; if (L && L[0] < 24) this.rub(L[1]); } });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1); this.zoomBy(Math.exp(clamp(d, -240, 240) * (e.ctrlKey ? 0.01 : 0.0022)), ...spot(e)); }, { passive: false });
    // the country behind it: drag it to turn your head
    const c = document.getElementById('c');
    c.addEventListener('mousedown', () => { if (this.spread) { this.turning = true; document.activeElement?.blur?.(); } }); addEventListener('mouseup', () => { this.turning = false; });
    document.addEventListener('mousemove', (e) => { if (this.turning && this.spread) this.game.player.look(e.movementX * 1.6, e.movementY * 1.6); });
    this.el.addEventListener('click', (e) => this.press(e));
    // (writing a note: the letters go to the note and not to your feet)
    for (const k of ['keydown', 'keyup']) this.card.addEventListener(k, (e) => { if (e.target.tagName !== 'INPUT') return; if (k === 'keydown' && (e.code === 'Enter' || e.code === 'Escape')) { e.preventDefault(); e.target.blur(); this.closeCard(); } e.stopPropagation(); });
    this.card.addEventListener('input', (e) => { if (e.target.tagName === 'INPUT' && this.pick?.what === 'mark') { this.pick.q.note = e.target.value.slice(0, 40); this.dirty = true; } });
    this.card.addEventListener('focusin', () => this.game.input.down.clear());
  }
  hover(x, y) {
    const p = this.hitAt(x, y); if (p?.q === this.over?.q) return;
    this.over = p; this.dirty = true; this.cv.style.cursor = p ? 'pointer' : '';
    this.cv.title = !p ? '' : p.what === 'story' ? `${this.game.whenWords(p.q)}: ${p.q.text}` : p.what === 'mark' ? p.q.note || PENCIL[p.q.sign || 'x'][0] : placeName(p.q);
  }
  tap(x, y) {
    const g = this.game, p = this.hitAt(x, y);
    if (p && p.what !== 'story') { this.openCard(p.what, p.q); return; }
    if (this.pick) { this.closeCard(); return; } // (a click away from an open card only shuts it)
    if (g.debug?.on) return;
    const at = this.from(x, y); if (Math.abs(at.x) > HALF || Math.abs(at.z) > HALF) return;
    const k = { x: Math.round(at.x), z: Math.round(at.z) }; (g.marks ||= []).push(k); if (g.marks.length > 40) g.marks.shift();
    this.openCard('mark', k);
  }
  rub(k) { const g = this.game, i = (g.marks || []).indexOf(k); if (i < 0) return; g.marks.splice(i, 1); if (g.course?.mark && g.course.x === k.x && g.course.z === k.z) g.course = null; if (this.pick?.q === k) this.closeCard(); this.over = null; this.dirty = true; }
  press(e) {
    const b = e.target.closest('button'); if (!b) return; const g = this.game, a = b.dataset.map; b.blur(); g.audio.ui();
    if (b.dataset.site) { const s = W.sites.find((q) => q.id === b.dataset.site); this.goTo(s.x, s.z, Math.min(this.to.mpp, 1.8)); this.openCard('site', s); return; }
    if (b.dataset.sign && this.pick) { this.pick.q.sign = b.dataset.sign; this.openCard('mark', this.pick.q); return; }
    if (a === 'in') this.zoomBy(0.62, this.w / 2, this.h / 2); else if (a === 'out') this.zoomBy(1.6, this.w / 2, this.h / 2);
    else if (a === 'here') this.home(); else if (a === 'all') this.showAll();
    else if (a === 'fold') this.fold(true); else if (a === 'shut') g.closeMenus();
    else if (a === 'card') this.closeCard(); else if (a === 'rub') this.rub(this.pick.q);
    else if (a === 'course') { const q = this.pick.q; g.course = this.onCourse(q) ? null : { x: q.x, z: q.z, id: q.id, mark: this.pick.what === 'mark' }; this.openCard(this.pick.what, q); }
  }
  onCourse(q) { const c = this.game.course; return !!c && c.x === q.x && c.z === q.z; }

  // ------------------------------------------------------------ a card on what you have put your finger on
  openCard(what, q) {
    this.pick = { what, q }; const e = this.reckoned(), d = hyp(q.x - e.x, q.z - e.z), lay = this.profile(e, q), on = this.onCourse(q);
    const how = d < 40 ? 'about where you stand' : `${howFar(d)} ${dirWord(q.x - e.x, q.z - e.z)}`, climb = lay.known > 0.6 && d > 40 ? ` · up ${Math.round(lay.up)} m, down ${Math.round(lay.down)} m` : '';
    const head = what === 'site' ? `<h3 style="color:${INK[SIGNS[signOf(q)][0]]}">${signSVG(SIGNS[signOf(q)][3])}<span>${placeName(q)}</span></h3><p>${words(SIGNS[signOf(q)][2])}</p>`
      : `<h3>${signSVG(PENCIL[q.sign || 'x'][1])}<input maxlength="40" aria-label="A note on this mark" placeholder="pencil a note…" value="${esc(q.note || '')}"></h3><div class="signs">${Object.entries(PENCIL).map(([id, [n, S]]) => `<button data-sign="${id}" title="${n}" class="${(q.sign || 'x') === id ? 'on' : ''}">${signSVG(S)}</button>`).join('')}</div>`;
    this.card.innerHTML = `${head}<p class="far">${how}${climb}</p>${d > 40 ? lay.svg : ''}<div class="acts"><button data-map="course">${on ? 'Drop this course' : 'Set a course'}</button>${what === 'mark' ? '<button data-map="rub">Rub out</button>' : ''}<button data-map="card">Close</button></div>`;
    this.card.classList.remove('hidden'); this.dirty = true;
  }
  closeCard() { this.pick = null; this.card.classList.add('hidden'); this.card.innerHTML = ''; this.dirty = true; }
  // the rise and fall of the straight way there, as far as you have seen it
  profile(a, b) {
    const seen = this.game.nav.seen, n = 72, H = []; for (let i = 0; i <= n; i++) { const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n; H.push(seenAt(seen, x, z) ? W.H[cellIndex(x, z)] : null); }
    const K = H.filter((v) => v !== null); let up = 0, down = 0, last = null; if (!K.length) return { known: 0, up, down, svg: '' };
    for (const v of H) if (v !== null) { if (last !== null) { if (v > last) up += v - last; else down += last - v; } last = v; }
    const lo = Math.min(...K), hi = Math.max(lo + 40, ...K); let d = '', on = false; H.forEach((v, i) => { if (v === null) { on = false; return; } d += `${on ? 'L' : 'M'}${(i / n * 240).toFixed(1)} ${(38 - (v - lo) / (hi - lo) * 32).toFixed(1)}`; on = true; });
    return { known: K.length / (n + 1), up, down, svg: `<svg class="lie" viewBox="0 0 240 42" role="img" aria-label="the rise and fall of the ground between"><path d="M0 41H240" stroke-width="1" stroke-dasharray="2 4"/><path d="${d}" stroke-width="1.8"/></svg>` };
  }
  // the places you know, by kind, nearest first: the list, and the key to the signs
  fillList(now) {
    const e = this.reckoned(), key = `${this.game.discovered.size},${Math.round(e.x / 50)},${Math.round(e.z / 50)}`; if (!now && (key === this.listKey || this.list.matches(':active'))) return; // (not from under a press)
    this.listKey = key;
    const all = this.sites().map((s) => ({ s, d: hyp(s.x - e.x, s.z - e.z) })).sort((a, b) => a.d - b.d), at = this.list.scrollTop;
    this.list.innerHTML = KINDW.map((ks, i) => { const L = all.filter(({ s }) => ks.includes(signOf(s))); return L.length ? `<h4>${KINDN[i]}</h4>` + L.map(({ s, d }) => `<button data-site="${s.id}" style="--ink:${INK[SIGNS[signOf(s)][0]]}">${signSVG(SIGNS[signOf(s)][3], 'var(--leaf)')}<span>${placeName(s)}</span><small>${d < 60 ? 'here' : `${howFar(d)} ${dirWord(s.x - e.x, s.z - e.z).replace(/(\w)\w*-?(\w?)\w*/, (m, a, b) => (m.includes('-') ? a + b : a).toUpperCase())}`}</small></button>`).join('') : ''; }).join('')
      + (all.length < 3 ? '<p>Every place you come to, or make out from high ground, goes down here.</p>' : '')
      + `<h4>Lines</h4><ul>${[['road', 'Old road'], ['rail', 'Railroad'], ['trail', 'Game trail'], ['creek', 'Creek'], ['walked', 'Where you walked, by day'], ['night', 'and in the dark'], ['course', 'Your course']].map(([k, n]) => `<li><i class="ln ${k}"></i>${n}</li>`).join('')}</ul>`;
    this.list.scrollTop = at;
  }
  // a course is done with when you are, by your own reckoning, there (or have come to the place itself)
  watchCourse() {
    const g = this.game, c = g.course; if (!c) return; const e = this.reckoned(), P = g.player.pos, s = c.id && W.sites.find((q) => q.id === c.id);
    if (s ? hyp(P.x - s.x, P.z - s.z) < 45 : hyp(e.x - c.x, e.z - c.z) < 25) { g.course = null; this.dirty = true; if (this.pick) this.openCard(this.pick.what, this.pick.q); g.toast(s ? `${placeName(s)}: you have come to it.` : 'By your reckoning, this is the place you marked.'); }
  }
}
