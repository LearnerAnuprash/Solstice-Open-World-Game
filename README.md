# SOLSTICE — Bay City

An open-world sandbox built with strict TypeScript, Three.js and Vite. Choose a character, drive along the waterfront, walk into banks, stores and apartments, take jobs from people on the street, rob a vault and lose the police, explore the countryside, or hunt creatures in medieval villages to unlock swords. Sign in to share one city with other players: everyone gets a house in Solstice Heights with their name on it, keeps cars in a garage for good, chats, talks by proximity voice, shares cars (drive, or ride along as a passenger), meets the same traffic and creatures, and runs crew missions together. Without the server it still plays solo.

## Run locally

Requires Node.js 22.12+ and a desktop browser with WebGL 2. Keyboard, mouse and hardware graphics acceleration are recommended.

```sh
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. The main menu builds the city behind it: **ENTER GAME** lights up when it is ready. Choose body, skin, hairstyle, hair color and facial hair in the live character preview (drag it to turn), then click **ENTER BAY CITY**. `npm run dev` plays solo and saves on this device.

The main menu holds only **Enter Game**, **Settings** and the **Privacy Policy**, which rolls up like film credits (scroll, drag or hold the arrow keys to move it faster; Escape goes back). Leaving the world from the pause menu returns here.

For the shared world, accounts and saves, run the game server alongside Vite instead:

```sh
npm run dev:online   # game server on :8787, Vite on :5173 forwarding /api and /ws
```

The page then opens on a sign-in screen. See [Online play](#online-play).

```sh
npm run build
npm run preview
```

For a solo-only deployment, serve the complete `dist/` directory with a static HTTP server. For online play, `npm run build` then `npm start` serves `dist/` and the API from one process (see [Online play](#online-play)). The prepared models in `public/assets/` are copied automatically. Solo play needs no internet connection, API keys or backend. It makes no remote asset or analytics requests. Pedestrian voices use the browser's on-device speech voices, with a synthesized babble fallback. Initial loading includes local character, vehicle, village and monster textures.

## Controls

| Control          | Action                                                         |
| ---------------- | -------------------------------------------------------------- |
| W A S D / arrows | Drive or move on foot                                          |
| Shift            | Nitro while driving; sprint on foot                            |
| Space            | Handbrake in a car; jump on foot; leap at or push off a tree   |
| E                | Enter/exit a vehicle; climb a tree; shop, rob, drill, sleep    |
| Y / N            | Accept or decline a job someone offers you                     |
| Mouse movement   | Look around with pointer capture; drag fallback if unavailable |
| Right mouse held | Aim on foot; use the sniper scope when equipped                |
| Left mouse / F   | Fire or melee attack; also captures the mouse when available   |
| Mouse wheel      | Cycle the weapons you carry; does not change camera distance   |
| 1–9              | The weapons you carry, in order: 1 is always your fists        |
| T                | Reload from your spare rounds                                  |
| C                | Close, far or first-person camera, on foot and in vehicles     |
| H                | Horn; toggle police/ambulance emergency lights                 |
| M                | Start/cancel the Coastline Sprint                              |
| Tab (hold)       | The regional map, for as long as Tab is held                   |
| R                | Return to Ocean Drive; cancel the active race                  |
| Escape           | Release mouse capture / pause menu (settings, controls, exit)  |
| Enter            | Chat (online); `/c` crew, `/w name` whisper, `/help`           |
| P / J            | Player list and crew / co-op job board (online)                |
| V (hold)         | Push to talk, once voice chat is on in the pause menu          |
| G                | Cycle emotes: dance, sit, talk, kneel, crouch                  |

Holding right click is optional: firearms also work from the hip. Aiming tightens spread, slows walking, lowers mouse sensitivity (both are in Settings) and moves the camera over the shoulder. The sniper has a smooth 4× field-of-view scope. Left click fires while right click remains held. Pistols, shotguns, sniper rifles and rockets require separate trigger presses; rifles and SMGs support held automatic fire. Both the camera sight line and muzzle path respect building and terrain cover. Rockets travel before exploding, cause distance-based splash damage and can hurt the player at close range.

Solo, the game pauses when its window loses focus, and the pause menu freezes it. Online the world never stops: the pause menu, panels and map all leave it running. The map is up only while Tab is held and fades when it is let go: move the mouse to pan it, scroll to zoom, right click to mark its middle.

**Weapons cost money.** Everyone starts with $500 and bare fists. The gun shops (one by the police station downtown, one in the village outside Pine Hollow, both on the map) sell brass knuckles ($100), pistol ($350), SMG ($1,200), shotgun ($1,500), assault rifle ($2,200), sniper rifle ($3,500) and bazooka ($6,000). A gun comes with one magazine; spare rounds are sold by the box at the counter, up to a carrying limit. Weapons and rounds are kept between sessions, and respawning at the hospital never refills them. The two swords are still earned by level.

## Characters, creatures and progression

- The playable character and nearby pedestrians use the supplied Quaternius meshes and independently cloned skeletons. The 43-clip Universal Animation Library provides idle, walk, jog, sprint, jump, pistol, reload, punch, sword and death poses. Clips are retargeted to retain body proportions; weapons attach to the animated right hand.
- Health and stamina use thicker, fixed bars in the top-left corner. Walking is 6.5 m/s, sprinting 11 m/s, and aiming 3.2 m/s. Sprinting and jumping consume stamina.
- **Climbing trees:** walk up to a trunk and press E, or run and jump at it to catch hold higher up. W and S climb, A and D move around the trunk. Climbing follows each tree's real trunk and branches. At a broadleaf's fork you climb out along the branch on your side, on hands and knees, until it gets too thin to hold you. E sits you down on the branch (or in a palm's crown), where you rest and can aim and shoot. A pine's whorls work like a ladder and you can rest on them anywhere. A smooth palm is a hard, inchworm climb all the way to the fronds. Hand-over-hand costs stamina, and on a bare trunk your grip gives out when it runs out. E lets go and Space pushes off, and falls hurt as usual. Cacti only prick. Creatures can't reach you up a tree; they wait below. Leaves between the camera and you fade so you can see yourself in the crown, but to everyone else the tree looks the same: a good place to hide.
- Long falls, gunfire, explosions, hostile creatures and being run over cause damage; crashing your own car does not. Death returns you to the nearest hospital after three simulation seconds with health, stamina and ammunition restored. Hospital entrances heal injuries.
- Pine Hollow and Sundust Village use the medieval kit's actual walls, windows, doors, tiled roofs, chimneys, wagons, crates and fences. Repeated surfaces are instanced and share materials/textures.
- Sixteen Imps and Puglins keep to dens around the two villages. Creatures wander, pursue nearby players, telegraph melee attacks, respect building cover and take firearm, melee, rocket and player-vehicle damage. Defeated creatures respawn after at least 45 seconds, only when nobody is within 110 m. Online, the server runs them, so every player meets the same creatures.
- Imp kills award 45 XP; Puglins award 70 XP. Only hostile creature defeats award XP. **Level 2 (100 total XP)** unlocks the Warden Sword; **level 4 (480 total XP)** unlocks the glowing Dawnbreaker. The HUD shows XP, upcoming unlocks and nearby creature health. Village hunting areas are marked on the regional map.
- Appearance, XP/unlocks, graphics/audio preferences, distance and race records persist in local storage. Active races, vehicle positions, ammunition, injuries and individual encounters reset on reload.

## World and vehicles

A **3.04 × 4.48 km region** connects the coastal city to country roads, forests, desert, villages and elevated highlands. Banks, schools, hospitals, houses and towers have different appearances. Civic map markers are H / $ / S.

There are 48 vehicles across 15 models: the Audi R8, Ferrari 458 Italia, Ferrari F40, Nissan GT-R, Mazda RX-7, Dodge Challenger, DeLorean, Rolls-Royce, taxi, sedan, SUV, delivery van, police cruiser, ambulance and a sport bike. Each has its own top speed, acceleration and handling, spinning and steering wheels, and a first-person cabin; paint colors vary per car, police and ambulances keep their liveries and flashing roof lights. Whoever drives or rides sits in their seat, seen through the windows; on the sport bike the rider tucks down over the tank, and a passenger sits on the pillion behind. The models are free downloads (credits in [ASSETS.md](ASSETS.md)); no Bugatti with a clear free license was available, but adding one is a single entry in `scripts/vehicle-sources.mjs`.

The chase camera keeps a fixed distance from the car at any speed and widens its view only slightly, so fast cars no longer shrink into the distance.

The city also has 112 simulated pedestrians, a nearby pool of detailed character models, breakable street furniture, an eight-checkpoint race, minimap, sunset/day/night lighting, engine sounds, shadows, bloom and driving effects. Downtown mixes glass towers, brick walk-ups with storefronts and awnings, a columned bank, a police station, a salvage yard and a gang hangout; the countryside has farms, wind turbines, power lines and dense forest.

Collisions follow what you see. Each car is a rectangle of its model's real length and width (mirrors included) against walls, street furniture, people and other cars, and buildings block exactly at their walls: a car fits any gap wider than itself, and a person walks between parked cars.

## Interiors, crime and missions

- **Walk-in buildings:** Bay City Savings (banking hall, tellers, guard and a vault), three corner stores (Nite Owl Market, Corner Stop 24, Bayside Deli) and The Meridian apartments, your safehouse. Floors, stairs and ceilings are real; the camera tucks under ceilings indoors.
- **Money and stores:** cash is shown at the top right and saved. Buy body armor and a full heal at a store counter for $200, or aim at the clerk to rob the till.
- **Stolen money is only yours once you get away.** Till and vault cash is shown as held (under your cash) until the police lose you; it is gone if you die or are busted first. Mission rewards paid while you are wanted wait the same way.
- **Bank job:** pulling a gun in the bank trips the alarm. Hold **E** at the vault keypad to drill the door open, grab the cash stacks (at most $3,000), then lose the police to keep it.
- **Police:** crimes raise a wanted level of one to five stars. Three cruisers patrol the streets in traffic. Hurting or killing someone on the street is only a police matter if a patrol, a chasing cruiser or an officer sees it (one star for hurting, two for a killing); out of their sight, a third killing within two minutes gets called in. Driving into a police car is one star, taking one off its patrol two. Robberies, shooting at officers and stealing a cruiser in front of them count wherever they happen. Cruisers drive to you and officers get out, shoot back and arrest you if they catch you standing still. Break line of sight to lose them. Being busted or killed costs a share of your cash.
- **Voices and jobs:** pedestrians react out loud with subtitles: greetings, fear when you aim, complaints about your driving. Five contacts around the map pitch jobs: press **Y** to accept or **N** to decline. The jobs are Hot Wheels (steal a Ferrari for Marco), Special Delivery (a timed package run for Dee), Pest Control (clear creatures for Ranger Holt), The Big Score (Vance's bank heist) and Clean Sweep (drive a gang out of Mrs. Alvarez's block). Strangers sometimes ask small timed favors too.
- **Safehouse:** sleep in The Meridian's bed to heal, save and move the clock on (online, see **Shared time** below).
- **Your house:** Solstice Heights, east of downtown along the 140 street, has 24 single-storey houses. Each has a name plate (“MAYA'S HOUSE”), a bed, a wardrobe that changes your hairstyle and a laptop that saves. Only the owner's front door opens.

## Online play

`server/` is the backend: Node 24 runs its TypeScript directly, with no extra dependencies. It stores accounts, sessions and saves in SQLite (`node:sqlite`), serves the API, runs the shared world over WebSocket and, in production, serves `dist/`.

```sh
cp .env.example .env     # optional: port, database path, SMTP for sign-in codes, Google client id, TURN servers
npm run dev:online       # development: server + Vite
npm run build && npm start   # production: one process on PORT (default 8787)
npm run test:server      # accounts, saves, homes, garages, chat, voice, shared cars, traffic, creatures, crews and missions
```

- **Join** with a first name (last name optional), a username, an email and a password. The account is created only once the 6-digit code emailed to that address is entered. Addresses must come from a real mailbox provider (Gmail, Outlook, Yahoo, iCloud, Proton and the other large ones in `shared/email.ts`; `EMAIL_DOMAINS` adds more), so throwaway inboxes such as tempmail or yopmail are refused. One mailbox holds one account: Gmail ignores dots and `+tags`, so `a.na+x@gmail.com` and `ana@googlemail.com` count as `ana@gmail.com`. Usernames are unique regardless of case, and the username is also your name in the world.
- **Sign in** with your email or username and password, then the code emailed to you. Tick _Remember me on this device_ to stay signed in for 30 days; otherwise the session ends with the browser session. After a code is sent, one resend is allowed at once; every code after that waits 1 minute 30 seconds, with at most 8 an hour per mailbox. A code lasts 10 minutes and allows 5 tries. Google sign-in works too once `GOOGLE_CLIENT_ID` is set (create an OAuth “Web application” client and add the site's origin as an authorized JavaScript origin).
- **Email** goes out over SMTP (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`; see `.env.example`). With a Gmail account, use an app password. Without SMTP settings, codes are printed in the server log, which is how development works.
- **Security:** passwords are hashed with scrypt, and codes are stored hashed. Sessions are random tokens stored hashed, in `HttpOnly`, `SameSite=Lax` cookies (`Secure` with `COOKIE_SECURE=1` behind HTTPS). Logins are rate limited per address and per account, state-changing requests must come from the game's own origin, and responses carry a strict Content-Security-Policy. Serve production over HTTPS.
- **Your username is your name in the world** and cannot be changed; first and last names are only kept for our records. Someone who signs in with Google picks a username once, with the same availability check as the sign-up form. Then choose your look and enter. You spawn inside your own house, with your kept cars waiting in the garage next door. Others see your name on your house; its door stays locked to them, and the server sends intruders back outside.
- **Saving happens only at home:** use the laptop on your desk. Cash, XP, missions, records and your look are saved to your account (garage cars save themselves). Progress since your last save is lost if you leave without saving. The server rejects saves made outside your house and caps money a modified client could invent.
- **Shared world:** up to 16 players per world; more open new worlds. Everyone sees each other's characters, cars, gunfire and emotes. Player damage is off in Solstice Heights and for anyone in passive mode (pause menu).
- **Garage:** every house has a three-bay garage. Drive any car into an empty bay and press E to keep it: it is saved to your account at once and never lost. Kept cars wait in their bays whenever you are online, for everyone to see. Only you and your crew can drive them; anyone can ride along. The keypad by the garage brings back a car you left somewhere, or scraps one to free its bay.
- **Shared cars:** any car a player gets into becomes shared. Everyone sees it driven, turning and tilting on slopes, and it stays parked where it was left (until its owner logs off). Press E to drive or Q to ride along as a passenger (three seats in a car, one on a bike); whoever takes the wheel drives everyone inside. Each player keeps up to three shared cars besides the garage; older empty ones are taken away (a street car goes back to the street).
- **Shared time:** online, the time of day belongs to the world, not to one player. Sleeping heals you at once, but the clock moves on (golden hour, then midnight, then daylight) only once everyone in the world is in bed; until then your prompt says whom the world is waiting for, and the others hear that you went to bed. Getting up, walking away, dying or driving off takes you out of bed. The pause menu's atmosphere setting is for solo play.
- **Shared streets:** the server drives the city's traffic and runs the village creatures, and sends each player the ones near them, so everyone sees the same cars and creatures in the same places. Traffic brakes for any player in its way; a creature hunts whoever walks into its den, and a blow from any player counts (the xp goes to whoever fells it). Pedestrians walk on a clock the server shares; hits, scares and conversations are shared with players nearby, and the hurt recover after a minute. Players also see the police chasing anyone within 450 m: cruisers with lights and officers on foot.
- **Chat:** press Enter. Messages go to the whole world, `/c` to your crew, `/w name` to one player. Chat is rate limited and stripped of markup.
- **Proximity voice:** on by default. Everyone hears players nearby without a microphone; hold V to talk (the first press asks for the microphone), or choose open microphone, listen only or off in the pause menu. The server only pairs players within 45 m and drops them beyond 55 m; voices are positioned in 3D and fade out with distance, so far-away players are never heard. Audio flows peer to peer over WebRTC; for players behind strict networks (common on mobile data), set `TURN_URLS` and `TURN_SECRET` for a coturn relay and the server hands each player short-lived relay credentials. The AWS deployment below sets this up. Mute anyone from the player list.
- **Crews and crew missions:** invite players from the player list (P) and accept with Y. Crews see orange ★ markers on the map; meet at one and press E to start. Each mission is a story in phases that the server checks from where everyone is, which seat they are in and what they defeat:
  - _The Getaway_: hold Solstice Bank while the vault is cracked with the alarm ringing, pile into one getaway car (one drives, the rest ride along) and lose the heat at the old pier.
  - _Gold Rush_: drive alongside an armored truck circling Eastside until it is forced off the road, crack it on foot, then carry the gold to the barn at Golden Meadows. If the carrier goes down, the gold drops where they fell.
  - _Hold Pine Hollow_: three waves of creatures that keep pouring over the village edge. Nobody leaves the village.
  - _Kings' Ransom_: take down every Purple King on their lot, crack their stash and protect whoever carries it to The Meridian.
    The J panel describes each mission and can put its marker on your map. If anyone in the crew goes down, the mission fails for everyone. Everyone who finishes is paid, once the police have lost them; a crewmate who dies before then loses their cut.
