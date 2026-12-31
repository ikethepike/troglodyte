import * as THREE from 'three';
import { C } from './kit.js';
import { mulberry32 } from '../../util/noise.js';
import { groundAt } from '../worldgen.js';
import { obbFromMatrix, obbAabb, obbContainsXZ } from './obb.js';

// ------------------------------------------------------------------ what things were kept in
// The trunk at the foot of the bed, the pie safe in the kitchen, the teacher's desk: whatever can be searched is a
// thing you can see, and what you search is that thing (its own box: game/aim.js), not a spot in the air near it.
// Each is a member or two of the building it stands in (a carcass, and its lid, doors or drawer): it burns and is
// carried off with it, and when it has been searched it stands open. A handle (H) keeps the parts together:
//   H.obb    its box, in the building's own space;  H.world() the same in the world, wherever it has got to
//   H.open() lid up, doors back, drawer out: what was in it gone
// Every one is modelled facing +z, its foot at y = 0, and turned by rot.

const tint = (c, k) => c.map((v) => Math.min(1, v * k));
const IRON = [0.24, 0.22, 0.2], BRASS = [0.52, 0.42, 0.22], LEATHER = [0.3, 0.19, 0.12], INSIDE = [0.2, 0.15, 0.11], TIN = [0.5, 0.52, 0.52], JAR = [[0.36, 0.45, 0.42], [0.55, 0.5, 0.36], [0.5, 0.26, 0.16]];
// how wide, high and deep each is, and how much room its lid wants behind it
export const SIZE = {
  trunk: { w: 0.92, h: 0.54, d: 0.5, gap: 0.16 }, chest: { w: 0.8, h: 0.44, d: 0.44, gap: 0.06 }, crate: { w: 0.62, h: 0.42, d: 0.44, gap: 0.06 },
  box: { w: 0.4, h: 0.24, d: 0.26, gap: 0 }, cupboard: { w: 1.0, h: 1.65, d: 0.42, gap: 0.02 }, desk: { w: 1.3, h: 0.77, d: 0.62, gap: 0 },
  counter: { w: 2.6, h: 0.98, d: 0.6, gap: 0 }, workbench: { w: 1.6, h: 0.88, d: 0.6, gap: 0.03 }, larder: { w: 1.2, h: 1.65, d: 0.3, gap: 0.02 },
  pulpit: { w: 0.72, h: 1.16, d: 0.55, gap: 0 }, pack: { w: 0.46, h: 0.56, d: 0.36, gap: 0 }, pot: { w: 0.4, h: 0.3, d: 0.4, gap: 0 },
};

