// Everything you hear is synthesised: filtered noise for the cubes, a short
// sine drop for impacts and two detuned triangles for the notes. Silent until
// the visitor switches it on.

const PENTATONIC = [0, 2, 4, 7, 9];

export class Sound {
  enabled = false;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private lastClack = 0;

  async toggle(on = !this.enabled) {
    this.enabled = on;
    if (!on) {
      await this.ctx?.suspend();
      return;
    }
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      const limiter = ctx.createDynamicsCompressor();
      this.out = ctx.createGain();
      this.out.gain.value = 0.5;
      this.out.connect(limiter).connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
    await this.ctx.resume();
    this.note(7);
  }

  private burst(frequency: number, q: number, gain: number, seconds: number) {
    const { ctx } = this;
    if (!ctx) return;
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(gain, t);
    envelope.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.connect(filter).connect(envelope).connect(this.out);
    source.start(t, Math.random() * 0.3, seconds);
  }

  /** Call once per frame with the number of cubes that just started turning. */
  clack(count: number) {
    if (!this.enabled || !this.ctx || count < 1) return;
    const now = this.ctx.currentTime;
    if (now - this.lastClack < 0.022) return;
    this.lastClack = now;
    const loud = Math.min(1, Math.log2(count + 1) / 9);
    this.burst(1500 + Math.random() * 1700, 1.6, 0.05 + loud * 0.3, 0.035 + loud * 0.05);
  }

  thump(power = 1) {
    if (!this.enabled || !this.ctx) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.32);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.9 * power, t);
    envelope.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    osc.connect(envelope).connect(this.out);
    osc.start(t);
    osc.stop(t + 0.52);
    this.burst(420, 0.7, 0.5 * power, 0.22);
  }

  /** Steps of a pentatonic scale: every combination sounds fine together. */
  note(step: number, gain = 0.3) {
    if (!this.enabled || !this.ctx) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const semitone = PENTATONIC[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5);
    const frequency = 196 * 2 ** (semitone / 12);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, t);
    envelope.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    envelope.connect(this.out);
    for (const detune of [-5, 6]) {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = frequency;
      osc.detune.value = detune;
      osc.connect(envelope);
      osc.start(t);
      osc.stop(t + 0.95);
    }
  }
}
