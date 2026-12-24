import { recording } from '../../shared/briefings.js';
import type { Voice, VoiceProfile } from './Voice.js';

export interface Speaker {
  name: string;
  voice: VoiceProfile;
  /**
   * How far away they are now (m), or null once they are dead or gone. Left out for a voice
   * that is not in the street, such as one on the radio.
   */
  away?: () => number | null;
}
interface Line {
  speaker: Speaker;
  text: string;
  /** Hearing distance falloff: 1 = right beside the player. */
  volume: number;
}

/** How far a voice carries (m): talking, and shouting. */
export const EARSHOT = 14,
  SHOUTING = 60;
/** Alive, and near enough to be heard. */
function audible({ away, voice }: Speaker) {
  if (!away) return true;
  const distance = away();
  return distance !== null && distance <= (voice.urgent ? SHOUTING : EARSHOT);
}

/**
 * Spoken lines with subtitles, one at a time. A line belongs to whoever says it: once they
 * are dead, gone or out of earshot it stops, and nothing else they meant to say is heard.
 */
export class Dialogue {
  private queue: Line[] = [];
  private current: (Line & { remaining: number }) | null = null;
  constructor(
    private readonly voice: Pick<Voice, 'say' | 'stop'>,
    private readonly view: { subtitle: (speaker: string | null, text: string) => void },
  ) {}
  get busy() {
    return !!this.current || this.queue.length > 0;
  }
  say(speaker: Speaker, text: string, volume = 1) {
    this.queue.push({ speaker, text, volume });
  }
  /** Interrupt whatever is being said (used for urgent shouts). */
  interrupt(speaker: Speaker, text: string, volume = 1) {
    this.hush();
    this.say(speaker, text, volume);
  }
  private hush() {
    this.queue = [];
    this.current = null;
    this.voice.stop();
  }
  clear() {
    this.hush();
    this.view.subtitle(null, '');
  }
  update(dt: number) {
    this.queue = this.queue.filter((line) => audible(line.speaker));
    if (this.current) {
      this.current.remaining -= dt;
      const cut = !audible(this.current.speaker);
      if (cut) this.voice.stop();
      if (cut || this.current.remaining <= 0) {
        this.current = null;
        if (!this.queue.length) this.view.subtitle(null, '');
      }
    }
    if (!this.current && this.queue.length) {
      const line = this.queue.shift()!;
      const duration = this.voice.say(line.text, line.speaker.voice, line.volume);
      this.current = { ...line, remaining: duration };
      this.view.subtitle(line.speaker.name, line.text);
    }
  }
}

export { LINES } from './lines.js';
export const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
/** One of these that this voice has recorded, if it has any; otherwise any of them. */
export function pickFor(list: readonly string[], { cast }: VoiceProfile) {
  const taped = cast ? list.filter((text) => recording(cast, text)) : [];
  return pick(taped.length ? taped : list);
}
