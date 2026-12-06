import { clamp, lerp } from './util.js';

// All sound is generated live (engine, road, impacts) except the packed Russian voice lines and the music tracks.
// Strength of the blown-out-mic effect on the driver's voice, 0..1 (fixed; it used to be a settings slider).
const MIC_BLOW = 0.7;

export const TRACKS = [
  { file: 'assets/music/kremator_shabash.mp3', title: 'Kremator — Шабаш', lic: 'CC0' },
  { file: 'assets/music/remote_goret.mp3', title: 'Remote — Гореть', lic: 'CC BY 4.0' },
  { file: 'assets/music/gruppa_student.mp3', title: 'Группа "Группа" НСК — Студент', lic: 'CC BY-SA 4.0' },
  { file: 'assets/music/jwh_zhelch_zemli.mp3', title: 'JWH — Желчь Земли', lic: 'CC BY 4.0' },
  { file: 'assets/music/gruppa_bella_russia.mp3', title: 'Группа "Группа" НСК — Bella Russia', lic: 'CC BY-SA 4.0' },
  { file: 'assets/music/rezina_kosmicheskie_voyska.mp3', title: 'Резина & Он Юн — Космические войска', lic: 'CC BY 4.0' },
];

// Cool-down (seconds) before the same voice category can fire again, and priority (higher interrupts lower).
const VOICE_RULES = {
  start: [6, 3], accel: [14, 1], brake: [9, 2], bump: [7, 2], crash_light: [4, 4], crash_heavy: [5, 6],
  offroad: [12, 2], water: [10, 4], nearmiss: [6, 3], stall: [6, 5], gear: [12, 1], speed: [18, 1],
  idle: [16, 0], win: [3, 7], fail: [3, 7],
};

