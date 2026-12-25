/**
 * The animals, each in a file of its own. They are written in meters, [x, forward, up]: a
 * tube's stations are [x, f, u, half width, half depth above (or ahead), half depth below (or
 * behind), bone]. `*` in a bone's name is the side; `mirror` makes the other one.
 */
import { cat } from './cat.mjs';
import { deer } from './deer.mjs';
import { dog } from './dog.mjs';
import { elephant } from './elephant.mjs';
import { goat } from './goat.mjs';
import { horse } from './horse.mjs';
import { lion } from './lion.mjs';

export const SPECIES = { horse, deer, goat, lion, cat, dog, elephant };
