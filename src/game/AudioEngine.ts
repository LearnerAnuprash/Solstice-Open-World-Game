import { keepSounding } from '../core/AudioOutput.js';
import type { Weapon } from './Weapons.js';

/**
 * Recorded gunshots (CC0, the Free Firearm Sound Library: see scripts/prepare-sounds.mjs),
 * two takes of each gun so repeated fire does not sound cloned. Everything else is
 * synthesized. Until the recordings arrive, or if they cannot be fetched, shots fall back
 * to synthesized cracks.
 */
const SAMPLES = {
  pistol: ['pistol-1', 'pistol-2'],
  rifle: ['rifle-1', 'rifle-2'],
  smg: ['smg-1', 'smg-2'],
  shotgun: ['shotgun-1', 'shotgun-2'],
  pump: ['shotgun-pump'],
  sniper: ['sniper-1', 'sniper-2'],
  distantRifle: ['distant-rifle'],
  distantPistol: ['distant-pistol'],
} as const;
type Sample = keyof typeof SAMPLES;
/** Which recording each gun fires, by weapon name. */
const GUN_SOUNDS: Record<string, Sample> = {
  PISTOL: 'pistol',
  'ASSAULT RIFLE': 'rifle',
  SHOTGUN: 'shotgun',
  SMG: 'smg',
  'SNIPER RIFLE': 'sniper',
};
/** Recorded shots ring for a second or two: past this many at once, new ones are skipped. */
const MAX_VOICES = 18;

/** What the bike's engine is doing, from its gearbox (see Gearbox.ts). */
export interface EngineState {
  rpm: number;
  /** 0 off the throttle to 1 wide open. */
  load: number;
  /** The ignition is cut: an upshift, or the limiter. */
  cut: boolean;
  /** Seconds since the throttle was shut with the revs up. */
  overrun: number;
}

/**
 * One engine cycle of an inline four (two turns of the crank, four firings) as harmonics
 * of the cycle: the firing orders (every fourth) carry the note, and the small mismatch
 * between cylinders puts in the half and odd orders that make it rasp rather than hum.
 * `rough` raises those, `bright` is how far up the harmonics reach.
 */
function engineCycle(context: AudioContext, rough: number, bright: number) {
  const count = 96;
  const real = new Float32Array(count + 1),
    imag = new Float32Array(count + 1);
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 1; k <= count; k++) {
    const amplitude =
      (k % 4 === 0
        ? 1 / (1 + (k / 4 - 1) * 0.28)
        : k % 2 === 0
          ? (0.3 * rough) / (1 + k * 0.05)
          : (0.13 * rough) / (1 + k * 0.045)) * Math.exp(-k / bright);
    const phase = random() * Math.PI * 2;
    real[k] = amplitude * Math.cos(phase);
    imag[k] = amplitude * Math.sin(phase);
  }
  return context.createPeriodicWave(real, imag);
}

/**
 * The sport bike's engine, synthesized: the firing harmonics pitched by the revs, through
 * an exhaust's fixed resonances (a boom low down, a rasp higher up) so the note keeps its
 * body from idle to the redline, with intake roar under load, the ignition cut on each
 * upshift, and pops and crackles on the overrun.
 */
