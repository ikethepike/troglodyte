// The sun map marched off the main thread (light.js SunField). The page sends the light as it stands and
// how much of a day has gone by under the sun; whenever the light has moved far enough since the last pass,
// a whole pass is run and sent back (R: the sun past the ridges, A: each cell's daily sun).
import { sweepRows } from './sunsweep.js';
let H = null, N = 0, CELL = 8, hi = 0, ins = null;
const want = { x: 0, y: 1, z: 0 }, done = { x: 0, y: -2, z: 0 };
let dayAcc = 0, busy = false, force = false;
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z)));
function pass() {
  busy = false;
  if (!H) return;
  // (a pass about every 0.004 rad of the sun's travel: a second or so of the day's clock, as before)
  if (!force && angle(want, done) < 0.004) return;
  force = false;
  const L = { x: want.x, y: want.y, z: want.z };
  const ek = Math.min(1, dayAcc / 0.3); dayAcc = 0;
  const R = new Uint8Array(N * N), A = ek > 0 ? new Uint8Array(N * N) : null;
  sweepRows(H, N, CELL, hi, L, 0, N, R, ins, A, ek);
  done.x = L.x; done.y = L.y; done.z = L.z;
  const I = A ? ins.slice() : null;
  self.postMessage({ R, A, I, L }, A ? [R.buffer, A.buffer, I.buffer] : [R.buffer]);
  schedule();
}
function schedule() { if (!busy) { busy = true; setTimeout(pass, 0); } }
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') { H = m.H; N = m.N; CELL = m.CELL; hi = m.hi; ins = m.ins; done.y = -2; }
  else if (m.type === 'light') { want.x = m.x; want.y = m.y; want.z = m.z; dayAcc += m.day || 0; if (m.now) force = true; }
  schedule();
};
