# SOLSTICE — Bay City

An open-world sandbox built with strict TypeScript, Three.js and Vite. Choose a character, drive along the waterfront, walk into banks, stores and apartments, take jobs from people on the street, rob a vault and lose the police, explore the countryside, or hunt creatures in medieval villages to unlock swords. Friends can join the same city through a small optional relay server.

## Run locally

Requires Node.js 22.12+ and a desktop browser with WebGL 2. Keyboard, mouse and hardware graphics acceleration are recommended.

```sh
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. Choose body, complexion, hairstyle, hair color and optional beard in the live character preview, then click **ENTER BAY CITY**. Your appearance is saved on this device.

```sh
npm run build
npm run preview
```

For deployment, serve the complete `dist/` directory with a static HTTP server. The prepared models in `public/assets/` are copied automatically. After dependency installation the game runs without an internet connection, API keys or backend; only multiplayer needs the included relay (see below). It makes no remote asset or analytics requests. Pedestrian voices use the browser's on-device speech voices, with a synthesized babble fallback. Initial loading includes local character, vehicle, village and monster textures.

## Controls

| Control          | Action                                                          |
| ---------------- | --------------------------------------------------------------- |
| W A S D / arrows | Drive or move on foot                                           |
| Shift            | Nitro while driving; sprint on foot                             |
| Space            | Handbrake in a car; jump on foot                                |
| E                | Enter/exit a vehicle; buy, rob, drill the vault, sleep          |
| Y / N            | Accept or decline a job someone offers you                      |
| Mouse movement   | Look around with pointer capture; drag fallback if unavailable  |
| Right mouse held | Aim on foot; use the sniper scope when equipped                 |
| Left mouse / F   | Fire or melee attack; also captures the mouse when available    |
| Mouse wheel      | Cycle unlocked weapons on foot; does not change camera distance |
| 1–7              | Knuckles, pistol, assault rifle, shotgun, SMG, sniper, bazooka  |
| 8 / 9            | Warden Sword / Dawnbreaker, once unlocked                       |
| T                | Reload; reserve ammunition is unlimited                         |
| C                | Close, far or first-person camera, on foot and in vehicles      |
| H                | Horn; toggle police/ambulance emergency lights                  |
| M                | Start/cancel the Coastline Sprint                               |
| Tab              | Open/close the regional map                                     |
| R                | Return to Ocean Drive; cancel the active race                   |
| Escape           | Release mouse capture / pause / settings                        |

Holding right click is optional: firearms also work from the hip. Aiming tightens spread, slows walking, reduces mouse sensitivity and moves the camera over the shoulder. The sniper has a smooth 4× field-of-view scope. Left click fires while right click remains held. Pistols, shotguns, sniper rifles and rockets require separate trigger presses; rifles and SMGs support held automatic fire. Both the camera sight line and muzzle path respect building and terrain cover. Rockets travel before exploding, cause distance-based splash damage and can hurt the player at close range.

The game pauses when its window loses focus. Pause and the map clear firing/aim input and freeze gameplay timers.

## Characters, creatures and progression

- The playable character and nearby pedestrians use the supplied Quaternius meshes and independently cloned skeletons. The 43-clip Universal Animation Library provides idle, walk, jog, sprint, jump, pistol, reload, punch, sword and death poses. Clips are retargeted to retain body proportions; weapons attach to the animated right hand.
- Health and stamina use thicker, fixed bars in the top-left corner. Walking is 6.5 m/s, sprinting 11 m/s, and aiming 3.2 m/s. Sprinting and jumping consume stamina.
- Long falls, gunfire, explosions, hostile creatures and being run over cause damage; crashing your own car does not. Death returns you to the nearest hospital after three simulation seconds with health, stamina and ammunition restored. Hospital entrances heal injuries.
- Pine Hollow and Sundust Village use the medieval kit's actual walls, windows, doors, tiled roofs, chimneys, wagons, crates and fences. Repeated surfaces are instanced and share materials/textures.
- Sixteen random Imp/Puglin encounters populate the village areas. Creatures wander, pursue nearby players, telegraph melee attacks, respect building cover and take firearm, melee, rocket and player-vehicle damage. Defeated creatures respawn after at least 45 seconds, only when the player is over 110 m away.
- Imp kills award 45 XP; Puglins award 70 XP. Only hostile creature defeats award XP. **Level 2 (100 total XP)** unlocks the Warden Sword; **level 4 (480 total XP)** unlocks the glowing Dawnbreaker. The HUD shows XP, upcoming unlocks and nearby creature health. Village hunting areas are marked on the regional map.
- Appearance, XP/unlocks, graphics/audio preferences, distance and race records persist in local storage. Active races, vehicle positions, ammunition, injuries and individual encounters reset on reload.

## World and vehicles

A **3.04 × 4.48 km region** connects the coastal city to country roads, forests, desert, villages and elevated highlands. Banks, schools, hospitals, houses and towers have different appearances. Civic map markers are H / $ / S.

There are 48 vehicles: the imported Audi R8 sports-car model, stylized Lamborghini/Ferrari variants, ambulances, police cars and motorcycles. Emergency lights, handling and body dimensions vary by type. The starting car and other sports-class cars use the supplied Audi mesh with independent wheel animation. Other vehicle variants retain their procedural models because those brands/types are not in the supplied car archive.

The city also has 112 simulated pedestrians, a nearby pool of detailed character models, breakable street furniture, an eight-checkpoint race, minimap, sunset/day/night lighting, engine sounds, shadows, bloom and driving effects. Downtown mixes glass towers, brick walk-ups with storefronts and awnings, a columned bank, a police station, a salvage yard and a gang hangout; the countryside has farms, wind turbines, power lines and dense forest.

## Interiors, crime and missions

- **Walk-in buildings:** Bay City Savings (banking hall, tellers, guard and a vault), three corner stores (Nite Owl Market, Corner Stop 24, Bayside Deli) and The Meridian apartments, your safehouse. Floors, stairs and ceilings are real; the camera tucks under ceilings indoors.
- **Money and stores:** cash is shown under the clock and saved. Buy body armor and a full heal at a store counter for $200, or aim at the clerk to rob the till.
- **Bank job:** pulling a gun in the bank trips the alarm. Hold **E** at the vault keypad to drill the door open, grab the cash stacks, then get away.
- **Police:** crimes raise a wanted level of one to five stars. Cruisers drive to you and officers get out, shoot back and arrest you if they catch you standing still. Break line of sight to lose them. Being busted or killed costs a share of your cash.
- **Voices and jobs:** pedestrians react out loud with subtitles: greetings, fear when you aim, complaints about your driving. Five contacts around the map pitch jobs: press **Y** to accept or **N** to decline. The jobs are Hot Wheels (steal a Ferrari for Marco), Special Delivery (a timed package run for Dee), Pest Control (clear creatures for Ranger Holt), The Big Score (Vance's bank heist) and Clean Sweep (drive a gang out of Mrs. Alvarez's block). Strangers sometimes ask small timed favors too.
- **Safehouse:** sleep in The Meridian's bed to heal, save and move the clock on.

## Multiplayer

Players in the same room see each other's characters, cars, shots and hits. Two ways to connect, both under **Escape → Multiplayer**:

- **Same device:** choose _This device · other browser tabs_ to link tabs on one machine, no server needed.
- **Over a network:** start the relay, then choose _Relay server_ and enter its address and a room name in every client.

```sh
npm run relay                         # ws://127.0.0.1:8787
HOST=0.0.0.0 PORT=8787 npm run relay  # reachable from other machines
```

You can also join straight from a link: `http://127.0.0.1:5173/?server=ws://HOST:8787&room=bay-city`. The relay only forwards messages. It caps message size and rate and room size, and stamps every sender's id itself so players can't impersonate each other. Each client runs its own world, so traffic, pedestrians and police are not shared yet.