class BikeVoice {
  readonly output: GainNode;
  private readonly drive: OscillatorNode;
  private readonly coast: OscillatorNode;
  private readonly driveGain: GainNode;
  private readonly coastGain: GainNode;
  private readonly rasp: BiquadFilterNode;
  private readonly tone: BiquadFilterNode;
  private readonly ignition: GainNode;
  private readonly intake: BiquadFilterNode;
  private readonly intakeGain: GainNode;
  private nextPop = 0;
  constructor(
    private readonly context: AudioContext,
    private readonly noise: AudioBuffer,
    destination: AudioNode,
  ) {
    const c = context;
    this.output = c.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);
    this.ignition = c.createGain();
    this.ignition.connect(this.output);
    // Exhaust: cut the rumble below hearing, boom at the pipe's note, rasp at the can's.
    const floor = c.createBiquadFilter();
    floor.type = 'highpass';
    floor.frequency.value = 32;
    const boom = c.createBiquadFilter();
    boom.type = 'peaking';
    boom.frequency.value = 118;
    boom.Q.value = 0.9;
    boom.gain.value = 6;
    this.rasp = c.createBiquadFilter();
    this.rasp.type = 'peaking';
    this.rasp.frequency.value = 1900;
    this.rasp.Q.value = 1.1;
    this.rasp.gain.value = 3;
    this.tone = c.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 1200;
    this.tone.Q.value = 0.6;
    const grit = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2);
    }
    grit.curve = curve;
    grit.oversample = '2x';
    grit.connect(floor);
    floor.connect(boom);
    boom.connect(this.rasp);
    this.rasp.connect(this.tone);
    this.tone.connect(this.ignition);
    // On the throttle the full set of harmonics; off it, softer and lumpier.
    this.drive = c.createOscillator();
    this.drive.setPeriodicWave(engineCycle(c, 0.8, 58));
    this.coast = c.createOscillator();
    this.coast.setPeriodicWave(engineCycle(c, 1.6, 20));
    this.driveGain = c.createGain();
    this.coastGain = c.createGain();
    this.drive.connect(this.driveGain);
    this.coast.connect(this.coastGain);
    this.driveGain.connect(grit);
    this.coastGain.connect(grit);
    this.drive.start();
    this.coast.start();
    // The airbox drawing in: a roar that opens with the throttle.
    const air = c.createBufferSource();
    const hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    air.buffer = hiss;
    air.loop = true;
    this.intake = c.createBiquadFilter();
    this.intake.type = 'bandpass';
    this.intake.Q.value = 0.8;
    this.intakeGain = c.createGain();
    this.intakeGain.gain.value = 0;
    air.connect(this.intake);
    this.intake.connect(this.intakeGain);
    this.intakeGain.connect(this.ignition);
    air.start();
  }
  update(engine: EngineState | null) {
    const now = this.context.currentTime;
    if (!engine) {
      this.output.gain.setTargetAtTime(0, now, 0.15);
      return;
    }
    const { rpm, load, cut } = engine;
    const revs = Math.min(1, rpm / 14000);
    // The oscillators turn once per engine cycle: two turns of the crank.
    const cycle = rpm / 120;
    this.drive.frequency.setTargetAtTime(cycle, now, 0.02);
    this.coast.frequency.setTargetAtTime(cycle, now, 0.02);
    this.driveGain.gain.setTargetAtTime(0.25 + load * 0.75, now, 0.04);
    this.coastGain.gain.setTargetAtTime((1 - load) * 0.7, now, 0.04);
    this.tone.frequency.setTargetAtTime(700 + rpm * 0.32 + load * 2600, now, 0.04);
    this.rasp.gain.setTargetAtTime(2 + load * 5, now, 0.05);
    this.intake.frequency.setTargetAtTime(500 + rpm * 0.13, now, 0.05);
    this.intakeGain.gain.setTargetAtTime(load * (0.05 + revs * 0.12), now, 0.05);
    this.ignition.gain.setTargetAtTime(cut ? 0.18 : 1, now, cut ? 0.006 : 0.02);
    this.output.gain.setTargetAtTime(0.16 * (0.55 + load * 0.3 + revs * 0.35), now, 0.06);
    // Unburnt fuel lighting in the pipe once the throttle shuts: a spell of pops.
    if (engine.overrun > 0.05 && engine.overrun < 1.6 && now >= this.nextPop) {
      this.pop(now, 0.6 + Math.random() * 0.6 * revs);
      this.nextPop = now + 0.035 + Math.random() * (0.08 + engine.overrun * 0.2);
    }
  }
  private pop(at: number, volume: number) {
    const c = this.context;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.playbackRate.value = 0.6 + Math.random() * 0.8;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 500 + Math.random() * 1600;
    band.Q.value = 1.4;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(2.6 * volume, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05 + Math.random() * 0.04);
    source.connect(band);
    band.connect(gain);
    gain.connect(this.output);
    source.start(at, Math.random() * 0.02, 0.1);
  }
}

