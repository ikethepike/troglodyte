// A gamepad (the standard layout), played through the same keys and clicks as the keyboard and mouse: each button stands
// for one, so whatever reads game.input needs no word of it. The sticks walk and look; menus are gone through with the D-pad.
import { clamp } from '../util/noise.js';
import { PAD, inHand } from './padwords.js';

const A = 0, B = 1, X = 2, Y = 3, LB = 4, RB = 5, LT = 6, RT = 7, BACK = 8, START = 9, L3 = 10, R3 = 11, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
const PLAY = { [A]: 'Space', [B]: 'KeyC', [X]: 'KeyE', [Y]: 'KeyQ', [BACK]: 'Tab', [L3]: 'ShiftLeft', [R3]: 'KeyM', [UP]: 'KeyF', [DOWN]: 'KeyL', [LEFT]: 'KeyZ', [RIGHT]: 'KeyX' };
const FLY = { ...PLAY, [Y]: 'KeyV' }; // (in the air Y sets you down)
const MAP = { [X]: 'KeyH', [LT]: 'Minus', [RT]: 'Equal', [BACK]: 'Tab', [R3]: 'KeyM' };
const BOOK = { [A]: 'Enter', [LB]: 'KeyQ', [RB]: 'KeyE', [BACK]: 'Tab', [R3]: 'KeyM' };
const DEAD = 0.18, LOOK = 1500; // (LOOK: a full throw, in pixels of mouse a second)

const live = (q) => q.buttons.some((b) => b.pressed) || q.axes.some((a) => Math.abs(a) > 0.3);
const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p?.connected && p.mapping === 'standard') : []);

// a stick past its dead zone, 0 to 1 whichever way it is pushed
const stick = (p, i) => { const x = p.axes[i] || 0, y = p.axes[i + 1] || 0, l = Math.hypot(x, y); if (l < DEAD) return { x: 0, y: 0, l: 0 }; const m = Math.min(1, (l - DEAD) / (0.95 - DEAD)); return { x: x / l * m, y: y / l * m, l: m }; };

export class Gamepad {
  constructor(game) {
    this.game = game; this.was = []; this.held = new Map(); this.run = false; this.ctx = null; this.dir = null; this.rep = 0;
    // (the keyboard or a click takes over again, and lets the sound start if the browser would not for a pad)
    for (const k of ['keydown', 'mousedown']) addEventListener(k, () => {
      game.audio?.resume();
      if (this.using && !pads().some(live)) this.take(false); // (Steam and its like press keys of their own for a pad's buttons: that is still the pad)
    });
  }
  get using() { return PAD.using; }
  // into your hands, or out of them: what is on screen names its controls afresh (game/padwords.js)
  take(on, id) {
    if (!inHand(on, id)) return;
    const ui = this.game.ui; ui.keysHint();
    if (on && ui.book.page) ui.book.render(); // (not for the mouse: the page would be drawn again under the click)
  }

  release() {
    const I = this.game.input;
    if (this.held.has(RT)) I.mouse[0] = false;
    if (this.held.has(LT)) I.mouse[2] = false;
    this.held.clear(); I.padDown.clear(); I.stick = null; this.run = false;
  }

