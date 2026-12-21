import type { Voice, VoiceProfile } from './Voice.js';

export interface Speaker {
  name: string;
  voice: VoiceProfile;
}
interface Line {
  speaker: Speaker;
  text: string;
  /** Hearing distance falloff: 1 = right beside the player. */
  volume: number;
}
export interface Offer {
  title: string;
  description: string;
  reward: string;
  accept: () => void;
  decline: () => void;
}

/** Queued spoken lines with subtitles, and yes/no offers answered with Y or N. */
export class Dialogue {
  private queue: Line[] = [];
  private current: (Line & { remaining: number }) | null = null;
  offer: Offer | null = null;
  private offerDelay = 0;
  private pendingOffer: Offer | null = null;
  constructor(
    private readonly voice: Voice,
    private readonly view: {
      subtitle: (speaker: string | null, text: string) => void;
      offer: (offer: Offer | null) => void;
    },
  ) {}
  get busy() {
    return !!this.current || this.queue.length > 0;
  }
  /** Someone is offering a job, or about to: not to be talked over. */
  get offering() {
    return !!(this.offer || this.pendingOffer);
  }
  say(speaker: Speaker, text: string, volume = 1) {
    this.queue.push({ speaker, text, volume });
  }
  /** Interrupt whatever is being said (used for urgent shouts). */
  interrupt(speaker: Speaker, text: string, volume = 1) {
    this.queue = [];
    this.current = null;
    this.voice.stop();
    this.say(speaker, text, volume);
  }
  /** Show a yes/no choice once the queued lines have been spoken. */
  propose(offer: Offer) {
    this.pendingOffer = offer;
    this.offerDelay = 0.3;
  }
  answer(yes: boolean) {
    const offer = this.offer;
    if (!offer) return false;
    this.offer = null;
    this.view.offer(null);
    if (yes) offer.accept();
    else offer.decline();
    return true;
  }
  /** Withdraw an unanswered offer (the player walked away or got in trouble). */
  withdraw() {
    if (this.offer || this.pendingOffer) {
      this.offer = this.pendingOffer = null;
      this.view.offer(null);
    }
  }
  clear() {
    this.queue = [];
    this.current = null;
    this.voice.stop();
    this.view.subtitle(null, '');
    this.withdraw();
  }
  update(dt: number) {
    if (this.current) {
      this.current.remaining -= dt;
      if (this.current.remaining <= 0) {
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
    if (this.pendingOffer && !this.busy) {
      this.offerDelay -= dt;
      if (this.offerDelay <= 0) {
        this.offer = this.pendingOffer;
        this.pendingOffer = null;
        this.view.offer(this.offer);
      }
    }
  }
}

/** Things people on the street say. Grouped by what prompted them. */
export const LINES = {
  greeting: [
    'Nice day for it, huh?',
    'You lost? Ocean Drive is that way.',
    "Don't stand so close, I just got this shirt.",
    'Have you tried the noodle bar on Fourth? Changed my life.',
    "Traffic's a nightmare today. Somebody's racing again.",
    "I'm late. I'm always late.",
    'Excuse me. Excuse me. Thank you.',
    'The bay looks amazing at sunset, you should see it.',
    'If you see a guy in a purple beanie, walk the other way.',
    'My landlord raised the rent again. Third time this year.',
    "They say there's monsters up in Pine Hollow. I don't go past the city line.",
    'Is it just me, or is everyone in this city in a hurry?',
    "Hey, you dropped something. Oh, no, that's mine.",
    "I'd kill for a coffee right now. Not literally.",
    'Morning! Or afternoon. Whatever it is.',
  ],
  scared: [
    'Whoa, whoa! Put that thing away!',
    "Please, I don't want any trouble!",
    'Somebody call the police!',
    "Don't shoot! I've got kids!",
    'Are you crazy? Get away from me!',
    "Help! Somebody's got a gun!",
  ],
  /** Dragged out of their own car. */
  jacked: [
    "Hey! That's my car!",
    'Get your hands off me!',
    'Somebody stop them! My car!',
    "You're going to regret this!",
    'Are you insane? Let go!',
  ],
  car: [
    "Nice ride. Bet it's not yours.",
    'Watch where you park that thing!',
    'Hey! You almost hit me!',
    'Slow down, maniac!',
  ],
  hurt: ['Ow! What is wrong with you?', "Hey! That's assault!", 'Back off!', 'Are you serious?!'],
  clerkRobbed: [
    'Okay, okay! Take it, take the money!',
    "It's all yours, just don't hurt me!",
    'I only make twelve bucks an hour, man!',
  ],
  clerkGreeting: [
    'Welcome in. Let me know if you need anything.',
    "Evening. Body armor's behind the counter if you need it.",
    "Hey. Everything's on the shelves, first aid's up front.",
  ],
  cookGreeting: [
    'Hey, come in! Slices are fresh out of the oven.',
    "Grab a booth or take it to go. What'll it be?",
    "Pepperoni's just out. Best in the bay.",
  ],
  slice: [
    "Here you go. Careful, it's hot.",
    'Enjoy. Folded, like a local.',
    'One slice, extra cheese. On the house next time. Maybe.',
  ],
  gunsmith: [
    'Cash only. Ammo is by the box.',
    'Looking for protection? Step up to the counter.',
    "Everything on the wall is for sale. Don't touch what you can't afford.",
  ],
  tailor: [
    'Welcome in! Everything in the window comes in your size.',
    'Try anything on at the counter. The mirror never lies.',
    'New stock this week. That ranger kit is flying off the rails.',
  ],
  krostoGreeting: [
    "Ah! A visitor. Mind the beakers, they're mostly harmless.",
    "Don't touch the green one. Or the blue one. Actually, touch nothing.",
    'Welcome to Krosto Labs! You smell like adventure. And exhaust.',
    'Yes, yes, come in. Science waits for no one. Except pizza.',
  ],
  krostoWorking: [
    'A drop more... no, less... perfect. Probably.',
    'If this turns purple, we are in business.',
    'Fascinating. It fizzes when it is nervous.',
    'Note to self: batch forty-eight, less basil.',
  ],
  krostoEating: [
    'Mmf. Brain food. Extra cheese, extra brain.',
    'The secret ingredient is always pepperoni.',
    'Never trust a scientist who does not eat pizza.',
  ],
  krostoScared: [
    'Whoa, whoa! Put that away, I am a man of science!',
    'Not the lab! Not the pizza!',
  ],
  police: [
    'Police! Freeze!',
    'Get down on the ground, now!',
    'Suspect spotted! Moving in!',
    'Drop the weapon!',
    "You're under arrest!",
  ],
  guard: ['Hey! Stop right there!', 'Security! Drop it!', 'Alarm! We have a robbery!'],
  gang: [
    'This is Kings territory!',
    'You picked the wrong block, friend.',
    "Light 'em up!",
    'Who sent you?',
  ],
  teller: ["Please, the vault's on a time lock!", 'Take whatever you want!', 'Everyone get down!'],
};
export const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
