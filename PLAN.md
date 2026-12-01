# PLAN

## 1. Setup
- [x] Vite + TS strict, ESLint, Vitest, Playwright
- [x] CLAUDE.md, PLAN.md, DECISIONS.md
- [ ] CI (lint + tests + e2e) and GitHub Pages deploy workflow

## 2. Core
- [x] Rules engine (pure, deterministic) + unit tests
- [x] Sequential solver
- [ ] Basic playable renderer + fixed-step loop
- [ ] Tune lap speed, sizes, feel

## 3. Content
- [ ] Image pipeline (Fluent Emoji Flat → pixel grids, 2-8 colours), visual review
- [ ] Level generator + difficulty metrics
- [ ] 100 fixed levels (verified, JSON) + test
- [ ] Infinite levels (runtime < 200 ms, fallback pool)
- [ ] Bot playing every level

## 4. Look & feel
- [ ] Final art direction, chapter themes
- [ ] Juice: paint jets, splashes, pops, particles, combo pitch, shake, final reveal, confetti
- [ ] Audio: SFX + generative music
- [ ] All screens: loading, menu, map, game, win, lose, pause, settings, credits
- [ ] Tutorial (levels 1-3 hand) + mechanic intros (mystery, double coat, linked)

## 5. Meta
- [ ] Coins, boosters, album, chapters, shop (rail/wagon skins), daily challenge + streak
- [ ] Versioned save + migrations

## 6. Platforms
- [ ] PWA (manifest + service worker, offline)
- [ ] CrazyGames build (SDK v3), itch build, zips
- [ ] Store kit, PUBLISHING.md

## 7. QA
- [ ] e2e mobile + desktop, zero console errors
- [ ] Visual review passes (x2)
- [ ] Independent review by a sub-agent

## 8. Release
- [ ] README, CREDITS.md, tag v1.0.0, GitHub release with zips