/** An aircraft to be heard. */
export interface RotorSound {
  /** 1 aboard or right beside it, toward 0 with distance. */
  near: number;
  /** Rotor speed, 0 to 1. */
  power: number;
  /** How hard the blades are working: climbing and pulling away they slap. */
  load: number;
  /** Heard from inside the cabin: duller. */
  inside: boolean;
  /** Two propellers rather than a rotor: a steady drone. */
  plane?: boolean;
}

/**
 * A helicopter, synthesized: air chopped at the rate the blades pass (the thump low down,
 * the slap above it), and the turbine's whine over the top, which is mostly lost with
 * distance while the thump carries.
 */
class RotorVoice {
  private readonly output: GainNode;
  private readonly chop: OscillatorNode;
  private readonly thump: OscillatorNode;
  private readonly slap: BiquadFilterNode;
  private readonly slapGain: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly whine: OscillatorNode;
  private readonly whine2: OscillatorNode;
  private readonly whineGain: GainNode;
  constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
  ) {
    const c = context;
    this.output = c.createGain();
    this.output.gain.value = 0;
    this.tone = c.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 2400;
    this.tone.connect(this.output);
    this.output.connect(destination);
    // Noise through a gate the chopping oscillator opens and shuts.
    const hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const air = c.createBufferSource();
    air.buffer = hiss;
    air.loop = true;
    this.slap = c.createBiquadFilter();
    this.slap.type = 'bandpass';
    this.slap.frequency.value = 260;
    this.slap.Q.value = 0.7;
    const gate = c.createGain();
    gate.gain.value = 0.12;
    this.chop = c.createOscillator();
    this.chop.type = 'sine';
    // A sharp rise and a slow fall for each blade.
    const real = new Float32Array(10),
      imag = new Float32Array(10);
    for (let k = 1; k < 10; k++) real[k] = 0.75 / k ** 0.8;
    this.chop.setPeriodicWave(c.createPeriodicWave(real, imag));
    this.slapGain = c.createGain();
    this.slapGain.gain.value = 0.5;
    this.chop.connect(this.slapGain);
    this.slapGain.connect(gate.gain);
    air.connect(this.slap);
    this.slap.connect(gate);
    gate.connect(this.tone);
    this.thump = c.createOscillator();
    this.thump.setPeriodicWave(c.createPeriodicWave(real, imag));
    const low = c.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 95;
    const lowGain = c.createGain();
    lowGain.gain.value = 0.55;
    this.thump.connect(low);
    low.connect(lowGain);
    lowGain.connect(this.tone);
    this.whine = c.createOscillator();
    this.whine.type = 'triangle';
    this.whine2 = c.createOscillator();
    this.whine2.type = 'sine';
    this.whineGain = c.createGain();
    this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain);
    this.whine2.connect(this.whineGain);
    this.whineGain.connect(this.tone);
    air.start();
    for (const o of [this.chop, this.thump, this.whine, this.whine2]) o.start();
  }
  update(sound: RotorSound | null) {
    const now = this.context.currentTime;
    if (!sound) {
      this.output.gain.setTargetAtTime(0, now, 0.25);
      return;
    }
    const { near, power, load, inside, plane } = sound;
    // Four blades at five or six turns a second.
    // (propellers blur into a note, falling and rising with the throttle).
    const beat = plane ? 24 + power * 46 + load * 16 : 2 + power * 19;
    this.chop.frequency.setTargetAtTime(beat, now, 0.1);
    this.thump.frequency.setTargetAtTime(beat, now, 0.1);
    this.slap.frequency.setTargetAtTime(plane ? 420 : 170 + power * 130 + load * 190, now, 0.15);
    this.slapGain.gain.setTargetAtTime(0.35 + load * 0.5, now, 0.15);
    this.whine.frequency.setTargetAtTime(240 + power * 1150, now, 0.15);
    this.whine2.frequency.setTargetAtTime(410 + power * 2230, now, 0.15);
    this.whineGain.gain.setTargetAtTime((plane ? 0 : inside ? 0.05 : 0.03) * near * near, now, 0.2);
    this.tone.frequency.setTargetAtTime(inside ? 900 : 350 + near * 2600, now, 0.2);
    this.output.gain.setTargetAtTime(near * (0.25 + power * 0.75) * 0.75, now, 0.12);
  }
}

