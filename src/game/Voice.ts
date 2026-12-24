import { recording, recordingFile } from '../../shared/briefings.js';

/**
 * Spoken lines. A line somebody has recorded (see scripts/voices.mjs) is played as it was
 * recorded. For the rest, device speech is used when the browser has an on-device voice (it never
 * picks network voices, so no dialogue leaves the machine); otherwise lines are voiced as
 * synthesized gibberish with vowel formants, in the speaker's register.
 */
export interface VoiceProfile {
  body: 'male' | 'female';
  /** 0..1, varies pitch and voice choice per speaker. */
  seed: number;
  /** Whose recordings to look in; people on the street go by their body. */
  cast?: string | undefined;
  /** Over a radio: thin, and a little rough. */
  radio?: boolean;
  /** Optional mood: shouting lines are faster and higher. */
  urgent?: boolean;
}
export type VoiceMode = 'speech' | 'babble' | 'off';

const FEMALE =
  /female|samantha|victoria|karen|moira|tessa|zira|susan|hazel|fiona|serena|veena|allison|ava|kate|linda|heather|catherine|aria|jenny|libby|sonia|emma|joanna|salli|kimberly|ivy|amy|nicole/i;
const MALE =
  /\bmale|daniel|alex|fred|david|mark|george|james|rishi|thomas|guy|ryan|tom|matthew|joey|justin|brian|russell|lee|oliver/i;
const VOWELS: [number, number][] = [
  [800, 1200],
  [400, 2000],
  [300, 2300],
  [500, 900],
  [350, 800],
  [600, 1700],
];

