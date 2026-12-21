#!/usr/bin/env node
// Cut the game's gunshots from the Free Firearm Sound Library (CC0, freefirearmsfx.com, via
// OpenGameArt) into short mono MP3s in public/assets/sounds/. Each recording holds a few
// takes of one gun; two takes per gun are kept so repeated shots do not sound cloned.
//
//   npm run assets:sounds      # downloads the 185 MiB archive once, needs 7z and ffmpeg
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const ARCHIVE = {
  url: 'https://opengameart.org/sites/default/files/Prepared%20SFX%20Library.7z',
  sha256: 'cc1ab5a99a0a365105c7c5dd783f4b0b1fe90938114d3ceec53856bfe005f7d6',
  file: `${root}Assets_Reference/sounds/Prepared SFX Library.7z`,
  page: 'https://opengameart.org/content/the-free-firearm-sound-library',
};
const LIBRARY = 'Prepared SFX Library';
/** [output name, recording, start (s), length (s)]: one take each. */
const CUTS = [
  ['pistol-1', 'Walther PPQ/X_39P.wav', 1.3, 1.4],
  ['pistol-2', 'Walther PPQ/X_39P.wav', 6.3, 1.4],
  ['rifle-1', 'AK-47/C_28P.wav', 0.5, 1.6],
  ['rifle-2', 'AK-47/C_28P.wav', 3.15, 1.6],
  ['smg-1', 'Carl Gustav M45/G_31P.wav', 0.2, 1.3],
  ['smg-2', 'Carl Gustav M45/G_31P.wav', 3.4, 1.3],
  ['shotgun-1', 'Nova/O_21P.wav', 0.3, 1.8],
  ['shotgun-2', 'Nova/O_21P.wav', 3.35, 1.8],
  ['shotgun-pump', 'Model 12/K_22P.wav', 4.25, 0.85],
  ['sniper-1', 'Tikka/W_29P.wav', 0.45, 2.6],
  ['sniper-2', 'Tikka/W_29P.wav', 5.55, 2.6],
  // Heard from down the street: the recordings made further from the shooter.
  ['distant-rifle', 'AR-15/D_24P.wav', 0.4, 2.2],
  ['distant-pistol', '1911/A_34P.wav', 1.4, 2.0],
];

if (!existsSync(ARCHIVE.file)) {
  console.log(`Downloading ${ARCHIVE.url}`);
  const response = await fetch(ARCHIVE.url, { headers: { 'user-agent': 'game-asset-fetch' } });
  if (!response.ok) throw new Error(`${response.status} for ${ARCHIVE.url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  mkdirSync(`${root}Assets_Reference/sounds`, { recursive: true });
  writeFileSync(ARCHIVE.file, bytes);
}
const digest = createHash('sha256').update(readFileSync(ARCHIVE.file)).digest('hex');
if (digest !== ARCHIVE.sha256) throw new Error(`Unexpected archive contents (sha256 ${digest})`);

const work = `${root}Assets_Reference/unpacked/sfx/`;
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const recordings = [...new Set(CUTS.map(([, recording]) => `${LIBRARY}/${recording}`))];
execFileSync('7z', ['x', '-y', `-o${work}`, ARCHIVE.file, ...recordings], { stdio: 'ignore' });

const output = `${root}public/assets/sounds/`;
mkdirSync(output, { recursive: true });
for (const [name, recording, start, length] of CUTS) {
  const source = `${work}${LIBRARY}/${recording}`;
  // Mono, trimmed so the shot starts at once, the tail faded out.
  const shape =
    `atrim=start=${start}:duration=${length},asetpts=N/SR/TB,pan=mono|c0=0.5*c0+0.5*c1,` +
    `silenceremove=start_periods=1:start_threshold=-50dB,` +
    `afade=t=out:st=${(length * 0.55).toFixed(2)}:d=${(length * 0.4).toFixed(2)}`;
  // Peak-normalize to -1 dBFS in a second pass, so every gun starts from the same level.
  const { stderr } = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', source, '-af', `${shape},volumedetect`, '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(stderr)?.[1] ?? 0);
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    source,
    '-af',
    `${shape},volume=${(-1 - peak).toFixed(2)}dB`,
    '-ar',
    '44100',
    '-codec:a',
    'libmp3lame',
    '-b:a',
    '96k',
    `${output}${name}.mp3`,
  ]);
  console.log(`${name.padEnd(15)} ${recording}`);
}
writeFileSync(
  `${output}CREDITS.txt`,
  `Gunshots cut by scripts/prepare-sounds.mjs from "The Free Firearm Sound Library"\n` +
    `(Prepared SFX Library), recorded by freefirearmsfx.com.\n` +
    `License: CC0 1.0 (public domain): ${ARCHIVE.page}\n`,
);
