// Procedural race soundtrack: engines, wind, city/crowd, impacts, orchestral-ish score bed.
// No samples. Driven by audio_timeline.json (sections, impacts, envelope at 1/hop Hz, bpm).
// Usage:
//   const audio = new RaceAudio(timeline, { cars: 6 });
//   button.onclick = () => audio.start();            // must be in a user gesture
//   each frame: audio.update(t, { speed, playerRpm, nearMiss, cars:[{speed, dist}] });
//   audio.impact(0..1)                                 // external crash
//   audio.setMuted(bool); audio.seek(t) after scrubbing

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// D minor heroic progression (i - VI - III - VII), voiced low for pads
const PROG = [
  [50, 53, 57, 62], // Dm
  [46, 50, 53, 58], // Bb
  [41, 45, 48, 53], // F
  [48, 52, 55, 60], // C
];
const BRASS = [62, 65, 69, 67, 65, 64, 62, 57]; // motif scale degrees for swells

export class RaceAudio {
  constructor(timeline = {}, opts = {}) {
    this.tl = timeline;
    this.opts = { cars: 6, master: 0.8, ...opts };
    this.ctx = null;
    this.started = false;
    this.muted = false;
    this._lastT = 0;
    this._nextImpact = 0;
    this._nextBeat = 0;
    this._bar = 0;
    this._gear = 1;
    this._shiftT = -1;
    this._rpmSmooth = 900;
    this.bpm = clamp(timeline.bpm || 120, 70, 180);
    // score: if analysed bpm is a double-time read (>140), play the bed at half
    if (this.bpm > 140) this.bpm /= 2;
    this.impacts = (timeline.impacts || []).map((i) => (typeof i === 'number' ? { t: i, strength: 0.7 } : i));
  }

