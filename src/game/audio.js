// Fully procedural WebAudio: weather, water, fire, the living woods, creatures and a Karplus-Strong banjo.
//
// The mix: three buses (ambience, effects, music) into a gentle glue compressor and a brick-wall limiter,
// so nothing clips however much happens at once. Everything is scheduled on the audio clock (an `at`
// offset in seconds), never with timers: calls stay tight, and a tool can render it all offline.
// Noise beds loop seamlessly (their ends are cross-faded), and the reverb's tail darkens as it decays.
// Raw sawtooth and square waves never reach the speakers unfiltered: voices go through formant filters.
//   tools/audiotest.mjs records it and measures it.

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class Audio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.ksCache = new Map();
    this.musicT = 8;
    this.birdT = 3;
    this.hootT = 15;
    this.heartT = 0;
    this.cricketT = [];
    this.dropT = 0; this.babbleT = 0; this.crackT = 0;
  }

  init(ctxIn) {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!ctxIn && !AC) return;
    const ctx = this.ctx = ctxIn || new AC();
    const sr = ctx.sampleRate;
    // ---- the mix
    this.master = ctx.createGain(); this.master.gain.value = 0.85;
    const tame = ctx.createBiquadFilter(); tame.type = 'highshelf'; tame.frequency.value = 7500; tame.gain.value = -3; // (procedural noise is bright: take the edge off the top)
    const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -20; glue.knee.value = 10; glue.ratio.value = 2.5; glue.attack.value = 0.012; glue.release.value = 0.35;
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -4; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.12;
    const trim = ctx.createGain(); trim.gain.value = 1.4; // (make-up after the glue)
    // (and last a soft clip: the limiter is a compressor and lets the front of a sudden peak through)
    const soft = ctx.createWaveShaper(); const cv = new Float32Array(2049); for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 1.5; cv[i] = Math.tanh(x) / Math.tanh(1.5); } soft.curve = cv; soft.oversample = '2x';
    const preClip = ctx.createGain(); preClip.gain.value = 1 / 1.5;
    const sub = ctx.createBiquadFilter(); sub.type = 'highpass'; sub.frequency.value = 35; sub.Q.value = 0.6; // (nothing under the speakers' floor: it only made the compressor pump)
    this.master.connect(sub).connect(tame).connect(glue).connect(trim).connect(limit).connect(preClip).connect(soft).connect(ctx.destination);
    this.amb = ctx.createGain(); this.amb.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0.55; this.music.connect(this.master);

    // ---- noise, white, pink and brown, 8 s each, their ends cross-faded so the loop has no seam
    const N = sr * 8, X = Math.floor(sr * 0.25);
    const make = (gen) => {
      const raw = new Float32Array(N + X); gen(raw);
      let peak = 0; for (const v of raw) peak = Math.max(peak, Math.abs(v));
      const b = ctx.createBuffer(1, N, sr), d = b.getChannelData(0);
      for (let i = 0; i < N; i++) d[i] = raw[i] / peak * 0.9;
      for (let i = 0; i < X; i++) { const t = i / X; d[i] = (raw[i] * Math.sqrt(t) + raw[N + i] * Math.sqrt(1 - t)) / peak * 0.9; }
      return b;
    };
    this.noise = make((a) => { for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; });
    this.pink = make((a) => { let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0; for (let i = 0; i < a.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; a[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926; } });
    this.brown = make((a) => { let y = 0, dc = 0; for (let i = 0; i < a.length; i++) { y = (y + 0.02 * (Math.random() * 2 - 1)) * 0.998; dc += (y - dc) * 0.0005; a[i] = y - dc; } });

    // ---- the reverb: a hollow's echo. Noise whose brightness falls away as it decays (the air and the
    // leaves soak up the highs first), a short gap before it, the two sides different
    const len = Math.floor(sr * 2.4), pre = Math.floor(sr * 0.014), ir = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let y = 0, e = 0;
      for (let i = pre; i < len; i++) {
        const t = (i - pre) / sr, k = 0.55 * Math.exp(-t * 2.2) + 0.05;
        y += k * ((Math.random() * 2 - 1) - y);
        const amp = Math.exp(-t * 6.9 / 2.2);
        d[i] = y * amp; e += d[i] * d[i];
      }
      const n = 0.6 / Math.sqrt(e); for (let i = 0; i < len; i++) d[i] *= n; // (unit-ish energy: the send sets how much echo)
    }
    this.verb = ctx.createConvolver(); this.verb.normalize = false; this.verb.buffer = ir;
    this.verbGain = ctx.createGain(); this.verbGain.gain.value = 0.3;
    const vhp = ctx.createBiquadFilter(); vhp.type = 'highpass'; vhp.frequency.value = 160; // (no mud in the tail)
    this.verb.connect(vhp).connect(this.verbGain).connect(this.master);

    const loop = (buf, ...nodes) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopEnd = buf.duration;
      let n = s; for (const x of nodes) { n.connect(x); n = x; }
      s.start(ctx.currentTime, Math.random() * buf.duration);
      return n;
    };
    const flt = (type, f, q = 0.7, g = 0) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = g; return b; };
    const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.flt = flt; this.gainNode = gain;

    // ---- wind: a low roar, a moving whoosh, and the leaves (where there are leaves)
    this.windLow = gain(); loop(this.brown, flt('lowpass', 320, 0.5), this.windLow).connect(this.amb);
    this.windF = flt('bandpass', 500, 0.6); this.windG = gain(); loop(this.pink, this.windF, this.windG).connect(this.amb);
    this.howlF = flt('bandpass', 620, 9); this.howlG = gain(); loop(this.pink, this.howlF, this.howlG).connect(this.amb); // (a blizzard's own voice: it moans, and climbs in the gusts)
    this.leafG = gain(); loop(this.pink, flt('highpass', 1800, 0.5), flt('lowpass', 6500, 0.5), this.leafG).connect(this.amb);
    // ---- rain: a soft wash (pink, rolled off well below the hiss), a low drumming in a downpour, and
    // drops (grains: update)
    this.rainG = gain(); loop(this.pink, flt('highpass', 350, 0.5), flt('lowpass', 4200, 0.6), flt('lowpass', 6000, 0.5), this.rainG).connect(this.amb);
    this.rainLow = gain(); loop(this.brown, flt('lowpass', 220, 0.6), this.rainLow).connect(this.amb);
    // ---- hail: stones by the hundred on the ground, or on the roof over you; and the tornado: a roar with a beat in it, that you feel
    this.hailG = gain(); loop(this.noise, flt('highpass', 1500, 0.4), flt('lowpass', 7000, 0.5), this.hailG).connect(this.amb);
    this.tinG = gain(); loop(this.noise, flt('bandpass', 900, 1.2), this.tinG).connect(this.amb);
    this.twG = gain(); loop(this.brown, flt('lowpass', 210, 0.9), this.twG).connect(this.amb);
    this.twMid = gain(); loop(this.pink, flt('bandpass', 420, 0.7), this.twMid).connect(this.amb);
    // ---- running water: the body, the wash, and the babble (bubbles: update)
    this.riverG = gain(); loop(this.brown, flt('lowpass', 520, 0.6), this.riverG).connect(this.amb);
    this.riverMid = gain(); loop(this.pink, flt('bandpass', 1100, 0.6), flt('lowpass', 3500, 0.5), this.riverMid).connect(this.amb);
    this.sieveG = gain(); loop(this.pink, flt('bandpass', 2300, 1.1), this.sieveG).connect(this.amb); // (water combed through branches: game/strainers.js)
    // ---- fire: a soft roar under the crackle (grains: update); and the wildfire's
    this.fireG = gain(); loop(this.brown, flt('lowpass', 380, 0.6), this.fireG).connect(this.amb);
    this.fireG2 = gain(); loop(this.brown, flt('lowpass', 700, 0.5), this.fireG2).connect(this.amb);
    this.fireG2b = gain(); loop(this.pink, flt('bandpass', 900, 0.5), this.fireG2b).connect(this.amb);
    // ---- night insects: their own bus (the chirps are scheduled: update)
    this.crG = gain(); this.crG.connect(this.amb);
    // ---- dread: a low beating pair under filtered rumble, not a buzzing chord
    this.droneG = gain();
    for (const [f, g] of [[55, 0.5], [55.6, 0.5], [82.4, 0.25]]) { const o = ctx.createOscillator(); o.frequency.value = f; const og = gain(g); o.connect(og).connect(this.droneG); o.start(); }
    loop(this.brown, flt('lowpass', 140, 0.8), gain(0.6)).connect(this.droneG);
    this.droneG.connect(this.amb);
    // ---- the wisp's hum
    this.wispG = gain();
    for (const f of [880, 1318.5, 1760 * 1.003]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(this.wispG); o.start(); }
    this.wispG.connect(this.verb);
    this.ready = true;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  get t() { return this.ctx.currentTime; }
  set(param, v, k = 0.3) { param.setTargetAtTime(v, this.t, k); }

  // ------------------------------------------------- helpers
  pan(pos, from, yaw) {
    if (!pos || !from) return { p: 0, g: 1, d: 0 };
    const dx = pos.x - from.x, dz = pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const p = Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d));
    return { p: p * 0.85, g: Math.min(1, 9 / (d + 3)), d };
  }
  // an output for one sound: its level, where it sits left-right, how much echo, and how far off (the
  // air takes the highs from a far sound first)
  out(gainV, panV = 0, verb = 0.2, dist = 0) {
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = gainV;
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, panV));
    let head = p;
    if (dist > 6) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(900, 16000 / (1 + dist / 30)); lp.Q.value = 0.5; g.connect(lp).connect(p); } else g.connect(p);
    head.connect(this.sfx);
    if (verb) { const v = ctx.createGain(); v.gain.value = verb; head.connect(v).connect(this.verb); }
    return g;
  }
  at(t) { return this.t + 0.005 + t; }
  // a burst of filtered noise: (dur, centre, Q, level, filter type, where to, which noise, starting when)
  burst(dur, f, q, gain, type = 'bandpass', dest = null, buf = null, at = 0, attack = 0.004) {
    const ctx = this.ctx, t = this.at(at);
    const s = ctx.createBufferSource(); s.buffer = buf || this.noise;
    s.playbackRate.value = rnd(0.85, 1.15);
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ctx.createGain();
    const tau = Math.max(0.002, (dur - attack) / 5);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.setTargetAtTime(0, t + attack, tau);
    s.connect(fl).connect(g).connect(dest || this.sfx);
    s.start(t, Math.random() * 7); s.stop(t + attack + tau * 9 + 0.01); // (stopped only once it has died away: no click)
    return { flt: fl, g, s };
  }
  // a pitched sound: (from, to, dur, wave, level, where to, attack, starting when, vibrato depth). Saw and
  // square are rolled off above their first few harmonics, so they buzz less like a chip
  tone(f0, f1, dur, type = 'sine', gain = 0.2, dest = null, attack = 0.01, at = 0, vib = 0) {
    const ctx = this.ctx, t = this.at(at);
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    if (vib) { const l = ctx.createOscillator(); l.frequency.value = rnd(5, 7); const lg = ctx.createGain(); lg.gain.value = f0 * vib; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur * 3 + 0.2); }
    const g = ctx.createGain();
    const d0 = t + attack + (dur - attack) * 0.3, tau = Math.max(0.004, (dur - attack) / 5), end = d0 + tau * 9 + 0.01;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.setTargetAtTime(0, d0, tau);
    let head = o;
    if (type === 'sawtooth' || type === 'square') { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(9000, Math.max(f0, f1) * 4); lp.Q.value = 0.4; o.connect(lp); head = lp; }
    head.connect(g).connect(dest || this.sfx);
    o.start(t); o.stop(end);
    return o;
  }
  // a bird's note: a sine following a pitch path [[t, Hz], ...] (seconds from its start), a soft attack and
  // decay, a touch of its second harmonic so it isn't a test tone
  chirp(path, gain, dest, at = 0, h2 = 0.12) {
    const ctx = this.ctx, t = this.at(at), dur = path[path.length - 1][0];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.2));
    g.gain.setValueAtTime(gain, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur);
    g.connect(dest || this.sfx);
    for (const [mul, lv] of [[1, 1], [2, h2]]) {
      if (!lv) continue;
      const o = ctx.createOscillator(), og = ctx.createGain(); og.gain.value = lv;
      o.frequency.setValueAtTime(path[0][1] * mul, t);
      for (const [tt, f] of path.slice(1)) o.frequency.linearRampToValueAtTime(f * mul, t + tt);
      o.connect(og).connect(g); o.start(t); o.stop(t + dur + 0.02);
    }
  }
  // a voice: a buzz (sawtooth) through the formants of a throat - growls, roars, caws, hollers - with
  // its pitch wandering, and breath under it
  voice({ f0, f1, dur, formants, gain, dest, at = 0, jitter = 0.03, breath = 0.3, attack = 0.04 }) {
    const ctx = this.ctx, t = this.at(at);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const l = ctx.createOscillator(); l.frequency.value = rnd(9, 17); const lg = ctx.createGain(); lg.gain.value = f0 * jitter; l.connect(lg).connect(o.frequency);
    const tau = dur * 0.16, end = t + dur * 0.6 + tau * 9;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.setTargetAtTime(0, t + dur * 0.6, tau);
    const sum = ctx.createGain(); sum.gain.value = 1;
    for (const [f, q, lv] of formants) { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; const bg = ctx.createGain(); bg.gain.value = lv; o.connect(b).connect(bg).connect(sum); }
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; lp.Q.value = 0.5;
    sum.connect(lp).connect(g).connect(dest || this.sfx);
    o.start(t); l.start(t); o.stop(end); l.stop(end);
    if (breath) this.burst(dur * 0.9, formants[0][0] * 1.5, 0.7, gain * breath, 'bandpass', dest, this.pink, at, attack);
  }
  // a bubble: a short sine whose pitch rises as it closes (the sound of water: babble, drips, gulps)
  bubble(f, gain, dest, at = 0, dur = 0.05) {
    const ctx = this.ctx, t = this.at(at);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * rnd(1.4, 2.2), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.003); g.gain.setTargetAtTime(0, t + 0.004, dur / 3);
    o.connect(g).connect(dest || this.sfx); o.start(t); o.stop(t + dur * 2 + 0.02);
  }

  // ------------------------------------------------- banjo (Karplus-Strong)
  ks(freq) {
    const key = Math.round(freq * 10);
    if (this.ksCache.has(key)) return this.ksCache.get(key);
    const sr = this.ctx.sampleRate, len = Math.floor(sr * 3);
    const buf = this.ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const N = Math.floor(sr / freq);
    const ring = new Float32Array(N);
    // (a softer pluck: the excitation smoothed, a finger not a pick)
    let s = 0; for (let i = 0; i < N; i++) { s += 0.5 * ((Math.random() * 2 - 1) - s); ring[i] = s; }
    let idx = 0;
    const fadeAt = len - sr * 0.4;
    for (let i = 0; i < len; i++) {
      const a = ring[idx], b = ring[(idx + 1) % N];
      ring[idx] = (a + b) * 0.5 * 0.9965;
      d[i] = a * (i < 60 ? i / 60 : 1) * (i > fadeAt ? (len - i) / (len - fadeAt) : 1); // (faded out at its end: no click when the buffer runs out)
      idx = (idx + 1) % N;
    }
    this.ksCache.set(key, buf);
    return buf;
  }
  pluck(freq, when, gain = 0.25, dest = null, detune = 0) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.ks(freq);
    s.detune.value = detune;
    const g = ctx.createGain(); g.gain.value = gain;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 140;
    const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 420; body.Q.value = 1.2; body.gain.value = 4; // (the drum head)
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4800; lp.Q.value = 0.5;
    s.connect(hp).connect(body).connect(lp).connect(g).connect(dest || this.music);
    const v = ctx.createGain(); v.gain.value = 0.22; g.connect(v).connect(this.verb);
    s.start(Math.max(when, ctx.currentTime));
  }
  phrase(night) {
    const D = 293.66;
    const scale = night ? [0, 1, 3, 5, 6, 8, 10, 12] : [0, 2, 4, 5, 7, 9, 10, 12, 14];
    const t0 = this.t + 0.1;
    if (night) {
      const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        const s = scale[Math.floor(Math.random() * scale.length)];
        this.pluck(D * Math.pow(2, s / 12) * (Math.random() < 0.3 ? 0.5 : 1), t0 + i * (0.7 + Math.random() * 0.9), 0.16, null, (Math.random() - 0.5) * 30);
      }
    } else {
      // clawhammer-ish roll: melody note, then the drone 5th string
      const bars = 4 + Math.floor(Math.random() * 4);
      const tempo = 0.19;
      let deg = 0;
      for (let b = 0; b < bars; b++) {
        deg = Math.max(0, Math.min(scale.length - 1, deg + Math.floor(Math.random() * 5) - 2));
        const base = t0 + b * tempo * 4 + (Math.random() - 0.5) * 0.015; // (a player's hand, not a sequencer)
        this.pluck(D * Math.pow(2, scale[deg] / 12), base, 0.22);
        this.pluck(D * Math.pow(2, scale[Math.max(0, deg - 2)] / 12) * 0.5, base + tempo * 2, 0.13);
        this.pluck(D * 1.5 * 2, base + tempo * 3, 0.07);
      }
    }
  }

  // ------------------------------------------------- per-frame ambience
  update(dt, s) {
    if (!this.ready) return;
    const k = 0.4, now = this.t;
    const indoor = s.indoor ? 0.35 : 1, under = s.underground;
    const canopy = s.canopy ?? 0.6, wind = Math.min(5, s.wind || 0);
    // wind: a slow gusting of its own on top of the weather's (the woods breathe)
    this.gustP = (this.gustP || 0) + dt * rnd(0.15, 0.35);
    const gust = 0.75 + 0.25 * Math.sin(this.gustP) * Math.sin(this.gustP * 0.37 + 1.3);
    const wv = (0.02 + wind * 0.2) * gust * (under ? 0.15 : 1) * (s.indoor ? 0.45 : 1);
    this.set(this.windLow.gain, wv * (0.25 + wind * 0.15), 0.8);
    this.set(this.windG.gain, wv * (0.35 + (1 - canopy) * 0.5), 0.8); // (it whistles across the open)
    this.set(this.leafG.gain, wv * canopy * 0.55 * (s.season === 'winter' ? 0.25 : 1), 0.6); // (and roars in a canopy in leaf)
    this.windF.frequency.setTargetAtTime(380 + wind * 420 + Math.sin(now * 0.31) * 120 + gust * 80, now, 0.8);
    const bz = s.blizzard || 0, moan = 0.5 + 0.5 * Math.sin(this.gustP * 1.7) * Math.sin(this.gustP * 0.61 + 2);
    this.set(this.howlG.gain, Math.max(bz, s.fury || 0) * (1 + 0.6 * (s.fury || 0)) * (0.1 + 0.28 * moan) * (under ? 0 : s.indoor ? 0.6 : 1), 0.7); this.howlF.frequency.setTargetAtTime(430 + moan * 420 + bz * 120, now, 0.9);
    // rain
    const rain = s.rain || 0;
    this.set(this.rainG.gain, rain * 0.11 * indoor * (under ? 0 : 1), 1);
    this.set(this.rainLow.gain, rain * rain * 0.04 * (under ? 0 : 1), 1);
    if (rain > 0.03 && !under) {
      // drops: on leaves near you, on the litter, on your hat
      this.dropT -= dt * rain * (s.indoor ? 25 : 60);
      while (this.dropT < 0) {
        this.dropT += rnd(0.3, 1.7);
        const o = this.out(1, rnd(-0.9, 0.9), 0.05);
        if (s.indoor) this.burst(0.03, rnd(1500, 3500), 2.5, rnd(0.03, 0.07), 'bandpass', o, null, rnd(0, 0.05)); // (on the shingles overhead)
        else this.burst(rnd(0.012, 0.03), rnd(2000, 6500), rnd(2, 5), rnd(0.02, 0.06) * (0.6 + rain * 0.6), 'bandpass', o, null, rnd(0, 0.05), 0.001);
      }
    }
    // hail, each stone heard; and the tornado, its beat quicker the nearer it is
    const hl = under ? 0 : s.hail || 0, rf = s.hailRoof || 0;
    this.set(this.hailG.gain, hl * (rf ? 0.05 : 0.14), 0.5); this.set(this.tinG.gain, hl * rf * rf * 0.34, 0.5);
    if (hl > 0.03) {
      this.stoneT = (this.stoneT || 0) - dt * hl * 55;
      while (this.stoneT < 0) { this.stoneT += rnd(0.3, 1.7); const o = this.out(1, rnd(-0.9, 0.9), 0.08); if (rf > 0.8) { this.burst(0.05, rnd(700, 1700), 7, rnd(0.08, 0.2), 'bandpass', o, null, rnd(0, 0.05), 0.0005); } else this.burst(rnd(0.008, 0.02), rnd(900, 3200), rnd(1.5, 4), rnd(0.06, 0.18), 'bandpass', o, null, rnd(0, 0.05), 0.0005); }
    }
    const tw = (s.twister || 0) * (under ? 0.25 : s.indoor ? 0.8 : 1), beat = 0.78 + 0.22 * Math.sin(now * (7 + 9 * tw)) * Math.sin(now * 2.3);
    this.set(this.twG.gain, tw * 1.5 * beat, 0.12); this.set(this.twMid.gain, tw * tw * 0.55 * beat, 0.12);
    // running water
    const flood = s.flood || 0, near = Math.max(0, 1 - s.riverDist / 40), bore = under ? 0 : s.bore || 0, far = under ? 0 : Math.max(0, 1 - s.riverDist / (40 + flood * 110)); // (a river in flood is heard over the next rise; bore: a crest coming down on you)
    this.set(this.riverG.gain, near * near * 0.08 + far * far * flood * 0.13 + bore * bore * 0.5, k);
    this.set(this.riverMid.gain, near * near * 0.04 + far * far * flood * 0.05 + bore * bore * bore * 0.22, k);
    // stones the size of a stove going along the bed: you feel it in your feet
    if (flood > 0.6 && far > 0.4 || bore > 0.3) { this.knockT = (this.knockT || 0) - dt; if (this.knockT < 0) { this.knockT = rnd(0.25, 2.2) / (0.4 + flood + bore); this.burst(0.35, rnd(50, 95), 1.2, 0.3 * Math.max(far * far * flood * 0.7, bore), 'lowpass', this.out(1, rnd(-0.6, 0.6), 0.2), this.brown, 0, 0.004); } }
    this.set(this.sieveG.gain, under ? 0 : (s.sieve || 0) * 0.075, k);
    if (near > 0.25 && !under) {
      // the babble: bubbles bursting where the water runs over stones
      this.babbleT -= dt * (8 + near * 30);
      while (this.babbleT < 0) {
        this.babbleT += rnd(0.3, 1.7);
        this.bubble(rnd(280, 900) * (1 - flood * 0.3), rnd(0.01, 0.035) * near * near, this.out(1, rnd(-0.7, 0.7), 0.15), rnd(0, 0.06), rnd(0.03, 0.07));
      }
    }
    // a fire close by: its glow and its crackle, and now and then a knot that pops
    const fn = Math.max(0, 1 - s.fireDist / 9);
    this.set(this.fireG.gain, fn * fn * 0.09, k);
    if (s.fireDist < 7) {
      this.crackT -= dt * (6 + fn * 14);
      while (this.crackT < 0) {
        this.crackT += rnd(0.2, 1.8);
        const o = this.out(1, rnd(-0.4, 0.4), 0.1), a = rnd(0, 0.05);
        if (Math.random() < 0.07) { this.burst(0.06, 900, 0.8, 0.18 * fn, 'lowpass', o, this.brown, a, 0.001); this.burst(0.02, 3200, 1, 0.12 * fn, 'bandpass', o, null, a, 0.0005); }
        else this.burst(rnd(0.004, 0.015), rnd(2500, 7000), rnd(0.8, 2), rnd(0.03, 0.12) * fn, 'highpass', o, null, a, 0.0005);
      }
    }
    if (s.torch && Math.random() < dt * 2.5) this.burst(0.01, rnd(3000, 6000), 1.5, 0.025, 'highpass', null, null, 0, 0.0005);
    // night insects: crickets when it's warm enough, each its own chirp rhythm and pitch, scheduled ahead
    const warm = Math.max(0, Math.min(1, ((s.temp ?? 15) - 10) / 8));
    const insectSeason = s.season === 'summer' ? 1 : s.season === 'autumn' ? 0.6 : s.season === 'spring' ? 0.25 : 0;
    const crk = s.night && !under && rain < 0.4 ? warm * insectSeason : 0;
    this.set(this.crG.gain, crk * 0.05, 2);
    if (crk > 0.02) {
      if (!this.cricketT.length) for (let i = 0; i < 4; i++) { const g = this.ctx.createGain(); g.gain.value = rnd(0.4, 1); const pn = this.ctx.createStereoPanner(); pn.pan.value = rnd(-0.9, 0.9); g.connect(pn).connect(this.crG); this.cricketT.push({ t: now + rnd(0, 1), f: rnd(3900, 4700), per: rnd(0.42, 0.8), n: 2 + Math.floor(rnd(0, 3)), p: g }); }
      for (const c of this.cricketT) while (c.t < now + 0.3) {
        // a chirp: a few quick pulses of the wing's file
        for (let j = 0; j < c.n; j++) {
          const t = c.t + j * 0.028, ctx = this.ctx, o = ctx.createOscillator(); o.frequency.value = c.f;
          const g = ctx.createGain(); g.gain.setValueAtTime(0, Math.max(now, t)); g.gain.linearRampToValueAtTime(0.5, Math.max(now, t) + 0.006); g.gain.linearRampToValueAtTime(0, Math.max(now, t) + 0.02);
          o.connect(g).connect(c.p); o.start(Math.max(now, t)); o.stop(Math.max(now, t) + 0.03);
        }
        c.t += c.per * rnd(0.95, 1.05);
      }
    } else this.cricketT.length = 0;
    this.set(this.droneG.gain, Math.max(0, (s.dread - 35) / 65) * 0.08 + (under ? 0.02 : 0), 1.5);
    // music
    this.musicT -= dt;
    if (this.musicT < 0 && !under) {
      this.musicT = s.night ? 35 + Math.random() * 40 : 28 + Math.random() * 40;
      if (!(s.night && s.dread > 70)) this.phrase(s.night);
    }
    // ---- the living woods, by season and hour
    const hr = s.hour ?? 12, season = s.season || 'summer', quiet = under || rain > 0.3;
    const dawn = Math.exp(-Math.pow((hr - 6.3) / 1.2, 2));
    const birdRate = season === 'winter' ? 0.12 : (season === 'spring' ? 1 : season === 'summer' ? 0.7 : 0.35) * (0.25 + dawn * 2.5 + (hr > 17 && hr < 19.5 ? 0.6 : 0)) * (0.4 + canopy) * (1 - (s.hush || 0));   // (nothing sings with a hunter under it)
    this.birdT -= dt * birdRate;
    if (this.birdT < 0 && !s.night && !quiet) { this.birdT = 2 + Math.random() * 6; this.bird(season); }
    // cicadas: a swelling, pulsing drone through hot summer afternoons
    this.cicadaT = (this.cicadaT ?? 10) - dt;
    if (this.cicadaT < 0 && season === 'summer' && !s.night && (s.temp ?? 20) > 23 && !quiet) {
      this.cicadaT = 14 + Math.random() * 20;
      const o = this.out(0.03, rnd(-0.7, 0.7), 0.5, rnd(15, 40)), dur = rnd(5, 8), ctx = this.ctx, t = this.at(0);
      const src = ctx.createBufferSource(); src.buffer = this.noise; const b = this.flt('bandpass', rnd(4800, 5600), 8);
      const am = ctx.createGain(); am.gain.value = 0.5; const l = ctx.createOscillator(); l.frequency.value = rnd(80, 120); const lg = ctx.createGain(); lg.gain.value = 0.5; l.connect(lg).connect(am.gain);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + dur * 0.35); g.gain.setValueAtTime(1, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur);
      src.connect(b).connect(am).connect(g).connect(o); src.start(t, rnd(0, 7)); l.start(t); src.stop(t + dur); l.stop(t + dur);
    }
    // night: spring peepers by the water, green frogs and bullfrogs, katydids, owls, whip-poor-wills, coyotes
    this.hootT -= dt;
    if (this.hootT < 0 && s.night && !under) { this.hootT = 10 + Math.random() * 22; this.nightCall(s, season); }
    // in a cave: water dripping somewhere in the dark, into a pool
    if (under && Math.random() < dt * 0.9) this.bubble(rnd(1100, 2400), 0.08, this.out(1, rnd(-0.8, 0.8), 1.6), 0, rnd(0.03, 0.06));
    // the heart, when frightened
    if (s.dread > 55 || s.health < 30) {
      this.heartT -= dt;
      if (this.heartT < 0) {
        this.heartT = Math.max(0.4, 1.1 - s.dread / 140);
        this.tone(62, 42, 0.16, 'sine', 0.5, null, 0.01); this.tone(55, 38, 0.14, 'sine', 0.35, null, 0.01, 0.18);
      }
    }
  }

  bird(season) {
    const o = this.out(0.045, rnd(-0.8, 0.8), 0.35, rnd(10, 45)), r = Math.random();
    if (season === 'winter' && r < 0.6) {
      // chickadee: fee-bee, the second a whole step down
      this.chirp([[0, 3950], [0.22, 3900]], 1, o); this.chirp([[0, 3500], [0.28, 3450]], 1, o, 0.32);
    } else if (r < 0.3) {
      // wood thrush: ee-o-lay, fluted, then a buzzy trill
      const f = rnd(1600, 2000);
      this.chirp([[0, f], [0.1, f * 1.04]], 0.8, o, 0, 0.25);
      this.chirp([[0, f * 1.26], [0.12, f * 1.3]], 0.9, o, 0.14, 0.25);
      this.chirp([[0, f * 1.5], [0.08, f * 1.45], [0.16, f * 1.5]], 0.8, o, 0.3, 0.25);
      for (let i = 0; i < 7; i++) this.chirp([[0, rnd(3200, 3800)], [0.025, rnd(2900, 3300)]], 0.45, o, 0.5 + i * 0.03, 0);
    } else if (r < 0.55) {
      // cardinal: cheer-cheer, slurred down, then quick whistles
      const n = 2 + Math.floor(rnd(0, 3));
      for (let i = 0; i < n; i++) this.chirp([[0, 3800], [0.2, 2000]], 1, o, i * 0.32, 0.08);
      for (let i = 0; i < 4; i++) this.chirp([[0, 2600], [0.07, 3400]], 0.8, o, n * 0.32 + 0.1 + i * 0.12, 0.08);
    } else if (r < 0.8) {
      // red-eyed vireo: a short phrase asked and answered, over and over
      const f = rnd(2400, 3200);
      for (let i = 0; i < 3; i++) { const up = i % 2 === 0; this.chirp(up ? [[0, f], [0.06, f * 1.25], [0.12, f * 1.1]] : [[0, f * 1.2], [0.1, f * 0.85]], 0.9, o, i * 0.45); }
    } else {
      // a warbler: a trill that speeds and rises
      const f = rnd(4500, 6000);
      for (let i = 0; i < 9; i++) this.chirp([[0, f + i * 60], [0.03, f * 0.85 + i * 60]], 0.6, o, i * (0.07 - i * 0.003), 0.05);
    }
  }
  nightCall(s, season) {
    const r = Math.random();
    const near = (s.still ?? 999) < 260, loud = near ? 1 - (s.still / 260) * 0.7 : 0;
    if (near && season === 'summer' && (s.temp ?? 10) > 12 && r < 0.55) {
      // a pond in summer: green frogs plucking like a loose banjo string, and a bullfrog's jug-o-rum
      for (let i = 0; i < 5; i++) {
        const o = this.out(0.09 * loud, rnd(-0.8, 0.8), 0.4, rnd(10, 30)), a = i * 0.6 + rnd(0, 0.4);
        this.voice({ f0: rnd(190, 230), f1: 160, dur: 0.12, formants: [[400, 3, 1], [900, 4, 0.5]], gain: 0.5, dest: o, at: a, jitter: 0.01, breath: 0.1, attack: 0.004 });
      }
      if (Math.random() < 0.6) { const o = this.out(0.12 * loud, rnd(-0.5, 0.5), 0.6, 20); for (let i = 0; i < 3; i++) this.voice({ f0: 95, f1: 80, dur: 0.38, formants: [[220, 2.5, 1], [500, 3, 0.4]], gain: 0.7, dest: o, at: 2.5 + i * 0.5, jitter: 0.06, breath: 0.15 }); }
    } else if (season === 'spring' && (near || (s.water ?? 99) < 120) && (s.temp ?? 5) > 4 && r < (near ? 0.85 : 0.5)) {
      // spring peepers: a chorus of high rising peeps
      const n = near ? 50 : 26, v = near ? 0.035 + loud * 0.04 : 0.03;
      const outs = [0, 1, 2, 3].map(() => this.out(v, rnd(-0.9, 0.9), 0.4, rnd(10, 40)));
      for (let i = 0; i < n; i++) this.chirp([[0, rnd(2750, 2950)], [0.07, rnd(3100, 3300)]], 0.6, pick(outs), i * (near ? 0.06 : 0.11) + rnd(0, 0.08), 0.05);
    } else if ((season === 'summer' || season === 'autumn') && (s.temp ?? 10) > 14 && r < 0.4) {
      // katydids: ka-ty-did, ka-ty-didn't - rasping pulses
      const o = this.out(0.07, rnd(-0.8, 0.8), 0.3, rnd(10, 30));
      for (let k = 0; k < 4; k++) for (let i = 0; i < 3; i++) this.burst(0.045, rnd(3800, 4400), 4, 0.5, 'bandpass', o, null, k * 0.7 + i * 0.12, 0.003);
    } else if ((season === 'spring' || season === 'summer') && r < 0.65) {
      // whip-poor-will: whip-poor-WILL, three times
      const o = this.out(0.06, rnd(-0.8, 0.8), 0.6, rnd(30, 90));
      for (let i = 0; i < 3; i++) { const a = i * 0.95; this.chirp([[0, 1500], [0.08, 2000]], 1, o, a, 0.15); this.chirp([[0, 1350], [0.1, 1150]], 0.7, o, a + 0.12, 0.15); this.chirp([[0, 1300], [0.08, 1350], [0.2, 2300]], 1, o, a + 0.26, 0.15); }
    } else if (r < 0.88) {
      // barred owl: who-cooks-for-you, who-cooks-for-you-all: breathy hoots, the last one drawn out and falling
      const o = this.out(0.09, rnd(-0.8, 0.8), 0.7, rnd(30, 90));
      const T = [0, 0.28, 0.56, 0.84, 1.35, 1.63, 1.91, 2.19, 2.5];
      T.forEach((d, i) => {
        const last = i === 8, f = i % 4 === 3 ? 300 : 360;
        this.chirp([[0, f * 0.95], [0.04, f], [last ? 0.6 : 0.2, last ? f * 0.75 : f * 0.92]], 1, o, d, 0.2);
        this.burst(last ? 0.5 : 0.18, f * 2, 1.5, 0.12, 'bandpass', o, this.pink, d, 0.03);
      });
    }
    // (the coyotes are not in this lottery any more: the pack sings from where it is - coyotes(), below)
  }
  // The pack, from where it really is: yips breaking into howls, each animal on its own pitch so that three
  // sound like a dozen. Heard a kilometre off on a still night; after a kill, all yips and no tune.
  coyotes(pos, from, n = 3, excited = false) {
    if (!this.ready) return;
    const { p, d } = this.pan(pos, from, this.yaw || 0), lv = 0.02 + 0.3 * Math.min(1, 50 / (d + 30));
    for (let k = 0; k < Math.min(4, n); k++) {
      const o = this.out(lv, p + rnd(-0.12, 0.12), 0.8 + Math.min(0.6, d / 500), d), t0 = k * rnd(0.25, 0.6), y = excited ? 9 : 5;
      for (let i = 0; i < y; i++) this.voice({ f0: rnd(650, 950), f1: rnd(1000, 1300), dur: 0.12, formants: [[900, 4, 1], [1800, 5, 0.4]], gain: 0.5, dest: o, at: t0 + i * rnd(0.13, 0.2), jitter: 0.02, breath: 0.2, attack: 0.01 });
      if (!excited || k < 2) this.tone(rnd(560, 680), rnd(1050, 1250), rnd(1.3, 1.9), 'sine', 0.6, o, 0.25, t0 + y * 0.17, 0.02);
    }
  }
  // a coyote hit, or a deer pulled down; (snarl: the one that just bit you)
  yelp(pos, from, snarl = false) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.5 * g + 0.05, p, 0.4, d);
    if (snarl) this.voice({ f0: 190, f1: 130, dur: 0.45, formants: [[500, 2, 1], [1400, 3, 0.6], [2600, 4, 0.3]], gain: 0.7, dest: o, jitter: 0.14, breath: 0.8, attack: 0.02 });
    else for (let i = 0; i < 2; i++) this.voice({ f0: rnd(950, 1100), f1: 520, dur: 0.16, formants: [[1100, 4, 1], [2200, 5, 0.5]], gain: 0.6, dest: o, at: i * 0.2, jitter: 0.04, breath: 0.3, attack: 0.008 });
  }
  // The sentries, from where they sit: a jay's harsh falling jeer, a squirrel's bark run into a long
  // complaining buzz, crows mobbing. Which side it comes from is where the trouble is.
  scold(kind, pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.22 * g + 0.03, p, 0.45, d);
    if (kind === 'jay') { const n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) this.voice({ f0: rnd(1500, 1700), f1: rnd(1100, 1250), dur: 0.26, formants: [[2400, 4, 1], [3400, 5, 0.7], [4800, 6, 0.3]], gain: 0.6, dest: o, at: i * 0.36, jitter: 0.09, breath: 0.5, attack: 0.01 }); }
    else if (kind === 'crow') for (let i = 0; i < 5; i++) this.voice({ f0: rnd(580, 660), f1: 470, dur: 0.22, formants: [[1000, 3, 1], [1600, 4, 0.7], [2600, 5, 0.3]], gain: 0.7, dest: o, at: i * rnd(0.24, 0.3), jitter: 0.09, breath: 0.4, attack: 0.015 });
    else {
      for (let i = 0; i < 6; i++) this.burst(0.035, rnd(2600, 3400), 3, 0.7, 'bandpass', o, null, i * 0.11 + rnd(0, 0.02), 0.002);
      this.voice({ f0: 700, f1: 520, dur: 0.5, formants: [[2200, 3, 1], [3300, 4, 0.6]], gain: 0.45, dest: o, at: 0.75, jitter: 0.12, breath: 0.6, attack: 0.03 });
    }
  }
  // a raccoon surprised: a chittering trill
  coon(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.3 * g + 0.03, p, 0.3, d), f = rnd(1300, 1600);
    for (let i = 0; i < 8; i++) this.chirp([[0, f + rnd(-80, 80)], [0.04, f * 0.75]], 0.6, o, i * 0.055, 0.25);
  }

  // ------------------------------------------------- one-shots
  step(kind, sprint) {
    if (!this.ready) return;
    const v = sprint ? 1.25 : 1, o = this.out(1, rnd(-0.08, 0.08), 0.04);
    // every step a weight landing (a soft low thump) and what the ground does under it
    this.burst(0.09, 140, 0.7, 0.16 * v, 'lowpass', o, this.brown, 0, 0.006);
    if (kind === 'water') { this.burst(0.22, rnd(700, 1100), 0.7, 0.14 * v, 'bandpass', o, this.pink, 0.01, 0.01); for (let i = 0; i < 3; i++) this.bubble(rnd(400, 900), 0.05 * v, o, rnd(0.03, 0.12)); }
    else if (kind === 'wood') { this.burst(0.07, 320, 3, 0.25 * v, 'bandpass', o, null, 0, 0.002); this.burst(0.15, 180, 6, 0.08 * v, 'bandpass', o, null, 0.01); }
    else if (kind === 'snow') { this.burst(0.16, 1400, 0.8, 0.08 * v, 'bandpass', o, this.pink, 0.01, 0.03); for (let i = 0; i < 4; i++) this.burst(0.02, rnd(2500, 4500), 2, 0.03 * v, 'bandpass', o, null, 0.02 + i * 0.025); }
    else if (kind === 'ice') { this.burst(0.05, 2200, 3, 0.07 * v, 'bandpass', o, null, 0, 0.001); this.tone(240, 200, 0.06, 'triangle', 0.05 * v, o); }
    else if (kind === 'rock') { this.burst(0.04, rnd(1600, 2600), 2, 0.08 * v, 'bandpass', o, null, 0, 0.001); this.burst(0.06, 600, 1, 0.07 * v, 'lowpass', o, null, 0.005); }
    else { // dry leaves and litter: a crunch of small crackles spread over the footfall
      const n = 3 + Math.floor(rnd(0, 3));
      for (let i = 0; i < n; i++) this.burst(rnd(0.015, 0.04), rnd(1800, 5000), rnd(1, 2.5), rnd(0.03, 0.07) * v, 'bandpass', o, null, i * rnd(0.012, 0.03), 0.002);
      this.burst(0.1, 900, 0.6, 0.035 * v, 'bandpass', o, this.pink, 0, 0.01);
    }
  }
  // a boot letting go and catching again: a short scrape, by what is under it
  skid(kind, amt = 1) {
    if (!this.ready) return;
    const o = this.out(1, rnd(-0.12, 0.12), 0.04), v = 0.6 + amt * 0.5;
    if (kind === 'ice') { this.burst(0.28, 2600, 2.5, 0.07 * v, 'bandpass', o, null, 0, 0.03); this.tone(520, 300, 0.2, 'triangle', 0.025 * v, o, 0.03); }
    else if (kind === 'leaf') { this.burst(0.32, 1500, 0.7, 0.11 * v, 'bandpass', o, this.pink, 0, 0.05); for (let i = 0; i < 6; i++) this.burst(0.025, rnd(1800, 4200), 1.6, 0.05 * v, 'bandpass', o, null, i * 0.04, 0.002); }
    else { this.burst(0.3, 620, 0.8, 0.14 * v, 'bandpass', o, this.brown, 0, 0.04); for (let i = 0; i < 3; i++) this.burst(0.02, rnd(1400, 2600), 2, 0.05 * v, 'bandpass', o, null, 0.08 + i * 0.07, 0.001); }
    this.burst(0.1, 130, 0.7, 0.16 * v, 'lowpass', o, this.brown, 0.24, 0.006); // (and it bites)
  }
  // a hand slapped onto bark and taking your weight
  hold(amt = 1) {
    if (!this.ready) return;
    const o = this.out(1, 0, 0.04);
    this.burst(0.06, 480, 1.2, 0.22 * amt, 'bandpass', o, null, 0, 0.002); this.burst(0.18, 1100, 0.8, 0.09 * amt, 'bandpass', o, this.pink, 0.03, 0.02);
    if (amt > 0.7) this.burst(0.14, 170, 0.8, 0.3, 'lowpass', o, this.brown, 0.02, 0.005);
  }
  // a swimming stroke: the water drawn past your hands, and a little of it falling back
  stroke(amt = 1) {
    if (!this.ready) return;
    const o = this.out(1, rnd(-0.15, 0.15), 0.08);
    this.burst(0.5, rnd(420, 620), 0.7, 0.13 * amt, 'bandpass', o, this.pink, 0, 0.16); this.burst(0.3, rnd(1100, 1500), 0.8, 0.05 * amt, 'bandpass', o, this.pink, 0.16, 0.08);
    for (let i = 0; i < 3; i++) this.bubble(rnd(350, 900), 0.04 * amt, o, rnd(0.15, 0.55));
  }
  thunder(dist) {
    if (!this.ready) return;
    const delay = Math.min(4.5, dist / 343); // the speed of sound: count the seconds
    const near = Math.max(0.15, 1 - dist / 300);
    const o = this.out(0.85, rnd(-0.5, 0.5), 0.5, dist * 0.3);
    // close: the crack first, then the roll; far: only the roll, its top lost to the air
    if (dist < 90) { this.burst(0.35, 2500, 0.5, 0.45 * near, 'highpass', o, this.pink, delay, 0.002); this.burst(0.5, 180, 0.6, 0.8 * near, 'lowpass', o, this.brown, delay + 0.02, 0.005); }
    // the roll: several overlapping rumbles, each swelling and dying, as the sound comes in off the ridges
    const n = 4 + Math.floor(rnd(0, 3));
    for (let i = 0; i < n; i++) { const a = delay + 0.1 + i * rnd(0.25, 0.8), d = rnd(1.5, 3); this.burst(d, rnd(90, 160) + near * 120, 0.5, rnd(0.4, 0.8) * near, 'lowpass', o, this.brown, a, d * 0.25); }
    this.burst(4.5, 55, 0.7, 0.7 * near, 'lowpass', o, this.brown, delay + 0.2, 0.6);
  }
  // a hillside letting go: trunks snapping, then the long roar of earth and stone going down, and stones
  // knocking in it; from far off only the roar, its top taken by the air (and late, at the speed of sound)
  slide(pos, from, dist = 0, dur = 11) {
    if (!this.ready) return;
    const { p } = this.pan(pos, from, this.yaw || 0), near = Math.max(0.1, 1 - dist / 1600), delay = Math.min(4.5, dist / 343);
    const o = this.out(0.9, p, 0.6, dist * 0.35);
    if (dist < 900) for (let i = 0; i < 5; i++) this.burst(0.12, rnd(1100, 2600), 1.1, 0.4 * near, 'bandpass', o, null, delay + i * rnd(0.15, 0.7), 0.002);
    for (let i = 0; i < 7; i++) { const a = delay + 0.3 + i * dur / 8, d = rnd(2, 3.5); this.burst(d, rnd(70, 150) + near * 60, 0.6, rnd(0.5, 0.85) * near, 'lowpass', o, this.brown, a, d * 0.3); }
    this.burst(dur, 48, 0.7, 0.85 * near, 'lowpass', o, this.brown, delay + 0.4, dur * 0.3);
    if (dist < 600) for (let i = 0; i < 16; i++) this.burst(0.07, rnd(600, 1500), 2, 0.14 * near, 'bandpass', o, this.pink, delay + 1 + rnd(0, dur * 0.8), 0.003);
  }
  growl(pos, from, amt = 1) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.9 * g * amt + 0.1, p, 0.3, d);
    this.voice({ f0: 62, f1: 48, dur: 2.0, formants: [[180, 2, 1], [420, 3, 0.6], [900, 4, 0.2]], gain: 0.6, dest: o, jitter: 0.12, breath: 0.5, attack: 0.25 });
  }
  roar(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(1.0 * g + 0.2, p, 0.5, d);
    this.voice({ f0: 170, f1: 75, dur: 1.4, formants: [[350, 2, 1], [800, 3, 0.7], [1600, 4, 0.3]], gain: 0.7, dest: o, jitter: 0.06, breath: 0.6, attack: 0.06 });
  }
  shriek(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.7 * g + 0.15, p, 0.6, d);
    this.voice({ f0: 900, f1: 1900, dur: 0.8, formants: [[1200, 4, 1], [2600, 5, 0.6]], gain: 0.4, dest: o, jitter: 0.04, breath: 0.5, attack: 0.03 });
  }
  call(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.35 * g + 0.08, p, 1.2, d);
    // a long, wet, almost-human holler: an ooh opening into an ah, wavering
    this.voice({ f0: 220, f1: 150, dur: 2.6, formants: [[350, 4, 1], [800, 5, 0.5], [2400, 6, 0.15]], gain: 0.4, dest: o, jitter: 0.05, breath: 0.4, attack: 0.4 });
  }
  stinger(big = false) {
    if (!this.ready) return;
    // dread: a cluster bowed softly into being and left hanging, with a tremble in it
    const o = this.out(big ? 0.35 : 0.22, 0, 0.9);
    for (const f of [233, 247, 262, 349]) this.tone(f * (big ? 1 : 0.5), f * (big ? 1.01 : 0.495), big ? 2 : 2.8, 'triangle', 0.12, o, big ? 0.15 : 0.6, 0, 0.004);
    this.burst(big ? 2 : 2.8, 600, 0.8, 0.1, 'bandpass', o, this.pink, 0, 0.5);
  }
  hoof(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.5 * g, p, 0.3, d);
    for (const a of [0, 0.11, 0.3, 0.42]) { this.burst(0.05, rnd(500, 750), 2, 0.5, 'bandpass', o, null, a, 0.002); this.burst(0.08, 150, 1, 0.4, 'lowpass', o, this.brown, a, 0.004); }
  }
  whisper() {
    if (!this.ready) return;
    const o = this.out(0.2, rnd(-1, 1), 0.8);
    for (let i = 0; i < 5; i++) this.burst(rnd(0.18, 0.38), rnd(2500, 5000), 5, 0.4, 'bandpass', o, this.pink, i * 0.16 + rnd(0, 0.08), 0.04);
  }
  wispTouch() { if (!this.ready) return; const o = this.out(0.35, 0, 1); this.tone(1760, 220, 1.5, 'sine', 0.4, o); this.whisper(); }
  wispPop() { if (!this.ready) return; this.tone(2200, 3300, 0.3, 'sine', 0.18, this.out(0.4, 0, 0.8)); }
  // the power line overhead: mains hum, and its octaves
  powerHum(level) {
    if (!this.ready || !level && !this.pwG) return;
    if (!this.pwG) { const c = this.ctx; this.pwG = c.createGain(); this.pwG.gain.value = 0; for (const [f, v] of [[120, 0.6], [240, 0.3], [360, 0.12], [600, 0.05]]) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = v; o.connect(g).connect(this.pwG); o.start(); } this.pwG.connect(this.amb); }
    this.set(this.pwG.gain, level * 0.05, 0.4);
  }
  // an arc: a hard crackle and the buzz of the line in it
  arc(pos, from, amt = 1) {
    if (!this.ready) return; const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(Math.max(0.05, g) * amt, p, 0.3, d);
    for (let i = 0; i < 3 + amt * 6; i++) this.burst(rnd(0.01, 0.04), rnd(2500, 7000), 0.8, 0.5, 'highpass', o, null, rnd(0, 0.1 + amt * 0.35), 0.0008);
    this.tone(120, 118, 0.12 + amt * 0.4, 'sawtooth', 0.3, o, 0.003); if (amt > 0.8) this.burst(0.3, 220, 0.7, 1, 'lowpass', o, this.brown, 0, 0.002);
  }
  wispHum(level) { if (!this.ready) return; this.set(this.wispG.gain, level * 0.025, 0.3); }
  // a rattlesnake: dry clicks too fast to count, swelling in and held
  rattle(pos, from, dur = 1.3) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.5 * g + 0.02, p, 0.12, d), n = Math.floor(dur / 0.019);
    for (let i = 0; i < n; i++) this.burst(0.012, rnd(5200, 7600), 1.2, 0.5 * Math.min(1, i / 7) * Math.min(1, (n - i) / 5), 'bandpass', o, null, i * 0.019 + rnd(0, 0.003), 0.001);
  }
  hiss() { if (!this.ready) return; this.burst(0.7, 3500, 0.6, 0.16, 'highpass', null, this.pink, 0, 0.01); }
  whoosh(lit) { if (!this.ready) return; this.burst(0.3, lit ? 700 : 1300, 0.7, lit ? 0.25 : 0.14, 'bandpass', null, this.pink, 0, 0.06); if (lit) this.burst(0.25, 300, 0.7, 0.1, 'lowpass', null, this.brown, 0.03, 0.05); }
  chop() { if (!this.ready) return; const o = this.out(1, 0.1, 0.2); this.burst(0.05, 1200, 2, 0.35, 'bandpass', o, null, 0, 0.0008); this.burst(0.14, 380, 4, 0.3, 'bandpass', o, null, 0.004, 0.002); this.burst(0.1, 120, 0.8, 0.3, 'lowpass', o, this.brown, 0.002); }
  thunk() { if (!this.ready) return; this.burst(0.05, 1500, 2.5, 0.35, 'bandpass', null, null, 0, 0.0008); this.burst(0.16, 260, 3, 0.35, 'bandpass', null, null, 0.003); this.burst(0.12, 110, 0.8, 0.3, 'lowpass', null, this.brown, 0.002); }
  rustle() { if (!this.ready) return; for (let i = 0; i < 4; i++) this.burst(rnd(0.04, 0.09), rnd(2000, 4500), 1.2, 0.05, 'bandpass', null, this.pink, i * rnd(0.02, 0.05), 0.01); }
  brush() { if (!this.ready) return; this.burst(0.35, 2500, 0.6, 0.06, 'bandpass', this.out(1, rnd(-0.5, 0.5), 0.05), this.pink, 0, 0.08); this.rustle(); } // (pushing through brush)
  splash() { if (!this.ready) return; const o = this.out(1, rnd(-0.5, 0.5), 0.3); this.burst(0.5, 900, 0.6, 0.3, 'bandpass', o, this.pink, 0, 0.003); for (let i = 0; i < 6; i++) this.bubble(rnd(300, 1000), 0.08, o, rnd(0.02, 0.35)); }
  // a fish back into the water, or something bigger going in after it (k: how big)
  plop(pos, from, k = 0.5) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out((0.25 + 0.6 * Math.min(1.4, k)) * g + 0.01, p, 0.25, d);
    this.burst(0.09 + 0.25 * k, 1300 - 350 * k, 0.7, 0.45, 'bandpass', o, this.pink, 0, 0.003); this.burst(0.07, 240, 1, 0.3 * k, 'lowpass', o, this.brown, 0, 0.003);
    for (let i = 0; i < 2 + k * 4; i++) this.bubble(rnd(350, 1100), 0.1, o, rnd(0.02, 0.1 + 0.25 * k));
  }
  strain(k) { if (!this.ready) return; this.burst(0.07, 500 + 900 * k, 9, 0.06 + 0.12 * k, 'bandpass', null, null, 0, 0.01); } // (a line near its breaking)
  thud() { if (!this.ready) return; this.burst(0.3, 120, 0.7, 0.6, 'lowpass', null, this.brown, 0, 0.004); this.burst(0.08, 700, 1, 0.15, 'bandpass', null, null, 0, 0.002); }
  hurt() { if (!this.ready) return; this.burst(0.2, 150, 0.7, 0.5, 'lowpass', null, this.brown, 0, 0.003); this.voice({ f0: 170, f1: 120, dur: 0.35, formants: [[600, 3, 1], [1100, 4, 0.4]], gain: 0.2, at: 0.03, jitter: 0.05, breath: 1.2, attack: 0.02 }); }
  glass() { if (!this.ready) return; for (let i = 0; i < 6; i++) this.tone(rnd(3000, 6000), 2000, 0.25, 'sine', 0.08, null, 0.002, i * 0.03); this.burst(0.4, 5000, 1, 0.25, 'highpass', null, null, 0, 0.001); }
  pickup() { if (!this.ready) return; this.burst(0.09, 1600, 1, 0.1, 'bandpass', null, this.pink, 0, 0.005); this.burst(0.06, 250, 1.5, 0.12, 'bandpass', null, null, 0.02, 0.003); }
  craft() { if (!this.ready) return; [0, 0.11, 0.24].forEach((d) => { this.burst(0.06, rnd(500, 900), 4, 0.25, 'bandpass', null, null, d, 0.001); this.burst(0.05, 150, 1, 0.15, 'lowpass', null, this.brown, d); }); }
  ignite() { if (!this.ready) return; this.burst(0.25, 3000, 0.7, 0.22, 'highpass', null, this.pink, 0, 0.002); this.burst(1.0, 500, 0.6, 0.25, 'lowpass', null, this.brown, 0.08, 0.2); }
  eat() { if (!this.ready) return; [0, 0.17, 0.35].forEach((d) => { this.burst(0.06, rnd(1500, 2500), 1.2, 0.1, 'bandpass', null, null, d, 0.002); this.burst(0.05, 300, 1, 0.08, 'lowpass', null, this.brown, d); }); }
  drink() { if (!this.ready) return; [0, 0.42, 0.84].forEach((d) => { this.bubble(rnd(250, 350), 0.18, null, d, 0.09); this.burst(0.12, 500, 1, 0.08, 'lowpass', null, this.brown, d + 0.02, 0.01); }); }
  bell() { if (!this.ready) return; const o = this.out(0.35, 0, 1.2); for (const [m, g] of [[0.5, 0.25], [1, 0.3], [1.19, 0.15], [1.56, 0.1], [2, 0.08], [2.66, 0.05]]) this.tone(220 * m, 220 * m * 0.997, 4, 'sine', g, o, 0.004); }
  // a locomotive's chime whistle, as far off as it is: l long, s short; and the valley's far wall giving it back
  steamWhistle(pos, from, how = 'llsl') {
    if (!this.ready) return;
    const { p, d } = this.pan(pos, from, this.yaw || 0), k = Math.min(1, 90 / (d + 60)), lag = Math.min(6, d / 340), O = [this.out(0.05 + 0.4 * k, p, 0.5 + Math.min(1, d / 900), d), this.out(0.03 + 0.1 * k, -p * 0.7, 1.6, d + 500)];
    let t = lag; for (const c of how) { const L = c === 'l' ? 1.7 : 0.4; O.forEach((o, e) => { const at = t + e * 1.9; for (const f of [311, 370, 466, 554]) this.tone(f * 0.97, f, L, 'triangle', e ? 0.5 : 0.8, o, 0.09, at, 0.004); if (d < 700 && !e) this.burst(L, 2400, 0.7, 0.12 * k, 'bandpass', o, this.pink, at, 0.06); }); t += L + 0.45; }
  }
  chuff(pos, from, pull = 0.5) { if (!this.ready) return; const { p, d } = this.pan(pos, from, this.yaw || 0), o = this.out((0.25 + 0.5 * pull) * Math.min(1, 28 / (d + 14)), p, 0.35, d); this.burst(0.2, 420 + 500 * pull, 0.6, 0.9, 'bandpass', o, this.pink, 0, 0.012); this.burst(0.3, 90, 0.8, 0.7, 'lowpass', o, this.brown, 0.02, 0.02); }
  whistle() { if (!this.ready) return; const o = this.out(0.15, 0, 0.8); [880, 1046, 988, 784].forEach((f, i) => this.tone(f, f * 1.01, 0.28, 'sine', 1, o, 0.04, i * 0.26, 0.004)); }
  echoWhistle() { if (!this.ready) return; const o = this.out(0.08, rnd(-1, 1), 1.4, 300); [880, 1046, 988, 784].forEach((f, i) => this.tone(f * 0.94, f * 0.9, 0.34, 'sine', 1, o, 0.04, 2.5 + i * 0.3, 0.004)); }
  ui() { if (!this.ready) return; this.burst(0.03, 2200, 2, 0.06, 'bandpass', null, null, 0, 0.001); }
  win() {
    if (!this.ready) return;
    const D = 293.66; const t0 = this.t + 0.1;
    [0, 4, 7, 12, 7, 9, 12, 16, 14, 12].forEach((s, i) => this.pluck(D * Math.pow(2, s / 12), t0 + i * 0.25, 0.28));
  }
  snort(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.5 * g + 0.05, p, 0.35, d);
    // a deer's alarm blow: a hard nasal burst of breath
    this.burst(0.3, 900, 1.2, 0.7, 'bandpass', o, this.pink, 0, 0.005); this.burst(0.25, 2200, 1.5, 0.3, 'bandpass', o, null, 0, 0.004);
  }
  bearHuff(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.8 * g + 0.1, p, 0.35, d);
    [0, 0.35, 0.7].forEach((a) => { this.burst(0.25, 500, 0.8, 0.7, 'lowpass', o, this.pink, a, 0.01); this.burst(0.08, 160, 1, 0.5, 'lowpass', o, this.brown, a, 0.004); }); // (huffs and a jaw-pop)
    this.burst(0.02, 1800, 3, 0.4, 'bandpass', o, null, 1.0, 0.0008);
  }
  bearRoar(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(1.0 * g + 0.2, p, 0.45, d);
    this.voice({ f0: 140, f1: 70, dur: 1.3, formants: [[300, 2, 1], [650, 3, 0.7], [1300, 4, 0.25]], gain: 0.75, dest: o, jitter: 0.1, breath: 0.7, attack: 0.08 });
  }
  chitter(kind) {
    if (!this.ready) return;
    const o = this.out(0.08, rnd(-0.75, 0.75), 0.25, rnd(5, 20));
    if (kind === 'squirrel') for (let i = 0; i < 8; i++) this.burst(0.03, rnd(2800, 3800), 3, 0.6, 'bandpass', o, null, i * 0.06 + rnd(0, 0.015), 0.002); // (a scolding chatter)
    else this.burst(0.25, 1500, 1, 0.4, 'bandpass', o, this.pink, 0, 0.01); // (a rabbit bolting through the litter)
  }
  flush() {
    if (!this.ready) return;
    // a turkey or grouse going up: wings beating hard, then slowing as it gets away
    const o = this.out(0.25, rnd(-0.5, 0.5), 0.35);
    let a = 0; for (let i = 0; i < 14; i++) { this.burst(0.06, rnd(300, 600), 0.8, 0.6 * (1 - i / 18), 'lowpass', o, this.pink, a, 0.005); a += 0.045 + i * 0.006; }
  }
  crow() {
    if (!this.ready) return;
    const o = this.out(0.08, rnd(-0.9, 0.9), 0.7, rnd(20, 80)), n = 1 + Math.floor(Math.random() * 3);
    // caw: a harsh nasal voice
    for (let i = 0; i < n; i++) this.voice({ f0: rnd(560, 640), f1: 460, dur: 0.3, formants: [[1000, 3, 1], [1600, 4, 0.7], [2600, 5, 0.3]], gain: 0.7, dest: o, at: i * 0.38, jitter: 0.08, breath: 0.4, attack: 0.02 });
  }
  woodpecker() {
    if (!this.ready) return;
    const o = this.out(0.12, rnd(-0.9, 0.9), 0.6, rnd(20, 60));
    // a drum on a dead limb: quick knocks, the wood ringing, speeding and fading
    let a = 0; for (let i = 0; i < 16; i++) { this.burst(0.03, rnd(1100, 1400), 7, 0.8 * (1 - i / 22), 'bandpass', o, null, a, 0.0006); a += 0.05 - i * 0.0012; }
  }
  // a tom turkey's gobble: a fast falling rattle, all throat, that carries half a kilometre at dawn
  gobble(pos, from) {
    if (!this.ready) return;
    const { p, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.03 + 0.24 * Math.min(1, 40 / (d + 25)), p, 0.6 + Math.min(0.5, d / 700), d);
    for (let i = 0, t = 0; i < 12; i++) { const f = (i < 3 ? 620 + i * 90 : 820 - (i - 3) * 38) * rnd(0.96, 1.04); this.chirp([[0, f], [0.02, f * 1.35], [0.055, f * 0.8]], 0.9 * (1 - i * 0.05), o, t, 0.12); this.burst(0.03, f * 1.8, 2, 0.25, 'bandpass', o, null, t, 0.002); t += 0.062 + i * 0.002; }
  }
  // antlers: a dry hard rattle of bone on bone
  antlers(pos, from) {
    if (!this.ready) return;
    const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.35 * g + 0.02, p, 0.4, d);
    let t = 0; for (let i = 0; i < 3 + Math.floor(rnd(0, 4)); i++) { this.burst(0.035, rnd(1300, 2300), 6, rnd(0.4, 0.9), 'bandpass', o, null, t, 0.0008); this.burst(0.05, rnd(500, 700), 5, 0.4, 'bandpass', o, null, t, 0.001); t += rnd(0.03, 0.16); }
  }
  // a beaver's tail flat on the water: a crack, the boom under it, and the splash falling back
  slap(pos, from) {
    if (!this.ready) return;
    const { p, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.08 + 0.92 * Math.min(1, 18 / (d + 1)), p, 0.35 + Math.min(0.4, d / 300), d);
    this.burst(0.05, 1500, 0.9, 0.7, 'bandpass', o, null, 0, 0.0008); this.burst(0.3, 130, 0.7, 0.8, 'lowpass', o, this.brown, 0, 0.003); this.burst(0.5, 900, 0.6, 0.35, 'bandpass', o, this.pink, 0.03, 0.01);
  }
  // a great horned owl, from its tree: hoo, h'HOO, hoo, hoo - deep, soft, and carrying a kilometre; its mate a little higher
  hoot(pos, from, high = false) {
    if (!this.ready) return;
    const { p, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.03 + 0.2 * Math.min(1, 40 / (d + 25)), p, 0.8 + Math.min(0.5, d / 700), d), f = high ? 300 : 235;
    [[0, 0.32, 1], [0.55, 0.12, 0.7], [0.72, 0.4, 1.1], [1.45, 0.34, 0.9], [2.1, 0.36, 0.85]].forEach(([t, L, g]) => { this.chirp([[0, f * 0.94], [0.05, f], [L, f * 0.95]], g, o, t, 0.1); this.burst(L, f * 2, 1.5, 0.08 * g, 'bandpass', o, this.pink, t, 0.04); });
  }
  // a fox at night in the winter: a hoarse scream, or three dry barks
  foxBark(pos, from, scream = false) {
    if (!this.ready) return;
    const { p, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.03 + 0.22 * Math.min(1, 40 / (d + 25)), p, 0.6, d);
    if (scream) this.voice({ f0: 900, f1: 620, dur: 0.9, formants: [[1300, 3, 1], [2600, 4, 0.6]], gain: 0.6, dest: o, jitter: 0.12, breath: 0.9, attack: 0.05 });
    else for (let i = 0; i < 3; i++) this.voice({ f0: 620, f1: 430, dur: 0.13, formants: [[1000, 3, 1], [2100, 4, 0.5]], gain: 0.6, dest: o, at: i * 0.38, jitter: 0.08, breath: 0.6, attack: 0.01 });
  }
  bobcat(pos = null, from = null) {
    if (!this.ready) return;
    const q = pos ? this.pan(pos, from, this.yaw || 0) : null, o = q ? this.out(0.03 + 0.25 * Math.min(1, 40 / (q.d + 25)), q.p, 1.2, q.d) : this.out(0.15, rnd(-1, 1), 1.2, rnd(40, 120));
    this.voice({ f0: 800, f1: 1300, dur: 0.9, formants: [[1100, 4, 1], [2400, 5, 0.5]], gain: 0.4, dest: o, jitter: 0.06, breath: 0.4, attack: 0.08 });
    this.voice({ f0: 1250, f1: 600, dur: 1.1, formants: [[1000, 4, 1], [2200, 5, 0.5]], gain: 0.35, dest: o, at: 0.9, jitter: 0.06, breath: 0.4, attack: 0.05 });
  }
  creak() {
    if (!this.ready) return;
    const o = this.out(0.3, rnd(-0.5, 0.5), 0.5);
    // a trunk straining in the wind: a slow scrape of wood on wood, then the limb gives
    this.voice({ f0: 95, f1: 150, dur: 1.2, formants: [[400, 6, 1], [900, 8, 0.5]], gain: 0.4, dest: o, jitter: 0.25, breath: 0, attack: 0.3 });
    this.burst(0.6, 600, 0.6, 0.6, 'lowpass', o, this.brown, 1.3, 0.01);
  }
  crash() {
    if (!this.ready) return;
    const o = this.out(0.7, 0, 0.5);
    // a tree going over: cracking, the crown thrashing down through the others, the thud
    for (let i = 0; i < 8; i++) this.burst(0.05, rnd(1500, 3500), 1.5, 0.35, 'bandpass', o, null, i * rnd(0.05, 0.12), 0.001);
    this.burst(1.2, 2500, 0.5, 0.25, 'bandpass', o, this.pink, 0.5, 0.3);
    this.burst(1.0, 140, 0.7, 0.9, 'lowpass', o, this.brown, 1.2, 0.008);
  }
  // ice: a limb letting go under it, a shot and its echo; what was on it coming down after, like a tray of glasses; and a tick or two of it in the wind
  iceCrack(amt = 1, dist = 0) {
    if (!this.ready) return; const near = amt * Math.max(0.12, 1 - dist / 420), o = this.out(0.8 * near, rnd(-0.7, 0.7), 0.7, dist), at = Math.min(1.3, dist / 343);
    this.burst(0.05, 2600, 0.7, 0.9, 'highpass', o, null, at, 0.0005); this.burst(0.16, 620, 1, 0.8, 'bandpass', o, null, at, 0.001); for (let i = 0; i < 4; i++) this.burst(0.03, rnd(1200, 3200), 2, 0.3, 'bandpass', o, null, at + 0.06 + i * rnd(0.04, 0.12), 0.0008);
  }
  iceFall(amt = 1) {
    if (!this.ready) return; const o = this.out(0.5 * amt, rnd(-0.5, 0.5), 0.5); this.burst(0.5, 160, 0.8, 0.8, 'lowpass', o, this.brown, 0, 0.005); this.burst(0.9, 5200, 0.6, 0.3, 'highpass', o, this.pink, 0, 0.01);
    for (let i = 0; i < 16; i++) { const f = rnd(2600, 7200); this.tone(f, f * 0.97, rnd(0.06, 0.2), 'sine', rnd(0.03, 0.09), o, 0.001, rnd(0, 1.1)); }
  }
  iceTick(amt = 1) { if (!this.ready) return; const o = this.out(0.35 * amt, rnd(-0.9, 0.9), 0.5); for (let i = 0, n = 2 + Math.floor(rnd(0, 4)); i < n; i++) { const f = rnd(3200, 7600); this.tone(f, f * 0.98, rnd(0.05, 0.14), 'sine', rnd(0.03, 0.09), o, 0.001, i * rnd(0.03, 0.14)); } }
  cough() { if (!this.ready) return; [0, 0.28].forEach((d) => this.voice({ f0: 180, f1: 140, dur: 0.18, formants: [[700, 2, 1], [1500, 3, 0.5]], gain: 0.15, at: d, jitter: 0.1, breath: 2, attack: 0.005 })); }
  shiver() { if (!this.ready) return; for (let i = 0; i < 10; i++) this.burst(0.03, rnd(2500, 3500), 2, 0.04, 'bandpass', null, this.pink, i * 0.05, 0.004); }
  fireRoar(level) { if (!this.ready || !this.fireG2) return; this.set(this.fireG2.gain, level * 0.45, 0.5); this.set(this.fireG2b.gain, level * 0.15, 0.5); }
  // ---- birds and small life as signs (game/birds.js): everything here is heard from where it is ----
  // a bunch of small birds going up: wings, and thin alarm notes
  flutter(pos, from) {
    if (!this.ready) return; const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.5 * g + 0.02, p, 0.3, d);
    for (let i = 0; i < 16; i++) this.burst(0.035, rnd(1400, 3200), 1.5, 0.05, 'bandpass', o, this.pink, i * 0.045 + Math.random() * 0.03, 0.004);
    for (let i = 0; i < 5; i++) { const f = rnd(5200, 7200); this.tone(f, f * 0.93, 0.06, 'sine', 0.035, o, 0.004, 0.1 + i * 0.16 + Math.random() * 0.08); }
  }
  // the heron going off: a hoarse, slow croak, twice or three times
  croak(pos, from) {
    if (!this.ready) return; const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.6 * g + 0.04, p, 0.4, d);
    const n = 2 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) this.voice({ f0: rnd(150, 175), f1: rnd(105, 125), dur: 0.36, formants: [[850, 3, 1], [1700, 4, 0.7], [2600, 5, 0.3]], gain: 0.2, dest: o, at: 0.15 + i * 0.75 + Math.random() * 0.15, jitter: 0.3, breath: 2.5, attack: 0.02 });
  }
  // a red-tail high up: one long falling scream, thin with the distance
  keer(pos, from) {
    if (!this.ready) return; const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.35 * g + 0.035, p, 0.6, d);
    this.voice({ f0: 2900, f1: 1750, dur: 1.5, formants: [[2600, 3, 1], [3800, 4, 0.5]], gain: 0.07, dest: o, jitter: 0.12, breath: 1.6, attack: 0.05 });
  }
  // geese passing over: two-note honks, never quite together
  honk(pos, from) {
    if (!this.ready) return; const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.4 * g + 0.06, p, 0.55, d);
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) { const f = rnd(330, 420), at = i * rnd(0.22, 0.5); this.voice({ f0: f, f1: f * 1.42, dur: 0.11, formants: [[900, 3, 1], [1900, 4, 0.5]], gain: 0.07, dest: o, at, jitter: 0.06, breath: 0.6, attack: 0.012 }); this.voice({ f0: f * 1.45, f1: f * 1.3, dur: 0.2, formants: [[1100, 3, 1], [2100, 4, 0.5]], gain: 0.08, dest: o, at: at + 0.11, jitter: 0.06, breath: 0.6, attack: 0.01 }); }
  }
  // swallows hunting: a quick dry twitter
  twitter(pos, from) {
    if (!this.ready) return; const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.3 * g + 0.02, p, 0.25, d);
    const n = 4 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) { const f = rnd(3600, 5600); this.tone(f, f * rnd(0.8, 1.25), 0.045, 'sine', 0.03, o, 0.005, i * 0.07 + Math.random() * 0.02); }
  }
  // ---- end birds ----
  // ---- people and bees (game/folk.js, game/work.js) ----
  // a bee let go from the hand: a thin buzz that circles twice and thins away
  bee() {
    if (!this.ready) return; const o = this.out(0.5, 0, 0.08);
    for (let i = 0; i < 14; i++) { const f = 215 + Math.sin(i * 1.3) * 20; this.tone(f, f + rnd(-12, 12), 0.17, 'sawtooth', 0.014 * (1 - i / 15), o, 0.03, i * 0.15); }
  }
  // somebody at his camp, heard before he is seen: an axe on dry wood (0), a cough (1), a few notes whistled (2)
  camp(pos, from, what = 0) {
    if (!this.ready) return; const { p, g, d } = this.pan(pos, from, this.yaw || 0), o = this.out(0.5 * g + 0.02, p, 0.5, d);
    if (what === 0) { const n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) { const at = i * rnd(0.7, 0.95); this.burst(0.05, 1200, 2, 0.3, 'bandpass', o, null, at, 0.0008); this.burst(0.14, 380, 4, 0.26, 'bandpass', o, null, at + 0.004, 0.002); } }
    else if (what === 1) for (let i = 0; i < 2; i++) this.voice({ f0: rnd(120, 140), f1: 90, dur: 0.16, formants: [[700, 3, 1], [1300, 4, 0.5]], gain: 0.16, dest: o, at: i * 0.3, jitter: 0.3, breath: 1.4, attack: 0.01 });
    else { let f = rnd(900, 1100); const n = 4 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) { const f1 = f * [1.12, 0.89, 1.26, 0.94, 1.06][i % 5]; this.tone(f, f1, 0.26, 'sine', 0.03, o, 0.03, i * 0.3); f = f1; } }
  }
}
