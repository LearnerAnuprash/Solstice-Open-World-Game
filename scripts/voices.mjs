// The recorded voices: which lines there are, who speaks them, and what is still missing.
//
//   npm run voices              what is recorded and what is not, by voice
//   npm run voices -- --batches the missing lines as scripts to read out, one for each voice
//   npm run voices -- --index   list public/assets/voices/ in shared/recordings.ts
//   npm run voices -- --record  record what is missing with Kokoro, a free voice model that
//                               runs on this computer (setup: scripts/speak.py); --all
//                               starts over, and --only KROSTO,DES keeps to some voices
//
// Nothing here runs in the game: it plays the files, and falls back to the browser's own
// voices for a line without one.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { MISSIONS } from '../server/coop.ts';
import { SAID } from '../shared/fair.ts';
import { MEI_SAYS } from '../shared/pearl.ts';
import { BRIEFINGS, recordingFile } from '../shared/briefings.ts';
import { LINES } from '../src/game/lines.ts';

const FOLDER = new URL('../public/assets/voices/', import.meta.url).pathname;
const SPEAK = new URL('./speak.py', import.meta.url).pathname;
const INDEX = new URL('../shared/recordings.ts', import.meta.url).pathname;
const KOKORO = process.env.KOKORO_HOME ?? `${homedir()}/.cache/kokoro`;
/** Who speaks: the Kokoro voice, and how fast (1 is its own pace). */
const CAST = {
  ROOK: ['am_onyx', 0.98],
  HARLAN: ['am_adam', 1],
  TOBIAS: ['bm_lewis', 0.92],
  NINA: ['af_kore', 1.05],
  KAI: ['am_puck', 1.12],
  INES: ['bf_isabella', 0.98],
  KROSTO: ['bm_fable', 1.05],
  DES: ['am_eric', 1.12],
  MARLOW: ['am_michael', 1],
  WREN: ['bf_alice', 1.03],
  ADA: ['bf_lily', 0.98],
  MOSS: ['am_echo', 1.03],
  BRANDT: ['bm_daniel', 1.05],
  JUNO: ['af_bella', 1.08],
  VEGA: ['bf_emma', 0.98],
  SABLE: ['af_heart', 0.95],
  MEI: ['bf_isabella', 0.95],
  VOSS: ['bm_george', 0.9],
  // People on the street, by body: complaining, and passing the time of day.
  MALE: ['am_fenrir', 1.15, 'am_liam', 1.03],
  FEMALE: ['af_nova', 1.15, 'af_sarah', 1.03],
};
/** What everyone on the street can be heard to say, and what one of each body says. */
const COMPLAINTS = ['scared', 'jacked', 'car', 'hurt', 'rough'];

/** Every line that is to have a recording: { voice, text, calm }. */
function script() {
  const lines = [];
  const add = (voice, text, calm = false) => {
    if (!lines.some((l) => l.voice === voice && l.text === text)) lines.push({ voice, text, calm });
  };
  for (const { who, lines: said } of Object.values(BRIEFINGS))
    for (const { text } of said) add(who, text);
  for (const body of ['MALE', 'FEMALE'])
    for (const group of COMPLAINTS) for (const text of LINES[group]) add(body, text);
  LINES.greeting.forEach((text, i) => add(i % 2 ? 'FEMALE' : 'MALE', text, true));
  for (const { body, text } of SAID) add(body.toUpperCase(), text);
  for (const text of Object.values(MEI_SAYS)) add('MEI', text);
  for (const { script: mission } of MISSIONS)
    for (const stage of mission?.stages ?? []) {
      const said = [...(stage.radio ?? [])];
      if (stage.wrong?.text) said.push(stage.wrong);
      for (const { who, text } of said) add(who, text);
    }
  return lines;
}
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const only = flag('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const path = (line) => FOLDER + recordingFile(line.voice, line.text);
const all = script().filter((line) => !only || only.includes(line.voice));
const missing = flag('--all') ? all : all.filter((line) => !existsSync(path(line)));
const directed = ({ voice, calm }) => (calm ? CAST[voice].slice(2) : CAST[voice].slice(0, 2));

function index() {
  const have = new Set(existsSync(FOLDER) ? readdirSync(FOLDER) : []);
  const voices = {};
  for (const line of script()) {
    const file = recordingFile(line.voice, line.text);
    if (!have.delete(file)) continue;
    const seconds = execFileSync('ffprobe', [
      ...['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', FOLDER + file],
    ]);
    (voices[line.voice] ??= {})[line.text] = Math.round(Number(seconds) * 100) / 100;
  }
  for (const file of have) if (file.endsWith('.mp3')) console.log(`No line for ${file}`);
  writeFileSync(
    INDEX,
    `// Written by scripts/voices.mjs: seconds of every recorded line, by voice.\nexport const RECORDINGS: Readonly<Record<string, Readonly<Record<string, number>>>> = ${JSON.stringify(voices, null, 2)};\n`,
  );
  execFileSync('npx', ['prettier', '--write', INDEX]);
  console.log(`${Object.values(voices).flatMap(Object.keys).length} recordings listed.`);
}

if (flag('--index')) index();
else if (flag('--batches')) {
  const batches = {};
  for (const line of missing) {
    const [id, speed] = directed(line);
    const key = `${line.voice}${line.calm ? ':calm' : ''}`;
    (batches[key] ??= { voice: line.voice, id, speed, lines: [] }).lines.push(line.text);
  }
  console.log(JSON.stringify(Object.values(batches), null, 2));
} else if (flag('--record')) {
  mkdirSync(FOLDER, { recursive: true });
  const lines = missing.map((line) => {
    const [voice, speed] = directed(line);
    return { file: path(line), voice, speed, text: line.text };
  });
  execFileSync(`${KOKORO}/venv/bin/python`, [SPEAK], {
    input: JSON.stringify(lines),
    stdio: ['pipe', 'inherit', 'inherit'],
    env: { ...process.env, KOKORO_HOME: KOKORO },
  });
  index();
} else {
  for (const voice of Object.keys(CAST)) {
    const mine = all.filter((l) => l.voice === voice);
    const left = missing.filter((l) => l.voice === voice);
    const cost = left.reduce((n, l) => n + l.text.length, 0);
    console.log(
      `${voice.padEnd(8)} ${mine.length - left.length}/${mine.length} recorded, ${cost} characters to go`,
    );
  }
  console.log(
    `${missing.reduce((n, l) => n + l.text.length, 0)} characters in ${missing.length} lines to go`,
  );
}
