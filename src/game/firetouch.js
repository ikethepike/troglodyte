import * as THREE from 'three';
import { GRID, CELL, HALF, cellIndex, groundAt } from '../world/worldgen.js';
import { STANDING, MATS as SMATS } from '../world/structure/structure.js';
import { obbDist } from '../world/structure/obb.js';
import { TREES, UNDER, ROCKS, RESIN } from '../world/floraDefs.js';
import { clamp, smoothstep } from '../util/noise.js';
import { clearOf, MS } from '../render/flames.js';
import { fireKW, Smoke } from '../render/fx.js';

// What fire does to whatever it comes to, and what it gives off.
//   plants     – brush goes up as the front reaches it, each bush on its own, and is left as black stalks. A tree is scorched as high
//                as the flames stood; in a hot fire an evergreen goes up like a torch. Most hardwoods live through a fire in the leaves
//   buildings  – every part of every one that is wood (houses, barns, bridges, trestles, fire towers, fences, a beaver's dam above the
//                water) takes the heat that reaches it, by how near and how high the flames are, and catches when it has had enough for
//                how dry it is. Embers come down on roofs well ahead of the front, which is how most of them really go
//   the rest   – line poles burn through at the foot and go over; lean-tos, woodpiles, racks and snares are lost
//   back again – anything burning (a house, a pole, a woodpile) heats and lights what is beside it in turn
//   heat       – heat(x, y, z): what all of it together throws on a point, kW/m². Noon sun is about 1. This is what warms you
const TOOK = 12;             // kW/m² that will light seasoned wood, with sparks about (NFPA: 12.5)
export const NEVER = new Set(['pebbles', 'stone', 'crawstone', 'log', 'stump', 'bvstump', 'bvlog', 'logjam', 'wrack', 'scrape', 'moss']); // (what is not brush: stones, and timber that only chars)
export const TIMBER = new Set(['fencepost', 'fencewire', 'oldstump', 'tornlog', 'windthrow', 'log', 'stump', 'bvstump', 'bvlog', 'logjam']); // (wood on the ground, too thick to go: charred, and left)
const MOST = 160;            // things burning on their own account at once
const _v = new THREE.Vector3(), _p = new THREE.Vector3();
const QK = 0.35 / (4 * Math.PI); // (a third of a fire's heat goes out as light, all ways)

// How burnt a plant is after a fire of a given strength over it, 0 (untouched) .. 1 (black sticks). sev: 0..255, the flames there in 32nds of a metre
export function burnt(t, sev, seed) {
  const h = sev / 32;
  if (!TREES.includes(t)) return 1;
  if (t === 'snag' || t === 'chestnut') return clamp(0.35 + h * 0.3, 0, 1);
  if (RESIN.has(t)) return h > 2 + seed * 1.6 ? 1 : 0.08 + h * 0.13;
  return h > 4.5 + seed * 2 ? 0.95 : 0.07 + h * 0.075;
}

export class FireTouch {
  constructor(game) { this.game = game; this.reset(); }
  reset() { for (const o of this.items || []) this.end(o, true); this.items = []; this.t = 0; this.st = 0; this.row = 0; this.hot = 0; this.busy = new Set(); this.took = null; this.again = []; }

  // ---------------------------------------------------------------- things alight on their own
  // o: { x, y, z, h (flames, m), w (how far they spread), life s, kW, on(u), done() }
  light(o) { if (this.items.length >= MOST) { o.on?.(1); o.done?.(); return null; } o.t = 0; o.seed = clearOf(o.x, o.z); this.items.push(o); if (o.h > 5) o.smoke = new Smoke(this.game, new THREE.Vector3(o.x, o.y + o.h * 0.5, o.z), 1, { q: Math.min(8, (o.kW || 200) / 1000), r0: Math.max(0.5, o.w), dens: 0.9, tint: 0.55 }); return o; }
  end(o, quiet) { o.smoke?.dispose(this.game.scene); if (o.key) this.busy.delete(o.key); if (!quiet) o.done?.(); }
  power(o) { const u = o.t / o.life; return smoothstep(0, 0.12, u) * (1 - smoothstep(0.55, 1, u)); }

