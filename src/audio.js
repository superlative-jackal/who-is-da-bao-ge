export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bgmEnabled = true;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.noiseBuffer = null;
    this.voiceCache = new Map();
    this.activeVoiceEl = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._makeNoiseBuffer(1.2);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  _makeNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  startBGM() {
    this.ensure();
    if (this.bgmTimer || !this.bgmEnabled) return;
    // Driving dark-synthwave 128 BPM 16th-note pulse
    const notes = [55, 55, 65.41, 55, 73.42, 55, 82.41, 73.42, 55, 55, 65.41, 55, 98.0, 87.31, 82.41, 65.41];
    this.bgmTimer = setInterval(() => {
      if (!this.bgmEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const t = this.ctx.currentTime;
      const step = this.bgmStep++ % 16;

      // Kick on 0, 4, 8, 12
      if (step % 4 === 0) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115, t);
        osc.frequency.exponentialRampToValueAtTime(36, t + 0.14);
        g.gain.setValueAtTime(0.24, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(g).connect(this.master);
        osc.start(t);
        osc.stop(t + 0.17);
      }

      // Snare / hihat
      if (step % 4 === 2) {
        this._noiseBurst(t, 0.055, 3800, 'highpass', 0.06);
      }

      // Cyber bassline
      const freq = notes[step];
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(step % 2 === 0 ? 520 : 340, t);
      g.gain.setValueAtTime(0.085, t);
      g.gain.exponentialRampToValueAtTime(0.002, t + 0.11);
      osc.connect(filter).connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.12);
    }, 117);
  }

  stopBGM() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  setBGM(enabled) {
    this.bgmEnabled = enabled;
    if (enabled) this.startBGM();
    else this.stopBGM();
  }

  _noiseBurst(t, dur, freq, filterType, vol) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  playShot(heroId, isAlt = false) {
    this.ensure();
    const t = this.ctx.currentTime;
    if (heroId === 'frost') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(680, t);
      osc.frequency.exponentialRampToValueAtTime(160, t + 0.07);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.08);
      this._noiseBurst(t, 0.05, 1600, 'bandpass', 0.16);
    } else if (heroId === 'bastion') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = isAlt ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(isAlt ? 340 : 190, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + (isAlt ? 0.24 : 0.20));
      g.gain.setValueAtTime(0.36, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.26);
      this._noiseBurst(t, 0.18, 950, 'lowpass', 0.32);
    } else if (heroId === 'shadow') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(860, t);
      osc.frequency.exponentialRampToValueAtTime(210, t + 0.09);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.1);
      this._noiseBurst(t, 0.06, 2200, 'bandpass', 0.20);
    } else {
      // Volt railgun
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(isAlt ? 1400 : 980, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + (isAlt ? 0.22 : 0.13));
      g.gain.setValueAtTime(isAlt ? 0.34 : 0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.23);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.24);
      this._noiseBurst(t, 0.09, 3200, 'highpass', 0.16);
    }
  }

  playHit(isCrit) {
    this.ensure();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isCrit ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isCrit ? 1560 : 620, t);
    osc.frequency.exponentialRampToValueAtTime(isCrit ? 2280 : 420, t + 0.06);
    g.gain.setValueAtTime(isCrit ? 0.26 : 0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  playKill() {
    this.ensure();
    const t = this.ctx.currentTime;
    [523.25, 783.99].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + idx * 0.055);
      g.gain.setValueAtTime(0.18, t + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.055 + 0.16);
      osc.connect(g).connect(this.master);
      osc.start(t + idx * 0.055);
      osc.stop(t + idx * 0.055 + 0.17);
    });
  }

  playDash() {
    this.ensure();
    const t = this.ctx.currentTime;
    this._noiseBurst(t, 0.18, 1200, 'bandpass', 0.22);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.12);
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  playSkill(kind) {
    this.ensure();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (kind === 'ult') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, t);
      osc.frequency.exponentialRampToValueAtTime(880, t + 0.35);
      g.gain.setValueAtTime(0.30, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      this._noiseBurst(t, 0.35, 1800, 'bandpass', 0.25);
    } else if (kind === 'boom') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.45);
      g.gain.setValueAtTime(0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      this._noiseBurst(t, 0.38, 600, 'lowpass', 0.36);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, t);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.18);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    }
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.5);
  }

  playJumpPad() {
    this.ensure();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(920, t + 0.22);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  playReload() {
    this.ensure();
    const t = this.ctx.currentTime;
    this._noiseBurst(t, 0.06, 2600, 'bandpass', 0.14);
    this._noiseBurst(t + 0.18, 0.06, 3400, 'bandpass', 0.16);
  }

  playKnifeSlash() {
    this.ensure();
    const t = this.ctx.currentTime;
    this._noiseBurst(t, 0.11, 2800, 'highpass', 0.24);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, t);
    osc.frequency.exponentialRampToValueAtTime(180, t + 0.09);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  playHugeExplosion() {
    this.ensure();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(22, t + 0.72);
    g.gain.setValueAtTime(0.65, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.76);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.78);
    this._noiseBurst(t, 0.65, 480, 'lowpass', 0.55);
    this._noiseBurst(t + 0.06, 0.45, 1400, 'bandpass', 0.25);
  }

  playHeroHurt(heroId) {
    this.ensure();
    const t = this.ctx.currentTime;
    const profiles = {
      sakiko:  { f0: 520, f1: 310, type: 'triangle', dur: 0.14, formant: 1350 }, // Sharp noble piano-like gasp
      anon:    { f0: 660, f1: 420, type: 'sine',     dur: 0.13, formant: 1750 }, // High bright anime yelp
      tomori:  { f0: 580, f1: 360, type: 'sine',     dur: 0.16, formant: 1450 }, // Soft tremulous cry
      soyo:    { f0: 410, f1: 220, type: 'triangle', dur: 0.15, formant: 1050 }, // Low composed bass sigh
      mutsumi: { f0: 460, f1: 290, type: 'sine',     dur: 0.10, formant: 1150 }, // Quiet short breath
      raana:   { f0: 760, f1: 520, type: 'triangle', dur: 0.11, formant: 1950 }, // Cat-like high chirp
      frost:   { f0: 320, f1: 160, type: 'sawtooth', dur: 0.12, formant: 900  },
      bastion: { f0: 190, f1: 95,  type: 'square',   dur: 0.14, formant: 650  },
      shadow:  { f0: 280, f1: 140, type: 'triangle', dur: 0.11, formant: 1100 },
      volt:    { f0: 390, f1: 210, type: 'sine',     dur: 0.12, formant: 1500 },
    };
    const p = profiles[heroId] || profiles.frost;
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(p.f0, t);
    osc.frequency.exponentialRampToValueAtTime(p.f1, t + p.dur);
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(p.formant, t);
    flt.Q.setValueAtTime(3.2, t);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + p.dur);
    osc.connect(flt).connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + p.dur + 0.02);
  }

  playHeroKillLine(heroId, voiceIdx = null) {
    this.ensure();
    const idx = (typeof voiceIdx === 'number' && voiceIdx >= 1 && voiceIdx <= 3)
      ? voiceIdx
      : (Math.floor(Math.random() * 3) + 1);
    const url = `./assets/voices/${heroId}_${idx}.mp3`;
    try {
      if (this.activeVoiceEl) {
        this.activeVoiceEl.pause();
        this.activeVoiceEl.currentTime = 0;
      }
      let audio = this.voiceCache.get(url);
      if (!audio) {
        audio = new Audio(url);
        audio.preload = 'auto';
        this.voiceCache.set(url, audio);
      } else {
        audio.currentTime = 0;
      }
      audio.volume = 0.92;
      this.activeVoiceEl = audio;
      audio.play().catch(() => {});
    } catch (_) {}
  }

  playRocket() {
    this.ensure();
    const t = this.ctx.currentTime;
    this._noiseBurst(t, 0.32, 700, 'bandpass', 0.34);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(65, t + 0.30);
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.33);
  }

  playShotgun() {
    this.ensure();
    const t = this.ctx.currentTime;
    this._noiseBurst(t, 0.22, 1100, 'lowpass', 0.42);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(210, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.21);
  }
}
