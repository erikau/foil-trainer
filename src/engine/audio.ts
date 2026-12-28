/** All sound is generated. Nothing plays until the player has pressed a key or button. */
export class Sound {
  muted = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private hum!: OscillatorNode;
  private humGain!: GainNode;
  private rush!: BiquadFilterNode;
  private rushGain!: GainNode;

  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    let c: AudioContext;
    try { c = new AudioContext(); } catch { return; }
    this.ctx = c;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(c.destination);
    this.hum = c.createOscillator();
    this.hum.type = 'triangle';
    this.humGain = c.createGain();
    this.humGain.gain.value = 0;
    this.hum.connect(this.humGain).connect(this.master);
    this.hum.start();
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = c.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    this.rush = c.createBiquadFilter();
    this.rush.type = 'bandpass';
    this.rush.Q.value = 0.6;
    this.rushGain = c.createGain();
    this.rushGain.gain.value = 0;
    noise.connect(this.rush).connect(this.rushGain).connect(this.master);
    noise.start();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.03);
  }

  /** Foil hum and water noise that follow speed and board contact. */
  ride(speed: number, wet: boolean, on: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.hum.frequency.setTargetAtTime(70 + speed * 26, t, 0.08);
    this.humGain.gain.setTargetAtTime(on ? Math.min(0.07, speed * 0.011) : 0, t, 0.1);
    this.rush.frequency.setTargetAtTime(wet ? 700 : 900 + speed * 190, t, 0.06);
    this.rushGain.gain.setTargetAtTime(on ? (wet ? 0.4 : 0.03 + speed * 0.008) : 0.02, t, 0.06);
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
  good(): void { this.tone(880, 1180, 0.12, 0.12); }
  pass(): void { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, f, 0.35, 0.2), i * 110)); }
  splash(): void { this.tone(160, 50, 0.4, 0.35, 'triangle'); }
}