- **Maps:** the minimap turns with you, so the road ahead is always up. Hold Tab for the big map: the mouse moves it, the wheel zooms, and a right click marks its middle (right-click the marker again to remove it). A line along the roads leads to your marker, or to your mission when there is no marker, and updates as you move.
- **Riding along** is smooth: other players' positions are replayed from the time they were sent, not the time they arrived, so a passenger sees the car move as the driver drove it.
- **Also:** send money to other players, a leaderboard of saved progress, join/leave notices, name tags that show who is speaking, and crewmates highlighted on the map.

## Deploying to AWS

`deploy/aws/solstice.yaml` is a CloudFormation stack sized for about 15–30 players at once, and `scripts/deploy-aws.mjs` drives it with the AWS CLI:

- **One ARM server** (EC2 t4g.small: 2 vCPUs, 2 GB) runs the game server and the coturn voice relay. It has no SSH port. It is managed through Systems Manager, takes security updates automatically, and uses standard CPU credits, so a busy spell slows it down instead of adding charges.
- **CloudFront** in front gives a free HTTPS address (`https://d….cloudfront.net`), and the game's own domain once one is set up (below). Browsers only allow the microphone on HTTPS. CloudFront also carries the WebSocket and caches the game's models at locations near players. The server accepts traffic only from CloudFront.
- **Saves** live on a separate encrypted disk with nightly snapshots (the last 7 are kept). The disk is snapshotted again if the stack is ever deleted.

