# Let's Ski

A single-player, offline ski game for the browser. Create up to five skiers, train them and buy gear. Races are not built yet; Three.js is installed locally for them. The game makes no network calls and uses no CDN.

## First-time setup

```sh
npm install
```

Run `npm run dev` to start Vite. Use `npm test` to run tests, `npm run typecheck` to check types, and `npm run build` to build into `dist/`. Serve the build with `npm run preview`.

## Layout

- `src/main.ts` mounts the app.
- `src/ui/` holds the screens. `compete.ts` is the placeholder that race work replaces.
- `src/skier/` manages skier state, balance values (`config.ts`) and saves. See its README.
- `src/race/` will contain races.
- `public/art/` holds static art.
