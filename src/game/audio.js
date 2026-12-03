// Fully procedural WebAudio: weather, river, fire, critters, creatures and a Karplus-Strong banjo.

export class Audio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.ksCache = new Map();
    this.musicT = 8;
    this.birdT = 3;
    this.hootT = 15;
    this.heartT = 0;
  }

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.gain.value = 0.5; this.music.connect(this.master);
    // reverb (synthetic impulse) for the holler
    this.verb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    this.verb.buffer = ir;
    this.verbGain = ctx.createGain(); this.verbGain.gain.value = 0.35;
    this.verb.connect(this.verbGain).connect(this.master);

    const nb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noise = nb;
    const bb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const bd = bb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bd.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; }
    this.brown = bb;

    const loop = (buf, ...nodes) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
      let n = s;
      for (const x of nodes) { n.connect(x); n = x; }
      s.start(ctx.currentTime + Math.random());
      return n;
    };
    // rain
    this.rainG = ctx.createGain(); this.rainG.gain.value = 0;
    const rh = ctx.createBiquadFilter(); rh.type = 'highpass'; rh.frequency.value = 500;
    const rl = ctx.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 7000;
    loop(this.noise, rh, rl, this.rainG).connect(this.master);
    // wind
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 400; this.windF.Q.value = 0.8;
    loop(this.brown, this.windF, this.windG).connect(this.master);
    // river
    this.riverG = ctx.createGain(); this.riverG.gain.value = 0;
    const rv = ctx.createBiquadFilter(); rv.type = 'bandpass'; rv.frequency.value = 900; rv.Q.value = 0.6;
    const rv2 = ctx.createBiquadFilter(); rv2.type = 'lowshelf'; rv2.frequency.value = 300; rv2.gain.value = 8;
    loop(this.noise, rv, rv2, this.riverG).connect(this.master);
    // fire bed
    this.fireG = ctx.createGain(); this.fireG.gain.value = 0;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 500;
    loop(this.brown, fl, this.fireG).connect(this.master);
    this.fireG2 = ctx.createGain(); this.fireG2.gain.value = 0;
    const fr = ctx.createBiquadFilter(); fr.type = 'lowpass'; fr.frequency.value = 900;
    loop(this.brown, fr, this.fireG2).connect(this.master);
    // crickets: AM'd high sine
    this.crG = ctx.createGain(); this.crG.gain.value = 0;
    const co = ctx.createOscillator(); co.frequency.value = 4300;
    const am = ctx.createGain(); am.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 26;
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 1.4;
    const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg).connect(am.gain);
    const lg2 = ctx.createGain(); lg2.gain.value = 0.5; lfo2.connect(lg2).connect(am.gain);
    co.connect(am).connect(this.crG).connect(this.master);
    co.start(); lfo.start(); lfo2.start();
    // dread drone
    this.droneG = ctx.createGain(); this.droneG.gain.value = 0;
    const dl = ctx.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 260;
    for (const f of [55, 58.3, 82.4]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(dl); o.start(); }
    dl.connect(this.droneG).connect(this.master);
    // wisp hum
    this.wispG = ctx.createGain(); this.wispG.gain.value = 0;
    for (const f of [880, 1318.5, 1760 * 1.003]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(this.wispG); o.start(); }
    this.wispG.connect(this.verb);
    this.ready = true;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  get t() { return this.ctx.currentTime; }

  set(param, v, k = 0.3) { param.setTargetAtTime(v, this.t, k); }

  // ------------------------------------------------- helpers
  pan(pos, from, yaw) {
    if (!pos || !from) return { p: 0, g: 1 };
    const dx = pos.x - from.x, dz = pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const p = Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d));
    return { p, g: Math.min(1, 9 / (d + 3)), d };
  }
  out(gainV, panV = 0, verb = 0.2) {
    const g = this.ctx.createGain(); g.gain.value = gainV;
    const p = this.ctx.createStereoPanner(); p.pan.value = panV;
    g.connect(p); p.connect(this.sfx);
    if (verb) { const v = this.ctx.createGain(); v.gain.value = verb; p.connect(v).connect(this.verb); }
    return g;
  }
  burst(dur, f, q, gain, type = 'bandpass', dest = null, buf = null) {
    const ctx = this.ctx, t = this.t;
    const s = ctx.createBufferSource(); s.buffer = buf || this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(flt).connect(g).connect(dest || this.sfx);
    s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
    return { flt, g, s };
  }
  tone(f0, f1, dur, type = 'sine', gain = 0.2, dest = null, attack = 0.01) {
    const ctx = this.ctx, t = this.t;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest || this.sfx);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  // ------------------------------------------------- banjo (Karplus-Strong)
  ks(freq) {
    const key = Math.round(freq * 10);
    if (this.ksCache.has(key)) return this.ksCache.get(key);
    const sr = this.ctx.sampleRate, len = Math.floor(sr * 2.2);
    const buf = this.ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const N = Math.floor(sr / freq);
    const ring = new Float32Array(N);
    for (let i = 0; i < N; i++) ring[i] = Math.random() * 2 - 1;
    let idx = 0;
    for (let i = 0; i < len; i++) {
      const a = ring[idx], b = ring[(idx + 1) % N];
      const v = (a + b) * 0.5 * 0.996;
      ring[idx] = v;
      d[i] = a * (i < 40 ? i / 40 : 1);
      idx = (idx + 1) % N;
    }
    this.ksCache.set(key, buf);
    return buf;
  }
  pluck(freq, when, gain = 0.25, dest = null, detune = 0) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.ks(freq);
    s.detune.value = detune;
    const g = this.ctx.createGain(); g.gain.value = gain;
    const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
    s.connect(hp).connect(g).connect(dest || this.music);
    const v = this.ctx.createGain(); v.gain.value = 0.25; g.connect(v).connect(this.verb);
    s.start(when);
  }
  phrase(night) {
    const D = 293.66;
    const scale = night ? [0, 1, 3, 5, 6, 8, 10, 12] : [0, 2, 4, 5, 7, 9, 10, 12, 14];
    const t0 = this.t + 0.1;
    if (night) {
      const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        const s = scale[Math.floor(Math.random() * scale.length)];
        this.pluck(D * Math.pow(2, s / 12) * (Math.random() < 0.3 ? 0.5 : 1), t0 + i * (0.7 + Math.random() * 0.9), 0.16, null, (Math.random() - 0.5) * 40);
      }
    } else {
      // clawhammer-ish roll: melody note, then the drone 5th string
      const bars = 4 + Math.floor(Math.random() * 4);
      const tempo = 0.19;
      let deg = 0;
      for (let b = 0; b < bars; b++) {
        deg = Math.max(0, Math.min(scale.length - 1, deg + Math.floor(Math.random() * 5) - 2));
        const base = t0 + b * tempo * 4;
        this.pluck(D * Math.pow(2, scale[deg] / 12), base, 0.24);
        this.pluck(D * Math.pow(2, scale[Math.max(0, deg - 2)] / 12) * 0.5, base + tempo * 2, 0.15);
        this.pluck(D * 1.5 * 2, base + tempo * 3, 0.09);
      }
    }
  }

  // ------------------------------------------------- per-frame ambience
  update(dt, s) {
    if (!this.ready) return;
    const k = 0.4;
    const indoor = s.indoor ? 0.35 : 1;
    this.set(this.rainG.gain, s.rain * 0.32 * indoor, 1);
    // wind roars in a thick canopy and only hisses across the open
    this.set(this.windG.gain, (0.03 + s.wind * 0.22) * (s.underground ? 0.2 : 1) * (0.55 + (s.canopy ?? 0.6) * 0.7) * (s.indoor ? 0.5 : 1), 1);
    // rain drumming on the shingles overhead
    if (s.indoor && !s.underground && s.rain > 0.2 && Math.random() < dt * s.rain * 40) this.burst(0.03, 1800 + Math.random() * 2500, 2, 0.05 + s.rain * 0.05, 'bandpass');
    this.windF.frequency.setTargetAtTime(300 + s.wind * 500 + Math.sin(this.t * 0.3) * 150, this.t, 0.8);
    this.set(this.riverG.gain, Math.max(0, 1 - s.riverDist / 40) * (0.28 + s.flood * 0.25), k);
    this.set(this.fireG.gain, Math.max(0, 1 - s.fireDist / 9) * 0.35, k);
    // night insects sing only when it's warm enough: crickets from late spring, katydids in late summer
    const warm = Math.max(0, Math.min(1, ((s.temp ?? 15) - 10) / 8));
    const insectSeason = s.season === 'summer' ? 1 : s.season === 'autumn' ? 0.6 : s.season === 'spring' ? 0.25 : 0;
    this.set(this.crG.gain, s.night && !s.underground && s.rain < 0.4 ? 0.014 * warm * insectSeason : 0, 2);
    this.set(this.droneG.gain, Math.max(0, (s.dread - 35) / 65) * 0.09 + (s.underground ? 0.03 : 0), 1.5);
    if (s.fireDist < 6 && Math.random() < dt * 8) this.burst(0.05, 2500 + Math.random() * 3000, 2, 0.12 * (1 - s.fireDist / 6), 'bandpass');
    if (s.torch && Math.random() < dt * 3) this.burst(0.04, 3000 + Math.random() * 2000, 3, 0.03, 'bandpass');
    // music
    this.musicT -= dt;
    if (this.musicT < 0 && !s.underground) {
      this.musicT = s.night ? 35 + Math.random() * 40 : 28 + Math.random() * 40;
      if (!(s.night && s.dread > 70)) this.phrase(s.night);
    }
    // ---- the living woods, by season and hour
    const hr = s.hour ?? 12, season = s.season || 'summer', quiet = s.underground || s.rain > 0.3;
    const dawn = Math.exp(-Math.pow((hr - 6.3) / 1.2, 2));
    const birdRate = season === 'winter' ? 0.12 : (season === 'spring' ? 1 : season === 'summer' ? 0.7 : 0.35) * (0.25 + dawn * 2.5 + (hr > 17 && hr < 19.5 ? 0.6 : 0)) * (0.4 + (s.canopy ?? 0.6));
    this.birdT -= dt * birdRate;
    if (this.birdT < 0 && !s.night && !quiet) {
      this.birdT = 2 + Math.random() * 6;
      const p = (Math.random() - 0.5) * 1.6, o = this.out(0.04, p, 0.4), r = Math.random();
      if (season === 'winter' && r < 0.6) { // chickadee: fee-bee
        this.tone(3900, 3880, 0.25, 'sine', 1, o); setTimeout(() => this.tone(3400, 3380, 0.3, 'sine', 1, o), 330);
      } else if (r < 0.35) { // wood thrush: a fluted phrase and a trill
        const f = 1600 + Math.random() * 500;
        [0, 120, 260].forEach((d, i) => setTimeout(() => this.tone(f * [1, 1.25, 1.5][i], f * [1.05, 1.3, 1.4][i], 0.14, 'sine', 1, o), d));
        setTimeout(() => { for (let i = 0; i < 6; i++) setTimeout(() => this.tone(3200 + Math.random() * 600, 3000, 0.03, 'sine', 0.6, o), i * 30); }, 420);
      } else { // a warbler or vireo
        const f = 2200 + Math.random() * 1800;
        for (let i = 0; i < 2 + Math.floor(Math.random() * 4); i++) setTimeout(() => this.tone(f, f * (0.7 + Math.random() * 0.6), 0.12, 'sine', 1, o), i * 140);
      }
    }
    // cicadas: a swelling drone through hot summer afternoons
    this.cicadaT = (this.cicadaT ?? 10) - dt;
    if (this.cicadaT < 0 && season === 'summer' && !s.night && (s.temp ?? 20) > 23 && !quiet) {
      this.cicadaT = 14 + Math.random() * 20;
      const o = this.out(0.02, (Math.random() - 0.5) * 1.4, 0.7);
      this.burst(6 + Math.random() * 3, 5200, 6, 0.5, 'bandpass', o);
    }
    // night: spring peepers by the water, katydids in late summer, owls, whip-poor-wills, coyotes
    this.hootT -= dt;
    if (this.hootT < 0 && s.night && !s.underground) {
      this.hootT = 10 + Math.random() * 22;
      const o = this.out(0.06, (Math.random() - 0.5) * 1.6, 0.6), r = Math.random();
      const near = (s.still ?? 999) < 260, loud = near ? 1 - (s.still / 260) * 0.7 : 0;
      if (near && season === 'summer' && (s.temp ?? 10) > 12 && r < 0.55) {
        // a pond in summer: green frogs plucking like a loose banjo string, and a bullfrog's jug-o-rum
        for (let i = 0; i < 5; i++) setTimeout(() => this.tone(260 + Math.random() * 40, 180, 0.12, 'triangle', 0.5 * loud, this.out(0.05 * loud, (Math.random() - 0.5) * 1.6, 0.5)), i * 600 + Math.random() * 400);
        if (Math.random() < 0.6) [0, 0.45, 0.9].forEach((d) => setTimeout(() => this.tone(95, 70, 0.35, 'sawtooth', 0.25 * loud, this.out(0.06 * loud, (Math.random() - 0.5), 0.8)), 2500 + d * 1000));
      } else if (season === 'spring' && (near || (s.water ?? 99) < 120) && (s.temp ?? 5) > 4 && r < (near ? 0.85 : 0.5)) { // peepers: a chorus of high peeps
        const n = near ? 60 : 30, v = near ? 0.03 + loud * 0.05 : 0.03;
        for (let i = 0; i < n; i++) setTimeout(() => this.tone(2900 + Math.random() * 300, 3150, 0.08, 'sine', 0.35, this.out(v, (Math.random() - 0.5) * 1.8, 0.5)), i * (near ? 60 : 110) + Math.random() * 80);
      } else if ((season === 'summer' || season === 'autumn') && (s.temp ?? 10) > 14 && r < 0.4) { // katydids: ka-ty-did, ka-ty-didn't
        for (let k = 0; k < 4; k++) for (let i = 0; i < 3; i++) setTimeout(() => this.burst(0.05, 4200, 3, 0.4, 'bandpass', o), k * 700 + i * 120);
      } else if ((season === 'spring' || season === 'summer') && r < 0.65) { // whip-poor-will
        [0, 0.9, 1.8].forEach((d) => setTimeout(() => { this.tone(1400, 1900, 0.12, 'sine', 1, o); setTimeout(() => this.tone(1200, 2200, 0.25, 'sine', 1, o), 140); }, d * 1000));
      } else if (r < 0.88) { // barred owl: who-cooks-for-you, who-cooks-for-you-all
        [0, 0.28, 0.56, 0.84, 1.35, 1.63, 1.91, 2.19, 2.5].forEach((d, i) => setTimeout(() => this.tone(i % 4 === 3 ? 300 : 360, i % 4 === 3 ? 240 : 330, i === 8 ? 0.6 : 0.22, 'sine', 1, o, 0.04), d * 1000));
      } else { // coyotes, far off: yips rising into a howl
        const oc = this.out(0.035, (Math.random() - 0.5) * 2, 1.4);
        for (let i = 0; i < 7; i++) setTimeout(() => this.tone(700 + Math.random() * 500, 1100 + Math.random() * 400, 0.12, 'sawtooth', 0.4, oc, 0.02), i * 170);
        setTimeout(() => this.tone(600, 1250, 1.6, 'sine', 0.8, oc, 0.3), 1300);
      }
    }
    // in a cave: water dripping somewhere in the dark
    if (s.underground && Math.random() < dt * 0.9) { const o = this.out(0.05, (Math.random() - 0.5) * 1.6, 1.6); this.tone(1800 + Math.random() * 900, 900, 0.07, 'sine', 0.6, o, 0.002); }
    // heartbeat when frightened
    if (s.dread > 55 || s.health < 30) {
      this.heartT -= dt;
      if (this.heartT < 0) {
        this.heartT = Math.max(0.4, 1.1 - s.dread / 140);
        this.tone(70, 40, 0.14, 'sine', 0.5); setTimeout(() => this.tone(60, 35, 0.12, 'sine', 0.35), 180);
      }
    }
  }

  // ------------------------------------------------- one-shots
  step(kind, sprint) {
    if (!this.ready) return;
    const v = sprint ? 1.3 : 1;
    if (kind === 'water') this.burst(0.25, 900, 0.8, 0.22 * v, 'bandpass');
    else if (kind === 'wood') { this.burst(0.09, 300, 2, 0.3 * v, 'bandpass'); this.tone(120, 80, 0.08, 'triangle', 0.12); }
    else if (kind === 'snow') { this.burst(0.18, 700, 0.6, 0.16 * v, 'lowpass', null, this.brown); for (let i = 0; i < 3; i++) setTimeout(() => this.burst(0.03, 3500 + Math.random() * 2000, 2, 0.05 * v, 'bandpass'), i * 35); }
    else if (kind === 'ice') { this.tone(260, 200, 0.05, 'triangle', 0.1 * v); this.burst(0.04, 2400, 3, 0.08 * v, 'bandpass'); }
    else if (kind === 'rock') { this.burst(0.05, 2200, 2, 0.1 * v, 'bandpass'); this.burst(0.08, 500, 1, 0.08 * v, 'lowpass'); }
    else this.burst(0.12, 1600 + Math.random() * 1500, 0.8, 0.09 * v, 'bandpass');
  }
  thunder(dist) {
    if (!this.ready) return;
    const delay = Math.min(4.5, dist / 343); // the speed of sound: count the seconds
    setTimeout(() => {
      const near = Math.max(0.15, 1 - dist / 300);
      const o = this.out(1, (Math.random() - 0.5), 0.6);
      if (dist < 90) this.burst(0.5, 3000, 0.4, 0.8 * near, 'highpass', o);
      this.burst(3.8 + Math.random() * 2, 120 + near * 200, 0.5, 1.4 * near, 'lowpass', o, this.brown);
      this.burst(2.5, 60, 0.7, 1.2 * near, 'lowpass', o, this.brown);
    }, delay * 1000);
  }
  growl(pos, from, amt = 1) {
    if (!this.ready) return;
    const { p, g } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.9 * g * amt + 0.1, p, 0.3);
    const ctx = this.ctx, t = this.t;
    const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(58, t); osc.frequency.linearRampToValueAtTime(46, t + 1.8);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 23; const lg = ctx.createGain(); lg.gain.value = 18; lfo.connect(lg).connect(osc.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 4;
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(0.5, t + 0.3); g2.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    osc.connect(f).connect(g2).connect(o); osc.start(t); lfo.start(t); osc.stop(t + 2.3); lfo.stop(t + 2.3);
    this.burst(1.8, 200, 1, 0.3, 'lowpass', o, this.brown);
  }
  roar(pos, from) {
    if (!this.ready) return;
    const { p, g } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(1.1 * g + 0.2, p, 0.5);
    this.tone(180, 70, 1.4, 'sawtooth', 0.4, o, 0.05);
    this.tone(240, 90, 1.2, 'square', 0.15, o, 0.05);
    this.burst(1.5, 700, 0.6, 0.6, 'bandpass', o);
  }
  shriek(pos, from) {
    if (!this.ready) return;
    const { p, g } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.8 * g + 0.15, p, 0.6);
    this.tone(900, 2400, 0.7, 'sawtooth', 0.18, o, 0.02);
    this.tone(1300, 600, 0.9, 'square', 0.08, o, 0.02);
    this.burst(0.8, 2500, 2, 0.4, 'bandpass', o);
  }
  call(pos, from) {
    if (!this.ready) return;
    const { p, g } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.35 * g + 0.08, p, 1.2);
    // a long, wet, almost-human holler
    const osc = this.tone(220, 140, 2.6, 'sawtooth', 0.25, o, 0.4);
    const f = this.ctx.createBiquadFilter();
    this.tone(330, 160, 2.4, 'triangle', 0.15, o, 0.5);
  }
  stinger(big = false) {
    if (!this.ready) return;
    const o = this.out(big ? 0.5 : 0.3, 0, 0.8);
    for (const f of [466, 494, 523, 698]) this.tone(f * (big ? 1 : 0.5), f * (big ? 1.02 : 0.49), big ? 1.6 : 2.5, 'sawtooth', 0.08, o, 0.02);
  }
  hoof(pos, from) {
    if (!this.ready) return;
    const { p, g } = this.pan(pos, from, this.yaw || 0);
    const o = this.out(0.5 * g, p, 0.4);
    this.burst(0.06, 800, 3, 0.6, 'bandpass', o); setTimeout(() => this.burst(0.06, 700, 3, 0.4, 'bandpass', o), 120);
  }
  whisper() {
    if (!this.ready) return;
    const o = this.out(0.25, (Math.random() - 0.5) * 2, 0.8);
    for (let i = 0; i < 5; i++) setTimeout(() => this.burst(0.18 + Math.random() * 0.2, 2500 + Math.random() * 2500, 6, 0.4, 'bandpass', o), i * 160 + Math.random() * 80);
  }
  wispTouch() { if (!this.ready) return; const o = this.out(0.4, 0, 1); this.tone(1760, 220, 1.5, 'sine', 0.4, o); this.whisper(); }
  wispPop() { if (!this.ready) return; this.tone(2200, 3300, 0.3, 'sine', 0.2, this.out(0.4, 0, 0.8)); }
  wispHum(level) { if (!this.ready) return; this.set(this.wispG.gain, level * 0.025, 0.3); }
  hiss() { if (!this.ready) return; this.burst(0.8, 4000, 0.5, 0.25, 'highpass'); }
  whoosh(lit) { if (!this.ready) return; this.burst(0.3, lit ? 600 : 1200, 0.7, lit ? 0.4 : 0.2, 'bandpass'); }
  chop() { if (!this.ready) return; this.burst(0.18, 900, 0.8, 0.25, 'bandpass'); }
  thunk() { if (!this.ready) return; this.tone(220, 110, 0.12, 'triangle', 0.35); this.burst(0.07, 1600, 2.5, 0.6, 'bandpass'); this.burst(0.12, 350, 1.5, 0.5, 'lowpass'); }
  rustle() { if (!this.ready) return; this.burst(0.12, 2600, 1.2, 0.12, 'bandpass'); }
  thud() { if (!this.ready) return; this.tone(90, 40, 0.3, 'sine', 0.7); this.burst(0.2, 200, 1, 0.5, 'lowpass'); }
  hurt() { if (!this.ready) return; this.tone(200, 90, 0.35, 'sawtooth', 0.15); this.burst(0.3, 500, 1, 0.4, 'lowpass'); }
  glass() { if (!this.ready) return; for (let i = 0; i < 6; i++) setTimeout(() => this.tone(3000 + Math.random() * 3000, 2000, 0.25, 'sine', 0.1), i * 30); this.burst(0.5, 5000, 1, 0.4, 'highpass'); }
  pickup() { if (!this.ready) return; this.burst(0.1, 1200, 1, 0.2, 'bandpass'); this.tone(660, 880, 0.12, 'triangle', 0.06); }
  craft() { if (!this.ready) return; [0, 90, 200].forEach((d) => setTimeout(() => this.burst(0.08, 900 + Math.random() * 600, 2, 0.25, 'bandpass'), d)); }
  ignite() { if (!this.ready) return; this.burst(0.5, 2500, 0.6, 0.35, 'highpass'); this.burst(1.0, 400, 0.6, 0.3, 'lowpass', null, this.brown); }
  eat() { if (!this.ready) return; [0, 160, 330].forEach((d) => setTimeout(() => this.burst(0.07, 1800, 1, 0.15, 'bandpass'), d)); }
  drink() { if (!this.ready) return; [0, 250, 500].forEach((d) => setTimeout(() => this.tone(300, 520, 0.15, 'sine', 0.12), d)); }
  bell() { if (!this.ready) return; const o = this.out(0.4, 0, 1.2); for (const [f, g] of [[220, 0.3], [440, 0.15], [523, 0.1], [698, 0.05]]) this.tone(f, f * 0.995, 4, 'sine', g, o, 0.005); }
  whistle() {
    if (!this.ready) return;
    const o = this.out(0.18, 0, 0.8);
    const notes = [880, 1046, 988, 784];
    notes.forEach((f, i) => setTimeout(() => this.tone(f, f * 1.01, 0.28, 'sine', 1, o, 0.04), i * 260));
  }
  echoWhistle() {
    if (!this.ready) return;
    const o = this.out(0.1, (Math.random() - 0.5) * 2, 1.4);
    [880, 1046, 988, 784].forEach((f, i) => setTimeout(() => this.tone(f * 0.94, f * 0.9, 0.34, 'sine', 1, o, 0.04), 2500 + i * 300));
  }
  ui() { if (!this.ready) return; this.tone(500, 460, 0.06, 'triangle', 0.05); }
  win() {
    if (!this.ready) return;
    const D = 293.66; const t0 = this.t + 0.1;
    [0, 4, 7, 12, 7, 9, 12, 16, 14, 12].forEach((s, i) => this.pluck(D * Math.pow(2, s / 12), t0 + i * 0.25, 0.3));
  }

  snort(pos, from) { if (!this.ready) return; const { p, g } = this.pan(pos, from, this.yaw || 0); const o = this.out(0.5 * g + 0.05, p, 0.4); this.burst(0.35, 700, 0.8, 0.8, 'bandpass', o); }
  bearHuff(pos, from) { if (!this.ready) return; const { p, g } = this.pan(pos, from, this.yaw || 0); const o = this.out(0.8 * g + 0.1, p, 0.4); [0, 350, 700].forEach((d) => setTimeout(() => { this.burst(0.25, 300, 1, 0.8, 'lowpass', o, this.brown); this.tone(140, 90, 0.08, 'square', 0.15, o); }, d)); }
  bearRoar(pos, from) { if (!this.ready) return; const { p, g } = this.pan(pos, from, this.yaw || 0); const o = this.out(1.0 * g + 0.2, p, 0.5); this.tone(150, 70, 1.2, 'sawtooth', 0.35, o, 0.05); this.burst(1.2, 400, 0.8, 0.6, 'lowpass', o, this.brown); }
  chitter(kind) { if (!this.ready) return; const o = this.out(0.08, (Math.random() - 0.5) * 1.5, 0.3); if (kind === 'squirrel') for (let i = 0; i < 6; i++) setTimeout(() => this.tone(2600 + Math.random() * 800, 1800, 0.05, 'square', 0.4, o), i * 70); else this.burst(0.3, 1500, 1, 0.5, 'bandpass', o); }
  flush() { if (!this.ready) return; const o = this.out(0.25, (Math.random() - 0.5), 0.4); for (let i = 0; i < 14; i++) setTimeout(() => this.burst(0.08, 900 + Math.random() * 600, 1.5, 0.6, 'bandpass', o), i * 40 + Math.random() * 30); }
  crow() { if (!this.ready) return; const o = this.out(0.08, (Math.random() - 0.5) * 1.8, 0.8); [0, 380, 760].slice(0, 1 + Math.floor(Math.random() * 3)).forEach((d) => setTimeout(() => { this.tone(620, 480, 0.28, 'sawtooth', 0.5, o, 0.02); this.burst(0.25, 1200, 2, 0.3, 'bandpass', o); }, d)); }
  woodpecker() { if (!this.ready) return; const o = this.out(0.1, (Math.random() - 0.5) * 1.8, 0.7); for (let i = 0; i < 16; i++) setTimeout(() => this.burst(0.02, 1800, 4, 0.9, 'bandpass', o), i * 45); }
  bobcat() { if (!this.ready) return; const o = this.out(0.18, (Math.random() - 0.5) * 2, 1.4); this.tone(900, 1400, 0.9, 'sawtooth', 0.12, o, 0.08); setTimeout(() => this.tone(1300, 600, 1.1, 'sawtooth', 0.1, o, 0.05), 900); }
  creak() { if (!this.ready) return; const o = this.out(0.35, (Math.random() - 0.5), 0.6); this.tone(90, 160, 1.2, 'sawtooth', 0.2, o, 0.3); setTimeout(() => this.burst(0.6, 600, 0.6, 0.8, 'lowpass', o, this.brown), 1300); }
  crash() { if (!this.ready) return; const o = this.out(0.8, 0, 0.6); this.burst(1.4, 300, 0.5, 1, 'lowpass', o, this.brown); for (let i = 0; i < 10; i++) setTimeout(() => this.burst(0.1, 2000 + Math.random() * 2000, 1, 0.4, 'bandpass', o), i * 60); }
  roar() { if (!this.ready) return; const o = this.out(0.5, 0, 0.8); this.burst(4, 180, 0.4, 1, 'lowpass', o, this.brown); this.burst(4, 900, 0.5, 0.4, 'bandpass', o); }
  cough() { if (!this.ready) return; [0, 250].forEach((d) => setTimeout(() => this.burst(0.18, 600, 0.8, 0.5, 'bandpass'), d)); }
  shiver() { if (!this.ready) return; for (let i = 0; i < 8; i++) setTimeout(() => this.burst(0.04, 3000, 2, 0.08, 'bandpass'), i * 55); }
  fireRoar(level) { if (!this.ready || !this.fireG2) return; this.set(this.fireG2.gain, level * 0.5, 0.5); }
}