```sh
aws login --profile solstice --region <region>   # sign in (any profile name; see AWS_PROFILE)
npm run deploy:infra    # create the stack (CloudFront takes 5–15 min)
npm run deploy          # build, upload and switch the server to this release
npm run deploy:status   # address and health
npm run deploy:mail     # send the SMTP settings for sign-in codes to the server
npm run deploy:infra -- --instance-type t4g.medium   # resize later (about a minute of downtime)
npm run deploy:infra -- --domain solstice.social     # serve the game at its own domain
npm run deploy:mail -- --ses                         # send sign-in codes as noreply@ that domain
```

**The domain** (`solstice.social`) is served by Route 53. `--domain` finds the domain's hosted zone, or makes one and prints its nameservers to enter at the registrar. It then requests a free certificate for the domain and `www` in us-east-1 (the only region CloudFront takes them from), adds its validation records and waits until it is issued. That happens once the registrar's nameservers point at Route 53. Then the stack adds the domain to CloudFront, points the apex and `www` at it and redirects `www` to the apex. The hosted zone is not part of the stack, so the nameservers stay the same even if the stack is rebuilt. It costs $0.50 a month. The `d….cloudfront.net` address keeps working. Later `deploy:infra` runs keep the domain. The next `npm run deploy` makes the domain the server's site origin. Add `https://solstice.social` to the Google OAuth client's authorized JavaScript origins.