export function stash(b, kind, x, y, z, rot = 0, o = {}) {
  const S0 = SIZE[kind], w = o.w ?? S0.w, h = o.h ?? S0.h, d = o.d ?? S0.d, W = o.col || C.board;
  const rnd = mulberry32((Math.floor((b.x + x) * 911) ^ Math.floor((b.z + z) * 577)) >>> 0); // (its own chance: the house round it is built as it was)
  const base = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z), at = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyMatrix4(base);
  const H = { kind, x, y, z, rot, w, h, d, S: null, members: [], opened: false, obb: obbFromMatrix(w, h, d, base.clone().multiply(new THREE.Matrix4().makeTranslation(0, h / 2, 0))), world, open, get there() { return !!this.body && this.body.state !== 2; } };
  const e = new THREE.Euler(), local = (lx, ly, lz, rx, ry, rz) => base.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(e.set(rx, ry, rz)).setPosition(lx, ly, lz));
  const bx = (sx, sy, sz, lx, ly, lz, col, rx = 0, ry = 0, rz = 0) => b.geom(new THREE.BoxGeometry(sx, sy, sz), col, local(lx, ly, lz, rx, ry, rz), 0.06);
  const cy = (rt, rb, l, lx, ly, lz, col, rx = 0, ry = 0, rz = 0, seg = 9) => b.geom(new THREE.CylinderGeometry(rt, rb, l, seg), col, local(lx, ly, lz, rx, ry, rz), 0.06);
  // a member of it; `move` is what becomes of it when it is searched
  const part = (mat, fn, move = null) => {
    b.member({ mat, kind: 'stash', layer: 'content', fill: 0.35 }, fn);
    const g = b.parts[b.parts.length - 1], u = g.userData;
    u.sound = true; u.stash = { H, move };
    if (o.plain) { u.kind = 'stash'; u.layer = 'content'; delete u.meta; } // (among parts made the old way, that say only a colour: landmarks.js buildLookout)
    return g;
  };
  const body = (mat, fn) => { const g = part(mat, fn); g.userData.obb = { c: H.obb.c.clone(), u: H.obb.u.map((v) => v.clone()), h: H.obb.h.slice() }; if (o.solid !== false) b.solid([b.collideBox(x, z, w / 2, d / 2, rot, b.y + y, b.y + y + h)]); return g; };
  const turn = (px, py, pz, ax, ang) => ({ p: at(px, py, pz), ax: new THREE.Vector3(...ax).transformDirection(base), ang }), slide = (dx, dy, dz) => ({ by: at(dx, dy, dz).sub(at(0, 0, 0)) }), TAKEN = { gone: true };
  // four walls and a bottom, open at the top, dark within
  const well = (hh, t, col) => { bx(w, hh, t, 0, hh / 2, d / 2 - t / 2, col); bx(w, hh, t, 0, hh / 2, -d / 2 + t / 2, col); for (const s of [-1, 1]) bx(t, hh, d - 2 * t, s * (w / 2 - t / 2), hh / 2, 0, tint(col, 0.94)); bx(w - 2 * t, 0.03, d - 2 * t, 0, 0.05, 0, INSIDE); };

  if (kind === 'trunk') {
    // a dome-top trunk: canvas-brown boards, hardwood slats, iron at every corner, a strap handle at each end
    const hb = h - 0.17, col = o.col || [[0.33, 0.23, 0.15], [0.27, 0.25, 0.2], [0.36, 0.2, 0.14]][Math.floor(rnd() * 3)], slat = [0.52, 0.39, 0.25];
    body('board', () => {
      well(hb, 0.025, col);
      for (const s of [-1, 1]) for (const yy of [0.035, hb - 0.03]) bx(w + 0.02, 0.045, 0.016, 0, yy, s * (d / 2 + 0.006), slat);
      for (const lx of [-0.27, 0, 0.27]) bx(0.045, hb - 0.09, 0.014, lx * w, hb / 2, d / 2 + 0.005, slat);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) { bx(0.06, hb, 0.012, sx * (w / 2 - 0.025), hb / 2, sz * (d / 2 + 0.012), IRON); bx(0.012, hb, 0.06, sx * (w / 2 + 0.006), hb / 2, sz * (d / 2 - 0.025), IRON); }
        bx(0.014, 0.045, d - 0.1, sx * (w / 2 + 0.005), 0.035, 0, slat);
        bx(0.02, 0.035, 0.2, sx * (w / 2 + 0.024), hb * 0.62, 0, LEATHER); for (const sz of [-0.1, 0.1]) bx(0.024, 0.06, 0.035, sx * (w / 2 + 0.01), hb * 0.62, sz, IRON);
      }
      bx(0.11, 0.1, 0.014, 0, hb - 0.075, d / 2 + 0.017, BRASS); bx(0.018, 0.03, 0.008, 0, hb - 0.085, d / 2 + 0.026, INSIDE);
    });
    part('board', () => {
      const R = 0.11, n = 6, half = d / 2, pt = (k) => { const a = Math.PI * (k / n); return [hb + 0.05 + Math.sin(a) * R, Math.cos(a) * half]; };
      bx(w, 0.05, 0.022, 0, hb + 0.025, half - 0.011, col); bx(w, 0.05, 0.022, 0, hb + 0.025, -half + 0.011, col); for (const s of [-1, 1]) bx(0.022, 0.05, d, s * (w / 2 - 0.011), hb + 0.025, 0, col);
      bx(w - 0.05, 0.008, d - 0.05, 0, hb + 0.03, 0, C.paper); // (the lining)
      for (let k = 0; k < n; k++) {
        const [y0, z0] = pt(k), [y1, z1] = pt(k + 1), l = Math.hypot(y1 - y0, z1 - z0), a = Math.atan2(y0 - y1, z0 - z1), ym = (y0 + y1) / 2, zm = (z0 + z1) / 2;
        bx(w, 0.018, l + 0.012, 0, ym, zm, tint(col, 0.94 + (k % 2) * 0.1), -a);
        for (const lx of [-w / 2 + 0.03, w / 2 - 0.03]) bx(0.06, 0.024, l + 0.016, lx, ym + 0.003, zm, IRON, -a);
        for (const lx of [-0.27, 0.27]) bx(0.045, 0.026, l + 0.016, lx * w, ym + 0.004, zm, slat, -a);
        for (const s of [-1, 1]) { const top = Math.min(y0, y1) + 0.004; bx(0.018, top - hb - 0.03, Math.abs(z1 - z0), s * (w / 2 - 0.012), (top + hb + 0.03) / 2, zm, tint(col, 0.9)); }
      }
      bx(0.05, 0.1, 0.012, 0, hb + 0.01, half + 0.027, BRASS); // (the hasp)
    }, turn(0, hb + 0.01, -d / 2, [1, 0, 0], -1.4));
  } else if (kind === 'chest' || kind === 'crate' || kind === 'box') {
    const crate = kind === 'crate', box = kind === 'box', lid = crate ? 0.03 : 0.045, hb = h - lid, col = o.col || (crate ? [0.56, 0.44, 0.3] : box ? [0.42, 0.47, 0.42] : [0.33, 0.34, 0.24]);
    body('board', () => {
      if (crate) {
        // slats nailed to corner posts, a finger's gap between; dark within
        bx(w - 0.05, 0.03, d - 0.05, 0, 0.03, 0, INSIDE); const n = 3, sh = hb / n;
        for (let k = 0; k < n; k++) { const yy = (k + 0.5) * sh, c = () => tint(col, 0.85 + rnd() * 0.25); for (const s of [-1, 1]) { bx(w, sh - 0.022, 0.02, 0, yy, s * (d / 2 - 0.01), c()); bx(0.02, sh - 0.022, d - 0.04, s * (w / 2 - 0.01), yy, 0, c()); } }
        for (const s of [-1, 1]) { bx(w - 0.05, hb - 0.03, 0.008, 0, hb / 2, s * (d / 2 - 0.026), INSIDE); bx(0.008, hb - 0.03, d - 0.05, s * (w / 2 - 0.026), hb / 2, 0, INSIDE); for (const t of [-1, 1]) bx(0.05, hb, 0.02, s * (w / 2 - 0.04), hb / 2, t * (d / 2 + 0.008), tint(col, 0.8)); }
        bx(w * 0.36, 0.05, 0.004, 0, hb * 0.5, d / 2 + 0.001, [0.22, 0.13, 0.1]); // (what it once held, stencilled)
      } else {
        well(hb, box ? 0.012 : 0.022, col); const t = box ? 0.022 : 0.045, ir = box ? tint(col, 0.6) : IRON;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) { bx(t, hb, 0.01, sx * (w / 2 - t / 2), hb / 2, sz * (d / 2 + 0.004), ir); bx(0.01, hb, t, sx * (w / 2 + 0.004), hb / 2, sz * (d / 2 - t / 2), ir); }
        if (!box) { for (const s of [-1, 1]) { bx(0.035, 0.05, d - 0.02, s * w * 0.32, 0.0, 0, tint(col, 0.6)); cy(0.012, 0.012, 0.17, s * (w / 2 + 0.03), hb * 0.6, 0, [0.5, 0.42, 0.3], Math.PI / 2); bx(0.03, 0.05, 0.22, s * (w / 2 + 0.008), hb * 0.68, 0, tint(col, 0.75)); } bx(w * 0.3, 0.045, 0.004, -w * 0.2, hb * 0.55, d / 2 + 0.002, [0.6, 0.58, 0.48]); }
        bx(box ? 0.04 : 0.07, box ? 0.05 : 0.08, 0.012, 0, hb - 0.045, d / 2 + 0.006, BRASS);
      }
    });
    part('board', () => {
      if (crate) { const n = 4; for (let k = 0; k < n; k++) bx(w + 0.01, 0.018, d / n - 0.008, 0, hb + 0.009, -d / 2 + (k + 0.5) * d / n, tint(col, 0.85 + rnd() * 0.28)); for (const s of [-1, 1]) bx(0.05, 0.016, d - 0.03, s * w * 0.36, hb + 0.024, 0, tint(col, 0.8)); }
      else {
        bx(w + 0.02, lid, d + 0.02, 0, hb + lid / 2, 0, tint(col, 1.08)); bx(w - 0.05, 0.004, d - 0.05, 0, hb - 0.001, 0, tint(col, 0.6));
        if (!box) for (const s of [-1, 1]) bx(0.045, lid + 0.008, d + 0.03, s * w * 0.32, hb + lid / 2, 0, IRON); else bx(0.12, 0.018, 0.018, 0, h + 0.012, 0, IRON);
        bx(box ? 0.022 : 0.035, 0.07, 0.01, 0, hb - 0.01, d / 2 + 0.017, BRASS);
      }
    }, turn(0, hb, -d / 2, [1, 0, 0], -1.5));
  } else if (kind === 'cupboard') {
    // a pie safe: a tall press on legs, a drawer, and two doors with punched tin in them to let the air through
    const col = o.col || [[0.44, 0.31, 0.2], [0.42, 0.47, 0.42], [0.55, 0.45, 0.3]][Math.floor(rnd() * 3)], t = 0.025, y0 = 0.16, yd = h - 0.27, dz = d / 2;
    body('board', () => {
      for (const s of [-1, 1]) { bx(t, h - 0.05, d - 0.02, s * (w / 2 - t / 2), (h - 0.05) / 2, 0, tint(col, 0.92)); bx(0.05, h - 0.05, 0.03, s * (w / 2 - 0.025), (h - 0.05) / 2, dz - 0.025, col); }
      bx(w - 0.02, h - y0, 0.015, 0, (h + y0) / 2 - 0.02, -dz + 0.012, tint(col, 0.6)); bx(w - 0.05, 0.025, d - 0.05, 0, y0, 0, tint(col, 0.8)); bx(w - 0.1, 0.05, 0.02, 0, y0 - 0.01, dz - 0.03, col);
      for (const yy of [y0 + (yd - y0) * 0.36, y0 + (yd - y0) * 0.7]) bx(w - 0.05, 0.02, d - 0.09, 0, yy, -0.01, tint(col, 0.75));
      bx(w - 0.1, 0.03, 0.03, 0, yd + 0.012, dz - 0.025, col); bx(w - 0.13, 0.17, 0.022, 0, yd + 0.118, dz - 0.016, tint(col, 1.06)); for (const s of w > 0.8 ? [-1, 1] : [0]) cy(0.018, 0.014, 0.03, s * w * 0.2, yd + 0.118, dz + 0.004, INSIDE, Math.PI / 2, 0, 0, 7); // (the drawer)
      bx(w + 0.05, 0.03, d + 0.03, 0, h - 0.035, 0.0, tint(col, 1.02)); bx(w + 0.02, 0.03, d, 0, h - 0.065, 0, tint(col, 0.9)); bx(w - 0.02, 0.022, d - 0.02, 0, h - 0.011, 0, tint(col, 0.85));
      // what nobody would carry off: a stack of plates, a crock
      const yy = y0 + (yd - y0) * 0.7 + 0.01; for (let k = 0; k < 4; k++) cy(0.09, 0.07, 0.012, -w * 0.22, yy + 0.008 + k * 0.014, -0.03, [0.72, 0.7, 0.64]); cy(0.075, 0.085, 0.17, w * 0.24, y0 + 0.1, -0.04, [0.58, 0.53, 0.44]);
    });
    part('glass', () => { let n = 0; for (const yy of [y0 + (yd - y0) * 0.36, y0 + (yd - y0) * 0.7]) for (let k = 0; k < 4; k++) if (rnd() < 0.6 || !n) { n++; const lx = (yy > 0.8 ? 0.02 : -w * 0.36) + k * w * (yy > 0.8 ? 0.13 : 0.23); cy(0.042, 0.045, 0.15, lx, yy + 0.085, 0.03, JAR[Math.floor(rnd() * 3)], 0, 0, 0, 7); cy(0.036, 0.036, 0.02, lx, yy + 0.17, 0.03, TIN, 0, 0, 0, 7); } }, TAKEN);
    for (const s of [-1, 1]) {
      const wd = w / 2 - 0.053, cx = s * (wd / 2 + 0.002), hd = yd - y0 - 0.03, ym = y0 + 0.015 + hd / 2, z1 = dz - 0.002, fr = 0.055, c2 = tint(col, 1.04);
      part('board', () => {
        for (const q of [-1, 1]) bx(fr, hd, 0.022, cx + q * (wd / 2 - fr / 2), ym, z1, c2); for (const q of [-1, 0, 1]) bx(wd - 2 * fr, fr, 0.02, cx, ym + q * (hd / 2 - fr / 2), z1, c2);
        const ph = (hd - 3 * fr) / 2;
        for (const q of [-1, 1]) { // the tin, a star punched in it
          const yy = ym + q * (ph / 2 + fr / 2); bx(wd - 2 * fr + 0.01, ph + 0.01, 0.006, cx, yy, z1 - 0.002, TIN);
          const r = Math.min(wd - 2 * fr, ph) * 0.36; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, q2 = k % 2 ? 0.55 : 1; bx(0.014, 0.014, 0.003, cx + Math.cos(a) * r * q2, yy + Math.sin(a) * r * q2, z1 + 0.003, INSIDE, 0, 0, a); } bx(0.02, 0.02, 0.003, cx, yy, z1 + 0.003, INSIDE, 0, 0, Math.PI / 4);
        }
        cy(0.016, 0.012, 0.028, cx - s * (wd / 2 - fr / 2), ym + 0.03, z1 + 0.024, INSIDE, Math.PI / 2, 0, 0, 7);
      }, turn(s * (w / 2 - 0.05), 0, z1 + 0.011, [0, 1, 0], s * (1.75 + rnd() * 0.2)));
    }
  } else if (kind === 'desk') {
    // a teacher's desk: two pedestals of drawers and a kneehole; the drawers are on the side you sit at (+z)
    const col = o.col || [0.42, 0.29, 0.18], pw = 0.36, px = w / 2 - pw / 2 - 0.03, dh = (h - 0.16) / 3;
    const front = (s, k, z) => { const yy = 0.1 + (k + 0.5) * dh; bx(pw - 0.05, dh - 0.022, 0.02, s * px, yy, z, tint(col, 1.1)); bx(0.09, 0.016, 0.022, s * px, yy + 0.01, z + 0.018, BRASS); };
    body('board', () => {
      bx(w, 0.035, d, 0, h - 0.0175, 0, tint(col, 1.12)); bx(w - 0.1, h - 0.22, 0.02, 0, h / 2 + 0.06, -d / 2 + 0.05, tint(col, 0.9));
      for (const s of [-1, 1]) { for (const q of [-1, 1]) bx(0.025, h - 0.1, d - 0.08, s * px + q * (pw / 2 - 0.0125), h / 2 + 0.01, 0, tint(col, 0.92)); bx(pw - 0.03, h - 0.12, 0.015, s * px, h / 2 + 0.02, d / 2 - 0.075, INSIDE); for (const q of [-1, 1]) for (const r of [-1, 1]) bx(0.045, 0.09, 0.045, s * px + q * (pw / 2 - 0.03), 0.045, r * (d / 2 - 0.07), tint(col, 0.75)); for (let k = 0; k < 3; k++) if (s < 0 || k < 2) front(s, k, d / 2 - 0.045); }
      bx(0.2, 0.03, 0.15, -0.1, h + 0.013, -0.05, [0.3, 0.16, 0.13], 0, 0.3); bx(0.17, 0.022, 0.13, -0.09, h + 0.038, -0.05, [0.2, 0.25, 0.3], 0, 0.1); // (two readers)
    });
    part('board', () => { const yy = 0.1 + 2.5 * dh; front(1, 2, d / 2 - 0.045); bx(pw - 0.06, 0.012, 0.4, px, yy - dh / 2 + 0.03, d / 2 - 0.26, INSIDE); for (const q of [-1, 1]) bx(0.012, dh - 0.06, 0.4, px + q * (pw / 2 - 0.036), yy, d / 2 - 0.26, tint(col, 0.8)); }, slide(0, 0, 0.26));
  } else if (kind === 'counter') {
    // a store counter: boarded in front, a worn top, and on the storekeeper's side (+z) shelves and the till
    const col = o.col || C.board, t = 0.03, hh = h - 0.05;
    body('board', () => {
      for (let k = 0, n = Math.round(w / 0.2); k < n; k++) bx(w / n - 0.004, hh, 0.022, -w / 2 + (k + 0.5) * w / n, hh / 2, -d / 2 + 0.011, tint(col, 0.82 + rnd() * 0.2));
      bx(w + 0.02, 0.1, 0.02, 0, 0.05, -d / 2 - 0.008, tint(col, 0.7)); bx(w + 0.1, 0.05, d + 0.1, 0, h - 0.025, 0, tint(col, 1.1));
      for (const lx of [-w / 2 + t / 2, -w / 6, w / 6, w / 2 - t / 2]) bx(t, hh, d - 0.03, lx, hh / 2, 0.01, tint(col, 0.85));
      bx(w - t, 0.02, d - 0.05, 0, 0.07, 0, tint(col, 0.7)); bx(w - t, 0.02, d - 0.05, 0, hh * 0.55, 0, tint(col, 0.75)); bx(w / 3 - t, 0.02, d - 0.06, 0, hh - 0.2, 0, tint(col, 0.7));
      for (const [lx, s] of [[-w * 0.36, 0.2], [w * 0.27, 0.24], [w * 0.41, 0.16]]) bx(s * 1.2, s, 0.24, lx, 0.08 + s / 2, -0.08, tint([0.6, 0.48, 0.32], 0.8 + rnd() * 0.3), 0, (rnd() - 0.5) * 0.4); // (cartons, mostly flat)
    });
    part('board', () => { bx(w / 3 - t - 0.01, 0.17, 0.022, 0, hh - 0.1, d / 2 - 0.02, tint(col, 1.1)); bx(0.1, 0.02, 0.025, 0, hh - 0.09, d / 2 + 0.002, BRASS); bx(w / 3 - 0.08, 0.012, 0.42, 0, hh - 0.175, d / 2 - 0.24, INSIDE); for (const s of [-1, 1]) bx(0.012, 0.13, 0.42, s * (w / 6 - 0.04), hh - 0.11, d / 2 - 0.24, tint(col, 0.8)); }, slide(0, 0, 0.24));
  } else if (kind === 'workbench') {
    const col = o.col || C.hewn, dh = 0.13;
    body('board', () => {
      for (let k = 0; k < 3; k++) bx(w, 0.07, d / 3 - 0.004, 0, h - 0.035, -d / 2 + (k + 0.5) * d / 3, tint(col, 0.9 + rnd() * 0.2));
      for (const sx of [-1, 1]) { for (const sz of [-1, 1]) bx(0.09, h - 0.07, 0.09, sx * (w / 2 - 0.08), (h - 0.07) / 2, sz * (d / 2 - 0.06), tint(col, 0.8)); bx(0.05, 0.09, d - 0.2, sx * (w / 2 - 0.08), 0.2, 0, tint(col, 0.75)); }
      bx(w - 0.2, 0.025, d - 0.12, 0, 0.255, 0, tint(col, 0.85)); bx(w - 0.24, 0.1, 0.025, 0, h - 0.13, -d / 2 + 0.05, tint(col, 0.8));
      bx(0.34, 0.22, 0.26, -w * 0.2, 0.38, -0.04, tint(C.board, 0.85), 0, 0.15); bx(0.28, 0.01, 0.2, -w * 0.2, 0.488, -0.04, INSIDE, 0, 0.15);
      bx(0.1, 0.09, 0.16, w / 2 - 0.2, h + 0.045, d / 2 - 0.06, IRON); bx(0.12, 0.1, 0.03, w / 2 - 0.2, h + 0.04, d / 2 + 0.05, IRON); cy(0.012, 0.012, 0.2, w / 2 - 0.2, h + 0.02, d / 2 + 0.09, IRON, 0, 0, 1.1, 6); // (the vise)
      for (const s of [-1, 1]) bx(0.025, dh + 0.02, d - 0.14, s * 0.27, h - 0.14, 0, tint(col, 0.75));
    });
    part('board', () => { bx(0.5, dh, 0.022, 0, h - 0.14, d / 2 - 0.05, tint(col, 1.08)); cy(0.02, 0.015, 0.03, 0, h - 0.14, d / 2 - 0.025, IRON, Math.PI / 2, 0, 0, 7); bx(0.47, 0.012, 0.38, 0, h - 0.195, d / 2 - 0.25, INSIDE); for (const s of [-1, 1]) bx(0.012, 0.1, 0.38, s * 0.235, h - 0.145, d / 2 - 0.25, tint(col, 0.8)); }, slide(0, 0, 0.24));
  } else if (kind === 'larder') {
    const col = o.col || C.board, ys = [0.12, 0.6, 1.08, h - 0.04];
    body('board', () => {
      for (const s of [-1, 1]) for (const q of [-1, 1]) bx(0.045, h, 0.045, s * (w / 2 - 0.0225), h / 2, q * (d / 2 - 0.0225), tint(col, 0.85));
      for (const yy of ys) bx(w, 0.028, d, 0, yy, 0, tint(col, 0.9 + rnd() * 0.2));
      cy(0.11, 0.13, 0.26, -w * 0.3, ys[0] + 0.145, 0, [0.58, 0.53, 0.44]); cy(0.1, 0.12, 0.22, -w * 0.05, ys[0] + 0.125, 0, [0.5, 0.42, 0.33]); bx(0.36, 0.16, 0.22, w * 0.26, ys[0] + 0.095, 0, tint([0.6, 0.48, 0.32], 0.8)); // (crocks, and a box of what were apples)
      for (let k = 0; k < 9; k++) if (rnd() < 0.5) cy(0.042, 0.045, 0.15, -w * 0.42 + k * w * 0.105, ys[2] + 0.09, -0.06, tint(JAR[0], 1.05), 0, 0, 0, 7); // (empties)
    });
    part('glass', () => { for (let k = 0; k < 9; k++) if (k < 3 || rnd() < 0.7) { const lx = -w * 0.42 + k * w * 0.105; cy(0.045, 0.047, 0.16, lx, ys[1] + 0.095, 0.03, JAR[Math.floor(rnd() * 3)], 0, 0, 0, 7); cy(0.038, 0.038, 0.02, lx, ys[1] + 0.185, 0.03, TIN, 0, 0, 0, 7); } }, TAKEN);
  } else if (kind === 'pulpit') {
    // its face to the people (+z); behind, a door, and the shelf where the books and the lamp oil were
    const col = o.col || tint(C.board, 0.8), hh = h - 0.1;
    body('board', () => {
      bx(w, hh, 0.03, 0, hh / 2, d / 2 - 0.015, col); for (const s of [-1, 1]) { bx(0.03, hh, d - 0.03, s * (w / 2 - 0.015), hh / 2, -0.015, tint(col, 0.94)); bx(0.05, hh - 0.1, 0.012, s * (w / 2 - 0.04), hh / 2 + 0.04, d / 2 + 0.006, tint(col, 1.2)); }
      bx(w - 0.22, hh - 0.34, 0.014, 0, hh / 2 + 0.03, d / 2 + 0.005, tint(col, 1.25)); bx(w + 0.04, 0.07, d + 0.04, 0, 0.035, 0, tint(col, 0.85)); bx(w + 0.08, 0.035, d, 0, h - 0.07, 0, tint(col, 1.2), 0.24); bx(w + 0.08, 0.04, 0.03, 0, h - 0.115, -d / 2 + 0.02, tint(col, 1.1));
      bx(w - 0.06, 0.02, d - 0.08, 0, hh * 0.5, 0, tint(col, 0.7)); for (let k = 0; k < 5; k++) bx(0.035, 0.2 + rnd() * 0.04, 0.15, -w * 0.32 + k * 0.045, hh * 0.5 + 0.12, 0.02, tint([[0.3, 0.14, 0.12], [0.16, 0.18, 0.22], [0.2, 0.24, 0.17]][k % 3], 0.9 + rnd() * 0.3), 0, 0, k === 4 ? -0.2 : 0);
    });
    part('board', () => { bx(w - 0.07, hh - 0.12, 0.02, 0, hh / 2 + 0.03, -d / 2 + 0.012, tint(col, 1.08)); bx(0.03, 0.05, 0.025, w * 0.36, hh * 0.6, -d / 2 - 0.008, BRASS); for (const q of [0.25, 0.8]) bx(w - 0.08, 0.05, 0.012, 0, hh * q, -d / 2 - 0.003, tint(col, 0.9)); }, turn(-w / 2 + 0.035, 0, -d / 2, [0, 1, 0], 1.9));
  } else if (kind === 'pack') {
    const col = o.col || [0.4, 0.36, 0.25];
    body('cloth', () => {
      bx(0.38, 0.32, 0.22, 0, 0.17, 0, col, -0.06); bx(0.32, 0.08, 0.18, 0, 0.35, 0, tint(col, 0.55), -0.06); bx(0.24, 0.18, 0.07, 0, 0.13, 0.135, tint(col, 0.9), -0.06); bx(0.25, 0.05, 0.085, 0, 0.215, 0.138, tint(col, 0.8), -0.06);
      for (const s of [-1, 1]) { bx(0.06, 0.17, 0.15, s * 0.21, 0.12, 0, tint(col, 0.88)); bx(0.03, 0.34, 0.012, s * 0.11, 0.17, 0.118, LEATHER, -0.06); bx(0.035, 0.36, 0.02, s * 0.1, 0.18, -0.125, LEATHER, 0.08); }
      cy(0.075, 0.075, 0.44, 0, 0.47, -0.05, [0.36, 0.27, 0.22], 0, 0, Math.PI / 2, 10); for (const s of [-0.13, 0.13]) cy(0.08, 0.08, 0.025, s, 0.47, -0.05, LEATHER, 0, 0, Math.PI / 2, 10); // (a blanket rolled on top)
    });
    part('cloth', () => { bx(0.39, 0.02, 0.25, 0, 0.395, 0.0, tint(col, 1.08), 0.04); bx(0.37, 0.15, 0.018, 0, 0.325, 0.13, tint(col, 1.04), -0.1); for (const s of [-1, 1]) bx(0.03, 0.1, 0.012, s * 0.11, 0.27, 0.146, LEATHER, -0.1); }, turn(0, 0.395, -0.12, [1, 0, 0], -2.1));
  } else { // 'pot': a cast-iron oven with its lid on, down among the ashes
    body('iron', () => { cy(0.17, 0.15, 0.17, 0, 0.125, 0, IRON, 0, 0, 0, 12); cy(0.155, 0.155, 0.01, 0, 0.212, 0, INSIDE, 0, 0, 0, 12); for (let k = 0; k < 3; k++) bx(0.03, 0.06, 0.03, Math.cos(k * 2.094) * 0.12, 0.03, Math.sin(k * 2.094) * 0.12, IRON); for (const s of [-1, 1]) bx(0.03, 0.03, 0.05, s * 0.18, 0.19, 0, IRON); });
    part('iron', () => { cy(0.172, 0.178, 0.025, 0, 0.225, 0, tint(IRON, 1.15), 0, 0, 0, 12); cy(0.09, 0.15, 0.015, 0, 0.244, 0, tint(IRON, 1.1), 0, 0, 0, 12); bx(0.07, 0.03, 0.02, 0, 0.265, 0, IRON); }, slide(0.3, -0.205, 0.06));
  }
  b.as(null);
  return H;
}

