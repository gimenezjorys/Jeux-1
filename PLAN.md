# PLAN

## 1. Setup
- [x] Vite + TS strict, ESLint, Vitest, Playwright
- [x] CLAUDE.md, PLAN.md, DECISIONS.md
- [x] CI (lint + tests + e2e) and GitHub Pages deploy workflow

## 2. Core
- [x] Rules engine (pure, deterministic) + unit tests
- [x] Sequential solver
- [x] Basic playable renderer + fixed-step loop
- [x] Tune lap speed, sizes, feel

## 3. Content
- [x] Image pipeline (Fluent Emoji Flat → pixel grids, 2-8 colours), visual review
- [x] Level generator + difficulty metrics
- [x] 100 fixed levels (verified, JSON) + test
- [x] Infinite levels (runtime < 200 ms, fallback pool)
- [x] Bot playing every level

## 4. Look & feel
- [x] Final art direction, chapter themes
- [x] Juice: paint jets, splashes, pops, particles, combo pitch, shake, final reveal, confetti
- [x] Audio: SFX + generative music
- [x] All screens: loading, menu, map, game, win, lose, pause, settings, credits
- [x] Tutorial (levels 1-3 hand) + mechanic intros (mystery, double coat, linked)

## 5. Meta
- [x] Coins, boosters, album, chapters, shop (rail/wagon skins), daily challenge + streak
- [x] Versioned save + migrations

## 6. Platforms
- [x] PWA (manifest + service worker, offline)
- [x] CrazyGames build (SDK v3), itch build, zips
- [x] Store kit, PUBLISHING.md

## 7. QA
- [x] e2e mobile + desktop, zero console errors
- [x] Visual review passes (x2)
- [x] Independent review by a sub-agent

## 8. Release
- [x] README, CREDITS.md, tag v1.0.0, GitHub release with zips

## Blocked on the owner
- [ ] Enable GitHub Pages (repository is private: make it public or use a paid plan) — see PUBLISHING.md