**Sending as noreply@solstice.social:** the same stack update sets up Amazon SES for the domain: DKIM signing, a `mail.` MAIL FROM subdomain for SPF, and a DMARC record. It also makes an IAM user that may only send from `noreply@`. SES verifies the domain from those DNS records on its own, usually within the hour. `npm run deploy:mail -- --ses` then makes a new key for that user and turns it into the SES SMTP password on your machine. It checks the password with SES's mailbox simulator and sends the settings to the server like the plain `deploy:mail` does, then deletes the user's older keys. Run it again to rotate the key. A new AWS account starts in the SES sandbox, which delivers only to addresses verified in SES (200 a day). Request production access once (SES console → Account dashboard) before players sign up.

**Email for sign-in codes:** put `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` in `.env` (or the environment) and run `npm run deploy:mail`. It writes them to `/etc/solstice/mail.env` on the server, readable only by root and the game, and restarts the game server; releases leave that file alone. Until it is run, the server prints codes in its log (`journalctl -u solstice`) and players cannot receive them. The settings pass through a Systems Manager command, so anyone with access to this AWS account's command history could read them.

`SOLSTICE_REGION` picks the region (default `ap-south-1`, Mumbai, close to the players in India). Set `GOOGLE_CLIENT_ID` when running `npm run deploy` to turn on Google sign-in, and add the game's address (the domain, and the CloudFront address if players still use it) to the OAuth client's authorized JavaScript origins. Every deploy re-applies `deploy/aws/bootstrap.sh` on the server, which installs Node and coturn, writes the configuration and keeps the last three releases. The voice relay's secret is generated on the server and never leaves it.