// (its box in the world now: with the house, if a flood has moved it; in the wreck, if it has come down)
const _m = new THREE.Matrix3();
function world() {
  const B = this._w ||= { c: new THREE.Vector3(), u: [0, 1, 2].map(() => new THREE.Vector3()), h: this.obb.h };
  if (this.body?.state === 1) { const p = this.body.rest?.p; if (p) B.c.set(p[0] ?? p.x, p[1] ?? p.y, p[2] ?? p.z); else this.S.toWorld(this.obb.c, B.c); B.u.forEach((v, k) => v.set(+(k === 0), +(k === 1), +(k === 2))); B.h = [0.4, 0.35, 0.4]; return B; }
  _m.setFromMatrix4(this.S.M); this.S.toWorld(this.obb.c, B.c); this.obb.u.forEach((v, k) => B.u[k].copy(v).applyMatrix3(_m)); B.h = this.obb.h; return B;
}
// searched: the building is drawn again with it standing open
function open() {
  if (this.opened || !this.S) return; this.opened = true;
  const v = new THREE.Vector3(), q = new THREE.Quaternion();
  for (const { m, move } of this.members) {
    if (!move || m.state !== 0) continue;
    if (move.gone) { this.S.remove(m, 'taken'); continue; }
    const P = m.view.attributes.position; if (move.ang) q.setFromAxisAngle(move.ax, move.ang);
    const go = (p) => (move.by ? p.add(move.by) : p.sub(move.p).applyQuaternion(q).add(move.p));
    for (let k = 0; k < P.count; k++) { go(v.set(P.getX(k), P.getY(k), P.getZ(k))); P.setXYZ(k, v.x, v.y, v.z); }
    P.needsUpdate = true; go(m.obb.c); if (move.ang) for (const u of m.obb.u) u.applyQuaternion(q);
  }
  this.S.dirty = true;
}