  // ---------- lifecycle ----------
  async start(ctx) {
    try {
      if (this.started) { await this.ctx.resume(); return true; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = ctx || new AC({ latencyHint: 'interactive' });
      this._build();
      this.started = true;
      if (this.ctx.state !== 'running') await this.ctx.resume();
      return true;
    } catch (e) {
      console.warn('[RaceAudio] start failed', e);
      return false;
    }
  }

  get ready() { return !!(this.started && this.ctx && this.ctx.state === 'running'); }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.opts.master, this.ctx.currentTime, 0.05);
  }

  seek(t) {
    this._lastT = t;
    this._nextImpact = this.impacts.findIndex((i) => i.t >= t);
    if (this._nextImpact < 0) this._nextImpact = this.impacts.length;
    this._nextBeat = 0;
  }

  // ---------- graph ----------
  _build() {
    const c = this.ctx;
    this.noiseBuf = this._noise(4, 'white');
    this.pinkBuf = this._noise(4, 'pink');
    this.brownBuf = this._noise(4, 'brown');

    // master: buses -> glue comp -> limiter -> out
    this.master = c.createGain(); this.master.gain.value = this.opts.master;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
    this.master.connect(comp); comp.connect(lim); lim.connect(c.destination);

    // reverb send (generated impulse: stereo decaying noise with early reflections)
    this.verb = c.createConvolver(); this.verb.buffer = this._impulse(3.2, 2.6);
    this.verbSend = c.createGain(); this.verbSend.gain.value = 0.35;
    this.verbSend.connect(this.verb); this.verb.connect(this.master);

    // buses
    this.sfxBus = this._bus(0.9, 0.12);
    this.engBus = this._bus(0.55, 0.05);
    this.ambBus = this._bus(0.35, 0.2);
    this.musBus = this._bus(0.42, 0.55);
    // sidechain-ish duck for score under impacts
    this.musDuck = c.createGain(); this.musDuck.gain.value = 1;
    this.musDuck.connect(this.musBus);

    this._buildEngines();
    this._buildWind();
    this._buildAmbience();
    this._buildScore();
  }

  _bus(gain, send) {
    const g = this.ctx.createGain(); g.gain.value = gain; g.connect(this.master);
    const s = this.ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(this.verbSend);
    return g;
  }

  _noise(sec, color) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        if (color === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
        } else if (color === 'brown') {
          last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5;
        } else d[i] = w;
      }
    }
    return b;
  }

  _impulse(sec, decay) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (t < 0.002 ? t / 0.002 : 1);
      }
      // early reflections: building walls of a street canyon
      for (const [ms, g] of [[11, 0.6], [23, 0.45], [37, 0.35], [53, 0.28], [79, 0.2]]) {
        const k = Math.floor((ms + ch * 3) * c.sampleRate / 1000); if (k < n) d[k] += g;
      }
    }
    return b;
  }

  _src(buf, loop = true) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop;
    s.loopStart = Math.random() * 2; s.loopEnd = buf.duration;
    return s;
  }

  _shaper(amount) {
    const n = 2048, curve = new Float32Array(n), k = amount;
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    const ws = this.ctx.createWaveShaper(); ws.curve = curve; ws.oversample = '4x'; return ws;
  }

  // ---------- engines ----------
  // each engine: 2 detuned saws (firing fundamental) + square sub (crank) + bandpassed noise (intake),
  // through waveshaper -> lowpass whose cutoff tracks rpm -> stereo panner -> gain (distance)
  _buildEngines() {
    const c = this.ctx; this.engines = [];
    for (let i = 0; i < this.opts.cars; i++) {
      const player = i === 0;
      const out = c.createGain(); out.gain.value = 0;
      const pan = c.createStereoPanner(); pan.pan.value = player ? 0 : (i % 2 ? -0.5 : 0.5);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3; lp.frequency.value = 800;
      const ws = this._shaper(player ? 6 : 3);
      const pre = c.createGain(); pre.gain.value = 0.25;
      const o1 = c.createOscillator(); o1.type = 'sawtooth';
      const o2 = c.createOscillator(); o2.type = 'sawtooth'; o2.detune.value = 9 + i * 3;
      const sub = c.createOscillator(); sub.type = 'square';
      const subG = c.createGain(); subG.gain.value = 0.35;
      // firing-rate amplitude wobble (cylinder pulses) via LFO on pre gain
      const lfo = c.createOscillator(); lfo.type = 'triangle';
      const lfoG = c.createGain(); lfoG.gain.value = 0.12;
      lfo.connect(lfoG); lfoG.connect(pre.gain);
      const nz = this._src(this.noiseBuf);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4; bp.frequency.value = 1200;
      const nzG = c.createGain(); nzG.gain.value = 0.15;
      o1.connect(pre); o2.connect(pre); sub.connect(subG); subG.connect(pre);
      nz.connect(bp); bp.connect(nzG); nzG.connect(lp);
      pre.connect(ws); ws.connect(lp); lp.connect(out); out.connect(pan); pan.connect(this.engBus);
      [o1, o2, sub, lfo, nz].forEach((s) => s.start());
      this.engines.push({ o1, o2, sub, lfo, lp, bp, nzG, out, pan, player, rpm: 900 + i * 200 });
    }
  }

  _setEngine(e, rpm, load, gain, panv, now) {
    if (!Number.isFinite(rpm)) rpm = 900; if (!Number.isFinite(load)) load = 0.5; if (!Number.isFinite(gain)) gain = 0; if (!Number.isFinite(panv)) panv = 0;   // never feed NaN to an AudioParam
    const cyl = e.player ? 8 : 6; // V8 player, others mixed
    const f = (rpm / 60) * (cyl / 2) / 4; // firing freq, scaled into musical range
    const T = 0.03;
    e.o1.frequency.setTargetAtTime(f, now, T);
    e.o2.frequency.setTargetAtTime(f * 1.003, now, T);
    e.sub.frequency.setTargetAtTime(f / 2, now, T);
    e.lfo.frequency.setTargetAtTime(f / 4, now, T);
    e.lp.frequency.setTargetAtTime(400 + rpm * 0.55 * (0.5 + load), now, T);
    e.bp.frequency.setTargetAtTime(600 + rpm * 0.4, now, T);
    e.nzG.gain.setTargetAtTime(0.05 + load * 0.25, now, T);
    e.out.gain.setTargetAtTime(gain, now, 0.05);
    if (panv !== undefined) e.pan.pan.setTargetAtTime(clamp(panv, -1, 1), now, 0.05);
  }

  // speed (m/s) -> rpm with automatic gearbox; returns {rpm, shifted}
  _gearbox(speed) {
    const ratios = [0, 3.6, 2.4, 1.75, 1.35, 1.1, 0.92]; // overall, scaled
    const kmh = speed * 3.6;
    let rpm = 900 + (kmh * ratios[this._gear] * 32);
    let shifted = false;
    if (rpm > 7200 && this._gear < 6) { this._gear++; shifted = true; }
    else if (rpm < 3000 && this._gear > 1) { this._gear--; }
    rpm = clamp(900 + kmh * ratios[this._gear] * 32, 900, 7800);
    return { rpm, shifted };
  }

  // ---------- wind / ambience ----------
  _buildWind() {
    const c = this.ctx;
    const n = this._src(this.pinkBuf);
    this.windBP = c.createBiquadFilter(); this.windBP.type = 'bandpass'; this.windBP.Q.value = 0.7; this.windBP.frequency.value = 500;
    this.windHP = c.createBiquadFilter(); this.windHP.type = 'highpass'; this.windHP.frequency.value = 120;
    this.windG = c.createGain(); this.windG.gain.value = 0;
    // gust LFO on filter
    const g = c.createOscillator(); g.frequency.value = 0.23; const gg = c.createGain(); gg.gain.value = 180;
    g.connect(gg); gg.connect(this.windBP.frequency); g.start();
    n.connect(this.windHP); this.windHP.connect(this.windBP); this.windBP.connect(this.windG); this.windG.connect(this.ambBus); n.start();
    // tyre roar: brown noise lowpassed
    const r = this._src(this.brownBuf);
    this.roadLP = c.createBiquadFilter(); this.roadLP.type = 'lowpass'; this.roadLP.frequency.value = 300;
    this.roadG = c.createGain(); this.roadG.gain.value = 0;
    r.connect(this.roadLP); this.roadLP.connect(this.roadG); this.roadG.connect(this.ambBus); r.start();
  }

  _buildAmbience() {
    const c = this.ctx;
    // city / crowd bed: pink noise through formant bank (vowel-ish crowd murmur)
    const n = this._src(this.pinkBuf);
    this.crowdG = c.createGain(); this.crowdG.gain.value = 0.0;
    for (const [f, q, g] of [[350, 4, 0.5], [800, 5, 0.35], [1200, 6, 0.25], [2600, 8, 0.12]]) {
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const gg = c.createGain(); gg.gain.value = g;
      // slow random formant drift
      const l = c.createOscillator(); l.frequency.value = 0.07 + Math.random() * 0.1;
      const lg = c.createGain(); lg.gain.value = f * 0.15; l.connect(lg); lg.connect(bp.frequency); l.start();
      n.connect(bp); bp.connect(gg); gg.connect(this.crowdG);
    }
    this.crowdG.connect(this.ambBus); n.start();
    // low city hum
    const h = c.createOscillator(); h.type = 'sine'; h.frequency.value = 55;
    const hg = c.createGain(); hg.gain.value = 0.04; h.connect(hg); hg.connect(this.ambBus); h.start();
  }

  // ---------- score ----------
  _buildScore() {
    const c = this.ctx;
    // pad: 4 voices x 3 detuned saws -> lowpass (opened by energy)
    this.padLP = c.createBiquadFilter(); this.padLP.type = 'lowpass'; this.padLP.frequency.value = 600; this.padLP.Q.value = 0.8;
    this.padG = c.createGain(); this.padG.gain.value = 0.0;
    this.padLP.connect(this.padG); this.padG.connect(this.musDuck);
    this.padVoices = [];
    for (let v = 0; v < 4; v++) {
      const oscs = [-12, 0, 11].map((det) => {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.detune.value = det + (Math.random() - 0.5) * 4;
        o.frequency.value = mtof(PROG[0][v]); const g = c.createGain(); g.gain.value = 0.07;
        o.connect(g); g.connect(this.padLP); o.start(); return o;
      });
      this.padVoices.push(oscs);
    }
    // strings ostinato: pulsing saw an octave up gated per 8th note
    this.ostLP = c.createBiquadFilter(); this.ostLP.type = 'lowpass'; this.ostLP.frequency.value = 2200;
    this.ostG = c.createGain(); this.ostG.gain.value = 0;
    this.ostLP.connect(this.ostG); this.ostG.connect(this.musDuck);
    this._chord = 0;
    this._energy = 0.3;
  }

  _brass(note, when, dur, vel) {
    const c = this.ctx;
    const g = c.createGain(); g.gain.value = 0;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
    // brass = saw with filter envelope that opens on attack (the "blat")
    lp.frequency.setValueAtTime(300, when);
    lp.frequency.linearRampToValueAtTime(800 + 2600 * vel, when + 0.12);
    lp.frequency.exponentialRampToValueAtTime(900 + 900 * vel, when + dur);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.16 * vel, when + 0.09);
    g.gain.setTargetAtTime(0.11 * vel, when + 0.1, 0.3);
    g.gain.setTargetAtTime(0, when + dur, 0.15);
    for (const m of [0, 7, 12]) {
      for (const d of [-6, 6]) {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(note - 12 + m); o.detune.value = d;
        // slight vibrato after attack
        const vib = c.createOscillator(); vib.frequency.value = 5.2; const vg = c.createGain(); vg.gain.value = 0;
        vg.gain.setValueAtTime(0, when); vg.gain.linearRampToValueAtTime(6, when + 0.5);
        vib.connect(vg); vg.connect(o.detune);
        o.connect(lp); o.start(when); vib.start(when); o.stop(when + dur + 1); vib.stop(when + dur + 1);
      }
    }
    lp.connect(g); g.connect(this.musDuck);
  }

  _timpani(when, vel, root = 38) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(mtof(root) * 1.5, when);
    o.frequency.exponentialRampToValueAtTime(mtof(root), when + 0.08);
    const g = c.createGain(); g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.5 * vel, when + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, when + 1.6);
    // mallet: short filtered noise
    const n = this._src(this.noiseBuf, false); const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 1;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.25 * vel, when); ng.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
    n.connect(bp); bp.connect(ng); ng.connect(this.musDuck);
    o.connect(g); g.connect(this.musDuck); o.start(when); o.stop(when + 1.8); n.start(when, Math.random()); n.stop(when + 0.2);
  }

  _ostNote(note, when, len, vel) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(note);
    const g = c.createGain(); g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.09 * vel, when + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, when + len);
    o.connect(g); g.connect(this.ostLP); o.start(when); o.stop(when + len + 0.05);
  }

  _setChord(idx, now) {
    this._chord = idx;
    const ch = PROG[idx % PROG.length];
    this.padVoices.forEach((oscs, v) => oscs.forEach((o) => o.frequency.setTargetAtTime(mtof(ch[v]), now, 0.25)));
  }

  _scheduleMusic(t, now) {
    // beat clock locked to timeline time t
    const spb = 60 / this.bpm, e = this._energy;
    const beatIdx = Math.floor(t / spb);
    if (beatIdx <= this._nextBeat - 1) return;
    // catch up at most 2 beats (no burst after tab-switch)
    const from = Math.max(this._nextBeat, beatIdx);
    for (let b = from; b <= beatIdx + 1; b++) {
      const when = now + (b * spb - t);
      if (when < now - 0.01) continue;
      const inBar = b % 4, bar = Math.floor(b / 4);
      if (inBar === 0) {
        if (bar % 2 === 0) this._setChord((bar / 2) % PROG.length, Math.max(now, when));
        if (e > 0.35) this._timpani(when, 0.4 + e * 0.6, PROG[this._chord % 4][0] - 12);
        // brass swell every 4 bars when energy high
        if (e > 0.5 && bar % 4 === 0) this._brass(BRASS[(bar / 4) % BRASS.length], when, spb * 6, clamp(e, 0.4, 1));
      }
      if (e > 0.6 && inBar === 2) this._timpani(when, 0.3 + e * 0.4, PROG[this._chord % 4][0] - 5);
      // 8th-note string ostinato above ~drive energy
      if (e > 0.3) {
        const ch = PROG[this._chord % 4];
        for (let h = 0; h < 2; h++) this._ostNote(ch[(b * 2 + h) % 4] + 12, when + h * spb / 2, spb * 0.45, 0.5 + e * 0.6);
      }
    }
    this._nextBeat = beatIdx + 2;
  }

  // ---------- impacts ----------
  // footfall: sub thump + short dirt noise, strength 0..1
  thump(strength = 0.6, pan = 0) {
    if (!this.ctx || !this.started || !(strength > 0.02)) return;
    const c = this.ctx, t0 = c.currentTime, g = c.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.9 * strength, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
    const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(this.master);
    const o = c.createOscillator(); o.frequency.setValueAtTime(70, t0); o.frequency.exponentialRampToValueAtTime(32, t0 + 0.4); o.connect(g); o.start(t0); o.stop(t0 + 0.7);
    const nb = c.createBuffer(1, c.sampleRate * 0.3, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.06));
    const ns = c.createBufferSource(); ns.buffer = nb; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; const ng = c.createGain(); ng.gain.value = 0.5 * strength; ns.connect(lp); lp.connect(ng); ng.connect(p); ns.start(t0);
  }
  // trestle creak/groan: resonant metal (detuned saws through sweeping narrow bandpasses) for `dur` seconds
  creak(dur = 2.2, strength = 0.7) {
    if (!this.ctx || !this.started) return;
    const c = this.ctx, t0 = c.currentTime, out = c.createGain(); out.gain.setValueAtTime(0, t0); out.gain.linearRampToValueAtTime(0.45 * strength, t0 + 0.3); out.gain.setTargetAtTime(0, t0 + dur * 0.8, 0.3);
    out.connect(this.master); if (this.verbSend) out.connect(this.verbSend);
    for (const [f0, f1, q] of [[180, 120, 30], [410, 300, 40], [930, 760, 50]]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0 * 0.25, t0); o.frequency.linearRampToValueAtTime(f1 * 0.25, t0 + dur);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q; bp.frequency.setValueAtTime(f0, t0); bp.frequency.linearRampToValueAtTime(f1, t0 + dur);
      const g = c.createGain(); g.gain.value = 0.6; o.connect(bp); bp.connect(g); g.connect(out); o.start(t0); o.stop(t0 + dur + 0.5);
    }
  }

  // beast roar: detuned saws at 55-90 Hz through vocal formants, tremolo + noise breath, ~2.6 s swell
  roar(strength = 1, pan = 0) {
    if (!this.ctx || !this.started) return;
    const c = this.ctx, t0 = c.currentTime, dur = 2.6 * (0.8 + strength * 0.3);
    const out = c.createGain(); out.gain.setValueAtTime(0, t0); out.gain.linearRampToValueAtTime(0.55 * strength, t0 + 0.35); out.gain.setTargetAtTime(0, t0 + dur * 0.7, 0.35);
    const p = c.createStereoPanner(); p.pan.value = pan; out.connect(p); p.connect(this.master); if (this.verbSend) p.connect(this.verbSend);
    const trem = c.createGain(); trem.gain.value = 0.7; const lfo = c.createOscillator(); lfo.frequency.value = 23; const lg = c.createGain(); lg.gain.value = 0.3; lfo.connect(lg); lg.connect(trem.gain);
    const shaper = c.createWaveShaper(); const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 3); } shaper.curve = curve;
    trem.connect(shaper);
    for (const [f, q, g] of [[320, 4, 1], [780, 6, 0.6], [1900, 8, 0.25]]) { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; const gg = c.createGain(); gg.gain.value = g; shaper.connect(bp); bp.connect(gg); gg.connect(out); }
    for (const det of [0, 7, -11]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(62 + det, t0); o.frequency.linearRampToValueAtTime(88 + det, t0 + 0.5); o.frequency.linearRampToValueAtTime(58 + det, t0 + dur);
      o.connect(trem); o.start(t0); o.stop(t0 + dur + 1); }
    const nb = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const ns = c.createBufferSource(); ns.buffer = nb; const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.8; const ng = c.createGain(); ng.gain.value = 0.35;
    ns.connect(nf); nf.connect(ng); ng.connect(trem); ns.start(t0); ns.stop(t0 + dur + 0.5); lfo.start(t0); lfo.stop(t0 + dur + 1);
  }

  impact(strength = 0.8, pan = 0) {
    if (!this.ready) return;
    const c = this.ctx, now = c.currentTime, s = clamp(strength, 0, 1);
    const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(this.sfxBus);
    // 1) crack: white noise burst through distortion, fast decay
    const n = this._src(this.noiseBuf, false);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
    const ws = this._shaper(30);
    const ng = c.createGain(); ng.gain.setValueAtTime(0.9 * s, now); ng.gain.exponentialRampToValueAtTime(0.001, now + 0.35 + s * 0.5);
    n.connect(hp); hp.connect(ws); ws.connect(ng); ng.connect(p); n.start(now, Math.random() * 2); n.stop(now + 1.2);
    // 2) body: brown noise lowpass sweeping down (explosion bloom)
    const b = this._src(this.brownBuf, false);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2500, now); lp.frequency.exponentialRampToValueAtTime(120, now + 1.5 + s);
    const bg = c.createGain(); bg.gain.setValueAtTime(0, now); bg.gain.linearRampToValueAtTime(1.2 * s, now + 0.02);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 2 + s * 1.5);
    b.connect(lp); lp.connect(this._shaper(8)).connect(bg); bg.connect(p); b.start(now, Math.random()); b.stop(now + 4);
    // 3) sub thump: sine pitch drop 90 -> 30 Hz
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(90, now); o.frequency.exponentialRampToValueAtTime(30, now + 0.5);
    const og = c.createGain(); og.gain.setValueAtTime(0.9 * s, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    o.connect(og); og.connect(this.sfxBus); o.start(now); o.stop(now + 1);
    // 4) metal debris: a few short resonant pings
    for (let k = 0; k < 3 + Math.floor(s * 5); k++) {
      const when = now + 0.05 + Math.random() * 0.8;
      const m = c.createOscillator(); m.type = 'square'; m.frequency.value = 1800 + Math.random() * 4000;
      const mb = c.createBiquadFilter(); mb.type = 'bandpass'; mb.Q.value = 25; mb.frequency.value = m.frequency.value;
      const mg = c.createGain(); mg.gain.setValueAtTime(0.06 * s, when); mg.gain.exponentialRampToValueAtTime(0.0005, when + 0.25);
      m.connect(mb); mb.connect(mg); mg.connect(p); m.start(when); m.stop(when + 0.3);
    }
    // duck score
    this.musDuck.gain.cancelScheduledValues(now);
    this.musDuck.gain.setValueAtTime(this.musDuck.gain.value, now);
    this.musDuck.gain.linearRampToValueAtTime(1 - 0.6 * s, now + 0.02);
    this.musDuck.gain.setTargetAtTime(1, now + 0.3, 0.6);
  }

  _whoosh(pan = 0, s = 0.6) {
    const c = this.ctx, now = c.currentTime;
    const n = this._src(this.pinkBuf, false);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2;
    bp.frequency.setValueAtTime(400, now); bp.frequency.exponentialRampToValueAtTime(3000, now + 0.25); bp.frequency.exponentialRampToValueAtTime(300, now + 0.7);
    const g = c.createGain(); g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.5 * s, now + 0.22); g.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    const p = c.createStereoPanner(); p.pan.setValueAtTime(-pan, now); p.pan.linearRampToValueAtTime(pan, now + 0.6);
    n.connect(bp); bp.connect(g); g.connect(p); p.connect(this.sfxBus); n.start(now, Math.random()); n.stop(now + 0.9);
  }

  // ---------- per-frame ----------
  sectionAt(t) {
    const s = this.tl.sections || [];
    for (const x of s) if (t >= x.t0 && t < x.t1) return x;
    return s[s.length - 1] || { label: 'drive', energy: 0.4 };
  }

  envelopeAt(t) {
    const e = this.tl.envelope, hop = this.tl.hop || 0.25;
    if (!e || !e.length) return 0.4;
    const i = t / hop, i0 = clamp(Math.floor(i), 0, e.length - 1), i1 = clamp(i0 + 1, 0, e.length - 1);
    return lerp(e[i0], e[i1], i - Math.floor(i));
  }

  /**
   * t: timeline seconds. state: { speed m/s, playerRpm?, nearMiss? (0..1 or bool, pan via nearMissPan),
   *   cars?: [{ speed, dist (m), pan (-1..1) }] for AI engines, crowd? 0..1 }
   */
  update(t, state = {}) {
    if (!this.ready) { this._lastT = t; return; }
    const c = this.ctx, now = c.currentTime;
    if (Math.abs(t - this._lastT) > 1.0) this.seek(t); // scrub / jump
    const sec = this.sectionAt(t);
    const envE = this.envelopeAt(t);
    const labelBoost = { calm: -0.2, drive: 0, build: 0.1, chaos: 0.25, 'impact-cluster': 0.3 }[sec.label] || 0;
    const target = clamp(sec.energy * 0.6 + envE * 0.4 + labelBoost, 0, 1);
    this._energy = lerp(this._energy, target, 0.03);
    const e = this._energy;

    // player engine
    const speed = Math.max(0, state.speed ?? 30);
    const gb = this._gearbox(speed);
    let rpm = state.playerRpm ?? gb.rpm;
    if (gb.shifted) this._shiftT = now;
    // shift dip: brief rpm drop + load cut
    const sinceShift = now - this._shiftT, dip = sinceShift < 0.18 ? 1 - sinceShift / 0.18 : 0;
    rpm *= 1 - 0.25 * dip;
    this._rpmSmooth = lerp(this._rpmSmooth, rpm, 0.25);
    const load = clamp((state.throttle ?? 0.8) * (1 - dip), 0, 1);
    this._setEngine(this.engines[0], this._rpmSmooth, load, 0.55, 0, now);

    // AI engines: distance attenuation + doppler-ish pitch
    const cars = state.cars || [];
    for (let i = 1; i < this.engines.length; i++) {
      const car = cars[i - 1];
      if (!car) { this.engines[i].out.gain.setTargetAtTime(0, now, 0.1); continue; }
      const d = Math.max(3, car.dist ?? 30), rel = (car.closing ?? 0);
      const doppler = clamp(343 / (343 - rel), 0.7, 1.4);
      const crpm = clamp(1500 + (car.speed ?? speed) * 3.6 * 28, 900, 7800) * doppler;
      this._setEngine(this.engines[i], crpm, 0.7, clamp(6 / d, 0, 0.4), car.pan, now);
    }

    // wind + tyre roar scale with speed^2-ish
    const v = clamp(speed / 80, 0, 1.5);
    this.windG.gain.setTargetAtTime(0.05 + 0.5 * v * v, now, 0.1);
    this.windBP.frequency.setTargetAtTime(300 + 1400 * v, now, 0.1);
    this.roadG.gain.setTargetAtTime(0.1 + 0.5 * v, now, 0.1);
    this.roadLP.frequency.setTargetAtTime(150 + 500 * v, now, 0.1);
    this.crowdG.gain.setTargetAtTime(0.15 * (state.crowd ?? 0.5) + 0.1 * e, now, 0.3);

    // score bed follows section energy
    this.padG.gain.setTargetAtTime(0.25 + 0.35 * e, now, 0.5);
    this.padLP.frequency.setTargetAtTime(400 + 3200 * e * e, now, 0.4);
    this.ostG.gain.setTargetAtTime(e > 0.3 ? 0.6 + 0.6 * e : 0, now, 0.3);
    this._scheduleMusic(t, now);

    // timeline impacts
    while (this._nextImpact < this.impacts.length && this.impacts[this._nextImpact].t <= t) {
      const im = this.impacts[this._nextImpact++];
      if (t - im.t < 0.5) this.impact(im.strength ?? 0.7, (Math.random() - 0.5) * 0.8);
    }

    // near miss whoosh (edge-triggered)
    const nm = typeof state.nearMiss === 'number' ? state.nearMiss : state.nearMiss ? 1 : 0;
    if (nm > 0.5 && !this._nm) this._whoosh(state.nearMissPan ?? (Math.random() < 0.5 ? -0.7 : 0.7), nm);
    this._nm = nm > 0.5;
    this._lastT = t;
  }

  stop() { try { this.ctx && this.ctx.close(); } catch (e) {} this.started = false; }
}

export async function loadTimeline(url = 'audio_analysis/audio_timeline.json') {
  try { const r = await fetch(url); if (r.ok) return await r.json(); } catch (e) {}
  return { duration: 266, bpm: 120, sections: [], impacts: [], envelope: [] };
}