Cost in Mumbai is about $0.44 a day: the server about $0.27, its public IP $0.12, disks and backups about $0.05. CloudFront and data transfer at this scale stay within AWS's always-free allowances. Each 16-player world needs little CPU, so `t4g.medium` comfortably holds several worlds. Running more than one server would need a shared database instead of SQLite.

### CI and automatic deploys

- **Checks** (`.github/workflows/ci.yml`) run on every pull request and every push to `staging`: formatting, types, the build, `npm run test:server` and `npm run test:systems`. The browser tests (`npm test`) drive the full game in Chrome and stay a local step.
- **Deploys** (`.github/workflows/deploy.yml`) run on every push to `production`: the same checks, then the same release as `npm run deploy`. Merging `staging` into `production` ships the game. A release can also be re-run from the Actions tab.

GitHub Actions signs in to AWS without stored keys. The stack's `DeployRole` trusts only jobs in this repository's `production` environment, and it can only upload a release, run it on this server and refresh CloudFront. Setup, done once:

1. `npm run deploy:infra` creates the role. For a fork, first set `GitHubSubjectPrefix` in `deploy/aws/solstice.yaml` to the `sub_claim_prefix` that `gh api repos/OWNER/REPO/actions/oidc/customization/sub` shows.
2. In the GitHub repository settings, create the `production` environment, allow only the `production` branch to deploy to it, and add the environment variable `AWS_DEPLOY_ROLE_ARN` set to the stack's `DeployRoleArn` output. Add `GOOGLE_CLIENT_ID` there too if you use Google sign-in; without it the server keeps its current setting.

