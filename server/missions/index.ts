// The scripted crew missions, in the order their cards are shown.
import type { CrewMission } from '../../shared/protocol.ts';
import type { Script } from '../stages.ts';
import { BLACK_BOX, RADAR, SKYFALL, WHEELS } from './air.ts';
import { LIGHTS_OUT, THUNDER } from './ground.ts';
import { LONG_HUNT } from './hunt.ts';
import { ANTIDOTE, PROFESSOR, VOLATILE } from './krosto.ts';
import { DRAGON_PEARL } from './lantern.ts';
import { LAST_SPEECH } from './speech.ts';

/** A mission's card, how it goes, and what is said at either end of it. */
export type ScriptedMission = CrewMission & {
  /** What to do before it begins: everyone at the start marker. */
  meet: string;
  script: Script;
  success: string;
  /** One pot for the whole crew: nobody is paid until nobody is wanted. */
  pot?: boolean;
};
export const SCRIPTED: readonly ScriptedMission[] = [
  VOLATILE,
  ANTIDOTE,
  PROFESSOR,
  WHEELS,
  RADAR,
  BLACK_BOX,
  LIGHTS_OUT,
  THUNDER,
  SKYFALL,
  LAST_SPEECH,
  LONG_HUNT,
  DRAGON_PEARL,
];
