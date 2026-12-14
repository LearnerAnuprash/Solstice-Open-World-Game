export const BODY_TYPES = ['male', 'female'] as const;
export const HAIRSTYLES = ['parted', 'buzz', 'long', 'buns', 'bald'] as const;
export const COMPLEXIONS = ['light', 'dark'] as const;
export const HAIR_COLORS = {
  brown: '#654333',
  black: '#25232b',
  blonde: '#d9b96b',
  auburn: '#aa5435',
} as const;
export interface Appearance {
  body: (typeof BODY_TYPES)[number];
  complexion: (typeof COMPLEXIONS)[number];
  hair: (typeof HAIRSTYLES)[number];
  hairColor: keyof typeof HAIR_COLORS;
  beard: boolean;
}
export const DEFAULT_APPEARANCE: Readonly<Appearance> = Object.freeze({
  body: 'male',
  complexion: 'light',
  hair: 'parted',
  hairColor: 'brown',
  beard: false,
});
/** Validate each field independently, including older saves and corrupted storage. */
export function normalizeAppearance(value: unknown): Appearance {
  const candidate = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    body: candidate.body === 'female' ? 'female' : 'male',
    complexion: candidate.complexion === 'dark' ? 'dark' : 'light',
    hair: HAIRSTYLES.includes(candidate.hair as Appearance['hair'])
      ? (candidate.hair as Appearance['hair'])
      : DEFAULT_APPEARANCE.hair,
    hairColor: Object.hasOwn(HAIR_COLORS, String(candidate.hairColor))
      ? (candidate.hairColor as Appearance['hairColor'])
      : DEFAULT_APPEARANCE.hairColor,
    beard: candidate.beard === true,
  };
}
export function crowdAppearance(index: number): Appearance {
  return {
    body: index % 2 ? 'female' : 'male',
    complexion: index % 4 < 2 ? 'light' : 'dark',
    hair: HAIRSTYLES[Math.floor(index / 2) % HAIRSTYLES.length],
    hairColor: (Object.keys(HAIR_COLORS) as Appearance['hairColor'][])[Math.floor(index / 3) % 4],
    beard: index % 6 === 0,
  };
}
