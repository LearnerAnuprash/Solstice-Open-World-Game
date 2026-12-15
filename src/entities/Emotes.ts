/** Emotes are full-body loops from the animation library, played while standing still. */
export const EMOTES = {
  dance: 'Dance_Loop',
  sit: 'Sitting_Idle_Loop',
  talk: 'Idle_Talking_Loop',
  kneel: 'Fixing_Kneeling',
  crouch: 'Crouch_Idle_Loop',
} as const;
export type Emote = keyof typeof EMOTES;
export const EMOTE_ORDER = Object.keys(EMOTES) as Emote[];
export const isEmote = (value: unknown): value is Emote =>
  typeof value === 'string' && Object.hasOwn(EMOTES, value);
