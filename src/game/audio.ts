// Procedural Web Audio API sound effects synthesizer for cinematic stickman combat

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.28;
      this.masterGain.connect(this.ctx.destination);
      this.buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.28, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted() {
    return this.muted;
  }

  private buildNoiseBuffer() {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.6);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private ready(): { ctx: AudioContext; out: AudioNode } | null {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      return null;
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  public playPunchSwing(pitch = 1) {
    const r = this.ready();
    if (!r || !this.noiseBuffer) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1000 * pitch, t);
    f.frequency.exponentialRampToValueAtTime(260 * pitch, t + 0.11);
    f.Q.value = 1.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.38, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t);
    src.stop(t + 0.13);
  }

  public playSwordSlash(pitch = 1) {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    // Electric plasma whistle
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(290 * pitch, t + 0.14);

    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1900 * pitch, t);
    filt.frequency.exponentialRampToValueAtTime(650 * pitch, t + 0.14);
    filt.Q.value = 2.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    osc.connect(filt);
    filt.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.16);

    if (this.noiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const hf = ctx.createBiquadFilter();
      hf.type = 'highpass';
      hf.frequency.value = 2200;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.22, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      n.connect(hf);
      hf.connect(ng);
      ng.connect(out);
      n.start(t);
      n.stop(t + 0.11);
    }
  }

  public playGunshot() {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(760 + Math.random() * 120, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.12);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2800, t);
    lp.frequency.exponentialRampToValueAtTime(420, t + 0.12);

    osc.connect(lp);
    lp.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  public playHit(heavy = false, airJuggle = false) {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = heavy ? 'triangle' : 'sine';
    const base = airJuggle ? 280 : heavy ? 175 : 220;
    osc.frequency.setValueAtTime(base + Math.random() * 40, t);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 32 : 52, t + (heavy ? 0.24 : 0.12));

    const g = ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.92 : 0.58, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.25 : 0.13));

    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + (heavy ? 0.26 : 0.14));

    if (this.noiseBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = heavy ? 1400 : 2100;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.48 : 0.24, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      n.connect(f);
      f.connect(ng);
      ng.connect(out);
      n.start(t);
      n.stop(t + 0.07);
    }
  }

  public playLaunch() {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(680, t + 0.22);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  public playDriftDash() {
    const r = this.ready();
    if (!r || !this.noiseBuffer) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, t);
    bp.frequency.exponentialRampToValueAtTime(520, t + 0.22);
    bp.Q.value = 1.1;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.45, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

    n.connect(bp);
    bp.connect(g);
    g.connect(out);
    n.start(t);
    n.stop(t + 0.25);
  }

  public playParry() {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    // Bullet-time bass drop
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(210, t);
    sub.frequency.exponentialRampToValueAtTime(42, t + 0.48);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.75, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
    sub.connect(sg);
    sg.connect(out);
    sub.start(t);
    sub.stop(t + 0.54);

    // Resonant metallic ring
    [1046, 1568, 2093].forEach((freq, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + 0.48);
    });
  }

  public playSuperBeam() {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(140, t);
    osc1.frequency.exponentialRampToValueAtTime(360, t + 0.14);
    osc1.frequency.exponentialRampToValueAtTime(92, t + 0.68);
    osc2.frequency.setValueAtTime(280, t);
    osc2.frequency.exponentialRampToValueAtTime(110, t + 0.68);

    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(600, t + 0.68);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);

    osc1.connect(f);
    osc2.connect(f);
    f.connect(g);
    g.connect(out);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.72);
    osc2.stop(t + 0.72);
  }

  public playStyleSwitch() {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(840, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  public playWaveClear() {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;
    [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      const st = t + i * 0.07;
      o.frequency.setValueAtTime(freq, st);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, st);
      g.gain.linearRampToValueAtTime(0.22, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.42);
      o.connect(g);
      g.connect(out);
      o.start(st);
      o.stop(st + 0.45);
    });
  }

  public playKo() {
    const r = this.ready();
    if (!r) return;
    const { ctx, out } = r;
    const t = ctx.currentTime;
    [130, 92, 65].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sawtooth' : 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.55);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.32 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      o.connect(lp);
      lp.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + 0.62);
    });
  }
}

export const soundEngine = new SoundEngine();