// After the years have been lived through: what stood on a floor (a table, a hearth) that has gone since stands on what is
// under it now, the joists or the ground. Whoever goes through a ruin finds the trunk where it came down.
export function seatStashes(S) {
  const seen = new Set();
  for (const m of S.members) if (m.stash && !seen.has(m.stash.H)) {
    const H = m.stash.H, c = H.obb.c, foot = c.y - H.obb.h[1]; seen.add(H);
    const w = S.toWorld(c), g = S.toLocal(new THREE.Vector3(w.x, groundAt(w.x, w.z), w.z)).y; let top = g;
    for (const n of S.members) { if (n.state !== 0 || n.stash || n.mat === 'glass' || n.mat === 'cloth') continue; const A = obbAabb(n.obb); if (A.y1 > top && A.y1 < foot + 0.08 && A.y1 - A.y0 < 1.5 && obbContainsXZ(n.obb, c.x, c.z, 0.12)) top = A.y1; }
    const dy = top - foot; if (Math.abs(dy) < 0.05) continue;
    c.y += dy; H.y += dy; if (H.io) H.io.y += dy;
    for (const { m: q, move } of H.members) {
      const P = q.view.attributes.position; for (let k = 0; k < P.count; k++) P.setY(k, P.getY(k) + dy);
      P.needsUpdate = true; q.obb.c.y += dy; q.y0 += dy; q.anchor = true; if (move?.p) move.p.y += dy;
    }
    for (const L of S.cols || []) if (H.members.some((q) => q.m.i === L.col.of && L.col.S === S)) { L.col.y0 += dy; L.col.y1 += dy; }
    S.restCells = null; S.dirty = true;
  }
}