export class AudioEngine {
  private helicopter: RotorVoice | null = null;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private motor: OscillatorNode | null = null;
  private overtone: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private bike: BikeVoice | null = null;
  enabled = true;
  async start() {
    if (this.context) {
      await this.context.resume();
      return;
    }
    const context = new AudioContext();
    this.context = context;
    keepSounding(context);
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
    this.bike = new BikeVoice(context, this.makeNoise(context), this.master);
    this.helicopter = new RotorVoice(context, this.master);
    this.loadSamples(context);
    await context.resume();
  }
  private readonly samples = new Map<Sample, AudioBuffer[]>();
  private voices = 0;
  private loadSamples(context: AudioContext) {
    const base = `${import.meta.env?.BASE_URL ?? '/'}assets/sounds/`;
    for (const [name, files] of Object.entries(SAMPLES) as [Sample, readonly string[]][])
      Promise.all(
        files.map((file) =>
          fetch(`${base}${file}.mp3`)
            .then((response) => {
              if (!response.ok) throw new Error(`${response.status}`);
              return response.arrayBuffer();
            })
            .then((bytes) => context.decodeAudioData(bytes)),
        ),
      )
        .then((buffers) => this.samples.set(name, buffers))
        .catch(() => {
          // Synthesized shots stand in.
        });
  }
  /** Play one take of a recording; false if it has not loaded (or too much is playing). */
  private play(
    name: Sample,
    volume: number,
    options: { rate?: number; cutoff?: number; delay?: number } = {},
  ) {
    const buffers = this.samples.get(name);
    if (!this.context || !this.master || !buffers?.length || this.voices >= MAX_VOICES)
      return false;
    const context = this.context;
    const source = context.createBufferSource();
    source.buffer = buffers[Math.floor(Math.random() * buffers.length)]!;
    source.playbackRate.value = (options.rate ?? 1) * (0.96 + Math.random() * 0.08);
    const gain = context.createGain();
    gain.gain.value = volume;
    let filter: BiquadFilterNode | null = null;
    if (options.cutoff) {
      filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = options.cutoff;
      source.connect(filter);
      filter.connect(gain);
    } else source.connect(gain);
    gain.connect(this.master);
    this.voices++;
    source.start(context.currentTime + (options.delay ?? 0));
    source.onended = () => {
      this.voices--;
      source.disconnect();
      filter?.disconnect();
      gain.disconnect();
    };
    return true;
  }
  /**
   * A short burst of band-passed noise: the clicks and clacks of a gun's action, a sword's
   * swish (with `sweep`, the band slides up as the blade passes), a blow landing.
   */
  private burst(
    at: number,
    duration: number,
    frequency: number,
    volume: number,
    { q = 4, sweep = 1, type = 'bandpass' as BiquadFilterType } = {},
  ) {
    if (!this.context || !this.master || !this.enabled) return;
    const context = this.context;
    if (!this.noise) this.noise = this.makeNoise(context);
    const start = context.currentTime + at;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(frequency, start);
    if (sweep !== 1)
      filter.frequency.exponentialRampToValueAtTime(frequency * sweep, start + duration);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.012, duration / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(start, Math.random() * 0.3, duration + 0.02);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }
  private makeNoise(context: AudioContext) {
    const noise = context.createBuffer(1, context.sampleRate * 0.4, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++)
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (context.sampleRate * 0.05));
    return noise;
  }
  /** `engine`: on a bike, its engine, which then plays instead of the car's motor. */
  update(
    speed: number,
    throttle: boolean,
    inCar: boolean,
    paused: boolean,
    engine: EngineState | null = null,
  ) {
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
    this.motorGain.gain.setTargetAtTime(
      engine ? 0 : inCar ? (throttle ? 0.14 : 0.06) : 0.008,
      now,
      0.1,
    );
    this.bike?.update(paused ? null : engine);
    this.windGain.gain.setTargetAtTime(0.06 + s * 0.004, now, 0.3);
  }
  /** The nearest helicopter, or null for none. */
  rotor(sound: RotorSound | null) {
    this.helicopter?.update(sound);
  }
  /** A tank's gun going off: the crack, the thump in the chest, and the roll of it. */
  cannon(distance: number) {
    const near = 1 / (1 + distance / 70);
    const late = Math.min(1.2, distance / 340);
    this.burst(late, 0.07, 3200, 1.9 * near * near, { q: 0.5 });
    this.burst(late, 0.5, 95, 3.6 * near, { q: 0.7, sweep: 0.45 });
    this.burst(late + 0.05, 1.6, 210, 0.9 * near, { q: 0.4, sweep: 0.4, type: 'lowpass' });
  }
  /** A tank's sight settling on you. */
  lockOn() {
    for (let i = 0; i < 3; i++) setTimeout(() => this.tone(880, 0.09, 0.09, 'square'), i * 190);
  }
  /** A parachute snatching open. */
  canopy() {
    this.burst(0, 0.5, 300, 0.7, { q: 0.5, sweep: 2.6 });
    this.burst(0.42, 0.22, 150, 1.3, { q: 0.7, type: 'lowpass' });
    this.burst(0.5, 0.7, 900, 0.25, { q: 0.8, sweep: 0.5 });
  }
  /** Something big going up, `distance` meters away: a crack, a boom and falling debris. */
  explosion(distance: number) {
    const near = 1 / (1 + distance / 60);
    const late = Math.min(1.5, distance / 340);
    this.burst(late, 0.18, 1600, 1.6 * near * near, { q: 0.5, sweep: 0.3 });
    this.burst(late, 1.1, 130, 3.2 * near, { q: 0.6, sweep: 0.35 });
    this.burst(late + 0.12, 0.38, 420, 1.1 * near, { q: 0.4, type: 'lowpass' });
    if (distance < 120)
      for (let i = 0; i < 6; i++)
        this.burst(
          late + 0.35 + Math.random() * 0.9,
          0.09,
          1500 + Math.random() * 2600,
          0.35 * near,
        );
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
  /** One light of a race's countdown; the last is the green one. */
  countdown(go: boolean) {
    this.tone(go ? 880 : 440, go ? 0.8 : 0.25, 0.25, 'square');
  }
  horn() {
    this.tone(220, 0.4, 0.3, 'sawtooth');
    this.tone(277, 0.4, 0.2, 'sawtooth');
  }
  checkpoint() {
    this.tone(660, 0.25);
    setTimeout(() => this.tone(880, 0.4), 100);
  }
  /** The player's own weapon going off: a recorded shot, or a swing through the air. */
  attack(weapon: Weapon) {
    if (!this.enabled) return;
    const sample = GUN_SOUNDS[weapon.name];
    if (sample && this.play(sample, 0.95)) {
      // The pump racked and the bolt worked between shots.
      if (sample === 'shotgun') this.play('pump', 0.5, { delay: 0.32 });
      if (sample === 'sniper') this.cycleBolt(0.55);
      return;
    }
    if (weapon.kind === 'sword') {
      this.swing(weapon.damage > 100);
      return;
    }
    if (weapon.kind === 'fists' || weapon.kind === 'melee') {
      this.burst(0, 0.14, 700, 0.18, { q: 0.8, sweep: 1.8 });
      return;
    }
    const heavy = weapon.pellets > 1;
    this.tone(heavy ? 55 : 145, heavy ? 0.2 : 0.08, 0.18, 'sawtooth');
    if (weapon.kind === 'rocket')
      this.burst(0, 0.9, 380, 0.5, { q: 0.6, sweep: 0.4, type: 'lowpass' });
  }
  /** A blade cutting the air: a breathy swish whose pitch rises as it passes. */
  swing(heavy = false) {
    this.burst(0, heavy ? 0.32 : 0.24, heavy ? 420 : 560, heavy ? 0.42 : 0.32, {
      q: 1.4,
      sweep: 3.2,
    });
  }
  /** A blow landing: a dull thud on a body, a ring of steel on a parried blade. */
  impact(kind: 'body' | 'steel') {
    if (kind === 'steel') {
      this.burst(0, 0.32, 2900, 0.35, { q: 18 });
      this.burst(0, 0.18, 5200, 0.16, { q: 22 });
      this.tone(1180, 0.25, 0.05, 'triangle');
    } else {
      this.burst(0, 0.12, 160, 0.6, { q: 0.9, type: 'lowpass' });
      this.burst(0, 0.06, 900, 0.22, { q: 1.2 });
    }
  }
  /** A blade biting: a wet slice over a dull thud. */
  slice(volume = 1) {
    if (!this.enabled) return;
    this.burst(0, 0.16, 2600, 0.3 * volume, { q: 1.6, sweep: 0.35 });
    this.burst(0.02, 0.14, 520, 0.4 * volume, { q: 1.1, sweep: 0.5 });
    this.burst(0.03, 0.12, 150, 0.45 * volume, { q: 0.9, type: 'lowpass' });
  }
  /**
   * A car hitting a body: a thump of the bonnet, harder and with more metal in it the
   * faster it was going, and for a fast one the windscreen going.
   */
  runOver(speed: number, volume = 1) {
    if (!this.enabled) return;
    const force = Math.min(1, Math.abs(speed) / 22);
    this.burst(0, 0.18 + force * 0.12, 110, (0.55 + force * 0.4) * volume, {
      q: 0.8,
      sweep: 0.5,
      type: 'lowpass',
    });
    this.burst(0.01, 0.1, 640, (0.15 + force * 0.35) * volume, { q: 1.1, sweep: 0.6 });
    this.tone(58, 0.2, 0.3 * volume, 'triangle');
    if (force > 0.35) this.burst(0.02, 0.22, 1500, 0.3 * force * volume, { q: 2.4, sweep: 0.5 });
    if (force > 0.65)
      for (let k = 0; k < 4; k++)
        this.burst(0.05 + k * 0.045, 0.07, 4200 + k * 700, 0.12 * volume, { q: 9 });
  }
  /** A body meeting the ground after a fall or a throw. */
  bodyFall(speed: number, volume = 1) {
    if (!this.enabled) return;
    const force = Math.min(1, speed / 9);
    this.burst(0, 0.14, 120, (0.3 + force * 0.4) * volume, { q: 0.8, type: 'lowpass' });
    this.burst(0.03, 0.16, 480, (0.08 + force * 0.14) * volume, { q: 0.8, sweep: 0.6 });
  }
  /** A car door: the latch, the hinge, and the clunk of it closing. */
  door(open: boolean) {
    if (!this.enabled) return;
    if (open) {
      this.burst(0, 0.05, 1900, 0.25, { q: 5 });
      this.burst(0.06, 0.2, 420, 0.12, { q: 2, sweep: 1.4 });
    } else {
      this.burst(0, 0.11, 170, 0.6, { q: 0.9, type: 'lowpass' });
      this.burst(0.01, 0.05, 1200, 0.2, { q: 2.5 });
    }
  }
  /** Something small picked up off the ground: a magazine's click, or paper and coins. */
  pickup(gun: boolean) {
    if (!this.enabled) return;
    if (gun) {
      this.burst(0, 0.05, 1700, 0.28, { q: 5 });
      this.burst(0.09, 0.06, 1200, 0.26, { q: 4 });
    } else this.cash();
  }
  /** A dive and roll: cloth rushing, then the shoulder meeting the ground. */
  roll() {
    if (!this.enabled) return;
    this.burst(0, 0.3, 380, 0.22, { q: 0.9, sweep: 0.6 });
    this.burst(0.3, 0.12, 140, 0.4, { q: 0.8, type: 'lowpass' });
  }
  /** A blow turned by the guard: steel on steel, or a thump on raised forearms. */
  block(sword: boolean, broken: boolean) {
    if (!this.enabled) return;
    this.impact(sword ? 'steel' : 'body');
    if (broken) this.burst(0.05, 0.2, 240, 0.4, { q: 0.7, type: 'lowpass' });
  }
  /** A bolt worked back and forward. */
  private cycleBolt(at: number) {
    this.burst(at, 0.05, 2400, 0.22, { q: 6 });
    this.burst(at + 0.16, 0.06, 1700, 0.26, { q: 5 });
  }
  /** A reload: magazine out, magazine in, the slide or bolt let go; a shotgun is pumped. */
  reload(weapon: Weapon) {
    if (!this.enabled || weapon.kind !== 'gun') return;
    const time = weapon.reload;
    if (GUN_SOUNDS[weapon.name] === 'shotgun') {
      // Shells pushed in one by one, then the pump.
      for (let k = 0; k < 4; k++) this.burst(0.25 + k * time * 0.15, 0.05, 1500, 0.2, { q: 5 });
      if (this.play('pump', 0.55, { delay: Math.max(0, time - 0.75) })) return;
      this.cycleBolt(time - 0.4);
      return;
    }
    this.burst(time * 0.12, 0.05, 1900, 0.2, { q: 6 });
    this.burst(time * 0.55, 0.07, 1300, 0.28, { q: 4 });
    this.burst(time * 0.58, 0.03, 3200, 0.14, { q: 8 });
    this.cycleBolt(Math.max(0.2, time - 0.3));
  }
  /** Looking down a scope: the eyepiece brought up to the eye, a soft click. */
  scope(on: boolean) {
    this.burst(0, 0.16, on ? 600 : 900, 0.09, { q: 1, sweep: on ? 1.6 : 0.7 });
    if (on) this.burst(0.1, 0.03, 3600, 0.08, { q: 10 });
  }
  /** A dry click: the trigger pulled on an empty gun. */
  empty() {
    this.burst(0, 0.035, 2600, 0.22, { q: 7 });
    this.burst(0.02, 0.03, 1200, 0.12, { q: 5 });
  }
  collision() {
    this.tone(65, 0.17, 0.35, 'triangle');
  }
  /** Where synthesized voices are mixed in, once audio has started. */
  voiceOutput() {
    return this.context && this.master ? { audio: this.context, out: this.master } : null;
  }
  private noise: AudioBuffer | null = null;
  /**
   * Someone else's shot, `volume` 1 right here and 0 out of earshot: close by the crack of
   * the gun itself, further off the rolling report of a shot down the street, duller with
   * distance as the air takes the highs.
   */
  gunshot(volume = 1, rifle = false) {
    if (!this.context || !this.master || !this.enabled || volume < 0.02) return;
    if (
      volume > 0.6
        ? this.play(rifle ? 'rifle' : 'pistol', 0.85 * volume, { cutoff: 4000 + volume * 9000 })
        : this.play(rifle ? 'distantRifle' : 'distantPistol', 0.4 + volume, {
            cutoff: 900 + volume * 6000,
          })
    )
      return;
    const context = this.context;
    if (!this.noise) this.noise = this.makeNoise(context);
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
  loop(name: 'siren' | 'alarm' | 'drill' | 'crowd', volume: number) {
    if (name === 'crowd') return this.crowd(volume);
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
  private cheering: { gain: GainNode } | null = null;
  /** A cheering crowd: noise in the band of voices, swelling and falling in waves. */
  private crowd(volume: number) {
    if (!this.context || !this.master) return;
    const context = this.context;
    if (!this.cheering) {
      if (volume <= 0.01) return;
      const seconds = 4;
      const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        // Whole waves over the buffer, so that it loops without a seam.
        const wave = 0.62 + 0.2 * Math.sin(t * Math.PI * 6) + 0.18 * Math.sin(t * Math.PI * 22);
        data[i] = (Math.random() * 2 - 1) * wave;
      }
      const noise = context.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const gain = context.createGain();
      gain.gain.value = 0;
      for (const [frequency, q, level] of [
        [700, 1.6, 1],
        [1500, 2.4, 0.7],
        [2700, 3, 0.35],
      ]) {
        const band = context.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = frequency!;
        band.Q.value = q!;
        const share = context.createGain();
        share.gain.value = level!;
        noise.connect(band);
        band.connect(share);
        share.connect(gain);
      }
      gain.connect(this.master);
      noise.start();
      this.cheering = { gain };
    }
    const level = this.enabled ? Math.min(1, volume) * 0.4 : 0;
    this.cheering.gain.gain.setTargetAtTime(level, context.currentTime, 0.25);
  }
  cash() {
    this.tone(1320, 0.12, 0.12, 'triangle');
    setTimeout(() => this.tone(1760, 0.2, 0.1, 'triangle'), 70);
  }
}