## Assets

See [ASSETS.md](ASSETS.md) for model sources and included license texts. The original archives are not committed; to reproduce the prepared runtime content, place them in `Assets_Reference/` and run:

```sh
npm run assets:prepare
npm run assets:vehicles   # downloads the free car models, checks their hashes and converts them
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
npm run test:server    # Backend: accounts, saves, homes, chat, voice pairing, co-op
npm test              # Browser gameplay plus system tests
```

Browser tests require Chromium (`npx playwright install chromium`) or `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, and permission to start the local Vite server. They use Low graphics. In development only, `window.solstice.getState()` exposes a read-only diagnostic snapshot.

`Game` coordinates a fixed 60 Hz simulation. `server/` holds the backend (`index.ts` HTTP and sessions, `auth.ts`, `db.ts`, `world.ts` for the shared world, `coop.ts` for jobs, `websocket.ts`); `shared/` holds the message protocol and house layout used by both sides; `src/net/` and `src/ui/Social.ts` are the client side. `ReferenceAssets` loads shared models; `RigAnimator` retargets and blends library clips; `Avatar` owns cloned skeletons, appearance and weapon sockets. `Combat`, `Monsters` and `Progression` own shooting, encounters and rewards. `City`, `Terrain` and `MedievalVillage` build scenery and collision geometry. `HUD` and `Minimap` display gameplay state.
