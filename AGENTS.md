# Project conventions

- Use strict TypeScript and native browser APIs. Use no UI framework.
- Keep the game offline. Avoid network calls and CDNs.
- Route all save reads and writes through `src/skier/`.
- Place tests beside their source as `*.test.ts`.
- Run `npm test`, `npm run typecheck`, and `npm run build` before committing.
- Generate images only with Codex and place them in `public/art/`.
