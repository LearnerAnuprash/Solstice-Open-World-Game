import type * as THREE from 'three';
import type { Noise } from './Games.js';

/** A drum and gong beat with a tune over it, in a pentatonic scale, sixteen steps to the bar. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
const TUNE = [
  4, -1, 3, 4, 5, -1, 4, 3, 2, -1, 3, 2, 1, -1, 0, -1, 2, -1, 3, 2, 4, -1, 3, 4, 5, 4, 3, 2, 3, -1,
  -1, -1, 5, -1, 6, 5, 7, -1, 5, 4, 3, -1, 4, 3, 2, -1, 1, -1, 0, -1, 1, 2, 3, 2, 1, 0, 2, -1, 0,
  -1, 0, -1, -1, -1,
];
/** The carousel's organ: a waltz. */
const WALTZ = [7, 5, 4, 5, 4, 2, 4, 2, 0, 2, -1, -1, 5, 4, 2, 4, 2, 1, 2, 1, 0, 0, -1, -1];
/** How far each kind of source carries, m. */
interface Source {
  gain: GainNode;
  pan: PannerNode;
}
/**
 * What a fair sounds like, made up as it goes: no recordings. Everything has a place, so
 * the organ comes from the carousel and the screams from whichever ride is falling.
 */
export class FairSound {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private stage!: Source;
  private organ!: Source;
  private babble!: GainNode;
  private motor!: Source & { osc: OscillatorNode };
  private rattle!: Source;
  private next = { tune: 0, waltz: 0, kid: 0, scream: 0, call: 0 };
  private step = 0;
  private beat = 0;
  /** `output`: the game's own context and where its sounds go, once there is one. */
  constructor(private readonly output: () => { audio: AudioContext; out: AudioNode } | null) {}
  private ready() {
    if (this.context) return true;
    const output = this.output();
    if (!output) return false;
    const c = (this.context = output.audio);
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.out.connect(output.out);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.stage = this.source(18, 1.1);
    this.organ = this.source(7, 1.3);
    this.rattle = this.source(9, 1.2);
    // The murmur of a crowd: noise in the bands of vowels, wandering.
    this.babble = c.createGain();
    this.babble.gain.value = 0;
    this.babble.connect(this.out);
    for (const [f, q, wander, level] of [
      [480, 3, 0.31, 0.5],
      [820, 4, 0.23, 0.4],
      [1650, 5, 0.41, 0.16],
      [2500, 5, 0.19, 0.07],
    ] as const) {
      const band = c.createBiquadFilter(),
        gain = c.createGain(),
        lfo = c.createOscillator(),
        depth = c.createGain();
      band.type = 'bandpass';
      band.frequency.value = f;
      band.Q.value = q;
      gain.gain.value = level;
      lfo.frequency.value = wander * 6;
      depth.gain.value = level * 0.45;
      lfo.connect(depth).connect(gain.gain);
      lfo.start();
      this.loopNoise(1).connect(band).connect(gain).connect(this.babble);
    }
    const motor = this.source(6, 1.4);
    const osc = c.createOscillator(),
      low = c.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.value = 48;
    low.type = 'lowpass';
    low.frequency.value = 260;
    osc.connect(low).connect(motor.gain);
    motor.gain.gain.value = 0;
    osc.start();
    this.motor = { ...motor, osc };
    const clack = c.createBiquadFilter();
    clack.type = 'bandpass';
    clack.frequency.value = 900;
    clack.Q.value = 0.8;
    this.rattle.gain.gain.value = 0;
    this.loopNoise(0.6).connect(clack).connect(this.rattle.gain);
    return true;
  }
  private loopNoise(rate: number) {
    const source = this.context!.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.playbackRate.value = rate;
    source.start(0, Math.random() * 2);
    return source;
  }
  private source(reference: number, fall: number): Source {
    const c = this.context!;
    const gain = c.createGain(),
      pan = c.createPanner();
    pan.panningModel = 'equalpower';
    pan.distanceModel = 'exponential';
    pan.refDistance = reference;
    pan.rolloffFactor = fall;
    gain.connect(pan).connect(this.out!);
    return { gain, pan };
  }
  private put({ pan }: { pan: PannerNode }, at: { x: number; y: number; z: number }) {
    pan.positionX.value = at.x;
    pan.positionY.value = at.y;
    pan.positionZ.value = at.z;
  }
  /** One note: an envelope over an oscillator, into a source. */
  private note(
    to: AudioNode,
    f: number,
    at: number,
    length: number,
    volume: number,
    type: OscillatorType,
    slide = 1,
  ) {
    const c = this.context!;
    const osc = c.createOscillator(),
      gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, at);
    if (slide !== 1)
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), at + length);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + length);
    osc.connect(gain).connect(to);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  /** A two-stringed fiddle: a slide up into the note, and a shake once it is there. */
  private bowed(to: AudioNode, f: number, at: number, length: number, volume: number) {
    const c = this.context!;
    const osc = c.createOscillator(),
      shake = c.createOscillator(),
      depth = c.createGain(),
      body = c.createBiquadFilter(),
      gain = c.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f * 0.94, at);
    osc.frequency.exponentialRampToValueAtTime(f, at + 0.07);
    shake.frequency.value = 5.8;
    depth.gain.setValueAtTime(0, at);
    depth.gain.linearRampToValueAtTime(f * 0.012, at + length);
    shake.connect(depth).connect(osc.frequency);
    body.type = 'bandpass';
    body.frequency.value = 1150;
    body.Q.value = 0.9;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.05);
    gain.gain.setValueAtTime(volume, at + length * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + length + 0.12);
    osc.connect(body).connect(gain).connect(to);
    for (const o of [osc, shake]) {
      o.start(at);
      o.stop(at + length + 0.14);
    }
  }
  private hiss(
    to: AudioNode,
    at: number,
    length: number,
    volume: number,
    f: number,
    q = 1,
    end = f,
  ) {
    const c = this.context!;
    const source = c.createBufferSource(),
      band = c.createBiquadFilter(),
      gain = c.createGain();
    source.buffer = this.noise;
    band.type = 'bandpass';
    band.Q.value = q;
    band.frequency.setValueAtTime(f, at);
    band.frequency.exponentialRampToValueAtTime(end, at + length);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + length);
    source.connect(band).connect(gain).connect(to);
    source.start(at, Math.random());
    source.stop(at + length);
  }
  /** Something heard once, from a place. */
  private once(
    at: { x: number; y: number; z: number },
    reference: number,
    make: (to: AudioNode, t: number) => void,
    delay = 0,
    keep = 4,
  ) {
    if (!this.ready() || this.context!.state !== 'running') return;
    const source = this.source(reference, 1.1);
    this.put(source, at);
    make(source.gain, this.context!.currentTime + delay + 0.01);
    setTimeout(() => source.pan.disconnect(), (delay + keep) * 1000);
  }
  /** Someone going down a drop: a glide up and down with a shake in it. */
  private yell(to: AudioNode, at: number, pitch: number, length: number, volume: number) {
    const c = this.context!;
    const osc = c.createOscillator(),
      shake = c.createOscillator(),
      depth = c.createGain(),
      a = c.createBiquadFilter(),
      gain = c.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(pitch * 0.8, at);
    osc.frequency.linearRampToValueAtTime(pitch * 1.25, at + length * 0.3);
    osc.frequency.linearRampToValueAtTime(pitch * 0.72, at + length);
    shake.frequency.value = 7 + Math.random() * 4;
    depth.gain.value = pitch * 0.045;
    shake.connect(depth).connect(osc.frequency);
    a.type = 'bandpass';
    a.frequency.value = 1250 + Math.random() * 500;
    a.Q.value = 1.6;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.08);
    gain.gain.setValueAtTime(volume, at + length * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(a).connect(gain).connect(to);
    for (const o of [osc, shake]) {
      o.start(at);
      o.stop(at + length);
    }
  }
  /**
   * Keep it all going. `rides` are those near: where, how hard they work and how loudly
   * people on them scream.
   */
  update(
    on: boolean,
    near: number,
    camera: THREE.Camera,
    places: { stage: THREE.Vector3; carousel: THREE.Vector3; park: THREE.Vector3 },
    rides: readonly {
      at: THREE.Vector3;
      effort: number;
      thrill: number;
      fast: number;
      distance: number;
    }[],
    night: number,
  ) {
    if (!on || near <= 0) {
      if (this.context) this.out!.gain.setTargetAtTime(0, this.context.currentTime, 0.3);
      return;
    }
    if (!this.ready()) return;
    const c = this.context!,
      now = c.currentTime;
    this.out!.gain.setTargetAtTime(0.9, now, 0.4);
    const { listener } = c;
    const e = camera.matrixWorld.elements;
    if (listener.positionX) {
      listener.positionX.value = e[12]!;
      listener.positionY.value = e[13]!;
      listener.positionZ.value = e[14]!;
      listener.forwardX.value = -e[8]!;
      listener.forwardY.value = -e[9]!;
      listener.forwardZ.value = -e[10]!;
      listener.upX.value = e[4]!;
      listener.upY.value = e[5]!;
      listener.upZ.value = e[6]!;
    }
    this.babble.gain.setTargetAtTime(0.3 * near * near, now, 0.4);
    this.put(this.stage, places.stage);
    this.put(this.organ, places.carousel);
    this.music(now, night);
    // The nearest ride's motor, and the coaster's wheels.
    const loud = [...rides].sort((a, b) => a.distance - b.distance)[0];
    if (loud) {
      this.put(this.motor, loud.at);
      this.motor.gain.gain.setTargetAtTime(loud.effort * 0.22, now, 0.2);
      this.motor.osc.frequency.setTargetAtTime(42 + loud.effort * 38, now, 0.3);
      this.put(this.rattle, loud.at);
      this.rattle.gain.gain.setTargetAtTime(Math.min(0.5, loud.fast * 0.03), now, 0.12);
    }
    const scared = rides.filter((ride) => ride.thrill > 0.25 && ride.distance < 110);
    if (scared.length && now > this.next.scream) {
      const ride = scared[Math.floor(Math.random() * scared.length)]!;
      this.next.scream = now + 0.25 + Math.random() * (1.1 - ride.thrill * 0.7);
      this.once(ride.at, 9, (to, t) =>
        this.yell(to, t, 420 + Math.random() * 520, 0.7 + Math.random() * 1.1, 0.16 * ride.thrill),
      );
    }
    if (now > this.next.kid) {
      // Children in the park: a squeal, a laugh in little steps.
      this.next.kid = now + 0.8 + Math.random() * 2.2;
      const at = places.park.clone();
      at.x += (Math.random() - 0.5) * 26;
      at.z += (Math.random() - 0.5) * 40;
      this.once(at, 5, (to, t) => {
        if (Math.random() < 0.4) this.yell(to, t, 900 + Math.random() * 300, 0.5, 0.09);
        else
          for (let i = 0; i < 5; i++)
            this.yell(to, t + i * 0.15, 780 - i * 40 + Math.random() * 60, 0.13, 0.09);
      });
    }
    if (now > this.next.call) {
      // A bell, a whistle, a hooter from one of the stalls.
      this.next.call = now + 2 + Math.random() * 5;
      const at = places.carousel.clone();
      at.x += (Math.random() - 0.5) * 60;
      at.z += 28;
      const kind = Math.floor(Math.random() * 3);
      this.once(at, 5, (to, t) => {
        if (kind === 0) for (const k of [0, 0.18]) this.note(to, 2100, t + k, 0.7, 0.08, 'sine');
        else if (kind === 1) this.note(to, 330, t, 0.35, 0.07, 'sawtooth', 0.7);
        else
          for (let i = 0; i < 3; i++)
            this.note(to, 1500 + i * 260, t + i * 0.09, 0.2, 0.05, 'triangle');
      });
    }
  }
  private music(now: number, night: number) {
    const sixteenth = 60 / 96 / 4;
    if (this.next.tune < now) this.next.tune = now + 0.05;
    while (this.next.tune < now + 0.25) {
      const t = this.next.tune,
        i = this.step % 64,
        bar = Math.floor(this.step / 64) % 4;
      const { gain } = this.stage;
      // The great drum, wood blocks between, cymbals off the beat, a gong at the turn.
      if (i % 16 === 0 || i % 16 === 6 || i % 16 === 8)
        this.note(gain, 78, t, 0.42, i % 16 ? 0.4 : 0.6, 'sine', 0.6);
      if (i % 8 === 4 || i % 16 === 14) this.note(gain, 980, t, 0.05, 0.16, 'triangle', 0.85);
      if (i % 4 === 2) this.hiss(gain, t, 0.09, 0.05 + night * 0.04, 6200, 3);
      if (i === 0)
        for (const [k, v] of [
          [1, 0.2],
          [1.48, 0.12],
          [2.13, 0.08],
          [2.91, 0.05],
        ] as const)
          this.note(gain, 148 * k, t, 2.8, v, 'sine', 0.94);
      const root = 220 * (bar === 2 ? 4 / 3 : 1);
      const n = TUNE[i]!;
      if (n >= 0) {
        const f = root * 2 ** (SCALE[n]! / 12) * (bar === 3 ? 2 : 1);
        // A bowed string that slides into its note, and a zither plucked under it.
        this.bowed(gain, f * 2, t, i % 4 ? 0.22 : 0.4, 0.075);
        this.note(gain, f, t, 0.7, 0.1, 'triangle');
        this.note(gain, f * 3, t, 0.18, 0.025, 'triangle');
      }
      // A run down the zither as the phrase ends.
      if (i === 60)
        for (let k = 0; k < 8; k++)
          this.note(
            gain,
            root * 2 ** ((SCALE[7 - k]! + 12) / 12),
            t + k * 0.045,
            0.8,
            0.05,
            'triangle',
          );
      this.step++;
      this.next.tune += sixteenth;
    }
    const third = 0.27;
    if (this.next.waltz < now) this.next.waltz = now + 0.05;
    while (this.next.waltz < now + 0.25) {
      const t = this.next.waltz,
        i = this.beat++ % 48;
      const { gain } = this.organ;
      const n = WALTZ[i % 24]!;
      const root = 523 * (i >= 24 ? 1.122 : 1);
      if (n >= 0)
        for (const [k, v] of [
          [1, 0.12],
          [2, 0.06],
          [3, 0.03],
        ] as const)
          this.note(gain, root * 2 ** (SCALE[n]! / 12) * k, t, third * 1.05, v, 'square');
      if (i % 3 === 0) this.note(gain, root / 4, t, 0.3, 0.16, 'triangle');
      else
        for (const k of [4, 7])
          this.note(gain, (root / 2) * 2 ** (k / 12), t, 0.13, 0.04, 'square');
      this.next.waltz += third;
    }
  }
  /** Rockets and bursts, heard as late as sound takes to come. */
  firework(
    what: 'launch' | 'burst' | 'crackle',
    at: THREE.Vector3,
    size: number,
    distance: number,
  ) {
    const late = Math.min(3, distance / 340);
    if (what === 'launch')
      this.once(
        at,
        14,
        (to, t) => {
          this.hiss(to, t, 0.25, 0.7, 260, 1, 90);
          this.note(to, 900, t + 0.1, 1.2, 0.05, 'sine', 2.4);
        },
        late,
      );
    else if (what === 'burst')
      this.once(
        at,
        34,
        (to, t) => {
          this.note(to, 95, t, 1.1, 1.1 + size * 0.03, 'sine', 0.35);
          this.hiss(to, t, 0.12, 1.5, 1600, 0.6, 300);
          this.hiss(to, t + 0.05, 1.7, 0.5, 220, 0.6, 70);
        },
        late,
      );
    else
      this.once(
        at,
        26,
        (to, t) => {
          for (let i = 0; i < 26; i++)
            this.hiss(to, t + Math.random() * 1.5, 0.03, 0.5, 2600 + Math.random() * 3000, 3);
        },
        late,
      );
  }
  /** The games' own noises, from the stall. */
  play(
    noise: Noise | 'bite' | 'sip' | 'shutter' | 'bump' | 'boing' | 'ticket',
    at: { x: number; y: number; z: number },
    volume = 1,
  ) {
    const v = volume * 0.5;
    this.once(at, 4, (to, t) => {
      switch (noise) {
        case 'pop':
          this.hiss(to, t, 0.07, v * 2, 1800, 0.7, 500);
          this.note(to, 420, t, 0.06, v, 'square', 0.4);
          break;
        case 'clink':
          for (const f of [1900, 2750, 4100])
            this.note(to, f * (0.95 + Math.random() * 0.1), t, 0.22, v * 0.35, 'triangle');
          break;
        case 'thud':
          this.note(to, 130, t, 0.16, v * 1.4, 'sine', 0.5);
          this.hiss(to, t, 0.06, v, 500);
          break;
        case 'bell':
          for (const [k, g] of [
            [1, 1],
            [2.76, 0.5],
            [5.4, 0.25],
          ] as const)
            this.note(to, 880 * k, t, 1.6 / k ** 0.5, v * 0.6 * g, 'sine');
          break;
        case 'click':
          this.hiss(to, t, 0.02, v, 3200, 2);
          break;
        case 'squeak':
          this.note(to, 1500, t, 0.13, v * 0.35, 'sine', 1.7);
          break;
        case 'splash':
          this.hiss(to, t, 0.3, v, 1100, 0.8, 2400);
          break;
        case 'rattle':
          for (let i = 0; i < 16; i++)
            this.hiss(
              to,
              t + i * 0.09 + Math.random() * 0.03,
              0.03,
              v,
              1800 + Math.random() * 900,
              4,
            );
          break;
        case 'swish':
          this.hiss(to, t, 0.22, v * 0.8, 1200, 1.2, 3400);
          break;
        case 'throw':
          this.hiss(to, t, 0.12, v * 0.7, 700, 1, 1500);
          break;
        case 'gallop':
          for (const k of [0, 0.07, 0.15])
            this.note(to, 210, t + k, 0.05, v * 0.5, 'triangle', 0.6);
          break;
        case 'cheer':
          this.hiss(to, t, 1.6, v * 0.9, 900, 1.2, 1300);
          for (let i = 0; i < 5; i++)
            this.yell(to, t + i * 0.07, 300 + Math.random() * 380, 0.9, v * 0.22);
          break;
        case 'aww':
          for (let i = 0; i < 4; i++) this.yell(to, t + i * 0.03, 210 + i * 46, 0.8, v * 0.16);
          break;
        case 'bite':
          for (let i = 0; i < 3; i++)
            this.hiss(to, t + i * 0.055, 0.04, v * 0.7, 1500 + i * 500, 1.4);
          break;
        case 'sip':
          this.hiss(to, t, 0.4, v * 0.5, 2600, 5, 3600);
          break;
        case 'shutter':
          this.hiss(to, t, 0.03, v * 1.4, 3400, 1.5);
          this.hiss(to, t + 0.09, 0.04, v, 2200, 1.5);
          break;
        case 'bump':
          this.note(to, 90, t, 0.2, v * 1.8, 'sine', 0.6);
          this.hiss(to, t, 0.1, v, 380);
          break;
        case 'boing':
          this.note(to, 150, t, 0.3, v * 0.7, 'triangle', 2.1);
          break;
        case 'ticket':
          for (let i = 0; i < 4; i++) this.hiss(to, t + i * 0.06, 0.03, v * 0.6, 2800, 3);
          break;
      }
    });
  }
}