## Assets

See [ASSETS.md](ASSETS.md) for model sources and included license texts. The original archives are not committed; to reproduce the prepared runtime content, place them in `Assets_Reference/` and run:

```sh
npm run assets:prepare
```

The CC0 Poly Haven textures and props in `public/assets/cc0/` can be downloaded again with `npm run assets:cc0` (needs Python 3 with Pillow).

The supplied gun models cover pistol, assault rifle, shotgun, SMG and sniper. The bazooka, knuckles and two swords are generated in the game. The monster pack's standard edition contains Imp and Puglin, not all seven creatures from its larger edition.

## Graphics and development

**Escape → Graphics** offers High (shadows/bloom), Medium (reduced pixel ratio, no bloom) and Low (no shadows/post-processing). Low is useful on slower systems. Desktop keyboard/mouse is the supported control scheme.

```sh
npm run typecheck
npm run build
npm run format:check
npm run test:systems   # Real asset buffers and simulation tests, no browser/server
npm test              # Browser gameplay plus system tests
```

Browser tests require Chromium (`npx playwright install chromium`) or `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, and permission to start the local Vite server. They use Low graphics. In development only, `window.solstice.getState()` exposes a read-only diagnostic snapshot.

`Game` coordinates a fixed 60 Hz simulation. `ReferenceAssets` loads shared models; `RigAnimator` retargets and blends library clips; `Avatar` owns cloned skeletons, appearance and weapon sockets. `Combat`, `Monsters` and `Progression` own shooting, encounters and rewards. `City`, `Terrain` and `MedievalVillage` build scenery and collision geometry. `HUD` and `Minimap` display gameplay state.
