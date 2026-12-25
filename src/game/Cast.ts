import type { Appearance } from '../core/Appearance.js';
import { UNIFORMS, type OutfitStyle } from '../../shared/outfits.js';
import { KROSTO_LOOKS } from './Lab.js';

/** Someone with a mission to give, or a voice on its radio. */
interface Role {
  looks: Appearance;
  /** A uniform over the outfit in their looks. */
  dress?: OutfitStyle;
  glasses?: boolean;
}
const looks = (
  body: Appearance['body'],
  complexion: Appearance['complexion'],
  hair: Appearance['hair'],
  hairColor: Appearance['hairColor'],
  outfit: string,
  beard = false,
): Appearance => ({ body, complexion, hair, hairColor, outfit, beard });

/** Everyone who gives a mission (see shared/briefings.ts), by the name of their voice. */
export const CAST: Readonly<Record<string, Role>> = {
  ROOK: { looks: looks('male', 'light', 'buzz', 'black', 'nightstalker', true) },
  HARLAN: { looks: looks('male', 'light', 'parted', 'auburn', 'olive', true) },
  TOBIAS: { looks: looks('male', 'light', 'parted', 'silver', 'wanderer', true) },
  NINA: { looks: looks('female', 'dark', 'long', 'black', 'scout') },
  KAI: { looks: looks('male', 'light', 'parted', 'blonde', 'denim') },
  INES: { looks: looks('female', 'light', 'buns', 'auburn', 'warden') },
  KROSTO: { looks: KROSTO_LOOKS, dress: UNIFORMS.doctor, glasses: true },
  DES: { looks: looks('male', 'dark', 'buzz', 'black', 'denim'), dress: UNIFORMS.clerk },
  MARLOW: { looks: looks('male', 'dark', 'bald', 'black', 'desert', true) },
  WREN: { looks: looks('female', 'light', 'parted', 'brown', 'olive') },
  ADA: { looks: looks('female', 'light', 'long', 'silver', 'woodland') },
  MOSS: { looks: looks('male', 'light', 'long', 'brown', 'tunic', true) },
  BRANDT: { looks: looks('male', 'light', 'buzz', 'silver', 'olive') },
  JUNO: { looks: looks('female', 'dark', 'buns', 'black', 'wanderer') },
  SABLE: { looks: looks('female', 'dark', 'buzz', 'black', 'woodland') },
  MEI: { looks: looks('female', 'light', 'buns', 'black', 'warden') },
  VEGA: { looks: looks('female', 'light', 'parted', 'black', 'nightstalker') },
};
/** How a name on the radio sounds. */
export const voiceOf = (who: string) => ({
  cast: who,
  body: CAST[who]?.looks.body ?? ('male' as const),
});
