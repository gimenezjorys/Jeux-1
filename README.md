# Paint Train

A cosy pixel-art painting puzzle for the web. Send little paint wagons around the rails and colour the picture, one splash at a time.

**Play:** https://gimenezjorys.github.io/Jeux-1/ (GitHub Pages, see [PUBLISHING.md](PUBLISHING.md) to enable it)

![Gameplay](store/video/gameplay-preview.gif)

## How to play

- A pale pixel-art picture sits inside a rail loop. Tap the front wagon of a line in the depot.
- The wagon rides one lap. In front of each row and column it looks inward: only the **first unpainted cell** is reachable. If it has the wagon's colour, it gets painted (one drop). Otherwise the shot is blocked.
- An empty wagon vanishes. A wagon with paint left parks on a **dock**; tap it to send it again.
- Up to 5 wagons ride at once. If a wagon comes back and every dock is taken: **Station full!**
- New twists: mystery “?” wagons (level 12), double-coat cells (level 25), chained wagons (level 40).
- Boosters: extra dock, tidy depot, rainbow wagon.

100 fixed levels, then endless seeded levels, a daily challenge with streaks, an album of 185 pictures in 10 collections, a cosmetic shop, colour-blind mode, English/French, offline play (PWA).

## Development

```bash
npm ci
npm run dev          # http://localhost:5173
npm test             # unit tests (engine, solver, all 100 levels, save, i18n, audio, platform)
npm run build && npm run test:e2e   # Playwright: mobile portrait, 1280×720, 1920×1080
npm run lint
npm run bot          # a bot plays every level through the engine and reports durations
npm run package      # web / CrazyGames / itch builds + zips in release/
```

Content pipeline: `npm run gen:images` (Fluent Emoji → pixel grids), `npm run gen:levels` (generate + prove the 100 levels).

See [CLAUDE.md](CLAUDE.md) for architecture, [DECISIONS.md](DECISIONS.md) for design choices, [CREDITS.md](CREDITS.md) for licences.

## Licence

Code: MIT. Pictures derived from Microsoft Fluent Emoji (MIT). Font: Fredoka (SIL OFL 1.1).
