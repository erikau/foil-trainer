/** All sound is generated. Nothing plays until the player has pressed a key or button. */
export class Sound {
  muted = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private boatGain!: GainNode;
  private wind!: BiquadFilterNode;
  private windGain!: GainNode;
  private waterGain!: GainNode;
  private flapGain!: GainNode;

  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    let c: AudioContext;
    try { c = new AudioContext(); } catch { return; }
    this.ctx = c;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.start();
    const gain = () => { const g = c.createGain(); g.gain.value = 0; g.connect(this.master); return g; };

    this.wind = this.filter('lowpass', 400, 0.3);
    this.windGain = gain();
    source.connect(this.wind).connect(this.windGain);
    this.waterGain = gain();
    source.connect(this.filter('bandpass', 600, 0.6)).connect(this.waterGain);

    // Loose cloth: a low rattle that beats about a dozen times a second.
    this.flapGain = gain();
    const beat = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
    beat.gain.value = 0.5;
    depth.gain.value = 0.5;
    lfo.type = 'triangle';
    lfo.frequency.value = 12;
    lfo.connect(depth).connect(beat.gain);
    lfo.start();
    source.connect(this.filter('bandpass', 260, 0.9)).connect(beat).connect(this.flapGain);

    // The tow boat, far ahead: two low notes that drift slowly against each other, with the edge taken off.
    this.boatGain = gain();
    const far = this.filter('lowpass', 240, 0.3);
    far.connect(this.boatGain);
    for (const f of [92, 92.7]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.connect(far);
      o.start();
    }
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.03);
  }

  /** Wind that follows speed, water when the board touches, and a distant boat while the tow rope is out. All silent when not riding. */
  ride(speed: number, wet: boolean, towed: boolean, on: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // Slow gusts, so the wind never settles into a steady hiss.
    const gust = 1 + 0.16 * Math.sin(t * 0.9) + 0.12 * Math.sin(t * 0.37 + 1);
    this.wind.frequency.setTargetAtTime((260 + speed * 45) * gust, t, 0.25);
    this.windGain.gain.setTargetAtTime(on ? Math.min(0.28, speed * 0.04) * gust : 0, t, 0.2);
    this.waterGain.gain.setTargetAtTime(on && wet ? 0.2 : 0, t, 0.08);
    this.boatGain.gain.setTargetAtTime(on && towed ? 0.03 : 0, t, on ? 0.5 : 0.15);
  }

  /** A wing that flutters, 0 to 1. */
  flap(amount: number): void {
    if (this.ctx) this.flapGain.gain.setTargetAtTime(Math.min(0.5, amount * 0.5), this.ctx.currentTime, 0.08);
  }

  private tone(f: number, to: number, len: number, vol: number, type: OscillatorType = 'sine'): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + len);
  }
  cuePress(v = 1): void { this.tone(330, 250, 0.13, 0.32 * v); }
  cueLight(v = 1): void { this.tone(620, 780, 0.1, 0.2 * v); }
  /** Two quick notes up: start pumping. Two soft notes down: rest. */
  mode(pump: boolean): void {
    const [a, b] = pump ? [494, 740] : [494, 330], v = pump ? 0.24 : 0.12;
    this.tone(a, a, 0.09, v);
    setTimeout(() => this.tone(b, b, 0.16, v), 95);
  }
  good(): void { this.tone(880, 1180, 0.12, 0.12); }
  pass(): void { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, f, 0.35, 0.2), i * 110)); }
  /** Falling in: a soft thump, then a burst of water that darkens as it settles. */
  splash(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, n = this.ctx.createBufferSource(), g = this.ctx.createGain(), f = this.filter('lowpass', 3200, 0.3);
    n.buffer = this.noise;
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(350, t + 1);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.65, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random() * 2, 1.2);
    this.tone(130, 50, 0.3, 0.25);
  }
}
