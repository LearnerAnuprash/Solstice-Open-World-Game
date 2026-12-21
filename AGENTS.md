# Solstice: Bay City, technical guide

How the game works, how it is built and how it is deployed. [README.md](README.md) is the short introduction for players: screenshots, controls and the Patreon link, in English, Chinese, Nepali, Spanish and French. When a control changes, change it in all five languages there, and keep that file free of em dashes.

Solstice is an open-world sandbox built with strict TypeScript, Three.js and Vite. Choose a character, drive along the waterfront, walk into banks, stores and apartments, take jobs from people on the street, rob a vault and lose the police, explore the countryside, or hunt creatures in medieval villages to unlock swords. Sign in to share one city with other players: progress saves itself to your account as you play, and everyone chats, talks by voice (to their crew anywhere, to others nearby), shares cars (drive, or ride along as a passenger), meets the same traffic and creatures, and runs crew missions together. Without the server it still plays solo.

## Run locally

Requires Node.js 22.12+ and a desktop browser with WebGL 2. Keyboard, mouse and hardware graphics acceleration are recommended.

```sh
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. The main menu builds the city behind it: **ENTER GAME** lights up when it is ready. Choose body, skin, hairstyle, hair color and facial hair in the live character preview (drag it to turn), then click **ENTER BAY CITY**. `npm run dev` plays solo and saves on this device. Online, the look is chosen once, the first time you play, and kept with your account; clothes are bought at the clothes shop.

The main menu holds **Enter Game**, **Settings**, the **Credits** and the **Privacy Policy**, and a note from the developer with a **Star on GitHub** button and a link to support the game on [Patreon](https://www.patreon.com/c/anuprash). The credits and the privacy policy roll up like film credits (scroll, drag or hold the arrow keys to move them faster; Escape goes back). Leaving the world from the pause menu returns here.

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

## Fighting, weapons, clothes and the lab

The table of controls is in [README.md](README.md); the keys are bound in `src/core/Input.ts`.

Swords and fists fight in timed blows played from the Universal Animation Library. A blow lands at its moment in the swing, across its arc: a sword's slash catches everyone in front of it, its thrust reaches further but only the nearest, and the combo runs slash, thrust, cleave (fists: jab, cross) for as long as the button is held. Each blow steps into the target and costs stamina; swung tired, blows are slower and weaker. Right click raises the guard, which turns blades, fists and bites from ahead at a cost in stamina and gives way when it runs out. X dives into a roll that no blade can touch for most of its length. Blows taken make the player flinch, and landed ones hold for a beat and jolt the camera. At ease a sword is carried point down; after a fight the player stays in a guard stance for a few seconds.

Holding right click is optional: firearms also work from the hip. Aiming tightens spread, slows walking, lowers mouse sensitivity (both are in Settings) and moves the camera over the shoulder. The sniper has a smooth 4× field-of-view scope. Left click fires while right click remains held. Pistols, shotguns, sniper rifles and rockets require separate trigger presses; rifles and SMGs support held automatic fire. Both the camera sight line and muzzle path respect building and terrain cover. Every hit shows: blood is thrown the way the blow, bullet or car was going, marks the ground, and pools under the dead; blades, fists, bullets and cars each have their own sound. Rockets travel before exploding, cause distance-based splash damage and can hurt the player at close range.

Solo, the game pauses when its window loses focus, and the pause menu freezes it. Online the world never stops: the pause menu, panels and map all leave it running. The map is up only while Tab is held and fades when it is let go: move the mouse to pan it, scroll to zoom, right click to mark its middle.

**Weapons cost money.** Everyone starts with $500 and bare fists. The gun shops (one by the police station downtown, one in the village outside Pine Hollow, both on the map) sell guns empty, ammunition by the magazine, and a kit of the gun with two magazines for less:

| Weapon         | Gun only | 1 magazine | 2 magazines |  Gun + 2 magazines |
| -------------- | -------: | ---------: | ----------: | -----------------: |
| Brass knuckles |     $100 |       none |        none |               none |
| Pistol         |     $400 |   $55 (12) |   $100 (24) |    $450 (save $50) |
| SMG            |   $1,200 |   $90 (40) |   $160 (80) |  $1,280 (save $80) |
| Shotgun        |   $1,500 |    $70 (6) |   $125 (12) |  $1,565 (save $60) |
| Assault rifle  |   $2,200 |  $110 (30) |   $200 (60) | $2,300 (save $100) |
| Sniper rifle   |   $3,500 |   $150 (5) |   $270 (10) | $3,635 (save $135) |
| Bazooka        |   $6,000 |   $400 (1) |    $720 (2) | $6,360 (save $360) |

Rounds are in brackets. Two magazines cost 10% less than two bought one at a time, and in a kit they are half price. Bought rounds fill the gun first; the rest are spare, up to a carrying limit, and near that limit a pack sells only the rounds that fit, for their share of the price. Weapons and rounds are kept between sessions, and respawning at the hospital never refills them. The two swords are still earned by level.

**Clothes.** Characters wear the modular outfit pack's real garments, fitted to both bodies: the cloth stands off the skin and spans the hollows between muscles, follows the body as it moves, and the skin beneath is hidden only where every pose keeps it covered. Three outfits are everyone's from the start (Linen Tunic, Harbour Denim, Black Scout) and are offered in the character creator. **Threads & Co.**, the clothes shop downtown (the T-shirt on the map), shows the rest on mannequins in its windows and on its floor: Olive Fatigues ($300), Wanderer ($750), Desert Scout ($1,200), Lab Coat ($1,500), Woodland Ranger ($2,000), Golden Warden ($3,500) and Nightstalker ($5,000). At the counter, pick one to try it on (the camera turns to show you), and buy it with money you have earned. Bought outfits are yours from then on: the shop's rack lists them, with the three starters, to put on again whenever you visit. Offline they are kept at once; online they are kept with the next autosave, and the server checks that every outfit worn was paid for.

**Krosto Labs.** In Eastside (the flask on the map) Dr. Krosto, a silver-haired chemist in a lab coat and round glasses, works through his day in a white-tiled lab furnished from the Sci-Fi Essentials Kit. He mixes coloured chemicals at his bench, pouring from a test tube into a bubbling beaker and holding the flask up to the light until it goes off in a puff, works in the fume hood, mutters at his whiteboard, and sits down to his pizza: bite, chew, and a fresh slice from the box. His hands reach for the actual beaker, box and his own mouth (two-joint IK on top of the animation library's clips), so the gestures fit where things stand. He greets visitors, talks when you press E beside him, and ducks for cover if a gun is pointed at him. Missions with him come later.

## Characters, creatures and progression

- The playable character and nearby pedestrians use the supplied Quaternius meshes and independently cloned skeletons. The 43-clip Universal Animation Library provides idle, walk, jog, sprint, jump, pistol, reload, punch, sword and death poses. Clips are retargeted to retain body proportions; weapons attach to the animated right hand.
- Health and stamina use thicker, fixed bars in the top-left corner. Walking is 6.5 m/s, sprinting 11 m/s, and aiming 3.2 m/s. Sprinting and jumping consume stamina.
- **Climbing trees:** walk up to a trunk and press E, or run and jump at it to catch hold higher up. W and S climb, A and D move around the trunk. Climbing follows each tree's real trunk and branches. At a broadleaf's fork you climb out along the branch on your side, on hands and knees, until it gets too thin to hold you. E sits you down on the branch (or in a palm's crown), where you rest and can aim and shoot. A pine's whorls work like a ladder and you can rest on them anywhere. A smooth palm is a hard, inchworm climb all the way to the fronds. Hand-over-hand costs stamina, and on a bare trunk your grip gives out when it runs out. E lets go and Space pushes off, and falls hurt as usual. Cacti only prick. Creatures can't reach you up a tree; they wait below. Leaves between the camera and you fade so you can see yourself in the crown, but to everyone else the tree looks the same: a good place to hide.
- Long falls, gunfire, explosions, hostile creatures, being run over and jumping out of a fast car cause damage; crashing your own car does not. Death returns you to the nearest hospital after three simulation seconds with health, stamina and ammunition restored. Hospital entrances heal injuries.
- Pine Hollow and Sundust Village use the medieval kit's actual walls, windows, doors, tiled roofs, chimneys, wagons, crates and fences. Repeated surfaces are instanced and share materials/textures.
- Sixteen Imps and Puglins keep to dens around the two villages. Creatures wander, pursue nearby players, telegraph melee attacks, respect building cover and take firearm, melee, rocket and player-vehicle damage. Defeated creatures respawn after at least 45 seconds, only when nobody is within 110 m. Online, the server runs them, so every player meets the same creatures.
- Imp kills award 45 XP; Puglins award 70 XP. Only hostile creature defeats award XP. **Level 2 (100 total XP)** unlocks the Warden Sword; **level 4 (480 total XP)** unlocks the glowing Dawnbreaker. The HUD shows XP, upcoming unlocks and nearby creature health. Village hunting areas are marked on the regional map.
- Appearance, XP/unlocks, graphics/audio preferences, distance and the solo clock persist in local storage. Vehicle positions, injuries and individual encounters reset on reload.

## World and vehicles

A **4.5 × 6.7 km region** connects the coastal city to country roads, forests, desert, villages and elevated highlands, and beyond them to mountains: the snow-capped **Kestrel Peaks** to the north (peaks over 400 m, snow from 330 m), the **Ironspine Range** to the east, and the buttes of **Red Mesa** and the **Southern Downs** to the south. Three graded mountain roads climb them: the Kestrel Pass, up a valley and round a hairpin to the **Kestrel Lookout** at the top; the Ironspine road; and the Red Mesa road. Pines thin out toward the tree line, with scree and boulders above it. Banks, schools, hospitals, houses and towers have different appearances. The maps mark the major places with a drawn icon of their own: a cross for hospitals, a columned front for the bank, a badge for police, a crosshair for gun shops, a slice for the pizzeria, the clothes shop, the lab, safehouses, the creature villages, the Kestrel Lookout, the Hollis Creek cabin and the Ember Ridge lookout tower. Ladders and roof stairs are left off the map, for players to find. Holding Tab shows the legend.

There are 48 vehicles of 17 kinds: eight sports, muscle and luxury cars under made-up names (the Varenne Axis, Corsetti Vela and Fulmine, Kazeyama Arashi and Kitsune, Hargrove Bruiser, Halden Inox and Ashcombe Embassy), plus a taxi, sedan, compact, coupe, SUV, delivery van, police cruiser, ambulance and a sport bike. Each has its own top speed, acceleration and handling, spinning and steering wheels, and a first-person cabin; paint colors vary per car, police and ambulances keep their liveries and flashing roof lights. Whoever drives or rides sits in their seat, seen through the windows; on the sport bike the rider tucks down over the tank, and a passenger sits on the pillion behind. The models are free downloads (credits in [ASSETS.md](ASSETS.md) and on the in-game Credits screen). Their authors titled them after real cars, but carmakers' names are trademarks, so the game shows only fictional makers and models. Adding a car is a single entry in `scripts/vehicle-sources.mjs`, plus a made-up name in `src/entities/VehicleTypes.ts`.

**Getting in and out** is acted out. E walks you round to the driver's door, opens it (the doors are cut out of each model's own bodywork as you come near), and sits you down; Q does the same on the passenger's side. Every car in traffic has someone at the wheel. Stand in its way until it stops, press E, and you drag the driver out onto the road first: most get up angry, some run. E while rolling slowly pulls up and gets out; above 6 m/s (22 km/h) you jump, roll along the road and get up, hurt from about 30 km/h and more the faster you went, up to killed. The car keeps its momentum, rolls on under the same physics and can still hit people until it stops.

The chase camera keeps a fixed distance from the car at any speed and widens its view only slightly, so fast cars no longer shrink into the distance.

The city also has 112 simulated pedestrians, a nearby pool of detailed character models, breakable street furniture, a minimap, a day-night cycle, engine sounds, shadows, bloom and driving effects. Downtown is fewer, larger buildings with room between them: glass towers, brick walk-ups with fire escapes, Art Deco corners, offices and warehouses along the main streets, with rows of photo-textured townhouses (the street round the supplied Pizzeria pack's shop) on the side streets, and plazas, gardens, courts and car parks in between; a columned bank, a police station, a salvage yard and a gang hangout. The countryside has farms, wind turbines, power lines and dense forest, and the supplied Vegetation pack's trees, rocks, logs and brush are scattered by biome across the meadows, forests and mountains (snow-laden above the snow line), drawn as one batch per material with lighter builds at a distance.

Collisions follow what you see. Each car is a rectangle of its model's real length and width (mirrors included) against walls, street furniture, people and other cars, and buildings block exactly at their walls: a car fits any gap wider than itself, and a person walks between parked cars.

## Interiors, crime and missions

- **People on the street fight back.** A car throws whoever it hits by its speed: a nudge only knocks them down and they get up, a fast hit sends them over the bonnet. Anyone you hurt comes after you with their fists, and the four in ten who carry a pistol draw it. Everyone has $10 to $12 on them. Cash and pistols (12 rounds) fall where the dead lie, dead officers' pistols too; walk over them to pick them up within two minutes.
- **Shopkeepers, tellers and contacts who die are replaced** after about a minute and a half, out of your sight if possible.
- **Walk-in buildings:** Bay City Savings (banking hall, tellers, guard and a vault), three corner stores (Nite Owl Market, Corner Stop 24, Bayside Deli), two gun shops, the Threads & Co. clothes shop, the Slice of the Bay pizzeria (a slice is $12 and restores 40 health), Krosto Labs and The Meridian apartments, your safehouse. Floors, stairs and ceilings are real; the camera tucks under ceilings indoors. Doorways have level thresholds, so you walk in without jumping.
- **A house of your own:** sixteen furnished two-storey houses line the avenue in Solstice Heights, each with a FOR SALE board by the pavement. Walk up to the board and press **E** twice to buy one for **$50,000**; the board then carries your name, the front door opens for you alone, and the bed upstairs restores your health. One house per player: online the server checks the price and the lot, saves the sale and tells everyone who bought it.
- **Out in the wilds:** the Hollis Creek cabin in the southern meadows (a bed to rest in by the stove) and the Ember Ridge lookout, a fire tower in the eastern forest: climb its stairs for the view.
- **Up to the roofs:** every downtown building has a way onto its roof. Walk-ups have fire escapes: pull down the drop ladder, climb the stairs landing by landing, and take the ladder over the parapet. Art Deco blocks and warehouses have caged service ladders up the side; glass towers have one up to the podium roof. Offices and towers have a stair door marked ROOF on the side street: press E at it to come out at the top. Roofs have parapets, AC units, water tanks and stair huts to stand on. On a ladder, W and S climb, Shift hurries (and tires you faster), E lets go and Space pushes off. Ladders and roof stairs are not on the map: look for them.
- **Money and stores:** cash is shown at the top right and saved. Buy body armor and a full heal at a store counter for $200, or aim at the clerk to rob the till.
- **Stolen money is only yours once you get away.** Till and vault cash is shown as held (under your cash) until the police lose you; it is gone if you die or are busted first. Mission rewards paid while you are wanted wait the same way.
- **Bank job (solo):** online the vault is a job for a crew of three, _The Getaway_ below. Pulling a gun in the bank trips the alarm. Hold **E** at the vault keypad to drill the door open, grab the cash stacks (at most $3,000), then lose the police to keep it.
- **Police:** crimes raise a wanted level of one to five stars. Three cruisers patrol the streets in traffic. Hurting or killing someone on the street is only a police matter if a patrol, a chasing cruiser or an officer sees it (one star for hurting, two for a killing); out of their sight, a third killing within two minutes gets called in. Driving into a police car is one star, taking one off its patrol two. Robberies, shooting at officers and stealing a cruiser in front of them count wherever they happen. Cruisers drive to you and officers get out, shoot back and arrest you if they catch you standing still. Break line of sight to lose them. Being busted or killed costs a share of your cash.
- **Voices and jobs:** pedestrians react out loud with subtitles: greetings, fear when you aim, complaints about your driving. Five contacts around the map pitch jobs: press **Y** to accept or **N** to decline. The jobs are Repo Job (steal a red sports car for Marco), Special Delivery (a timed package run for Dee), Pest Control (clear creatures for Ranger Holt), The Big Score (Vance's bank heist, solo only: online he sends you to find a crew) and Clean Sweep (drive a gang of six armed Purple Kings out of Mrs. Alvarez's block; online everyone sees and can fight the same six). Strangers sometimes ask small timed favors too.
- **Safehouse:** rest in The Meridian's bed to heal. In solo play you sleep until 07:00.
- **Clock:** the time shows on the radar. A day lasts 48 real minutes: daylight from 05:12 to 20:48 (65% of it) and night the rest (35%), with dawn and golden hour blending between them. In solo play the clock stops while paused, and the pause menu's time setting jumps to day, golden hour or night. Online, see **Shared time** below.
- **Solstice Heights**, east of downtown along the 140 street, is cleared ground for now, kept for houses players will be able to buy.

## Online play

`server/` is the backend: Node 24 runs its TypeScript directly, with no extra dependencies. It stores accounts, sessions and saves in SQLite (`node:sqlite`), serves the API, runs the shared world over WebSocket and, in production, serves `dist/`.

```sh
cp .env.example .env     # optional: port, database path, SMTP for sign-in codes, Google client id, TURN servers
npm run dev:online       # development: server + Vite
npm run build && npm start   # production: one process on PORT (default 8787)
npm run test:server      # accounts, visitors, saves, the clock, the admin side, chat, voice, shared cars, traffic, creatures, crews and missions
```

- **Join** with a first name (last name optional), a username, an email and a password. The account is created only once the 6-digit code emailed to that address is entered. Addresses must come from a real mailbox provider (Gmail, Outlook, Yahoo, iCloud, Proton and the other large ones in `shared/email.ts`; `EMAIL_DOMAINS` adds more), so throwaway inboxes such as tempmail or yopmail are refused. One mailbox holds one account: Gmail ignores dots and `+tags`, so `a.na+x@gmail.com` and `ana@googlemail.com` count as `ana@gmail.com`. Usernames are unique regardless of case, and the username is also your name in the world.
- **Sign in** with your email or username and password, then the code emailed to you. Tick _Remember me on this device_ to stay signed in for 30 days; otherwise the session ends with the browser session. After a code is sent, one resend is allowed at once; every code after that waits 1 minute 30 seconds, with at most 8 an hour per mailbox. A code lasts 10 minutes and allows 5 tries. Google sign-in works too once `GOOGLE_CLIENT_ID` is set (create an OAuth “Web application” client and add the site's origin as an authorized JavaScript origin).
- **Email** goes out over SMTP (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`; see `.env.example`). With a Gmail account, use an app password. Without SMTP settings, codes are printed in the server log, which is how development works.
- **Security:** passwords are hashed with scrypt, and codes are stored hashed. Sessions are random tokens stored hashed, in `HttpOnly`, `SameSite=Lax` cookies (`Secure` with `COOKIE_SECURE=1` behind HTTPS). Logins are rate limited per address and per account, state-changing requests must come from the game's own origin, and responses carry a strict Content-Security-Policy. Serve production over HTTPS.
- **Visitors:** the sign-in screen and the main menu show, top right, how many browsers have opened the game. Each counts once: a cookie that only says so (`solstice_visited`, sent only to `/api/visit` and renewed for 400 days on every visit) remembers it, and the server keeps just a number per day, nothing about who came. Crawlers, headless browsers and scripts are not counted, one address adds at most 60 new visitors an hour, and other sites cannot add to it. Without a game server there is no count, so solo play shows none.
- **Your username is your name in the world** and cannot be changed; first and last names are only kept for our records. Someone who signs in with Google picks a username once, with the same availability check as the sign-up form. The first time you play, choose your look: it stays with your account, and clothes are changed by buying them at Threads & Co. Everyone starts on Ocean Drive, beside a car.
- **Progress saves itself:** cash, XP, missions, weapons and rounds, outfits and records are saved to your account as you play. A save goes out within a second of earning or spending money or finishing a mission, every ten seconds or so while anything else has changed, and when you leave or close the page, so you carry on where you left off. The server caps money a modified client could invent and checks that weapons and outfits were paid for.
- **Shared world:** up to 16 players per world; more open new worlds. Everyone sees each other's characters, cars, gunfire and emotes. Player damage is off in Solstice Heights and for anyone in passive mode (pause menu).
- **Shared cars:** any car a player gets into becomes shared. Everyone sees it driven, turning and tilting on slopes, and it stays parked where it was left (until its owner logs off). Press E to drive or Q to ride along as a passenger (three seats in a car, one on a bike); whoever takes the wheel drives everyone inside. Each player keeps up to three shared cars; older empty ones are taken away (a street car goes back to the street).
- **Shared time:** online, the clock belongs to the world, not to one player. Every world shows the same hour, counted from a fixed moment, so it runs on while nobody is playing and through server restarts. Pausing does not stop it, beds only heal, and the pause menu's time setting is for solo play.
- **Shared streets:** the server drives the city's traffic and runs the village creatures, and sends each player the ones near them, so everyone sees the same cars and creatures in the same places. Traffic brakes for any player in its way; a creature hunts whoever walks into its den, and a blow from any player counts (the xp goes to whoever fells it). Pedestrians walk on a clock the server shares; hits, scares, fights and conversations are shared with players nearby, and the hurt recover after a minute. What the dead drop, the shopkeepers who are down, cars rolling on without a driver, people being thrown, and doors being opened are the same for everyone too: whoever reaches a drop first gets it. Officers chasing another player can be shot, and that player's game takes the damage. Players also see the police chasing anyone within 450 m: cruisers with lights and officers on foot.
- **Chat:** press Enter. Messages go to the whole world, `/c` to your crew, `/w name` to one player. Chat is rate limited and stripped of markup.
- **Voice:** on by default. Everyone hears their crew and players nearby without a microphone; hold V to talk (the first press asks for the microphone), or choose open microphone, listen only or off in the pause menu. A crew hears each other in full wherever they are in the world. Anyone else has to be close: the server pairs players within 45 m and drops them beyond 55 m, and their voices fade out with distance, so strangers far away are never heard. Voices are positioned in 3D, and a link that fails is made again. Audio flows peer to peer over WebRTC; for players behind strict networks (common on mobile data), set `TURN_URLS` and `TURN_SECRET` for a coturn relay and the server hands each player short-lived relay credentials. The AWS deployment below sets this up. Mute anyone from the player list.
- **Crews and crew missions:** invite players from the player list (P) and accept with Y. Crews see orange ★ markers on the map; meet at one and press E to start. Each mission is a story in phases that the server checks from where everyone is, which seat they are in and what they defeat:
  - _The Getaway_: takes a crew of three or more. There is one vault, the same for everyone. One of you holds E at its keypad to drill (28 seconds; anyone can take over) while the rest cover them: one guard more than there are robbers, and more come running at a third and two thirds of the way. Clear out the six stacks, pile into one getaway car (one drives, the rest ride along) and lose the heat at the old pier. It pays $1,000 a head from one pot, once nobody in the crew is wanted any more. If anyone goes down before that, nobody is paid.
  - _Gold Rush_: drive alongside an armored truck circling Eastside until it is forced off the road, crack it on foot, then carry the gold to the barn at Golden Meadows. If the carrier goes down, the gold drops where they fell.
  - _Hold Pine Hollow_: three waves of creatures that keep pouring over the village edge. Nobody leaves the village.
  - _Kings' Ransom_: take down every Purple King on their lot (six, and two more for each of you, all armed and shooting at the whole crew), crack their stash and protect whoever carries it to The Meridian.
    The J panel describes each mission and can put its marker on your map. If anyone in the crew goes down, the mission fails for everyone. Everyone who finishes is paid, once the police have lost them; a crewmate who dies before then loses their cut (after _The Getaway_, everyone's).
- **Maps:** the minimap turns with you, so the road ahead is always up. The big map shades the land by height, with snow on the peaks, and draws each major place with its own icon; the legend lists them. Hold Tab for the big map: the mouse moves it, the wheel zooms, and a right click marks its middle (right-click the marker again to remove it). A line along the roads leads to your marker, or to your mission when there is no marker, and updates as you move.
- **Riding along** is smooth: other players' positions are replayed from the time they were sent, not the time they arrived, so a passenger sees the car move as the driver drove it.
- **Also:** send money to other players, a leaderboard of saved progress, join/leave notices, name tags that show who is speaking, and crewmates highlighted on the map.

## Admin

The admin side is separate from the game: nothing in the game links to it, it has its own password, sessions and cookie, and its pages ask search engines not to index them. Go to **`/admin/login`** (in development, http://127.0.0.1:5173/admin/login with `npm run dev:online`) and sign in with the admin password. The dashboard at `/admin` shows:

- **Overview:** players online now (and the peak since the server started), accounts with a live session, total accounts and new ones today and this week, players active today and this week, total and average time played, and blocked accounts. It refreshes every 15 seconds.
- **Sign-ups** for the last 14 days, as a chart with a table view; **worlds** and how full each is; and the **countries** players come from.
- **Players**, 25 to a page by cursor, to search by username, name or email, filter by online, offline or blocked, and sort by last seen, time played, newest or name. Each row shows the player's status (online and in which world, or when they were last seen), country, time played, visits, when they joined, XP and cash.
- **Block** a player, with a reason: they are taken out of the world at once, signed out everywhere, and refused at sign-in (by password, code or Google) until they are unblocked from the same list.
- **Change the admin password.** Changing it ends every other admin sign-in.

**The first password** is seeded on the server's first start: from `ADMIN_PASSWORD` in `.env` (or the environment) when set, otherwise a random one printed once in the server log. It is only a seed; once one is stored, `ADMIN_PASSWORD` is ignored, and the dashboard asks you to choose your own. A lost password is replaced with `npm run admin:password` (local server; it prints a new random one) or `npm run deploy:admin` (the AWS server, below). Either ends every admin sign-in. Admin sign-in allows 10 tries per address every 15 minutes. Admin sessions last 12 hours.

**Time played** counts time in the shared world, from joining to leaving. **Country** is the one CloudFront reports (`CloudFront-Viewer-Country`) when a player signs in or joins the world; it is only trusted behind the proxy (`TRUST_PROXY=1`), so in development it shows as a dash.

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
npm run deploy:admin                                 # a new admin password, shown only here
```

**The admin side** needs a `deploy:infra` run once, so CloudFront passes each visitor's country to the server and never caches `/admin`. The server makes a random admin password on its first start but never shows it outside the server. After the first deploy, run `npm run deploy:admin` from your own machine: it makes a new password there, sends only its hash to the server and prints the password in your terminal. Sign in at `https://<your address>/admin/login` and choose your own. Run it again whenever the password is lost. It refuses to run in CI, where the password would land in the run's log.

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

**Escape → Graphics** offers High (2048 px shadows, bloom), Medium (1024 px shadows drawn every other frame, no post-processing pass) and Low (no shadows, no post-processing, 14 detailed pedestrians instead of 28). At every setting the drawing resolution adapts: when frames run long it drops a step, and it climbs back once they have been quick for a while, within limits for each setting, so slower machines hold their frame rate. Shaders, clothing textures and the crowd's materials are prepared while loading, so nothing stalls the first time it comes into view. Desktop keyboard/mouse is the supported control scheme.

```sh
npm run typecheck
npm run build
npm run format:check
npm run test:systems   # Real asset buffers and simulation tests (the street's in tests/street.spec.ts), no browser/server
npm run test:server    # Backend: accounts, saves, the clock, admin, chat, voice pairing, co-op
npm test              # Browser gameplay plus system tests
```

Browser tests require Chromium (`npx playwright install chromium`) or `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, and permission to start the local Vite server. They use Low graphics. In development only, `window.solstice.getState()` exposes a read-only diagnostic snapshot.

`Game` steps the simulation once per frame by the real time elapsed, split into steps of at most 1/60 s, so motion advances every frame at any refresh rate (whole fixed steps made things stand still a frame and then jump). `server/` holds the backend (`index.ts` HTTP and sessions, `admin.ts` and `admin/` the admin side, `auth.ts`, `db.ts`, `world.ts` for the shared world, `coop.ts` for jobs, `gunmen.ts` for the bank's guards and the Purple Kings, `websocket.ts`); `shared/` holds the message protocol, the world clock and the Solstice Heights plot used by both sides; `src/net/` and `src/ui/Social.ts` are the client side. `ReferenceAssets` loads shared models; `RigAnimator` retargets and blends library clips; `Avatar` owns cloned skeletons, appearance, weapon sockets and the IK used for scripted gestures; `Clothes` dresses it from `public/assets/outfits/`, which `scripts/fit-outfits.mjs` fits to both bodies (and where the lab coat is made); `shared/outfits.ts` lists outfits and prices for client and server. `Lab` runs Dr. Krosto's routine; `Boutique` stands the mannequins; `ClothesRack` is the clothes shop sheet; `Daylight` turns the clock's hour into blended sky, fog and light. `Combat`, `Monsters` and `Progression` own shooting, encounters and rewards. `City`, `Terrain` and `MedievalVillage` build scenery and collision geometry; `Architecture` builds the downtown buildings and `Ladders` their ladders, which `Climbing` lets you climb. `Scenery` places the converted row houses, pizzeria and houses, `Homes` and `HomeSales` the houses for sale, and `Backcountry` the cabin, the lookout and the scattered plants and rocks (drawn by `WildPlants` with one `BatchedMesh` per material). `Melee` times blade and fist blows, the guard and the dodge roll. `Tumble` is a body thrown, sliding, lying and getting up, for people, agents and players alike; `Wounds` and `Blood` show and sound every hit. `Boarding` acts out getting in and out with `CarDoors`, `RoadDrivers` seats the traffic's drivers near the camera, and `Coasting` rolls cars on without a driver. `Pickups` draws what the dead drop, `Gunmen` the server's armed people, and `Shifts` replaces shopkeepers. `StaticBatch` merges static scenery by material; ladders, fire escapes and the far ranges' rocks are kept by city cell instead, and a cell's meshes are built only as the player comes near and let go of again once they are well past. Trees are drawn by 800 m cell: those within 180 m of the player in full (and casting shadows), the rest from a plainer build of the same tree, and cells beyond the haze not at all. Furniture models are instanced by cell and drawn within about 200 m; the ground is cut into kilometer tiles that share one set of vertices, and cars more than 350 m from the camera are not drawn, so the camera skips what it cannot see. `HUD` and `Minimap` display gameplay state; per-frame HUD writes go through `ui/dom.ts`, which leaves the page alone when a value has not changed, and `core/format.ts` writes money, counts and countdowns the same way on every screen.
