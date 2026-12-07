/**
 * Procedural audio engine — every sound is synthesised at runtime with WebAudio.
 * No external assets, tiny footprint, works instantly.
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.enabled = true;
    this.musicOn = false;
    this._musicTimer = null;
    this._step = 0;
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.55 : 0;

    // Gentle limiter so dense action never clips.
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.22;

    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.0;
    this.musicGain.connect(this.master);
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.linearRampToValueAtTime(on ? 0.55 : 0, this.ctx.currentTime + 0.2);
    }
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /* ------------------------------------------------------------------ */
  /* Low level helpers                                                   */
  /* ------------------------------------------------------------------ */
  tone({
    type = 'sine',
    freq = 440,
    freqEnd = null,
    dur = 0.15,
    gain = 0.3,
    attack = 0.005,
    dest = null,
    detune = 0,
  }) {
    if (!this.ctx || !this.enabled) return;
    const t = this.now;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.detune.value = detune;
    if (freqEnd !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(dest || this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise({ dur = 0.25, gain = 0.3, filter = 'lowpass', freq = 900, freqEnd = null, q = 1, dest = null }) {
    if (!this.ctx || !this.enabled) return;
    const t = this.now;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const bq = this.ctx.createBiquadFilter();
    bq.type = filter;
    bq.frequency.setValueAtTime(freq, t);
    bq.Q.value = q;
    if (freqEnd !== null) bq.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(bq);
    bq.connect(g);
    g.connect(dest || this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /**
   * Distance attenuation for world sounds. `dist` in world units; the mix is
   * "close = full, far = gone", which makes the arena feel spatial even though
   * we only have a stereo bus.
   */
  spatial(dist, maxDist = 40) {
    if (!Number.isFinite(dist)) return 1;
    const k = Math.max(0, 1 - dist / maxDist);
    return k * k;
  }

  /* ------------------------------------------------------------------ */
  /* Game sounds                                                         */
  /* ------------------------------------------------------------------ */
  shoot(power = 1) {
    const base = 620 + Math.random() * 90;
    // click (transient) + body (pitch drop) + air (tail)
    this.tone({ type: 'square', freq: base, freqEnd: base * 0.32, dur: 0.085, gain: 0.1 * power });
    this.tone({ type: 'triangle', freq: base * 1.9, freqEnd: base * 0.7, dur: 0.06, gain: 0.05 * power });
    this.noise({ dur: 0.06, gain: 0.05 * power, filter: 'highpass', freq: 2400 });
    if (power > 1.2) {
      // heavy weapons get a low thump and a longer tail
      this.tone({ type: 'sine', freq: 150, freqEnd: 55, dur: 0.2, gain: 0.14 * power });
      this.noise({ dur: 0.22, gain: 0.07 * power, filter: 'lowpass', freq: 900, freqEnd: 200 });
    }
  }

  hit() {
    this.noise({ dur: 0.07, gain: 0.16, filter: 'bandpass', freq: 1800, q: 1.4 });
    this.tone({ type: 'square', freq: 320, freqEnd: 160, dur: 0.06, gain: 0.05 });
  }

  crit() {
    this.tone({ type: 'square', freq: 900, freqEnd: 400, dur: 0.1, gain: 0.12 });
    this.tone({ type: 'sine', freq: 1600, freqEnd: 800, dur: 0.14, gain: 0.08 });
  }

  /** Muffled kill for off-screen deaths. */
  audioKillSoft() {
    this.noise({ dur: 0.18, gain: 0.07, filter: 'lowpass', freq: 600, freqEnd: 120 });
  }

  kill() {
    this.noise({ dur: 0.3, gain: 0.22, filter: 'lowpass', freq: 1400, freqEnd: 160 });
    this.tone({ type: 'sawtooth', freq: 220, freqEnd: 60, dur: 0.26, gain: 0.09 });
  }

  bigExplosion() {
    this.noise({ dur: 0.75, gain: 0.4, filter: 'lowpass', freq: 900, freqEnd: 70 });
    this.tone({ type: 'sine', freq: 120, freqEnd: 34, dur: 0.7, gain: 0.28 });
    // debris crackle on top of the boom
    this.noise({ dur: 0.4, gain: 0.12, filter: 'bandpass', freq: 2200, q: 0.8 });
    this.tone({ type: 'sawtooth', freq: 70, freqEnd: 40, dur: 0.45, gain: 0.1 });
  }

  playerHurt() {
    this.tone({ type: 'sawtooth', freq: 180, freqEnd: 70, dur: 0.22, gain: 0.17 });
    this.noise({ dur: 0.18, gain: 0.12, filter: 'lowpass', freq: 700 });
  }

  dash() {
    this.noise({ dur: 0.26, gain: 0.16, filter: 'bandpass', freq: 600, freqEnd: 2600, q: 0.8 });
  }

  pickup() {
    this.tone({ type: 'sine', freq: 880, freqEnd: 1320, dur: 0.11, gain: 0.1 });
    this.tone({ type: 'sine', freq: 1320, freqEnd: 1760, dur: 0.1, gain: 0.06 });
  }

  levelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      setTimeout(() => this.tone({ type: 'triangle', freq: f, dur: 0.3, gain: 0.13 }), i * 70);
    });
  }

  waveStart() {
    this.tone({ type: 'sawtooth', freq: 110, freqEnd: 220, dur: 0.4, gain: 0.07 });
    this.tone({ type: 'sine', freq: 440, freqEnd: 880, dur: 0.3, gain: 0.06 });
  }

  bossSpawn() {
    this.tone({ type: 'sawtooth', freq: 70, freqEnd: 46, dur: 1.2, gain: 0.2 });
    this.noise({ dur: 1.1, gain: 0.2, filter: 'lowpass', freq: 500, freqEnd: 80 });
  }

  gameOver() {
    [392, 330, 262, 196].forEach((f, i) => {
      setTimeout(() => this.tone({ type: 'triangle', freq: f, dur: 0.45, gain: 0.14 }), i * 160);
    });
  }

  uiClick() {
    this.tone({ type: 'square', freq: 1200, freqEnd: 900, dur: 0.045, gain: 0.05 });
  }

  /* ------------------------------------------------------------------ */
  /* Ambient soundtrack — slow minor arpeggio + pad                      */
  /* ------------------------------------------------------------------ */
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.musicGain.gain.cancelScheduledValues(this.now);
    this.musicGain.gain.linearRampToValueAtTime(0.5, this.now + 2);

    const scale = [220, 261.63, 293.66, 329.63, 392, 440, 523.25];
    const bass = [55, 55, 65.41, 73.42];

    const tick = () => {
      if (!this.musicOn) return;
      const s = this._step++;
      if (s % 4 === 0) {
        this.tone({
          type: 'sine',
          freq: bass[(s / 4) % bass.length],
          dur: 1.9,
          gain: 0.16,
          attack: 0.12,
          dest: this.musicGain,
        });
      }
      const f = scale[(s * 3) % scale.length];
      this.tone({
        type: 'triangle',
        freq: f,
        freqEnd: f * 1.002,
        dur: 0.5,
        gain: 0.05,
        attack: 0.01,
        dest: this.musicGain,
      });
      if (s % 8 === 3) {
        this.tone({
          type: 'sine',
          freq: scale[(s + 2) % scale.length] * 2,
          dur: 1.1,
          gain: 0.03,
          attack: 0.2,
          dest: this.musicGain,
        });
      }
      this._musicTimer = setTimeout(tick, 260);
    };
    tick();
  }

  stopMusic() {
    this.musicOn = false;
    if (this._musicTimer) clearTimeout(this._musicTimer);
    if (this.musicGain) {
      this.musicGain.gain.cancelScheduledValues(this.now);
      this.musicGain.gain.linearRampToValueAtTime(0, this.now + 0.6);
    }
  }
}
