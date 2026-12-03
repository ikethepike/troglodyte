// What the game sounds like, recorded and measured: a fresh copy of the audio engine is driven through
// fixed scenes (a spring dawn in the woods, a creek at noon, a thunderstorm, a summer night, a campfire,
// a cave, the music) and a catalogue of every one-off sound, and its final mix (after the master
// compressor: a tap on the context's destination) is recorded in real time. For each: loudness (RMS and
// peak dBFS), clipped samples, clicks (sample jumps far above their surroundings), how much of the energy
// is harsh top end (above 5 kHz), an mp3 to listen to and a spectrogram to look at.
//   OUT=dir node tools/audiotest.mjs        (ONLY=storm,catalog; TAG=_before)
import { chromium } from 'playwright';
import { execFileSync } from 'child_process';
import fs from 'fs';
const E = process.env, OUT = E.OUT, TAG = E.TAG || '';
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const logs = []; page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE: ' + m.text().slice(0, 300)); });
await page.goto(`http://localhost:${E.PORT || 5199}/?seed=9009&season=summer`);
await page.waitForFunction(() => window.game && window.game.audio, null, { timeout: 120000 });

const base = { rain: 0, wind: 0.25, indoor: false, riverDist: 300, flood: 0, fireDist: 99, night: false, dread: 0, health: 100, torch: false, season: 'summer', hour: 12, temp: 20, underground: false, water: 300, still: 999, canopy: 0.7 };
const P = { x: 6, z: -9 }, O = { x: 0, z: 0 };
// [name, seconds, state, timeline: [t, method, ...args] ('birds'/'hoot' force the next call)]
const SCENES = [
  ['woods_dawn', 14, { season: 'spring', hour: 6.5, temp: 12, wind: 0.2, canopy: 0.8 }, [[0.5, 'birds'], [3.5, 'birds'], [6.5, 'birds'], [9.5, 'birds'], [4.5, 'woodpecker'], [8, 'crow'], [11, 'chitter', 'squirrel'], [12.5, 'birds']]],
  ['creek_noon', 12, { riverDist: 4, flood: 0.15, hour: 13, temp: 26, wind: 0.15 }, [[2, 'birds'], [7, 'birds']]],
  ['storm', 14, { rain: 1, wind: 1, hour: 15, temp: 18 }, [[2, 'thunder', 40], [8, 'thunder', 260], [11, 'crash']]],
  ['night_summer', 16, { night: true, hour: 22, temp: 21, still: 90, wind: 0.1 }, [[0.5, 'hoot'], [5.5, 'hoot'], [10.5, 'hoot']]],
  ['campfire', 10, { fireDist: 1.6, night: true, hour: 21, season: 'autumn', temp: 9, wind: 0.15 }, [[3, 'hoot']]],
  ['cave', 10, { underground: true, hour: 14, temp: 12, wind: 0 }, []],
  ['music', 16, { hour: 10, wind: 0.1 }, [[0.3, 'phrase', false], [8, 'phrase', true]]],
  ['catalog', 64, { wind: 0.05, canopy: 0.2 }, (() => {
    const L = []; let t = 0.4;
    const add = (dt, ...c) => { L.push([t, ...c]); t += dt; };
    for (let i = 0; i < 4; i++) add(0.45, 'step', 'leaf', false);
    for (const k of ['rock', 'snow', 'water', 'wood']) { add(0.45, 'step', k, false); add(0.8, 'step', k, false); }
    for (const m of ['pickup', 'drink', 'eat', 'craft', 'ignite', 'chop', 'thunk', 'hiss', 'whoosh', 'hurt', 'thud', 'cough', 'shiver', 'ui', 'splash', 'brush', 'rustle']) add(1.3, m);
    for (const m of ['snort', 'bearHuff', 'bearRoar', 'growl', 'roar', 'call', 'shriek', 'hoof']) add(2.2, m, 'POS');
    for (const m of ['stinger', 'flush', 'crow', 'woodpecker', 'bobcat', 'creak', 'crash', 'bell']) add(2.0, m);
    add(1.5, 'chitter', 'squirrel'); add(1.5, 'chitter', 'rabbit');
    return L;
  })()],
].filter((s) => !E.ONLY || E.ONLY.split(',').includes(s[0]));