export class Audio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.voiceBuf = [];
    this.voiceByCat = {};
    this.voiceLast = {};
    this.voiceBusy = 0;
    this.voicePrio = -1;
    this.lastVoiceIdx = {};
    this.musicIdx = 0;
    this.musicEl = null;
    this.muted = { music: false, sfx: false, voice: false };
    this.vol = { music: 0.55, sfx: 0.9, voice: 0.5 };
    this.t = 0;
    this.subtitle = null;
    this.onSubtitle = null;
  }

  // Must be called from a user gesture (tap / key).
  async init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(c.destination);
    // in-cabin tone: shave the highs, as if the radio / sound is inside a rusty tin can
    this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 6500; this.cabin.Q.value = 0.5;
    this.cabin.connect(this.master);
    this.sfxBus = c.createGain(); this.sfxBus.connect(this.cabin);
    this.voiceBus = c.createGain(); this.voiceBus.gain.value = this.muted.voice ? 0 : this.vol.voice; this.voiceBus.connect(this.master);
    this._buildMicBlowout();
    this.musicBus = c.createGain(); this.musicBus.gain.value = this.vol.music; this.musicBus.connect(this.master);
    this.noiseBuf = this._noise(2);
    this._buildEngine();
    this._buildRoad();
    this.ready = true;
    if (c.state === 'suspended') await c.resume();
  }

  // ---------- "blown-out mic" ----------
  // The voice goes through a clipped, resonant, over-gained mic path, with random plosive pops and a proximity boom.
  // Built once as a node chain (in -> out), at a fixed strength (MIC_BLOW): a mic shoved into the speaker's mouth.
  _clipCurve(drive, bias) {
    const n = 4096, k = new Float32Array(n);
    const norm = Math.tanh(drive * (1 + bias)) - Math.tanh(drive * bias);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      // asymmetric tanh (even + odd harmonics) plus a hard fold-back above the knee, which is the "crackle"
      let y = (Math.tanh(drive * (x + bias)) - Math.tanh(drive * bias)) / norm;
      if (y > 0.82) y = 0.82 - (y - 0.82) * 0.55;
      k[i] = y;
    }
    return k;
  }
  _buildMicBlowout() {
    const c = this.ctx, m = (this.mic = {});
    m.in = c.createGain();
    m.dry = c.createGain();
    m.wet = c.createGain();
    m.out = c.createGain();
    m.pre = c.createGain();                                   // mic preamp slammed into the red
    m.hp = c.createBiquadFilter(); m.hp.type = 'highpass'; m.hp.frequency.value = 150;
    m.boom = c.createBiquadFilter(); m.boom.type = 'lowshelf'; m.boom.frequency.value = 220; m.boom.gain.value = 0; // proximity effect
    m.shape1 = c.createWaveShaper(); m.shape1.oversample = '4x';
    m.mid = c.createBiquadFilter(); m.mid.type = 'peaking'; m.mid.frequency.value = 1900; m.mid.Q.value = 1.1; // cheap-capsule resonance
    m.shape2 = c.createWaveShaper(); m.shape2.oversample = '4x';
    m.lp = c.createBiquadFilter(); m.lp.type = 'lowpass'; m.lp.frequency.value = 6800; m.lp.Q.value = 0.8;
    m.in.connect(m.dry); m.dry.connect(m.out);
    m.in.connect(m.pre); m.pre.connect(m.hp); m.hp.connect(m.boom); m.boom.connect(m.shape1); m.shape1.connect(m.mid);
    m.mid.connect(m.shape2); m.shape2.connect(m.lp); m.lp.connect(m.wet); m.wet.connect(m.out);
    // plosive pop source: a short burst of low-passed noise that is triggered at the start of each clip and at random inside it
    m.out.connect(this.voiceBus);
    this._micSet(MIC_BLOW);
  }
  _micSet(b) {
    const m = this.mic; if (!m) return;
    b = Math.max(0, Math.min(1, b));
    const now = this.ctx.currentTime;
    m.dry.gain.setTargetAtTime(1 - 0.78 * b, now, 0.01);          // keep a little clean voice so words stay understandable
    m.wet.gain.setTargetAtTime(0.32 + 0.95 * b, now, 0.01);
    m.pre.gain.setValueAtTime(1.2 + 11 * b * b + 4 * b, now);
    m.boom.gain.setValueAtTime(8 * b, now);
    m.mid.gain.setValueAtTime(3 + 9 * b, now);
    m.shape1.curve = this._clipCurve(2 + 7 * b, 0.05 + 0.12 * b);
    m.shape2.curve = this._clipCurve(1.5 + 3.5 * b, -0.03 - 0.06 * b);
    m.out.gain.setValueAtTime(0.9 - 0.25 * b, now);                // distortion is loud, so pull the level back
    this._micAmt = b;
  }
  // one plosive "p/b/t" thump: sub-bass thud + a short breath of noise, hitting the mic capsule
  _micPop(when, amt) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(110 + Math.random() * 60, when); o.frequency.exponentialRampToValueAtTime(42, when + 0.09);
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(0.9 * amt, when + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.12);
    o.connect(g); g.connect(this.mic.pre); o.start(when); o.stop(when + 0.14);
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.0001, when); ng.gain.exponentialRampToValueAtTime(0.55 * amt, when + 0.004); ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
    s.connect(f); f.connect(ng); ng.connect(this.mic.pre); s.start(when, Math.random()); s.stop(when + 0.09);
  }

  _noise(sec) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    let l = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; l = l * 0.4 + w * 0.6; d[i] = l; }
    return b;
  }

  async loadVoices(onProgress) {
    const [idx, pack] = await Promise.all([
      fetch('assets/voice.json').then((r) => r.json()),
      fetch('assets/voice.pack').then((r) => r.arrayBuffer()),
    ]);
    this.voiceIndex = idx;
    this.voicePack = pack;
    this.voiceTotal = idx.length;
    onProgress && onProgress(1);
  }

  // Decode lazily after user gesture because Safari needs the context first
  async decodeVoices(onProgress) {
    const idx = this.voiceIndex;
    let done = 0;
    const jobs = idx.map(async (e, i) => {
      const slice = this.voicePack.slice(e.o, e.o + e.l);
      try {
        const buf = await this.ctx.decodeAudioData(slice);
        (this.voiceByCat[e.c] = this.voiceByCat[e.c] || []).push({ buf, text: e.t });
      } catch (err) { /* skip a bad clip */ }
      done++;
      onProgress && onProgress(done / idx.length);
    });
    await Promise.all(jobs);
  }

  // ---------- engine ----------
  _buildEngine() {
    const c = this.ctx;
    // firing-pulse oscillator bank (4-cyl: 2 pulses per revolution), rough idle via noise modulated amplitude
    const mk = (type, g) => { const o = c.createOscillator(); o.type = type; const gn = c.createGain(); gn.gain.value = g; o.connect(gn); o.start(); return [o, gn]; };
    const e = (this.eng = {});
    [e.o1, e.g1] = mk('sawtooth', 0.0);
    [e.o2, e.g2] = mk('square', 0.0);
    [e.o3, e.g3] = mk('triangle', 0.0);
    e.lp = c.createBiquadFilter(); e.lp.type = 'lowpass'; e.lp.frequency.value = 600; e.lp.Q.value = 1.2;
    e.shape = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.4); }
    e.shape.curve = curve;
    e.out = c.createGain(); e.out.gain.value = 0;
    e.g1.connect(e.shape); e.g2.connect(e.shape); e.g3.connect(e.shape);
    e.shape.connect(e.lp); e.lp.connect(e.out); e.out.connect(this.sfxBus);
    // lumpy idle: a slow LFO amplitude modulation (misfire)
    e.lfo = c.createOscillator(); e.lfo.type = 'sine'; e.lfo.frequency.value = 5;
    e.lfoG = c.createGain(); e.lfoG.gain.value = 0.0; e.lfo.connect(e.lfoG); e.lfoG.connect(e.out.gain); e.lfo.start();
    // intake / exhaust noise
    e.n = c.createBufferSource(); e.n.buffer = this.noiseBuf; e.n.loop = true;
    e.nf = c.createBiquadFilter(); e.nf.type = 'bandpass'; e.nf.frequency.value = 500; e.nf.Q.value = 0.8;
    e.ng = c.createGain(); e.ng.gain.value = 0;
    e.n.connect(e.nf); e.nf.connect(e.ng); e.ng.connect(this.sfxBus); e.n.start();
    // mechanical rattle (worn valvetrain / loose heat shield)
    e.rt = c.createBufferSource(); e.rt.buffer = this.noiseBuf; e.rt.loop = true; e.rt.playbackRate.value = 1.7;
    e.rf = c.createBiquadFilter(); e.rf.type = 'highpass'; e.rf.frequency.value = 2200;
    e.rg = c.createGain(); e.rg.gain.value = 0;
    e.rt.connect(e.rf); e.rf.connect(e.rg); e.rg.connect(this.sfxBus); e.rt.start();
    // gearbox whine
    e.wh = c.createOscillator(); e.wh.type = 'sawtooth'; e.whg = c.createGain(); e.whg.gain.value = 0;
    e.whf = c.createBiquadFilter(); e.whf.type = 'bandpass'; e.whf.Q.value = 8; e.whf.frequency.value = 700;
    e.wh.connect(e.whf); e.whf.connect(e.whg); e.whg.connect(this.sfxBus); e.wh.start();
  }

  _buildRoad() {
    const c = this.ctx, r = (this.road = {});
    const mkNoise = (type, f, q) => {
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      s.connect(fl); fl.connect(g); g.connect(this.sfxBus); s.start(Math.random());
      return { s, fl, g };
    };
    r.tyre = mkNoise('bandpass', 400, 0.6);
    r.gravel = mkNoise('highpass', 1800, 0.5);
    r.wind = mkNoise('lowpass', 500, 0.4);
    r.skid = mkNoise('bandpass', 1300, 6);
    r.water = mkNoise('lowpass', 1600, 0.7);
    r.rain = mkNoise('highpass', 3000, 0.3);
    // body creak/rattle
    r.rattle = mkNoise('bandpass', 2600, 3);
  }

  setRain(on) { this.rainOn = on; }

  // state: { rpm, throttle, speed, load, surf, skid, water, gear, engOn, shifting, idle }
  update(dt, st) {
    if (!this.ready) return;
    this.t += dt;
    const c = this.ctx, now = c.currentTime, e = this.eng, r = this.road;
    const k = (p, v, tc = 0.04) => p.setTargetAtTime(v, now, tc);
    const mute = this.muted.sfx ? 0 : this.vol.sfx;
    this.sfxBus.gain.value = mute;
    this.voiceBus.gain.value = this.muted.voice ? 0 : this.vol.voice;
    this.musicBus.gain.value = this.muted.music ? 0 : this.vol.music * (this.voiceBusy > 0 ? 0.38 : 1);
    // engine
    const on = st.engOn ? 1 : 0;
    const rpm = Math.max(st.rpm, 0);
    const f0 = rpm / 60 * 2; // 4-stroke 4-cyl firing frequency
    const jitter = 1 + (Math.random() - 0.5) * 0.012 * (1 + (st.rough || 0));
    k(e.o1.frequency, f0 * jitter, 0.02);
    k(e.o2.frequency, f0 * 0.5 * jitter, 0.02);
    k(e.o3.frequency, f0 * 2 * jitter, 0.02);
    const thr = st.throttle;
    k(e.g1.gain, 0.5, 0.05); k(e.g2.gain, 0.35 + thr * 0.2, 0.05); k(e.g3.gain, 0.12 + thr * 0.2, 0.05);
    k(e.lp.frequency, 260 + rpm * 0.35 + thr * 900, 0.05);
    const eg = on * (0.13 + thr * 0.14 + clamp((rpm - 800) / 5000, 0, 1) * 0.12);
    k(e.out.gain, eg, 0.03);
    e.lfo.frequency.value = Math.max(2, f0 / 6);
    k(e.lfoG.gain, on * (0.045 * (1 - clamp(rpm / 3500, 0, 1)) + (st.rough || 0) * 0.04), 0.1);
    k(e.ng.gain, on * (0.02 + thr * 0.05 + (rpm / 6000) * 0.03), 0.05);
    k(e.nf.frequency, 300 + rpm * 0.5, 0.05);
    k(e.rg.gain, on * (0.004 + clamp(rpm / 6000, 0, 1) * 0.01 + (st.rough || 0) * 0.01), 0.05);
    const wf = Math.abs(st.speed) * 22;
    k(e.wh.frequency, Math.max(60, wf), 0.05);
    k(e.whf.frequency, Math.max(120, wf * 2), 0.05);
    k(e.whg.gain, clamp(Math.abs(st.speed) / 40, 0, 1) * 0.02, 0.1);
    // road / wind
    const sp = Math.abs(st.speed);
    const sf = st.surf;
    const loose = sf === 'gravel' ? 1 : sf === 'dirt' ? 0.6 : sf === 'mud' ? 0.35 : sf === 'grass' ? 0.4 : sf === 'snow' ? 0.15 : 0;
    const roughRoad = sf === 'slabs' ? 1 : sf === 'asphalt' ? 0.6 : 0.3;
    k(r.tyre.g.gain, clamp(sp / 28, 0, 1) * 0.15 * (0.4 + roughRoad * 0.6), 0.08);
    k(r.tyre.fl.frequency, 180 + sp * 14, 0.1);
    k(r.gravel.g.gain, clamp(sp / 18, 0, 1) * 0.11 * loose, 0.08);
    k(r.wind.g.gain, clamp(sp / 45, 0, 1) * 0.2 + (st.windowOpen ? 0 : 0), 0.15);
    k(r.wind.fl.frequency, 220 + sp * 28, 0.15);
    k(r.skid.g.gain, clamp(st.skid, 0, 1) * 0.14, 0.03);
    k(r.skid.fl.frequency, 900 + sp * 18 + Math.sin(this.t * 31) * 120, 0.03);
    k(r.water.g.gain, clamp(st.water, 0, 1) * clamp(sp / 8, 0.2, 1) * 0.35, 0.1);
    k(r.rain.g.gain, this.rainOn ? 0.075 : 0, 0.3);
    k(r.rattle.g.gain, clamp(sp / 25, 0, 1) * (0.012 + (st.rough || 0) * 0.02) * (st.damage > 0.3 ? 2 : 1), 0.1);
    this.cabin.frequency.value = lerp(6500, 3400, clamp(st.damage || 0, 0, 1) * 0 + (st.water > 0.2 ? 1 : 0));
    this._voiceTick(dt);
  }

  // ---------- one-shots ----------
  _burst(opts) {
    const c = this.ctx, now = c.currentTime + (opts.delay || 0);
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = opts.rate || 1;
    const f = c.createBiquadFilter(); f.type = opts.type || 'lowpass'; f.frequency.value = opts.f || 800; f.Q.value = opts.q || 0.7;
    if (opts.fEnd) f.frequency.exponentialRampToValueAtTime(opts.fEnd, now + opts.dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(opts.vol, now + (opts.atk || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, now + opts.dur);
    s.connect(f); f.connect(g); g.connect(opts.bus || this.sfxBus);
    s.start(now, Math.random() * 1.5); s.stop(now + opts.dur + 0.05);
  }
  _tone(f0, f1, dur, vol, type = 'sine', delay = 0) {
    const c = this.ctx, now = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, now);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(this.sfxBus); o.start(now); o.stop(now + dur + 0.02);
  }

  thump(v, front) { // wheel hitting a pothole / bump: low body thud + suspension clank
    if (!this.ready) return;
    const a = clamp(v / 4, 0.15, 1);
    this._tone(front ? 78 : 62, 28, 0.22, 0.5 * a, 'sine');
    this._burst({ vol: 0.35 * a, dur: 0.16, f: 700, fEnd: 120, type: 'lowpass' });
    if (a > 0.4) this._burst({ vol: 0.12 * a, dur: 0.09, f: 3200, type: 'bandpass', q: 3, delay: 0.015 }); // metal clank
  }
  joint() { if (!this.ready) return; this._burst({ vol: 0.12, dur: 0.07, f: 420, type: 'lowpass' }); this._tone(95, 55, 0.08, 0.14); }
  land(v) { if (!this.ready) return; const a = clamp(v / 8, 0.2, 1); this._tone(60, 25, 0.35, 0.7 * a); this._burst({ vol: 0.5 * a, dur: 0.3, f: 900, fEnd: 100 }); this._burst({ vol: 0.18 * a, dur: 0.25, f: 2500, type: 'bandpass', q: 1.5, delay: 0.01 }); }
  crash(sev, kind) {
    if (!this.ready) return;
    const a = clamp(sev, 0.1, 1.3);
    this._burst({ vol: 0.75 * a, dur: 0.25 + a * 0.45, f: 1600, fEnd: 90, atk: 0.002 });
    this._tone(110, 30, 0.3 + a * 0.2, 0.6 * a, 'square');
    if (kind !== 'light' && kind !== 'cow') {
      for (let i = 0; i < 3 + Math.floor(a * 6); i++) this._burst({ vol: 0.22 * a, dur: 0.08, f: 2000 + Math.random() * 4500, type: 'bandpass', q: 4, delay: 0.02 + Math.random() * 0.45 * a });
    }
    if (kind === 'light') { this._burst({ vol: 0.4 * a, dur: 0.12, f: 1100, type: 'bandpass', q: 2 }); this._tone(240, 120, 0.1, 0.2, 'triangle'); }
    if (kind === 'cow') this._tone(180, 90, 0.5, 0.18 + a * 0.2, 'sawtooth', 0.05);
  }
  // Held horn: sounds for as long as it is pressed (the wheel hub is pushed), with a short attack/release.
  setHorn(on) {
    if (!this.ready) return;
    const c = this.ctx;
    if (on && !this._horn) {
      const now = c.currentTime, g = c.createGain();
      g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.15, now + 0.025);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1600;
      const oscs = [412, 520].map((f) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * 0.97; o.connect(lp); o.start(now); return o; });
      lp.connect(g); g.connect(this.sfxBus);
      this._horn = { g, oscs };
    } else if (!on && this._horn) {
      const { g, oscs } = this._horn, now = c.currentTime;
      g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0.0001, now, 0.03);
      oscs.forEach((o) => o.stop(now + 0.2));
      this._horn = null;
    }
  }
  // CD deck mechanics: the loader motor whirring, then the disc reading (a soft chirp)
  cdLoad(insert) {
    if (!this.ready) return;
    const c = this.ctx, now = c.currentTime;
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(insert ? 90 : 180, now); o.frequency.linearRampToValueAtTime(insert ? 180 : 70, now + 0.7);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.1, now + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
    o.connect(f); f.connect(g); g.connect(this.sfxBus); o.start(now); o.stop(now + 0.8);
    this._burst({ vol: 0.12, dur: 0.1, f: 1500, type: 'bandpass', q: 2, delay: 0.7 });
  }
  cdClick() { if (!this.ready) return; this._tone(1900, 1100, 0.025, 0.1, 'square'); this._burst({ vol: 0.08, dur: 0.02, f: 3000, type: 'highpass' }); }
  // selector moved into a gate: a dull mechanical clunk
  clunk() { if (!this.ready) return; this._tone(120, 55, 0.09, 0.3, 'triangle'); this._burst({ vol: 0.16, dur: 0.05, f: 900, type: 'bandpass', q: 1.5 }); }
  // selector refused (P or R while rolling): the parking pawl / reverse gear grinding over the teeth
  grind() {
    if (!this.ready) return;
    for (let i = 0; i < 7; i++) this._tone(95 + Math.random() * 40, 70, 0.05, 0.16, 'sawtooth', i * 0.045);
    this._burst({ vol: 0.3, dur: 0.38, f: 2600, fEnd: 700, type: 'bandpass', q: 3 });
  }
  horn() {
    if (!this.ready) return;
    const c = this.ctx, now = c.currentTime;
    for (const f of [412, 520]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * 0.97;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(0.12, now + 0.03); g.gain.setValueAtTime(0.12, now + 0.45); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      o.connect(lp); lp.connect(g); g.connect(this.sfxBus); o.start(now); o.stop(now + 0.6);
    }
  }
  starter() { // grinding crank
    if (!this.ready) return;
    for (let i = 0; i < 12; i++) { this._tone(55 + (i % 2) * 8, 40, 0.09, 0.22, 'sawtooth', i * 0.1); }
    this._burst({ vol: 0.12, dur: 1.2, f: 600, type: 'bandpass', q: 2 });
  }
  ignite() { if (!this.ready) return; this._tone(70, 40, 0.25, 0.5, 'sawtooth'); this._burst({ vol: 0.3, dur: 0.2, f: 500 }); }
  stall() { if (!this.ready) return; this._tone(90, 30, 0.5, 0.35, 'sawtooth'); this._burst({ vol: 0.22, dur: 0.35, f: 400, fEnd: 80 }); }
  shift(down) { if (!this.ready) return; this._burst({ vol: 0.1, dur: 0.06, f: 800, type: 'bandpass', q: 1.2 }); this._tone(down ? 180 : 140, 90, 0.07, 0.12, 'triangle', 0.18); }
  splash(a) { if (!this.ready) return; this._burst({ vol: 0.4 * a, dur: 0.6, f: 2500, fEnd: 400, type: 'lowpass', atk: 0.02 }); }
  beep() { if (!this.ready) return; this._tone(1200, 1200, 0.12, 0.12, 'square'); }
  checkpoint() { if (!this.ready) return; [660, 880, 1320].forEach((f, i) => this._tone(f, f, 0.14, 0.14, 'square', i * 0.09)); }
  uiClick() { if (!this.ready) return; this._tone(520, 380, 0.05, 0.12, 'square'); }

  // ---------- voice ----------
  say(cat, force = false) {
    if (!this.ready || this.muted.voice) return false;
    const list = this.voiceByCat[cat];
    if (!list || !list.length) return false;
    const [cd, prio] = VOICE_RULES[cat] || [8, 1];
    const now = this.t;
    if (!force) {
      if (now - (this.voiceLast[cat] ?? -999) < cd) return false;
      if (this.voiceBusy > 0 && prio <= this.voicePrio) return false;
    }
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.lastVoiceIdx[cat]) i = (i + 1) % list.length;
    this.lastVoiceIdx[cat] = i;
    const v = list[i];
    this.voiceLast[cat] = now;
    if (this.curVoice) { try { this.curVoice.stop(); } catch (e) { /* already ended */ } }
    this.voiceBus.gain.value = this.vol.voice; // apply the level right away (update() only runs once a frame)
    const c = this.ctx, s = c.createBufferSource(); s.buffer = v.buf;
    s.playbackRate.value = 0.96 + Math.random() * 0.1;
    // speaking in a car: slight radio-ish band limiting + room reverb-less
    const f = c.createBiquadFilter(); f.type = 'peaking'; f.frequency.value = 1400; f.gain.value = 3; f.Q.value = 0.8;
    const g = c.createGain(); g.gain.value = 0.85 + Math.random() * 0.3;
    s.connect(f); f.connect(g); g.connect(this.mic.in);
    const t0 = c.currentTime + 0.01;
    s.start(t0);
    // plosives: one right at the start, plus a couple of random ones while the line is being shouted
    if (this._micAmt > 0.05) {
      this._micPop(t0, this._micAmt);
      const dur = v.buf.duration / s.playbackRate.value;
      const extra = Math.random() < 0.5 + 0.4 * this._micAmt ? 1 + Math.floor(Math.random() * 2) : 0;
      for (let k = 0; k < extra; k++) this._micPop(t0 + dur * (0.2 + Math.random() * 0.65), this._micAmt * (0.5 + Math.random() * 0.5));
    }
    this.curVoice = s;
    this.voiceBusy = v.buf.duration / s.playbackRate.value + 0.1;
    this.voicePrio = prio;
    this.subtitle = { text: v.text, t: this.voiceBusy + 0.6 };
    if (this.onSubtitle) this.onSubtitle(v.text, this.voiceBusy + 0.6);
    return true;
  }
  _voiceTick(dt) {
    if (this.voiceBusy > 0) { this.voiceBusy -= dt; if (this.voiceBusy <= 0) this.voicePrio = -1; }
  }

  // ---------- music ----------
  startMusic(idx) {
    if (!this.ready) return;
    if (idx !== undefined) this.musicIdx = ((idx % TRACKS.length) + TRACKS.length) % TRACKS.length;
    if (!this.musicEl) {
      this.musicEl = new window.Audio();
      this.musicEl.crossOrigin = 'anonymous';
      this.musicEl.preload = 'auto';
      this.musicEl.addEventListener('ended', () => { if (this.repeat === 'one') this.startMusic(this.musicIdx); else this.deckNext(1); });
      this.musicEl.addEventListener('play', () => this.onDeck && this.onDeck());
      this.musicEl.addEventListener('pause', () => this.onDeck && this.onDeck());
      const src = this.ctx.createMediaElementSource(this.musicEl);
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70;
      // beat-up car-radio colour: narrow top end, bit of midrange honk
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      const mid = this.ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1200; mid.gain.value = 3; mid.Q.value = 0.7;
      src.connect(hp); hp.connect(mid); mid.connect(lp); lp.connect(this.musicBus);
    }
    this.musicEl.src = TRACKS[this.musicIdx].file;
    this.musicEl.currentTime = 0;
    const p = this.musicEl.play();
    if (p && p.catch) p.catch(() => {});
    this.onTrack && this.onTrack(TRACKS[this.musicIdx]);
  }
  // ---- CD deck ----
  // State: disc (inserted or not), playing, shuffle, repeat ('all' | 'one'), and the track index. The audio element is the
  // actual player; these are thin wrappers so the deck UI and the 3D unit never touch the element directly.
  get deck() {
    const el = this.musicEl;
    return { disc: this.disc !== false, playing: !!el && !el.paused && !el.ended && this.disc !== false, idx: this.musicIdx, shuffle: !!this.shuffle, repeat: this.repeat || 'all',
      t: el ? el.currentTime || 0 : 0, dur: el && isFinite(el.duration) ? el.duration : 0, vol: this.vol.music };
  }
  deckPlay(idx) { if (this.disc === false) return; this.muted.music = false; this.startMusic(idx); }
  deckToggle() {
    if (this.disc === false) return;
    if (!this.musicEl || !this.musicEl.src) { this.muted.music = false; this.startMusic(); return; }
    if (this.musicEl.paused) { this.muted.music = false; this.musicEl.play().catch(() => {}); } else this.musicEl.pause();
  }
  deckNext(dir = 1) {
    if (this.disc === false) return;
    let i = this.musicIdx + dir;
    if (this.shuffle && dir > 0) { do { i = Math.floor(Math.random() * TRACKS.length); } while (TRACKS.length > 1 && i === this.musicIdx); }
    this.muted.music = false; this.startMusic(i);
  }
  deckSeek(dt) { const el = this.musicEl; if (el && isFinite(el.duration)) el.currentTime = Math.max(0, Math.min(el.duration - 0.5, el.currentTime + dt)); }
  deckSeekTo(f) { const el = this.musicEl; if (el && isFinite(el.duration)) el.currentTime = Math.max(0, Math.min(el.duration - 0.5, f * el.duration)); }
  setShuffle(v) { this.shuffle = v; }
  setRepeat(v) { this.repeat = v; }
  // eject / insert: ejecting stops the music (the deck shows "NO DISC"); inserting starts the first track
  deckEject() { if (this.disc === false) { this.disc = true; this.startMusic(this.musicIdx); } else { this.disc = false; this.musicEl && this.musicEl.pause(); } this.onDeck && this.onDeck(); }
  setMusicVol(v) { this.vol.music = Math.max(0, Math.min(1, v)); }
  nextTrack() { this.startMusic(this.musicIdx + 1); }
  pauseMusic() { this.musicEl && this.musicEl.pause(); }
  resumeMusic() { if (this.musicEl && this.musicEl.src) this.musicEl.play().catch(() => {}); else this.startMusic(); }
  suspend() { this.ctx && this.ctx.suspend(); this.musicEl && this.musicEl.pause(); }
  resume() { this.ctx && this.ctx.resume(); if (this.musicEl && !this.muted.music) this.musicEl.play().catch(() => {}); }
  setMuted(k, v) { this.muted[k] = v; if (k === 'music' && this.musicEl) { v ? this.musicEl.pause() : this.musicEl.play().catch(() => {}); } }
  engineOff() { if (this.ready) this.eng.out.gain.value = 0; }
}