// ------------------------------------------------------------------ where a thing would be stood
// Against a wall, its back to it, as anybody would: not over a window if it is a tall one, nor in the way of a door, the
// hearth, the bed or the table, and with room to stand in front of it and open it.
//   room: { x0, x1, z0, z1, ops: { back, front, left, right } } (its inside faces, and what is let into each wall)
//   occ:  [{ x0, x1, z0, z1, solid }] what is in it already;  like(x, z, side): the higher, the better a place
export const rectOf = (x, z, w, d, rot, solid = false) => { const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot)), hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2; return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz, solid }; };
const cross = (a, b, pad = 0) => a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
const SIDES = { back: { rot: 0, ax: 'x' }, front: { rot: Math.PI, ax: 'x' }, left: { rot: Math.PI / 2, ax: 'z' }, right: { rot: -Math.PI / 2, ax: 'z' } };
export function fits(room, occ, FY, x, z, rot, s) {
  const me = rectOf(x, z, s.w, s.d, rot), nx = Math.sin(rot), nz = Math.cos(rot);
  if (me.x0 < room.x0 - 0.001 || me.x1 > room.x1 + 0.001 || me.z0 < room.z0 - 0.001 || me.z1 > room.z1 + 0.001) return false;
  const near = (dp, wd) => rectOf(x + nx * (s.d / 2 + dp / 2), z + nz * (s.d / 2 + dp / 2), wd, dp, rot), stand = near(0.62, Math.min(s.w, 0.6)), swing = near(s.h > 1 ? s.w * 0.45 : 0.12, s.w);
  if (stand.x0 < room.x0 || stand.x1 > room.x1 || stand.z0 < room.z0 || stand.z1 > room.z1) return false;
  for (const q of occ) if (cross(me, q, 0.03) || cross(swing, q) || q.solid && cross(stand, q)) return false;
  for (const [k, W] of Object.entries(SIDES)) for (const op of room.ops[k] || []) {
    const low = op.y1 < FY + 0.1 || op.y0 > FY + 2.3; if (low) continue; // (another storey's)
    const wall = k === 'back' ? room.z0 : k === 'front' ? room.z1 : k === 'left' ? room.x0 : room.x1, dp = op.door || op.fire ? 0.95 : 0.3, into = k === 'back' || k === 'left' ? 1 : -1;
    if (!(op.door || op.fire) && FY + s.h < op.y0 + 0.03) continue; // (a low thing under a window is where it goes)
    const q = W.ax === 'x' ? { x0: op.c - op.w / 2, x1: op.c + op.w / 2, z0: Math.min(wall, wall + into * dp), z1: Math.max(wall, wall + into * dp) } : { z0: op.c - op.w / 2, z1: op.c + op.w / 2, x0: Math.min(wall, wall + into * dp), x1: Math.max(wall, wall + into * dp) };
    if (cross(me, q, 0.05)) return false;
  }
  return true;
}
export function findPlace(room, occ, FY, s, like = () => 0) {
  let best = null;
  for (const [k, W] of Object.entries(SIDES)) {
    const a0 = (W.ax === 'x' ? room.x0 : room.z0) + s.w / 2 + 0.03, a1 = (W.ax === 'x' ? room.x1 : room.z1) - s.w / 2 - 0.03, off = s.d / 2 + (s.gap || 0) + 0.02;
    for (let t = a0; t <= a1 + 1e-6; t += 0.08) {
      const x = W.ax === 'x' ? t : k === 'left' ? room.x0 + off : room.x1 - off, z = W.ax === 'z' ? t : k === 'back' ? room.z0 + off : room.z1 - off;
      const v = like(x, z, k); if (best && v <= best.v || !fits(room, occ, FY, x, z, W.rot, s)) continue;
      best = { x, z, rot: W.rot, v };
    }
  }
  return best;
}
// the first of several things (biggest first) there is a place for, stood there; else, if there is a table, a box on it
export function stow(b, room, occ, FY, tries, like, table = null) {
  for (const [kind, o = {}] of tries) {
    const s = { ...SIZE[kind], ...o }, p = findPlace(room, occ, FY, s, like); if (!p) continue;
    occ.push(rectOf(p.x, p.z, s.w, s.d, p.rot, true)); return stash(b, kind, p.x, FY, p.z, p.rot, o);
  }
  return table ? stash(b, 'box', table.x + 0.3 * Math.cos(table.rot), FY + 0.765, table.z - 0.3 * Math.sin(table.rot), table.rot + 0.2, { solid: false }) : null;
}
// a trunk goes at the foot of the bed, if there is room; else against a wall, near it
export function trunkBy(b, room, occ, FY, bed) {
  const s = SIZE.trunk, z = bed.z + 0.99 + s.gap + s.d / 2;
  if (fits(room, occ, FY, bed.x, z, 0, s)) { occ.push(rectOf(bed.x, z, s.w, s.d, 0, true)); return stash(b, 'trunk', bed.x, FY, z, 0); }
  return stow(b, room, occ, FY, [['trunk'], ['trunk', { w: 0.74, d: 0.42 }]], (x, q) => -Math.hypot(x - bed.x, q - bed.z));
}
// the floor each thing in a room takes up (kit.js furnish), for the above
const FOOT = { bed: [1.0, 1.98, 1], table: [1.3, 0.8, 1], chair: [0.45, 0.45], bench: [1.4, 0.3], rocker: [0.5, 0.8], washstand: [0.6, 0.4, 1], stove: [0.9, 0.62, 1], barrel: [0.52, 0.52, 1], counter: [2.7, 0.7, 1], pegs: [1.0, 0.14], shelf: [1.2, 0.26] };
export const footOf = (what, x, z, rot) => { const f = FOOT[what]; return f && rectOf(x, z, f[0], f[1], rot, !!f[2]); };
// clothes and bedding were kept in the trunk, everything else in the kitchen
const TRUNK = ['blanket', 'coat', 'boots', 'gloves', 'cap', 'cloth', 'bandage'];
export function shareOut(loot) { const a = {}, t = {}; for (const [k, n] of Object.entries(loot || {})) (TRUNK.includes(k) ? t : a)[k] = n; return [a, t]; }