  update(dt) {
    const g = this.game, F = g.fire;
    if (this.items.length) this.items = this.items.filter((o) => { o.t += dt; const u = Math.min(1, o.t / o.life); if (o.gone?.()) { this.end(o, true); return false; } o.on?.(u); if (o.smoke) { o.smoke.rate = this.power(o); o.smoke.plume.glow = this.power(o) * 0.8; } if (u < 1) return true; this.end(o); return false; });
    // (a house afire, a tree, a pole: each has its own heat on what is by it, with no wildfire going at all)
    if (F.active || F.brands.length || this.items.length || this.again.length || g.houseFire.burning.size) {
      if ((this.t -= dt) <= 0) { this.t = 0.25; this.plants(); }
      if ((this.st -= dt) <= 0) { const el = Math.min(4, 2 - this.st); this.st = 2; this.built(el); this.things(); }
    }
    this.draw();
  }

  // ---------------------------------------------------------------- what grows
  // the front has moved on: what stands where it now lies catches. One chunk a time, those with fire in them in turn
  plants() {
    const g = this.game, F = g.fire, C = g.chunks, keys = new Set(), P = g.player.pos;
    for (const b of F.burning.values()) if (b.pr && Math.abs(b.x - P.x) < 220 && Math.abs(b.z - P.z) < 220) for (const s of [-CELL, CELL]) for (const q of [-CELL, CELL]) keys.add(C.key(Math.floor((b.x + s * 0.5) / 80), Math.floor((b.z + q * 0.5) / 80)));
    const L = [...keys].map((k) => C.chunks.get(k)).filter((c) => c?.state === 'ready'); if (!L.length) return;
    const c = L[this.row++ % L.length]; C.blacken(c, F); let any = false;
    for (const t in c.data.inst) {
      if (NEVER.has(t) || ROCKS.includes(t)) continue; // (posts and dead timber are blackened when the fire is by: chunks.js charInChunk)
      const it = c.data.inst[t], m = it.m, tree = TREES.includes(t);
      for (let o = 0; o < m.length; o += 16) {
        if (m[o + 15] !== 1) continue; // (gone, or burnt already)
        const x = m[o + 12], z = m[o + 14], b = F.burning.get(cellIndex(x, z)); if (!b || !F.burntAt(x, z)) continue;
        this.catch(c, t, it, o, b, tree); any = true;
      }
    }
    for (const o of c.interact || []) if (o.kind === 'pickup' && !NEVER.has(o.item) && o.src[o.index * 16 + 15] !== 0 && F.burning.has(cellIndex(o.x, o.z)) && F.burntAt(o.x, o.z)) { C.hidePickup(o); any = true; }
    if (any) C.dirty(c);
  }
  catch(c, t, it, o, b, tree) {
    const m = it.m, x = m[o + 12], y = m[o + 13], z = m[o + 14], s = Math.abs(m[o + 5]), D = this.game.chunks.flora.dims[t], H = Math.max(0.3, (D?.h || 0.6) * s), seed = m[o + 7], to = burnt(t, (b.top || b.flame) * 32, seed), C = this.game.chunks;
    m[o + 15] = 1.02;
    const under = UNDER.includes(t);
    if (!tree && !under) { m.fill(0, o, o + 16); if (H > 0.6 && seed < 0.3) this.light({ x, y, z, h: H * 1.4, w: 0.25, life: 3 + seed * 4, kW: 30 }); return; } // (the ferns and grass go in a breath)
    const torch = tree && to > 0.6, gone = () => m[o + 15] === 0, set = (v) => { m[o + 15] = 1 + v; C.dirty(c); }; // (gone: felled, or swept off, while it burned)
    if (tree && !torch) { set(to); return; }
    let last = 0; const on = (u) => { const v = to * smoothstep(0.05, 0.75, u); if (v - last > 0.06 || u >= 1) { last = v; set(u >= 1 ? to : Math.max(0.02, v)); } };
    this.light(torch ? { x, y: y + H * 0.12, z, h: H * 0.95, w: Math.max(0.8, (D?.r || 2) * s * 0.5), n: 7, life: 22 + seed * 25, kW: 2500, tree: true, on, gone } : { x, y, z, h: Math.min(5, H * 1.5 + 0.4), w: Math.max(0.3, (D?.r || 0.6) * s * 0.6), n: 3, life: 8 + seed * 10 + H * 3, kW: 80 * H, on, gone });
  }

