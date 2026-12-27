// A world with no browser, for the tools that test the simulations alone: made once (some twenty seconds) and kept in the
// system's temporary folder, made again when anything it is made from has changed.
import { serialize, deserialize } from 'v8';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync, existsSync, renameSync } from 'fs';
import { tmpdir } from 'os';
import { generateWorld } from '../src/world/terrainGen.js';
import * as WG from '../src/world/worldgen.js';
import { Runoff } from '../src/game/runoff.js';
export { WG };
export function world(seed) {
  const dir = new URL('../src/world/', import.meta.url), h = createHash('md5');
  for (const f of ['terrainGen.js', 'erosion.js', 'geology.js', 'ruinsites.js', 'worldconst.js', '../util/noise.js']) h.update(readFileSync(new URL(f, dir)));
  const at = `${tmpdir()}/holler-world-${seed}-${h.digest('hex').slice(0, 10)}.bin`;
  let w; if (existsSync(at)) w = deserialize(readFileSync(at)); else { w = generateWorld(seed); writeFileSync(at + process.pid, serialize(w)); renameSync(at + process.pid, at); }
  const recv = w.recv; delete w.recv; WG.initWorld(w);
  const runoff = new Runoff({}); runoff.init(recv);
  return { W: WG.W, recv, runoff };
}
let bad = 0; export const ok = (what, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${what}  ${d}`); return c; };
export const done = () => process.exit(bad ? 1 : 0);
