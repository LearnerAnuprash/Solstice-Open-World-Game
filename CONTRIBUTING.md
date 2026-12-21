# Contributing to Solstice

Thank you for helping to build Solstice. Contributions are welcome at every skill level, from a first typo fix to work on the multiplayer server, and work done with AI agents is welcome too.

## How it works

1. **Open an issue** for a bug fix, a feature or an enhancement, or **pick an existing issue**.
2. **Wait for approval.** Our team reviews the issue. When it is approved, we assign it to you.
3. **Build it** on a branch of your own fork, and check that it works.
4. **Open a pull request** into the `staging` branch.
5. **We review it** and merge it.

Please wait until the issue is assigned to you before you start. It saves you from working on something that is already in progress or does not fit the game. A pull request without an approved issue may be closed.

## Step 1: Find something to work on

### Open a new issue

[Search the existing issues](https://github.com/LearnerAnuprash/Solstice-Open-World-Game/issues?q=is%3Aissue) first. If nobody has raised it, [open a new issue](https://github.com/LearnerAnuprash/Solstice-Open-World-Game/issues/new/choose):

| Type        | Use it when                                 | Example                                       |
| ----------- | ------------------------------------------- | --------------------------------------------- |
| Bug fix     | Something is broken or behaves wrongly      | A car gets stuck on a curb                    |
| Feature     | You want something the game does not have   | A new mission, or a new kind of vehicle       |
| Enhancement | You want something that exists to be better | A clearer map legend, or smoother frame rates |

Say in the issue if you want to do the work yourself. If you only want to report it, that helps too, and someone else can take it.

Our team then does one of three things:

- **Approves it** and assigns it to you.
- **Asks questions** or suggests a smaller first step.
- **Declines it** and says why.

### Pick an existing issue

Choose one that suits your experience:

| Your level                                       | Where to look                                                                                                                                                                     | Typical work                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **Beginner:** new to the project or to code      | [`good first issue`](https://github.com/LearnerAnuprash/Solstice-Open-World-Game/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22), `documentation`                   | Text, translations, prices, small visual fixes                   |
| **Intermediate:** comfortable with TypeScript    | [`help wanted`](https://github.com/LearnerAnuprash/Solstice-Open-World-Game/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22), `bug`                                       | Menus and HUD, missions, vehicles, sounds, bugs with clear steps |
| **Advanced:** knows Three.js, networking or both | [`enhancement`](https://github.com/LearnerAnuprash/Solstice-Open-World-Game/issues?q=is%3Aissue+is%3Aopen+label%3Aenhancement), and `bug` issues about multiplayer or performance | Rendering speed, collisions, animation, the multiplayer server   |

Comment on the issue to say that you want it and how you would approach it, then wait for us to assign it to you. If it is already assigned, please choose another. If you run out of time, leave a comment so that someone else can continue.

## Step 2: Set up the game

You need:

- [Git](https://git-scm.com/)
- [Node.js 24](https://nodejs.org/), the version our server and checks use
- A desktop browser with WebGL 2, such as a current Chrome, Edge or Firefox
- About 500 MB of free disk space

[Fork the repository](https://github.com/LearnerAnuprash/Solstice-Open-World-Game/fork) on GitHub, then run these commands with your own username:

```sh
git clone https://github.com/YOUR-USERNAME/Solstice-Open-World-Game.git
cd Solstice-Open-World-Game
git remote add upstream https://github.com/LearnerAnuprash/Solstice-Open-World-Game.git
npm ci
npm run dev
```

Open http://127.0.0.1:5173 and click **ENTER GAME** when it lights up. This is solo play, and it is enough for most work. The page reloads when you save a file.

### Online play

To work on accounts, chat, shared cars or anything else with several players, stop `npm run dev` and start the game server too:

```sh
npm run dev:online
```

No settings are needed. Your local server sends no email: it prints the 6-digit sign-in code in the terminal. Sign up with an address at a large provider such as Gmail or Outlook, because others are refused. To test with two players, sign in to a second account in a private browser window.

Local accounts and saves live in `data/`, which Git ignores. Every optional setting is explained in [.env.example](.env.example).

## Step 3: Make your change

Start a branch from the latest `staging`:

```sh
git fetch upstream
git switch -c fix/car-stuck-on-curb upstream/staging
```

Begin the branch name with `fix/`, `feature/`, `enhancement/` or `docs/`.

### Where things are

| Folder                       | What it holds                                               |
| ---------------------------- | ----------------------------------------------------------- |
| `src/game/`                  | Rules: combat, missions, police, weapons, sound             |
| `src/world/`                 | The city, terrain, buildings and collisions                 |
| `src/entities/`              | Characters, vehicles, creatures and their animation         |
| `src/ui/`, `index.html`      | Menus, HUD, map and settings                                |
| `src/net/`                   | The browser's side of online play                           |
| `src/rendering/`             | Camera, lighting and effects                                |
| `src/core/`                  | Input, saves, the clock and shared helpers                  |
| `server/`                    | Accounts, saves, the shared world and the admin side        |
| `shared/`                    | Rules and messages used by both the game and the server     |
| `tests/`, `server/test/`     | Tests                                                       |
| `public/assets/`, `scripts/` | Models, textures and sounds, and the scripts that make them |

[AGENTS.md](AGENTS.md) explains how each part works. Read the section about your area before you start.

### Rules for a change

- **Do what the issue says, and only that.** If you find another problem, open another issue.
- **Add or update a test** when you change how the game or server behaves.
- **Invent the names players see.** No real brands, carmakers or shops: Solstice uses made-up names only.
- **Only add models, textures, sounds or fonts that anyone may share and use commercially**, such as CC0 or CC BY. List the author, source and license in [ASSETS.md](ASSETS.md), and add CC BY work to the Credits screen in `index.html`.
- **Only submit work that you made or have the right to share.**
- **If you change a control**, update the controls table in all five languages in [README.md](README.md).
- **Ask in the issue before you add a dependency.** The server has none, and we want to keep it that way.
- **Never commit secrets**, such as `.env` files, passwords or keys.

## Step 4: Check your work

Run these before you open a pull request. The same checks run on GitHub.

| Command                | What it does                                               |
| ---------------------- | ---------------------------------------------------------- |
| `npm run format`       | Formats your code (GitHub runs `format:check`)             |
| `npm run build`        | Checks the types and builds the game                       |
| `npm run test:server`  | Tests accounts, saves, chat and the shared world           |
| `npm run test:systems` | Tests game rules, collisions and models, without a browser |

Then **play the part you changed**. Tests do not show whether something looks or feels right.

The browser tests play the full game in Chrome. They are slow and do not run on GitHub, so run the ones closest to your change:

```sh
npx playwright install chromium            # once
npx playwright test -g "part of a test's name"
```

They need solo play on port 5173, so stop `npm run dev:online` first. If a test fails, try it on `staging` without your change, and tell us in the pull request if it fails there too.

## Step 5: Open a pull request

Commit your work with a message that says what changed, then push it to your fork:

```sh
git push -u origin fix/car-stuck-on-curb
```

Open a pull request into **`staging`**, never `production`. In the description:

- Link the issue by writing `Closes #` and its number.
- Say what changed and how you checked it.
- Add a screenshot or a short video if players can see the difference.

If this is your first contribution, one of us has to start the checks, so they may wait for a while. When we ask for changes, push more commits to the same branch and the pull request updates itself.

Our team merges approved pull requests into `staging`. Your change reaches [solstice.social](https://solstice.social) when we release `staging` to `production`. You never need the `deploy` commands.

## Contributing with AI agents

You may use a coding agent for any part of the work, or for all of it. The steps are the same as for everyone else, including an approved issue first.

- **Give your agent the context.** Point it at this file and [AGENTS.md](AGENTS.md) before it starts.
- **You are responsible for the result.** Read the whole change, run the checks and play it yourself. Be ready to answer questions about it.
- **Tell us in the pull request** that an agent helped, and what you checked yourself.
- **Keep it focused.** One approved issue per pull request, with no unrelated rewrites.
- **Do not let an agent open issues, comments or pull requests unattended.**

## License

The code is under the [MIT License](LICENSE), and by opening a pull request you agree that your code is shared under it too. Models, textures, sounds and fonts are not covered by it: each keeps its own terms, listed in [ASSETS.md](ASSETS.md).

## Security problems

Please do not describe a security problem in a public issue. Open an issue that says only that you found one, without any details, and we will arrange a private way to talk.

## Be kind

Be patient and respectful in issues and reviews. People here have different levels of experience and different first languages. Questions are always welcome: ask in the issue you are working on.
