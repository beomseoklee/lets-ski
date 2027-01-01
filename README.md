# Let's Ski

A single-player 3D ski racing game for the browser. Train your skier, buy better gear, and race computer rivals from Beginner to Olympic class. Built with TypeScript, Three.js and Vite.

**[Play it in your browser](https://beomseoklee.github.io/lets-ski/)**

![Eight skiers leaving the start on Eagle Face, with the ski town in the valley below](docs/screenshots/start.jpg)

The game runs offline, with no network calls and no CDN. You can keep up to five skiers. They save in your browser, and you can export them to a file and import them again.

## Screenshots

| Whisper Woods, Advanced class | Blue Glacier, Olympic class |
| --- | --- |
| ![Racing past a gate at sunset, ahead of the pack](docs/screenshots/whisper-woods.jpg) | ![Racing down a steep ice slope beside rivals](docs/screenshots/blue-glacier.jpg) |

| Choose a skier | Train | Buy |
| --- | --- | --- |
| ![Skier slots, each showing a skier's own look and gear](docs/screenshots/skiers.jpg) | ![Free practice sessions for each ability](docs/screenshots/train.jpg) | ![Skis for sale beside a preview of the skier](docs/screenshots/buy.jpg) |

## Quick start

You need Node.js 22 (22.22.2 or newer), 24 (24.15 or newer) or 26, and a browser with WebGL 2.

```sh
git clone https://github.com/beomseoklee/lets-ski.git
cd lets-ski
npm install
npm run dev
```

Then open the address that Vite prints.

## How it works

New skiers start with $0, starter gear and three free practice sessions.
Use **Train** to improve speed, turning, balance, stamina or strength.
Finish a race in **Compete** to refill free practice and earn prize money.
Even at $10 per finish, fifteen races pay for your first $150 coaching session.

## How to race

Open **Compete** in a WebGL 2 browser and pick an unlocked class, then one of its four slopes. Try on gear in **Buy** to see how it changes your skier, and look for the orange ring under you on the slope. You and seven computer skiers line up in shuffled lanes and start together when the countdown ends. Everyone races the same course down to the ski town. The lowest total time wins.

Ski between the flags marked with yellow arrows. Missing a gate doesn't slow you down, but adds 3 seconds to your total time. The skier who crosses the line first can still lose. Your place during the race already counts penalties, and equal totals go to whoever crossed first. Ice reduces grip, and moguls and ruts can throw you off balance. Blue stripes mark drops. Slow down before the lip to stay on the snow or take it fast to catch air. A glancing hit can make you wobble, and a hard collision or landing can knock you down.

Everyone pushes off down a steep ramp at "Go!". Contact is gentle for the first six seconds. After that, give other skiers room to turn and steer around anyone who has fallen. After a fall, you slide, stop and get up automatically. While faded, you can pass through other skiers for two seconds. Trees, rocks, stumps and logs still block you.

- Steer with **← / →** or **A / D**. Release early to allow for slide.
- Hold **↑** or **W** to tuck on straights for a clear gain in speed. Release to turn harder and recover stamina. Turning costs a little speed.
- At high speed, everything except your own skier blurs. The snow and gates straight ahead blur least. Turn on reduced motion in your system settings to keep everything sharp.
- Brake with **↓**, **S** or **Space**. Pause and resume with **P** or **Escape**. Switching tabs pauses the race.
- On a phone or tablet, the race fills the screen with one thumb control. Push it up to tuck, down to brake and sideways to steer, or diagonally to do two at once. **Pause** also shows **Mute** and **Leave race**. If the race runs slowly, the picture gets a little less sharp to keep up.
- Press **M** to mute or unmute race sounds.
- **Distance left** follows the bends and slope of the course centreline. **Height left** is the vertical drop to the finish. Both are in metres.
- Train **strength** to get pushed less in collisions and **balance** to stay upright. Both help you get up faster.
- Finish in the top three to unlock the next class. Results save automatically. A four-minute timeout counts as a DNF and earns no money or XP. Leaving before the race ends discards the run.

## Classes and slopes

The six classes run from beginner to Olympic. Each step up brings bigger bends, more obstacles, narrower gates and stronger rivals. The Olympic class opens after a top-three finish in master.

All four slopes are open in every class you've unlocked, and they pay the same prizes. Speed helps most on every slope.

| Slope | What it's like | Stands out for |
| --- | --- | --- |
| Whisper Woods | Tight turns between the pines | The tightest bends and the most obstacles |
| Blue Glacier | Sweeping bends and wide sheets of ice | The iciest slope |
| Eagle Face | Steep, rocky and full of drops | The steepest slope |
| Rumble Run | Moguls and deep ruts | Balance and stamina count more |

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the game for development |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks types |
| `npm run build` | Builds the game into `dist/` |
| `npm run preview` | Serves the build |

Every push to `main` runs the tests, then publishes the game to GitHub Pages.

## Layout

- `src/main.ts` mounts the app.
- `src/ui/` holds the screens.
- `src/skier/` manages skier state, balance values (`config.ts`) and saves. See its README.
- `src/race/` contains the race simulation, 3D view and results. Tune classes in `config.ts` and slopes in `slopes.ts`.
- `public/art/` holds race art and other images. Missing race images fall back to simple shapes.
- `docs/` holds the README screenshots and the art style samples.

## License

[MIT](LICENSE)
