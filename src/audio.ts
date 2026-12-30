// Web Audio synthesized SFX (no audio assets). Master gain follows the
// saved volume/mute settings.
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  volume = 0.7;
  muted = false;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.applyGain();
  }

  applyGain() {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.01);
    }
  }

  private noise(dur: number): AudioBufferSourceNode | null {
    if (!this.ctx) return null;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  private tone(freqA: number, freqB: number, dur: number, type: OscillatorType, gain: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqB), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  slash(stage: number) {
    if (!this.ctx || !this.master) return;
    const src = this.noise(0.18);
    if (!src) return;
    const t0 = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(900 + stage * 500, t0);
    filter.frequency.exponentialRampToValueAtTime(3200 + stage * 700, t0 + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.5, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  hit(finisher: boolean) {
    this.tone(finisher ? 220 : 300, 70, 0.16, "triangle", 0.7);
    if (!this.ctx || !this.master) return;
    const src = this.noise(0.08);
    if (!src) return;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.08);
    src.connect(g).connect(this.master);
    src.start();
  }

  jump() { this.tone(320, 720, 0.16, "square", 0.12); }
  land() { this.tone(160, 80, 0.09, "sine", 0.25); }
  hurt() { this.tone(520, 180, 0.22, "sawtooth", 0.25); }
  enemyDown() {
    this.tone(400, 60, 0.35, "triangle", 0.5);
    this.tone(800, 1200, 0.12, "square", 0.08, 0.05);
  }
  private noiseBurst(dur: number, filterType: BiquadFilterType, freqA: number, freqB: number, gain: number, delay = 0, q = 0.9) {
    if (!this.ctx || !this.master) return;
    const src = this.noise(dur);
    if (!src) return;
    const t0 = this.ctx.currentTime + delay;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freqA, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqB), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  // Bowstring release: twang + arrow whistle.
  bowShoot() {
    this.tone(240, 90, 0.14, "triangle", 0.32);
    this.noiseBurst(0.22, "bandpass", 1800, 3400, 0.16, 0.01, 2.2);
  }
  // Matchlock shot: sharp crack over a low thump.
  gunshot() {
    this.noiseBurst(0.32, "lowpass", 5200, 320, 0.95);
    this.tone(150, 42, 0.3, "sine", 0.85);
    this.noiseBurst(0.1, "highpass", 2400, 5200, 0.4);
  }
  // Ramrod reload: two wooden clicks.
  reload() {
    this.tone(900, 620, 0.05, "square", 0.1, 0.25);
    this.tone(760, 520, 0.05, "square", 0.1, 0.85);
    this.tone(1100, 800, 0.06, "square", 0.12, 1.45);
  }
  // Shuriken spin whoosh.
  shuriken() {
    this.noiseBurst(0.2, "bandpass", 2600, 900, 0.22, 0, 3);
    this.tone(1900, 2600, 0.12, "sine", 0.05);
  }
  // Spear thrust whoosh (lower, heavier than a slash).
  spearThrust() {
    this.noiseBurst(0.16, "bandpass", 520, 1500, 0.4, 0, 1.4);
  }
  // Cutting a projectile out of the air: bright metallic ping.
  deflect() {
    this.tone(2400, 3100, 0.16, "square", 0.14);
    this.tone(3600, 4200, 0.1, "sine", 0.1, 0.02);
    this.noiseBurst(0.07, "highpass", 3800, 7000, 0.18);
  }
  // Ninja backflip whoosh.
  leap() {
    this.noiseBurst(0.24, "bandpass", 700, 1900, 0.2, 0, 1.6);
  }
  // Weapon switch: short wooden click + cloth swish.
  weaponSwitch() {
    this.tone(1250, 820, 0.06, "square", 0.1);
    this.noiseBurst(0.1, "bandpass", 900, 2200, 0.12, 0.02, 1.6);
  }
  // Bomb throw whoosh.
  bombThrow() {
    this.noiseBurst(0.22, "bandpass", 500, 1400, 0.2, 0, 1.4);
  }
  // Bomb explosion: deep boom + debris crackle.
  explosion() {
    this.noiseBurst(0.55, "lowpass", 2600, 90, 1.0);
    this.tone(110, 34, 0.55, "sine", 0.95);
    this.noiseBurst(0.3, "highpass", 1800, 600, 0.3, 0.05);
  }
  // Player matchlock reload (ramrod taps, fits the 1.6s reload).
  reloadShort() {
    this.tone(920, 640, 0.05, "square", 0.1, 0.3);
    this.tone(780, 540, 0.05, "square", 0.1, 0.8);
    this.tone(1150, 860, 0.06, "square", 0.13, 1.35);
  }
  // Daimyo roar: low saw growl with a drum hit.
  roar() {
    this.tone(98, 65, 0.7, "sawtooth", 0.42);
    this.tone(147, 98, 0.7, "sawtooth", 0.26, 0.03);
    this.tone(72, 40, 0.5, "sine", 0.8);
    this.noiseBurst(0.4, "lowpass", 900, 240, 0.3);
  }
  // War drum for the summon / phase change.
  drum() {
    this.tone(88, 46, 0.34, "sine", 0.9);
    this.noiseBurst(0.12, "lowpass", 700, 200, 0.35);
    this.tone(88, 46, 0.34, "sine", 0.8, 0.28);
  }
  // Boss dash whoosh.
  dash() {
    this.noiseBurst(0.34, "bandpass", 420, 2400, 0.4, 0, 1.2);
  }

  // Fire charging in a kite ninja's / Hanzo's hand: rising crackle.
  fireCharge() {
    this.noiseBurst(0.45, "bandpass", 600, 2400, 0.16, 0, 1.8);
    this.tone(300, 720, 0.4, "sawtooth", 0.05);
  }
  // Dropped / raining fireball whoosh.
  fireDrop() {
    this.noiseBurst(0.4, "bandpass", 1600, 420, 0.3, 0, 1.1);
  }
  // Flame patch igniting on the floor.
  flameIgnite() {
    this.noiseBurst(0.34, "lowpass", 2400, 500, 0.42);
    this.tone(180, 70, 0.26, "triangle", 0.3);
  }
  // Chain sickle whirling overhead.
  chainWhirl() {
    this.noiseBurst(0.5, "bandpass", 2800, 1200, 0.16, 0, 3.2);
    this.tone(2100, 1500, 0.4, "sine", 0.045);
  }
  // Chain sickle thrown: metallic zip.
  chainThrow() {
    this.noiseBurst(0.26, "highpass", 3200, 6400, 0.2, 0, 1.4);
    this.tone(1700, 2600, 0.18, "square", 0.06);
  }
  // Falling floor creaking underfoot.
  creak() {
    this.tone(140, 90, 0.3, "sawtooth", 0.1);
    this.noiseBurst(0.24, "bandpass", 500, 260, 0.14, 0.02, 2.4);
  }
  // Falling floor giving way.
  platformFall() {
    this.noiseBurst(0.4, "bandpass", 900, 240, 0.32, 0, 1.2);
    this.tone(220, 60, 0.38, "triangle", 0.28);
  }
  // Gate doors grinding open.
  gateOpen() {
    this.noiseBurst(0.9, "lowpass", 700, 220, 0.4);
    this.tone(82, 55, 0.9, "sawtooth", 0.22);
    [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.3, "triangle", 0.22, 0.35 + i * 0.14));
  }

  clear() {
    // Pentatonic jingle (miyako-bushi-ish)
    [523, 587, 698, 784, 1046].forEach((f, i) => this.tone(f, f, 0.28, "triangle", 0.3, i * 0.13));
  }
  gameOver() {
    [392, 370, 311, 262].forEach((f, i) => this.tone(f, f * 0.97, 0.34, "triangle", 0.3, i * 0.2));
  }
}
