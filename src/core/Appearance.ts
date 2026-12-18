import { DEFAULT_OUTFIT, outfitById } from '../../shared/outfits.js';

export const BODY_TYPES = ['male', 'female'] as const;
export const HAIRSTYLES = ['parted', 'buzz', 'long', 'buns', 'bald'] as const;
export const COMPLEXIONS = ['light', 'dark'] as const;
export const HAIR_COLORS = {
  brown: '#654333',
  black: '#25232b',
  blonde: '#d9b96b',
  auburn: '#aa5435',
  silver: '#b9b7b2',
} as const;
export interface Appearance {
  body: (typeof BODY_TYPES)[number];
  complexion: (typeof COMPLEXIONS)[number];
  hair: (typeof HAIRSTYLES)[number];
  hairColor: keyof typeof HAIR_COLORS;
  beard: boolean;
  /** An outfit id from shared/outfits.ts. */
  outfit: string;
}
export const DEFAULT_APPEARANCE: Readonly<Appearance> = Object.freeze({
  body: 'male',
  complexion: 'light',
  hair: 'parted',
  hairColor: 'brown',
  beard: false,
  outfit: DEFAULT_OUTFIT,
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
    outfit:
      typeof candidate.outfit === 'string' && outfitById(candidate.outfit)
        ? candidate.outfit
        : DEFAULT_OUTFIT,
  };
}
/** What the street crowd wears: the lighter outfits, so a full street stays cheap to draw. */
const CROWD_OUTFITS = ['tunic', 'denim', 'olive', 'tunic', 'denim', 'scout', 'olive', 'labcoat'];
export function crowdAppearance(index: number): Appearance {
  return {
    body: index % 2 ? 'female' : 'male',
    complexion: index % 4 < 2 ? 'light' : 'dark',
    hair: HAIRSTYLES[Math.floor(index / 2) % HAIRSTYLES.length],
    hairColor: (Object.keys(HAIR_COLORS) as Appearance['hairColor'][])[Math.floor(index / 3) % 5],
    beard: index % 6 === 0,
    outfit: CROWD_OUTFITS[Math.floor(index * 2.618) % CROWD_OUTFITS.length],
  };
}