  // ---------------------------------------------------------------- what was built
  // the front's heat on every building in reach of it, and the burning ones' on each other
  built(dt) {
    const g = this.game, F = g.fire, near = new Map();
    for (const L of F.line) {
      const h = Math.max(L.h0, L.h1), r = 3 + h * 3.5; if (h < 0.25) continue;
      g.structures?.near((L.x0 + L.x1) / 2, (L.z0 + L.z1) / 2, r, (S) => { let A = near.get(S); if (!A) near.set(S, (A = [])); A.push(L); });
      // embers off it: down the wind, onto whatever is there
      if (h > 0.8 && Math.random() < dt * 0.006 * Math.min(8, h)) { const w = F.nearestCell || {}, u = Math.hypot(w.wx || 0, w.wz || 0); if (u > 0.2) { const d = 4 + Math.random() * Math.random() * 14 * u * MS * Math.min(3, h) / 3; F.brands.push([(L.x0 + L.x1) / 2 + w.wx / u * d + (Math.random() - 0.5) * d * 0.5, (L.z0 + L.z1) / 2 + w.wz / u * d + (Math.random() - 0.5) * d * 0.5]); } }
    }
    // and embers: a building within a long stone's throw down the wind of tall flames has them coming down on it all the while, yard or no yard
    const sw = F.nearestCell, u = Math.hypot(sw?.wx || 0, sw?.wz || 0), hi = F.line.filter((L) => Math.max(L.h0, L.h1) > 0.8);
    if (hi.length && u > 0.1) for (let i = 0; i < 6; i++) {
      const L = hi[Math.floor(Math.random() * hi.length)], h = Math.min(8, Math.max(L.h0, L.h1)), ux = sw.wx / u, uz = sw.wz / u;
      g.structures?.near(L.x0 + ux * 28, L.z0 + uz * 28, 34, (S) => { const dx = S.center.x - L.x0, dz = S.center.z - L.z0, d = Math.max(0, Math.hypot(dx, dz) - S.radius); if (dx * ux + dz * uz < -S.radius || Math.random() > dt * 0.012 * h * Math.exp(-d / 28)) return; const a = Math.random() * 6.283, r = S.radius * 0.8 * Math.sqrt(Math.random()); F.brands.push([S.center.x + Math.cos(a) * r, S.center.z + Math.sin(a) * r]); });
    }
    for (const [S, A] of near) {
      S.prepare(); const c = S.center; if (A.length > 24) A.sort((a, b) => Math.hypot(a.x0 - c.x, a.z0 - c.z) - Math.hypot(b.x0 - c.x, b.z0 - c.z)).length = 24;
      const pts = A.map((L) => { const x = (L.x0 + L.x1) / 2, z = (L.z0 + L.z1) / 2, h = Math.max(L.h0, L.h1), l = Math.hypot(L.x1 - L.x0, L.z1 - L.z0), y = F.foot(x, z); return { h, l, a: S.toLocal(new THREE.Vector3(L.x0, y, L.z0)), b: S.toLocal(new THREE.Vector3(L.x1, y, L.z1)) }; });
      for (const m of S.members) {
        const fuel = SMATS[m.mat]?.fuel ?? 0; if (m.state !== STANDING || m.burn > 0 || fuel <= 0.05) continue;
        let q = 0;
        for (const L of pts) { // (the piece of the front nearest it, and the height on the flames nearest it)
          const dx = L.b.x - L.a.x, dz = L.b.z - L.a.z, t = clamp(((m.obb.c.x - L.a.x) * dx + (m.obb.c.z - L.a.z) * dz) / (dx * dx + dz * dz + 1e-3), 0, 1), y0 = L.a.y + (L.b.y - L.a.y) * t;
          _p.set(L.a.x + dx * t, clamp(m.obb.c.y, y0, y0 + L.h), L.a.z + dz * t); const d = obbDist(m.obb, _p);
          q += 55 * Math.min(1, L.h * 0.5) * Math.min(1, L.h * (L.l + 0.5) / (Math.PI * (d * d + 0.25 * L.h * L.h + 0.1)));
        }
        this.warm(S, m, q, dt, 'wildfire');
      }
    }
    // a house burning beside another, a tree against a wall
    for (const [S] of g.houseFire.burning) g.structures.near(S.center.x, S.center.z, S.radius + 10, (T) => {
      if (T === S) return; T.prepare(); const hot = g.houseFire.hot.filter((o) => o.S === S && Math.hypot(o.p.x - T.center.x, o.p.z - T.center.z) < T.radius + 12).slice(0, 40).map((o) => ({ kW: o.kW, p: T.toLocal(o.p, new THREE.Vector3()) })); if (!hot.length) return;
      for (const m of T.members) { if (m.state !== STANDING || m.burn > 0) continue; let q = 0; for (const o of hot) q += o.kW * QK / (obbDist(m.obb, o.p) ** 2 + 0.3); this.warm(T, m, q, dt, 'spread'); }
    });
    for (const o of this.items) if (o.kW > 60 && o.t < o.life * 0.7) g.structures?.near(o.x, o.z, 2 + o.h, (S) => { S.prepare(); _v.set(o.x, 0, o.z); for (const m of S.members) { if (m.state !== STANDING || m.burn > 0) continue; _p.set(o.x, clamp(S.toWorld(_v.copy(m.obb.c)).y, o.y, o.y + o.h), o.z); const d = Math.max(0, obbDist(m.obb, S.toLocal(_p, _p)) - o.w * 0.5); this.warm(S, m, o.kW * QK * this.power(o) / (d * d + 0.3), dt, 'wildfire'); } });
    this.embers();
  }
  // so much heat on a member of a building for so long. It takes when it has had enough: dry old boards in the flames, a quarter of a minute
  warm(S, m, q, dt, why) {
    const fuel = SMATS[m.mat]?.fuel ?? 0; if (q < TOOK * 0.6 || fuel <= 0.05) return;
    const rain = this.game.env.weather.rain, dry = (1 - Math.min(0.95, m.wet || 0)) ** 2 * (1 - Math.min(0.9, rain)); // (soaked, it has all that to boil off first)
    const now = this.game.time; if (m.heat && m.warmed) m.heat *= Math.pow(0.5, Math.max(0, now - m.warmed - 4) / 120); m.warmed = now; // (left alone it cools: half in two minutes)
    m.heat = (m.heat || 0) + dt * (Math.min(60, q) - TOOK * 0.6) / 90 * fuel * dry * (0.6 + (m.wx || 0) * 0.7) / Math.sqrt(1 + (m.mass || 10) / 60);
    if (m.heat > 1) this.game.houseFire.ignite(S, m, why);
  }
  // the embers that have come down since: a roof, a deck, a stair takes one now and then
  embers() {
    const g = this.game, L = g.fire.brands.splice(0, 40); g.fire.brands.length = 0;
    for (const [x, z] of L) g.structures?.near(x, z, 1.5, (S) => {
      S.prepare(); const lp = S.toLocal(_v.set(x, 0, z)), at = S.members.filter((m) => m.state === STANDING && !(m.burn > 0) && (SMATS[m.mat]?.fuel ?? 0) > 0.3 && obbDist(m.obb, _p.set(lp.x, m.obb.c.y, lp.z)) < 0.2); if (!at.length) return;
      const m = at.reduce((a, b) => (b.obb.c.y > a.obb.c.y ? b : a)); if (Math.random() < 0.3 * (m.mat === 'shake' ? 1.6 : 0.8) * (0.4 + (m.wx || 0)) * (1 - Math.min(1, (m.wet || 0) * 2 + g.env.weather.rain * 3)) * g.env.drynessAt(x, z)) g.houseFire.ignite(S, m, 'ember');
    });
  }