export class Voice {
  mode: VoiceMode = 'speech';
  private voices: SpeechSynthesisVoice[] = [];
  private speaking: SpeechSynthesisUtterance | null = null;
  private babbleEnd = 0;
  /** What the line being babbled goes through. */
  private babbling: GainNode | null = null;
  constructor(private readonly context: () => { audio: AudioContext; out: AudioNode } | null) {
    if (typeof speechSynthesis === 'undefined') return;
    const load = () => {
      // Only voices that run on this device; network voices would upload the text.
      this.voices = speechSynthesis
        .getVoices()
        .filter((voice) => voice.localService && /^en/i.test(voice.lang));
    };
    load();
    speechSynthesis.addEventListener?.('voiceschanged', load);
  }
  /** Recordings lately played, or about to be. */
  private readonly takes = new Map<string, Promise<AudioBuffer | null>>();
  private playing: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private meter: AnalyserNode | null = null;
  private readonly wave = new Uint8Array(1024);
  /** Counts lines, so one that loads after it was cut off is not heard. */
  private turn = 0;
  private until = 0;
  /** How wide the mouth of whoever is talking stands open, 0 to 1. */
  get level() {
    if (this.playing && this.meter) {
      this.meter.getByteTimeDomainData(this.wave);
      let sum = 0;
      for (const v of this.wave) sum += (v - 128) ** 2;
      return Math.min(1, (Math.sqrt(sum / this.wave.length) / 128) * 6);
    }
    const now = performance.now() / 1000;
    // Nothing to measure in the browser's own speech: open and shut at the pace of syllables.
    return now < this.until ? 0.45 + 0.45 * Math.sin(now * 21) * Math.sin(now * 6.7) : 0;
  }
  private take(cast: string, text: string) {
    const file = recordingFile(cast, text);
    let take = this.takes.get(file);
    if (!take) {
      const audio = this.context()?.audio;
      if (!audio) return Promise.resolve(null);
      take = fetch(`${import.meta.env.BASE_URL}assets/voices/${file}`)
        .then(async (answer) =>
          answer.ok ? audio.decodeAudioData(await answer.arrayBuffer()) : null,
        )
        .catch(() => null);
    } else this.takes.delete(file);
    this.takes.set(file, take);
    // Decoded sound is large: keep the last few, the newest last.
    for (const old of this.takes.keys()) {
      if (this.takes.size <= 24) break;
      this.takes.delete(old);
    }
    return take;
  }
  /** Fetch what is about to be said, so that it starts on time. */
  prepare(cast: string, lines: readonly string[]) {
    if (this.mode !== 'speech') return;
    for (const text of lines) if (recording(cast, text)) void this.take(cast, text);
  }
  private async play(text: string, profile: VoiceProfile, volume: number) {
    const turn = this.turn;
    const buffer = await this.take(profile.cast!, text);
    const target = this.context();
    if (turn !== this.turn || !target) return;
    // It could not be fetched: said some other way after all.
    if (!buffer) return this.synthesize(text, profile, volume);
    const { audio, out } = target;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    const gain = audio.createGain();
    gain.gain.value = 2.6 * Math.min(1, volume);
    const meter = (this.meter ??= new AnalyserNode(audio, { fftSize: 1024 }));
    source.connect(meter);
    if (profile.radio) {
      const low = new BiquadFilterNode(audio, { type: 'highpass', frequency: 420 }),
        high = new BiquadFilterNode(audio, { type: 'lowpass', frequency: 3200 });
      source.connect(low).connect(high).connect(gain);
    } else source.connect(gain);
    gain.connect(out);
    const playing = { source, gain };
    this.playing = playing;
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (this.playing === playing) this.playing = null;
    };
    source.start();
  }
  /** True when device speech will be used rather than gibberish. */
  get hasSpeech() {
    return this.voices.length > 0;
  }
  stop() {
    this.turn++;
    this.until = 0;
    if (this.playing) {
      this.playing.gain.disconnect();
      this.playing.source.stop();
      this.playing = null;
    }
    if (typeof speechSynthesis !== 'undefined' && this.speaking) speechSynthesis.cancel();
    this.speaking = null;
    // Babble is scheduled ahead, syllable by syllable: cut it off, and let the next line start now.
    this.babbling?.disconnect();
    this.babbling = null;
    this.babbleEnd = 0;
  }
  /** Speak a line; returns the expected duration in seconds. */
  say(text: string, profile: VoiceProfile, volume = 1) {
    const words = text.split(/\s+/).length;
    const taped =
      this.mode === 'speech' && profile.cast ? recording(profile.cast, text) : undefined;
    const duration = taped ? taped + 0.25 : Math.max(1.6, words * 0.36 + 0.6);
    this.stop();
    if (volume <= 0.02) return duration;
    if (this.mode === 'off') this.mime(text);
    else if (taped) {
      void this.play(text, profile, volume);
    } else this.synthesize(text, profile, volume);
    return duration;
  }
  /** Move the mouth for about as long as this takes to say. */
  private mime(text: string) {
    this.until = performance.now() / 1000 + text.split(/\s+/).length * 0.34;
  }
  private synthesize(text: string, profile: VoiceProfile, volume: number) {
    this.mime(text);
    if (this.mode === 'speech' && this.hasSpeech) {
      const utterance = new SpeechSynthesisUtterance(text);
      const pool = this.voices.filter((voice) =>
        (profile.body === 'female' ? FEMALE : MALE).test(voice.name),
      );
      const choices = pool.length ? pool : this.voices;
      utterance.voice = choices[Math.floor(profile.seed * choices.length) % choices.length];
      // Without a gendered voice, shift pitch toward the speaker's register.
      const base = pool.length ? 1 : profile.body === 'female' ? 1.35 : 0.75;
      utterance.pitch = Math.min(
        2,
        base * (0.9 + profile.seed * 0.22) * (profile.urgent ? 1.12 : 1),
      );
      utterance.rate = (0.95 + profile.seed * 0.15) * (profile.urgent ? 1.18 : 1);
      utterance.volume = Math.min(1, volume);
      this.speaking = utterance;
      speechSynthesis.speak(utterance);
      return;
    }
    this.babble(text, profile, volume);
  }
  private babble(text: string, profile: VoiceProfile, volume: number) {
    const target = this.context();
    if (!target) return;
    const { audio, out } = target;
    const syllables = Math.min(
      28,
      Math.max(2, Math.round(text.replace(/[^a-z]/gi, '').length / 2.6)),
    );
    const f0 =
      (profile.body === 'female' ? 205 : 118) *
      (0.88 + profile.seed * 0.25) *
      (profile.urgent ? 1.15 : 1);
    const length = profile.urgent ? 0.11 : 0.14;
    let t = Math.max(audio.currentTime + 0.02, this.babbleEnd);
    const question = text.trim().endsWith('?');
    const gain = audio.createGain();
    gain.gain.value = 0.32 * Math.min(1, volume);
    gain.connect(out);
    this.babbling = gain;
    let seed = Math.floor(profile.seed * 9973) + text.length;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < syllables; i++) {
      const vowel = VOWELS[Math.floor(random() * VOWELS.length)];
      const dur = length * (0.7 + random() * 0.7);
      const source = audio.createOscillator();
      source.type = 'sawtooth';
      const contour =
        1 +
        0.12 * Math.sin(i * 1.7 + seed) +
        (question && i > syllables - 3 ? 0.25 : 0) -
        (i / syllables) * 0.08;
      source.frequency.setValueAtTime(f0 * contour, t);
      source.frequency.linearRampToValueAtTime(f0 * contour * (0.94 + random() * 0.1), t + dur);
      const envelope = audio.createGain();
      envelope.gain.setValueAtTime(0.0001, t);
      envelope.gain.exponentialRampToValueAtTime(1, t + 0.02);
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      for (const [index, formant] of vowel.entries()) {
        const band = audio.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = formant * (profile.body === 'female' ? 1.12 : 1);
        band.Q.value = index ? 9 : 6;
        source.connect(band);
        band.connect(envelope);
      }
      envelope.connect(gain);
      source.start(t);
      source.stop(t + dur + 0.02);
      source.onended = () => {
        source.disconnect();
        envelope.disconnect();
      };
      // Small gaps between words.
      t += dur + (random() > 0.72 ? 0.09 : 0.015);
    }
    this.babbleEnd = t;
    setTimeout(() => gain.disconnect(), (t - audio.currentTime + 0.5) * 1000);
  }
}
