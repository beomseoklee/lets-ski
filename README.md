# Let's Ski

A single-player, offline ski game for the browser. The current scaffold displays the title. Future 3D races will use Three.js as a local npm dependency. The game makes no network calls and uses no CDN.

## First-time setup

```sh
npm install
```

Run `npm run dev` to start Vite. Use `npm test` to run tests, `npm run typecheck` to check types, and `npm run build` to build into `dist/`. Serve the build with `npm run preview`.

## Layout

- `src/main.ts` renders the title.
- `src/skier/` will manage skier state and saves.
- `src/race/` will contain races.
- `public/art/` holds static art.
