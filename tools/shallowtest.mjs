// Loose water (game/shallow.js), with no browser: none is made or lost, a still pond stays still, a dam break runs at the speed the
// books give it, it goes round what is in its way and across the edges of its squares without a seam; what it digs it lays down again.
//   node tools/shallowtest.mjs
import { Shallow, SN, SM, SC } from '../src/game/shallow.js';
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
const ground = (f, wat = () => -1e4, hard = 0) => (cx, cz) => { const g = new Float32Array(SM * SM), w = new Float32Array(SM * SM), h = new Float32Array(SM * SM).fill(hard); for (let j = 0; j < SM; j++) for (let i = 0; i < SM; i++) { const x = (cx * SN + i - 1) * SC, z = (cz * SN + j - 1) * SC; g[j * SM + i] = f(x, z); w[j * SM + i] = wat(x, z); } return { g, w, hard: h }; };
const mass = (S) => { let v = 0; for (const T of S.list) for (let j = 1; j <= SN; j++) for (let i = 1; i <= SN; i++) v += T.h[j * SM + i]; return v * SC * SC; };
const soak = (S) => S.list.reduce((s, T) => s + (T.flux ? (T.flux[0] + T.flux[1]) * SC * SC : 0), 0);
{ // let go in the middle of a bowl over four squares
  let out = 0; const S = new Shallow({ load: ground((x, z) => Math.hypot(x, z) * 0.05), out: (x, z, m) => (out += m), sediment: false }); S.drop(5, 5, 20, 3000); for (let t = 0; t < 150; t += 0.1) S.update(0.1);
  const m = mass(S), k = soak(S), lv = [[0, 0], [10, 0], [-10, 3], [4, -12]].map(([x, z]) => S.at(x, z)?.level); let v = 0; for (const T of S.list) for (const q of T.hu) v = Math.max(v, Math.abs(q));
  ok('none made and none lost', Math.abs(m + k + out - 3000 + S.lost) < 6, `${m.toFixed(0)} left, ${k.toFixed(0)} soaked in, ${out.toFixed(0)} gone back, of 3000 m³`);
  ok('it comes to rest level', Math.max(...lv) - Math.min(...lv) < 0.03, `${lv.map((l) => l.toFixed(3))}, across four squares; flow ${v.toFixed(4)}`);
}
{ // a wave down a dry flat channel (Ritter gives 2√gh with no friction; with it, less)
  const S = new Shallow({ load: ground((x, z) => (Math.abs(z - 40) < 12 ? 0 : 20)), sediment: false }); for (let j = 18; j < 31; j++) for (let i = 4; i < 28; i++) { const T = S.tile(0, 0, true); T.h[(j + 1) * SM + i + 1] = 2; T.wet = 1; }
  const x0 = 28 * SC; let f3 = 0; for (let t = 0; t < 6; t += 0.05) { S.update(0.05); if (Math.abs(t - 5) < 0.03) for (let x = x0; x < 300; x += SC) if ((S.at(x, 40)?.h || 0) > 0.03) f3 = x - x0; }
  ok('a dam break runs as fast as it should', f3 / 5 > 3 && f3 / 5 < 9, `front ${f3.toFixed(0)} m on in 5 s: ${(f3 / 5).toFixed(1)} m/s from 2 m of water`);
}
{ // round a house
  const S = new Shallow({ load: ground((x, z) => (x > 40 && x < 52 && z > 34 && z < 46 ? 30 : -x * 0.02 + Math.abs(z - 40) * 0.03)), sediment: false }); S.source(8, 40, 6, 2400, 20); let deep = 0, side = 0; for (let t = 0; t < 30; t += 0.1) { S.update(0.1); deep = Math.max(deep, S.at(38, 40)?.h || 0); side = Math.max(side, S.at(46, 30)?.h || 0); }
  ok('it banks up against a house and goes round it', deep > 0.3 && side > 0.15 && !S.at(46, 40), `${deep.toFixed(2)} m before it, ${side.toFixed(2)} beside`);
}
{ // over a stream's own water, and off the edge of the country it can have
  let out = 0; const wat = (x, z) => (Math.abs(z - 40) < 4 ? 1.2 - x * 0.01 : -1e4), S = new Shallow({ load: (cx, cz) => (cx > 1 || cx < 0 || cz !== 0 ? null : ground((x, z) => (Math.abs(z - 40) < 4 ? 0 : 1.6) - x * 0.01, wat)(cx, cz)), out: (x, z, m) => (out += m), sediment: false });
  S.source(10, 40, 4, 1500, 10); let L = 0; for (let t = 0; t < 120; t += 0.1) { S.update(0.1); if (t > 5 && t < 5.1) L = S.at(20, 40).level - wat(20, 40); } let n = 0; for (const T of S.list) n += T.vol;
  ok('it rides on the stream, and leaves with it', L > 0.2 && out > 1000 && Math.abs(out + mass(S) + soak(S) - 1500) < 40, `${L.toFixed(2)} m over it; ${out.toFixed(0)} m³ of 1500 handed back, ${mass(S).toFixed(0)} left, ${soak(S).toFixed(0)} in the ground`);
}
{ // what it digs it lays down
  let dz = 0, cut = 0, bar = 0; const add = (T) => { for (let j = 1; j <= SN; j++) for (let i = 1; i <= SN; i++) { const k = j * SM + i, v = T.z[k] + T.s[k] * 1.6; dz += v; cut = Math.min(cut, v); bar = Math.max(bar, v); } };
  const S = new Shallow({ load: ground((x, z) => (x < 120 ? (120 - x) * 0.06 : 0) + Math.abs(z - 40) * 0.12) }); S.settled = add; S.source(10, 40, 6, 6000, 40); const t0 = performance.now(); let n = 0; for (let t = 0; t < 90; t += 0.1) { S.update(0.1); n = Math.max(n, S.list.length); } const ms = performance.now() - t0; for (const T of S.list) add(T);
  ok('it digs the steep and leaves it on the flat', cut < -0.1 && cut > -1.45 && bar > 0.05, `cut ${cut.toFixed(2)} m, bar ${bar.toFixed(2)} m`);
  ok('no more stone than there was', Math.abs(dz) * SC * SC < 8, `${(dz * SC * SC).toFixed(1)} m³ out`);
  ok('cheap', ms / 90 < 60, `${(ms / 90).toFixed(1)} ms to a second of it, over ${n} squares`);
}
process.exit(bad ? 1 : 0);
