import type { Weapon } from './Weapons.js';
/** Synthesized audio keeps the entire game self-contained and license-free. */
export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private motor: OscillatorNode | null = null;
  private overtone: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  enabled = true;
  async start() {
    if (this.context) {
      await this.context.resume();
      return;
    }
    const context = new AudioContext();
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.enabled ? 0.25 : 0;
    this.master.connect(context.destination);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.7;
    filter.connect(this.master);
    this.motorGain = context.createGain();
    this.motorGain.gain.value = 0.08;
    this.motorGain.connect(filter);
    this.motor = context.createOscillator();
    this.motor.type = 'sawtooth';
    this.motor.frequency.value = 40;
    this.motor.connect(this.motorGain);
    this.motor.start();
    this.overtone = context.createOscillator();
    this.overtone.type = 'triangle';
    this.overtone.frequency.value = 80;
    this.overtone.connect(this.motorGain);
    this.overtone.start();
    const buffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate),
      channel = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < channel.length; i++) {
      last = (last + (Math.random() * 2 - 1) * 0.02) / 1.02;
      channel[i] = last * 3;
    }
    const wind = context.createBufferSource();
    wind.buffer = buffer;
    wind.loop = true;
    this.windGain = context.createGain();
    this.windGain.gain.value = 0.08;
    wind.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();
    await context.resume();
  }
  update(speed: number, throttle: boolean, inCar: boolean, paused: boolean) {
    if (
      !this.context ||
      !this.master ||
      !this.motor ||
      !this.overtone ||
      !this.motorGain ||
      !this.windGain
    )
      return;
    const now = this.context.currentTime,
      s = Math.abs(speed);
    this.master.gain.setTargetAtTime(this.enabled && !paused ? 0.25 : 0, now, 0.1);
    const rpm = 36 + (s % 12) * 5 + s * 0.3;
    this.motor.frequency.setTargetAtTime(rpm, now, 0.1);
    this.overtone.frequency.setTargetAtTime(rpm * 2.01, now, 0.1);
    this.motorGain.gain.setTargetAtTime(inCar ? (throttle ? 0.14 : 0.06) : 0.008, now, 0.1);
    this.windGain.gain.setTargetAtTime(0.06 + s * 0.004, now, 0.3);
  }
  tone(frequency: number, duration: number, volume = 0.16, type: OscillatorType = 'sine') {
    if (!this.context || !this.master || !this.enabled) return;
    const oscillator = this.context.createOscillator(),
      gain = this.context.createGain(),
      now = this.context.currentTime;
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start();
    oscillator.stop(now + duration);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
  }
  horn() {
    this.tone(220, 0.4, 0.3, 'sawtooth');
    this.tone(277, 0.4, 0.2, 'sawtooth');
  }
  checkpoint() {
    this.tone(660, 0.25);
    setTimeout(() => this.tone(880, 0.4), 100);
  }
  attack(weapon: Weapon) {
    const hands = weapon.kind === 'fists' || weapon.kind === 'melee';
    const heavy = weapon.pellets > 1;
    this.tone(
      hands ? 100 : heavy ? 55 : 145,
      heavy ? 0.2 : 0.08,
      0.18,
      hands ? 'triangle' : 'sawtooth',
    );
  }
  /** A dry click: the trigger pulled on an empty gun. */
  empty() {
    this.tone(1800, 0.03, 0.06, 'square');
  }
  collision() {
    this.tone(65, 0.17, 0.35, 'triangle');
  }
  /** Where synthesized voices are mixed in, once audio has started. */
  voiceOutput() {
    return this.context && this.master ? { audio: this.context, out: this.master } : null;
  }
  private noise: AudioBuffer | null = null;
  /** A distant or close gunshot: a filtered noise crack. */
  gunshot(volume = 1) {
    if (!this.context || !this.master || !this.enabled || volume < 0.02) return;
    const context = this.context;
    if (!this.noise) {
      this.noise = context.createBuffer(1, context.sampleRate * 0.4, context.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++)
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (context.sampleRate * 0.05));
    }
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900 + volume * 2600;
    const gain = context.createGain();
    gain.gain.value = 0.7 * Math.min(1, volume);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }
  private loops = new Map<string, { gain: GainNode; nodes: AudioScheduledSourceNode[] }>();
  /** Continuous effects (siren, alarm bell, drill) faded in and out by volume. */
  loop(name: 'siren' | 'alarm' | 'drill', volume: number) {
    if (!this.context || !this.master) return;
    let entry = this.loops.get(name);
    if (!entry) {
      if (volume <= 0.01) return;
      const context = this.context;
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.connect(this.master);
      const tone = context.createOscillator();
      const lfo = context.createOscillator();
      const depth = context.createGain();
      if (name === 'siren') {
        tone.type = 'sawtooth';
        tone.frequency.value = 760;
        lfo.frequency.value = 0.55;
        depth.gain.value = 260;
      } else if (name === 'alarm') {
        tone.type = 'square';
        tone.frequency.value = 940;
        lfo.frequency.value = 9;
        depth.gain.value = 60;
      } else {
        tone.type = 'square';
        tone.frequency.value = 160;
        lfo.frequency.value = 23;
        depth.gain.value = 35;
      }
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = name === 'drill' ? 1200 : 2400;
      lfo.connect(depth);
      depth.connect(tone.frequency);
      tone.connect(filter);
      filter.connect(gain);
      tone.start();
      lfo.start();
      entry = { gain, nodes: [tone, lfo] };
      this.loops.set(name, entry);
    }
    const level = this.enabled ? Math.min(1, volume) * (name === 'drill' ? 0.12 : 0.08) : 0;
    entry.gain.gain.setTargetAtTime(level, this.context.currentTime, 0.15);
  }
  cash() {
    this.tone(1320, 0.12, 0.12, 'triangle');
    setTimeout(() => this.tone(1760, 0.2, 0.1, 'triangle'), 70);
  }
}