  // ---------------------------------------------------------------- poles, and what you have put up yourself
  things() {
    const g = this.game, F = g.fire, again = (x, z) => this.again.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.3), over = (x, z) => (F.state[cellIndex(x, z)] === 1 && F.burntAt(x, z)) || again(x, z), at = (x, z) => F.burning.get(cellIndex(x, z)), once = (o) => { if (this.busy.has(o)) return false; this.busy.add(o); return true; };
    // (what is set down on a floor is over the heads of the flames on the ground, till they are as high as it is or the boards by it are burning)
    const hot = g.houseFire.hot, got = (o) => (over(o.x, o.z) && (again(o.x, o.z) || (o.y ?? -1e9) - groundAt(o.x, o.z) < Math.max(1, at(o.x, o.z)?.flame || 0))) || (o.y != null && hot.some((h) => Math.hypot(h.p.x - o.x, h.p.y - o.y, h.p.z - o.z) < 1.1));
    for (const p of g.poles?.list || []) {
      if (p.wood <= 0 || p.burned || !over(p.x, p.z) || this.busy.has(p)) continue;
      const top = at(p.x, p.z)?.top || 0; if (!again(p.x, p.z) && (top < 0.7 || clearOf(p.x, p.z) > 0.25 + top * 0.3)) { p.burned = !p.down; continue; } // (a low fire goes by it, and only blacks it)
      once(p); const D = p.down;
      if (D) { const L = p.h * 0.5; this.light({ key: p, x: p.x + D.fx * L, y: groundAt(p.x + D.fx * L, p.z + D.fz * L), z: p.z + D.fz * L, h: 1.2, w: p.h * 0.3, n: 6, life: 200, kW: 300, done: () => { p.wood = 0; if (p.mesh) p.mesh.visible = false; g.poles.unstring(p); } }); }
      else this.light({ key: p, x: p.x, y: p.y, z: p.z, h: 2.4, w: 0.3, n: 3, life: 90 + clearOf(p.z, p.x) * 90, kW: 150, done: () => { p.burned = true; const w = g.windVec, l = Math.hypot(w.x, w.z) || 1; g.poles.burnt?.(p, w.x / l, w.z / l); } });
    }
    for (const L of [...(g.leanBuilt || [])]) if (got(L) && once(L)) { this.say(L, 'The fire has your lean-to.'); this.light({ key: L, x: L.x, y: L.y, z: L.z, h: 3, w: 1.2, n: 6, life: 45, kW: 900, done: () => g.dropLeanTo(L) }); }
    for (const p of [...g.work.piles]) if (got(p) && once(p)) { this.say(p, 'Your woodpile has caught.'); this.light({ key: p, x: p.x, y: p.y, z: p.z, h: 1.4, w: 0.6, n: 4, life: 60 + p.n * 14, kW: 60 + p.n * 8, done: () => { const i = g.work.piles.indexOf(p); if (i < 0) return; g.interactables.remove(p.io); p.mesh.visible = false; g.work.piles.splice(i, 1); } }); }
    for (const r of [...g.forage.racks]) if (got(r) && once(r)) this.light({ key: r, x: r.x, y: r.y, z: r.z, h: 1.6, w: 0.6, n: 3, life: 25, kW: 60, done: () => { if (g.forage.racks.includes(r)) g.forage.removeRack(r); } });
    for (const s of [...g.snares]) if (got(s)) { g.snares.splice(g.snares.indexOf(s), 1); s.mesh && g.scene.remove(s.mesh); g.interactables.query(s.x, s.z, 1.5, (o) => { if (o.snare === s) this.took = o; }); if (this.took) { g.interactables.remove(this.took); this.took = null; } }
    // trees that were down before it came
    for (const [, L] of g.aftermath.live) { const m = L.mesh, c = m?.instanceColor; if (!c || L.charred || F.state[cellIndex(L.ev.x, L.ev.z)] !== 1 || !over(L.ev.x, L.ev.z)) continue; L.charred = true; const e = L.ev, r = 5; if (m.instanceMatrix) { m.instanceMatrix.array[15] = 1.9; m.instanceMatrix.needsUpdate = true; } this.light({ x: e.x + e.fx * r, y: groundAt(e.x + e.fx * r, e.z + e.fz * r), z: e.z + e.fz * r, h: 1.6, w: 3, n: 6, life: 80, kW: 400 }); }
    this.again = [];
  }
  // what of yours, and what poles, were alight as you saved: lit again when you come back, or the fire would have let them off
  toJSON() { return this.items.filter((o) => o.key).map((o) => [+o.key.x.toFixed(2), +o.key.z.toFixed(2)]); }
  fromJSON(d) { this.again = d || []; }
  say(o, s) { const P = this.game.player.pos; if (Math.hypot(o.x - P.x, o.z - P.z) < 60) this.game.toast?.(s); }

  // ---------------------------------------------------------------- what it gives off
  // all the heat there is at a point, kW/m². y: its height (your chest). inside: the room you are in, if you are in one, or 'cave' (walls keep out most of what is beyond them)
  heat(x, y, z, inside = null) {
    const g = this.game; let q = 0, out = 0;
    for (const f of g.fires) { if (f.burn <= 0 && !(f.coal > 0.05)) continue; const d2 = (f.x - x) ** 2 + (f.y + 0.4 - y) ** 2 * 0.4 + (f.z - z) ** 2; if (d2 > 900) continue; const v = fireKW(f) * QK / (d2 + 0.35); if (!inside || (inside === 'cave' ? d2 < 200 : g.inside([inside], f.x, f.z, f.y))) q += v; else out += v; }
    const H = g.houseFire?.hot || []; let own = null; if (inside && inside !== 'cave' && H.length) own = g.houseFire.roomAt(x, z, y)?.S || null;
    for (const o of H) { const d2 = (o.p.x - x) ** 2 + (o.p.y - y) ** 2 + (o.p.z - z) ** 2; if (d2 > 14400) continue; const v = o.kW * QK / (d2 + 0.3); if (!inside || o.S === own) q += v; else out += v; }
    for (const o of this.items) { const y1 = clamp(y, o.y, o.y + o.h), d2 = (o.x - x) ** 2 + (y1 - y) ** 2 + (o.z - z) ** 2; if (d2 < 10000) out += o.kW * QK * this.power(o) / (d2 + 0.3 + o.w * o.w * 0.5); }
    for (const s of g.tools?.spots || []) out += 8 * QK / ((s.x - x) ** 2 + (s.z - z) ** 2 + 0.3);
    if (g.fire.line.length) out += g.fire.heatAt(x, z, y);
    return Math.min(90, q + out * (!inside ? 1 : inside.open ? 0.7 : 0.12)); // (open: a fire tower's cab, walled only to the waist)
  }
  draw() {
    const S = this.game.flames?.sheet('things'), g = this.game; if (!S) return; S.begin(); const P = g.player.pos; this.lights = [];
    for (const o of this.items) {
      const k = this.power(o), n = o.n || 2; if (k < 0.03) continue; const h = o.h * (0.35 + 0.65 * k);
      for (let i = 0; i < n; i++) { const a = i * 2.4 + o.seed * 6, r = i ? o.w * Math.sqrt(i / n) : 0, up = o.tree ? (i / n) * h * 0.55 : 0, hh = (o.tree ? h * 0.55 : h) * (1 - 0.35 * ((i * 0.618 + o.seed) % 1)); S.add(o.x + Math.cos(a) * r * (o.tree ? 1 - up / h * 0.6 : 1), o.y + up - 0.04, o.z + Math.sin(a) * r * (o.tree ? 1 - up / h * 0.6 : 1), hh, Math.max(0.35, hh * (o.tree ? 0.55 : 0.75)), (o.seed + i * 0.37) % 1, k); }
      if (o.h > 1 && Math.random() < 0.05 * k * Math.min(6, o.h) && Math.hypot(o.x - P.x, o.z - P.z) < 150) g.flames.spark(o.x, o.y + h * 0.6, o.z, o.w);
      if (o.h > 1.2) this.lights.push({ pos: new THREE.Vector3(o.x, o.y + h * 0.5, o.z), color: new THREE.Color(1, 0.47, 0.16), intensity: Math.min(90, 10 + o.h * 6) * k, flicker: 0.35, range: 14 + o.h * 3 });
    }
    g.houseFire?.flame(S);
    S.end();
  }
}
// How warm that feels, against a campfire: 0 nothing, about 0.7 sat a couple of metres from one, 1 as near as you would want to be.
// (what the skin makes of heat goes as its logarithm: a big fire is felt from a long way off, without a small one being nothing)
export const feel = (q) => (q > 0.011 ? clamp(0.9 + 0.2 * Math.log(q), 0, 1.25) : 0);
export const HURTS = 2.5; // kW/m² bare skin can't stand for long