  update(dt) {
    const g = this.game, I = g.input, ui = g.ui;
    const all = document.hasFocus() ? pads() : [];
    const p = all.find(live) || all.find((q) => q.index === this.index) || all[0];
    if (!p) { if (this.index !== undefined) { this.release(); this.index = undefined; this.was = []; this.take(false); } return; }
    this.index = p.index;
    if (live(p)) { if (!this.using) g.foundKeys(); this.take(true, p.id); }
    const now = p.buttons.map((b) => b.pressed || b.value > 0.4), hit = now.map((b, i) => b && !this.was[i]);
    this.was = now;

    const ctx = g.state !== 'playing' ? 'menu' : ui.mode === 'map' ? 'map' : ui.book.page ? 'book' : ui.mode ? 'menu' : g.fly ? 'fly' : 'play';
    if (ctx !== this.ctx) { this.release(); this.ctx = ctx; this.mark(null); } // (what was held for the one is not held for the other)
    if (!this.using) { this.release(); return; }
    const L = stick(p, 0), R = stick(p, 2);

    if (hit[START]) { g.onEscape(); return; }
    if (ctx === 'menu' || ctx === 'book') {
      if (hit[B]) { g.onEscape(); return; }
      const box = [...document.querySelectorAll('#panel:not(.hidden) .scroll')].pop();
      if (box && R.y) box.scrollTop += R.y * 900 * dt;
      const d = this.nudge(now, L, dt);
      if (ctx === 'menu') { this.menu(d, hit[A]); return; }
      if (d) I.hit.add('Arrow' + d);
    }
    if (ctx === 'map' && hit[B]) { g.closeMenus(); return; }
    if (ctx === 'map' && hit[Y]) { const M = ui.map; if (M.folded) { M.fold(false); g.closeMenus(); } else M.fold(true); return; } // (kept in your hand, or put by)

    // the buttons, each as its key
    const keys = { play: PLAY, fly: FLY, map: MAP, book: BOOK }[ctx];
    for (const i in keys) {
      if (hit[i]) { I.hit.add(keys[i]); this.held.set(+i, keys[i]); }
      else if (!now[i]) this.held.delete(+i);
    }
    if (ctx === 'play' || ctx === 'fly') {
      for (const [b, m] of [[RT, 0], [LT, 2]]) {
        if (hit[b]) { I.mouse[m] = I.mouseHit[m] = true; this.held.set(b, null); }
        else if (!now[b] && this.held.delete(b)) I.mouse[m] = false;
      }
      I.wheel += (hit[RB] ? 1 : 0) - (hit[LB] ? 1 : 0);
      if (hit[L3]) this.run = true; // (a click runs, until you ease off)
      if (L.l < 0.5) this.run = false;
    }
    I.padDown.clear();
    for (const k of this.held.values()) if (k) I.padDown.add(k);
    if (this.run) I.padDown.add('ShiftLeft');

    // the left stick walks, by the keys for what only knows keys, and as it lies for your feet (player.js)
    I.stick = null;
    if (ctx !== 'book') {
      if (L.l) I.stick = L;
      for (const [k, on] of [['KeyW', L.y < -0.35], ['KeyS', L.y > 0.35], ['KeyA', L.x < -0.35], ['KeyD', L.x > 0.35]]) {
        if (on) { I.padDown.add(k); if (!this['on' + k]) I.hit.add(k); }
        this['on' + k] = on;
      }
    }
    // the right one looks, finely near its middle; or moves the map under you
    if (R.l && ctx === 'map') {
      const M = ui.map, s = 700 * dt * M.cam.mpp, b = g.bound;
      if (M.follow) { M.follow = false; M.to.x = M.cam.x; M.to.z = M.cam.z; }
      M.anchor = null; M.to.x = clamp(M.to.x + R.x * s, -b, b); M.to.z = clamp(M.to.z + R.y * s, -b, b);
    } else if (R.l && ctx !== 'book') { const s = LOOK * R.l * dt; g.player.look(R.x * s, R.y * s * 0.7); }
  }

  // the D-pad or the left stick as one step at a time, going on while held
  nudge(now, L, dt) {
    const d = now[UP] || L.y < -0.5 ? 'Up' : now[DOWN] || L.y > 0.5 ? 'Down' : now[LEFT] || L.x < -0.5 ? 'Left' : now[RIGHT] || L.x > 0.5 ? 'Right' : null;
    if (d !== this.dir) { this.dir = d; this.rep = 0.4; return d; }
    if (d && (this.rep -= dt) <= 0) { this.rep = 0.12; return d; }
    return null;
  }

  mark(e) {
    if (this.sel && this.sel !== e) { this.sel.classList.remove('padsel'); this.sel.blur(); }
    this.sel = e;
    if (e) { e.classList.add('padsel'); e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest' }); }
  }

  // the title, the pause and the other plain panels: whatever can be pressed, in order
  menu(d, press) {
    const root = ['panel', 'title'].map((id) => document.getElementById(id)).find((e) => !e.classList.contains('hidden'));
    const els = root ? [...root.querySelectorAll('button, input, select')].filter((e) => e.offsetWidth && !e.disabled && getComputedStyle(e).visibility === 'visible') : [];
    if (!els.length) { this.mark(null); return; }
    let i = els.indexOf(this.sel);
    if (i < 0) { i = root === this.root ? Math.min(this.at, els.length - 1) : 0; this.mark(els[i]); } // (a page drawn afresh: the same place on it)
    const e = els[i];
    if (d === 'Up' || d === 'Down' || d && e.tagName === 'BUTTON') { i = (i + (d === 'Down' || d === 'Right' ? 1 : els.length - 1)) % els.length; this.mark(els[i]); }
    else if (d) {
      const k = d === 'Right' ? 1 : -1;
      if (e.tagName === 'SELECT') e.selectedIndex = clamp(e.selectedIndex + k, 0, e.options.length - 1); else if (k > 0) e.stepUp(); else e.stepDown();
      e.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this.root = root; this.at = i;
    if (press && e.tagName === 'BUTTON') e.click();
  }
}
