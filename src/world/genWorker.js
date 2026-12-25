// Generates a whole world off the main thread and hands it back as transferable buffers.
import { generateWorld } from './terrainGen.js';

self.onmessage = (e) => {
  const { seed } = e.data;
  const t0 = performance.now();
  const w = generateWorld(seed, (label, p) => self.postMessage({ type: 'progress', label, p }));
  const ms = performance.now() - t0;
  self.postMessage({ type: 'done', world: w, ms }, [w.H.buffer, w.H0.buffer, w.D.buffer, w.moist.buffer, w.tpi.buffer, w.lakeId.buffer]);
};
