# Let's Ski

A single-player, offline ski game for the browser. Create up to five skiers, train them and buy gear. The game makes no network calls and uses no CDN.

New skiers start with $0, starter gear and three free practice sessions.
Use **Train** to improve speed, turning, balance, stamina or strength.
Finish a race in **Compete** to refill free practice and earn prize money.
Even at $10 per finish, fifteen races pay for your first coaching session.

## How to race

Open **Compete** in a WebGL 2 browser and pick an unlocked class. You wear orange and a gold helmet. You and seven computer skiers line up in shuffled lanes and start together when the countdown ends. Everyone races the same course. Finish order decides your place.

Ski between the flags marked with yellow arrows. Missing a gate immediately cuts your speed to 40%. Ice reduces grip, and hitting a tree or rock costs speed and control.

- Steer with **← / →** or **A / D**. Release early to allow for slide.
- Hold **↑** or **W** to tuck on straights. Release to turn harder and recover stamina.
- Brake with **↓**, **S** or **Space**. Pause and resume with **P** or **Escape**. Switching tabs pauses the race.
- Finish in the top three to unlock the next class. Results save automatically. A four-minute timeout counts as a DNF and earns no money or XP. Leaving before the race ends discards the run.

## First-time setup

```sh
npm install
```

Run `npm run dev` to start Vite. Use `npm test` to run tests, `npm run typecheck` to check types, and `npm run build` to build into `dist/`. Serve the build with `npm run preview`.

## Layout

- `src/main.ts` mounts the app.
- `src/ui/` holds the screens.
- `src/skier/` manages skier state, balance values (`config.ts`) and saves. See its README.
- `src/race/` contains the race simulation, 3D view and results.
- `public/art/` holds race art and other images. Missing race images fall back to simple shapes.
