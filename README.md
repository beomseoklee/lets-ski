# Let's Ski

A single-player, offline ski game for the browser. Create up to five skiers, train them and buy gear. The game makes no network calls and uses no CDN.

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
- Press **M** to mute or unmute race sounds.
- **Distance left** follows the bends and slope of the course centreline. **Height left** is the vertical drop to the finish. Both are in metres.
- Train **strength** to get pushed less in collisions and **balance** to stay upright. Both help you get up faster.
- Finish in the top three to unlock the next class. Results save automatically. A four-minute timeout counts as a DNF and earns no money or XP. Leaving before the race ends discards the run.

## Classes and slopes

The six classes run from beginner to Olympic. Each step up brings bigger bends, more obstacles, narrower gates and stronger rivals. The Olympic class opens after a top-three finish in master.

All four slopes are open in every class you've unlocked, and they pay the same prizes. Speed helps most on every slope.

| Slope | What it's like | Stands out for |
| --- | --- | --- |
| Whisper Woods | Tight turns between the pines | Most obstacles, and the tightest bends up to Master |
| Blue Glacier | Sweeping bends and wide sheets of ice | The iciest slope |
| Eagle Face | Steep, rocky and full of drops | The steepest slope |
| Rumble Run | Moguls and deep ruts | Balance and stamina count more |

## First-time setup

```sh
npm install
```

Run `npm run dev` to start Vite. Use `npm test` to run tests, `npm run typecheck` to check types, and `npm run build` to build into `dist/`. Serve the build with `npm run preview`.

## Layout

- `src/main.ts` mounts the app.
- `src/ui/` holds the screens.
- `src/skier/` manages skier state, balance values (`config.ts`) and saves. See its README.
- `src/race/` contains the race simulation, 3D view and results. Tune classes in `config.ts` and slopes in `slopes.ts`.
- `public/art/` holds race art and other images. Missing race images fall back to simple shapes.
