# Asset provenance

Runtime models are prepared from the user-supplied archives in `Assets_Reference/`. Originals are left untouched. The game loads its models and textures from `public/assets/`, with no remote asset requests.

| Runtime content                                                                                                                   | Supplied source                                             | Terms included with the source                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Male/female characters, skin textures and six hairstyles                                                                          | `Universal Base Characters[Standard].zip`, Quaternius       | CC0; `public/assets/characters/LICENSE.txt`                                                                                                                                          |
| 43 in-place animation clips                                                                                                       | `Universal Animation Library[Standard].zip`, Quaternius     | CC0; `public/assets/animations/LICENSE.txt`                                                                                                                                          |
| Walls, doors, windows, tiled roofs, chimney, crates, wagon and fences                                                             | `Medieval Village MegaKit[Standard].zip`, Quaternius        | CC0; `public/assets/village/LICENSE.txt`                                                                                                                                             |
| Imp and Puglin rigged monsters                                                                                                    | `Bestiary - Dungeon Monsters Kit[Standard].zip`, Quaternius | Quaternius Asset License v1.0; `public/assets/monsters/LICENSE.txt`. These are incorporated into the game, not distributed as a standalone asset collection.                         |
| Five firearms: pistol, assault rifle, shotgun, SMG and sniper                                                                     | `OBJ-20261214T163008Z-1-001.zip`                            | User-provided OBJ/MTL models. This archive contains no license text; no additional license is asserted. The FBX and Blender archives contain alternative formats of the same models. |
| Facade, street, terrain, interior and bark textures; furniture and props such as desks, sofas, cash registers, shelves and crates | Poly Haven, fetched by `scripts/fetch-cc0-assets.py`        | CC0; `public/assets/cc0/LICENSE.txt` lists every texture and model                                                                                                                   |
| Audi R8 body, four wheels and textures                                                                                            | `PP SuperCar01 AUDI R8.zip`, Pink Planet Studios            | User-provided model. `General Documentation.pdf` contains import guidance, not a license grant. The Unity package duplicates this vehicle in other colors.                           |

## Vehicles

`npm run assets:vehicles` downloads these models (pinned by SHA-256 in `scripts/vehicle-sources.mjs`) into `Assets_Reference/vehicles/` and converts them in a headless browser: rotated to face forward, scaled to real lengths, merged by material, simplified where heavy, given wheel pivots and a recolorable paint material. `public/assets/vehicles/CREDITS.txt` ships with the game and carries the attribution the CC-BY licenses require.

| Runtime file                                  | Model and author                                                                  | License                                                                                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `audi-r8.glb`                                 | Audi R8, Pink Planet Studios (user-supplied, see above)                           | See above                                                                                                                                    |
| `ferrari.glb`                                 | “Ferrari 458 Italia” by vicent091036, from the three.js examples                  | CC-BY 4.0 as credited by three.js. The original Sketchfab listing is no longer online, so the license could not be re-checked at the source. |
| `f40.glb`                                     | “Ferrari F40” by PuKkBuMXDD, [Poly Pizza](https://poly.pizza/m/RTwim9bhNd)        | CC-BY 3.0                                                                                                                                    |
| `gtr.glb`                                     | “Nissan GTR” by David Sirera, [Poly Pizza](https://poly.pizza/m/a_HKCtYAv2W)      | CC-BY 3.0                                                                                                                                    |
| `rx7.glb`                                     | “Mazda RX-7” by IvOfficial, [Poly Pizza](https://poly.pizza/m/SnIoWlh7S2)         | CC-BY 3.0                                                                                                                                    |
| `muscle.glb`                                  | “2015 Dodge Challenger” by Grzybek, [Poly Pizza](https://poly.pizza/m/1jB8I4t5w4) | CC-BY 3.0                                                                                                                                    |
| `delorean.glb`                                | “DeLorean DMC-12” by David Sirera, [Poly Pizza](https://poly.pizza/m/1uZKezeldGG) | CC-BY 3.0                                                                                                                                    |
| `luxury.glb`                                  | “Rolls Royce” by David Sirera, [Poly Pizza](https://poly.pizza/m/3DtJTlxgO_U)     | CC-BY 3.0                                                                                                                                    |
| `police.glb`                                  | “Policecar” by Poly by Google, [Poly Pizza](https://poly.pizza/m/fNV37KgzlMC)     | CC-BY 3.0                                                                                                                                    |
| `ambulance.glb`                               | “Ambulance” by Poly by Google, [Poly Pizza](https://poly.pizza/m/8NOFImgkI5N)     | CC-BY 3.0                                                                                                                                    |
| `motorcycle.glb`                              | “Motorcycle” by jeremy, [Poly Pizza](https://poly.pizza/m/0lBe-ApqJs4)            | CC-BY 3.0                                                                                                                                    |
| `taxi.glb`, `sedan.glb`, `suv.glb`, `van.glb` | Car Kit by Kenney, via OpenGameArt                                                | CC0                                                                                                                                          |

Car names are used only to label the models; the game is not affiliated with or endorsed by any manufacturer. No freely licensed Bugatti model could be downloaded without an account, so none is included.

The bazooka, brass knuckles, Warden Sword and Dawnbreaker are generated by `src/entities/WeaponModel.ts`; those models are not present in the supplied weapon archive. City buildings, the Solstice Heights houses, terrain, interface graphics and synthesized audio are procedural game content.

## Rebuild runtime assets

With dependencies installed and the original archives present:

```sh
npm run assets:prepare
```

The extraction scripts select runtime content, repair the base character pack's texture aliases, remove unused texture references and strip nonessential animation channels while retaining the original rotation curves and pelvis motion. The animation library's demonstration mesh and root-motion variants are excluded. Runtime retargeting preserves each model's proportions, and the game applies movement through its physics system.

The converters use Three.js loaders/exporters to preserve firearm materials, normalize firearm dimensions around their grips and retain the Audi's four wheel pivots. Temporary conversion sources are removed after a successful conversion. No archive is needed by the deployed game; Vite copies the prepared assets into `dist/assets/`.

## Third-party code

- **Three.js**, MIT — rendering, asset loaders, animation mixers, geometry helpers and post-processing.
- **Vite**, MIT — development server and production build tooling.
- **TypeScript**, Apache-2.0 — compiler.
- **Playwright**, Apache-2.0 — tests.
- **Prettier**, MIT — formatting.

Dependency versions are pinned by `package-lock.json`; installed packages include their license texts. Fonts use the local system font stack.