for (const [name, dur, st, timeline] of SCENES) {
  const b64 = await page.evaluate(async ([dur, st, timeline, P, O]) => {
    // a context whose destination is a tap: the mix goes on to the speakers and into a recorder
    const Base = window.AudioContext;
    class Tapped extends Base {
      constructor(...a) { super(...a); this._tap = this.createGain(); this._tap.connect(super.destination); this._rec = this.createMediaStreamDestination(); this._tap.connect(this._rec); }
      get destination() { return this._tap; }
    }
    window.AudioContext = Tapped;
    const A = new game.audio.constructor();
    A.init();
    window.AudioContext = Base;
    A.musicT = 1e9; A.birdT = 1e9; A.hootT = 1e9; A.cicadaT = 1e9;
    A.yaw = 0;
    await A.ctx.resume();
    const rec = new MediaRecorder(A.ctx._rec.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
    const chunks = []; rec.ondataavailable = (e) => chunks.push(e.data);
    rec.start();
    const t0 = performance.now();
    const iv = setInterval(() => A.update(0.05, st), 50);
    for (const [t, m, ...args] of timeline) setTimeout(() => {
      if (m === 'birds') A.birdT = -1; else if (m === 'hoot') A.hootT = -1;
      else if (typeof A[m] === 'function') A[m](...args.map((a) => (a === 'POS' ? P : a)), ...(args.includes('POS') ? [O] : []));
    }, t * 1000);
    await new Promise((r) => setTimeout(r, dur * 1000));
    clearInterval(iv);
    rec.stop(); await new Promise((r) => { rec.onstop = r; });
    await A.ctx.close();
    const buf = await new Blob(chunks).arrayBuffer();
    let s = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }, [dur, { ...base, ...st }, timeline, P, O]);
  const webm = `${OUT}/${name}${TAG}.webm`, wav = `${OUT}/${name}${TAG}.wav`;
  fs.writeFileSync(webm, Buffer.from(b64, 'base64'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_f32le', wav]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '192k', `${OUT}/${name}${TAG}.mp3`]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-lavfi', 'showspectrumpic=s=1000x400:legend=1:fscale=log:color=intensity', `${OUT}/${name}${TAG}_spec.png`]);
  // measure
  const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', wav, '-ac', '1', '-f', 'f32le', '-'], { maxBuffer: 1e9 });
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  let pk = 0, ss = 0, clip = 0; for (const v of x) { const a = Math.abs(v); if (a > pk) pk = a; ss += v * v; if (a > 0.995) clip++; }
  // clicks: a sample-to-sample jump many times the typical jump around it
  const d = new Float32Array(x.length); for (let i = 1; i < x.length; i++) d[i] = Math.abs(x[i] - x[i - 1]);
  let clicks = 0; const Wn = 480; let acc = 0;
  for (let i = 1; i < x.length; i++) { acc += d[i]; if (i > Wn) acc -= d[i - Wn]; const avg = acc / Math.min(i, Wn); if (i > Wn && d[i] > 0.04 && d[i] > avg * 12) { clicks++; i += 240; } }
  const hf = execFileSync('ffmpeg', ['-loglevel', 'info', '-i', wav, '-af', 'highpass=f=5000,highpass=f=5000,astats=metadata=0:measure_overall=RMS_level', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const rms = 10 * Math.log10(ss / x.length + 1e-12);
  let hfR = NaN; try { const out = execFileSync('ffmpeg', ['-hide_banner', '-i', wav, '-af', 'highpass=f=5000,highpass=f=5000,astats=measure_perchannel=none:measure_overall=RMS_level', '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) { const m = /RMS level dB: (-?[\d.]+|-inf)/.exec(e.stderr || ''); if (m) hfR = +m[1]; }
  console.log(`${(name + TAG).padEnd(22)} rms ${rms.toFixed(1).padStart(6)} dB  peak ${(20 * Math.log10(pk + 1e-9)).toFixed(1).padStart(6)} dB  clipped ${String(clip).padStart(5)}  clicks ${String(clicks).padStart(4)}`);
}
console.log(logs.slice(0, 10).join('\n') || 'no errors');
await browser.close();
