# Design decisions

Decisions taken autonomously during development (most recent last).

1. **Rail loop**: clockwise, starting at the bottom-left corner (closest to the depot). One station per row/column side, so a lap = 2W+2H stations. The engine advances one station per logic step; the lap lasts ~6 s whatever the grid size (step duration is scaled).
2. **Gate spacing**: wagons enter the rails at least 2 stations apart. Launched wagons wait at the gate (still counted in the rail capacity) until there is room.
3. **Empty wagons vanish immediately** when their last drop is used (frees rail capacity sooner, feels snappier).
4. **Linked wagons** are two wagons in *different* files. Both must be at the head of their file; touching either launches both. Rationale: readable (chain drawn between two files) and creates a real ordering puzzle.
5. **Rainbow booster** goes straight to the gate (no dock needed), paints the first unpainted cell of any colour, 20 drops, vanishes at the end of its lap.
6. **Shuffle booster** re-deals the depot in a helpful greedy order (by simulated solo laps from the current picture) and removes chains. It is a help, never a punishment.
7. **Solver** is sequential (one wagon or linked pair at a time, waiting for the lap to finish). A sequential win is always reproducible by a real player, so it proves solvability.
8. **Rendering**: Canvas 2D for the board (no PixiJS: few hundred sprites max, keeps the build tiny); menus in DOM/CSS for crisp text, i18n and accessibility.
9. **Pictures**: Microsoft Fluent Emoji (Flat, MIT) rasterised at 12–32 cells, reduced to ≤ 8 colours (k-means in Lab, then close colours pushed apart in lightness, ΔE ≥ 38) so wagons and pale cells stay distinguishable. Every image/size was reviewed visually; 19 images rejected, 185 kept (`src/content/rejected.json`).
10. **Difficulty metric** = loss rate of random sequential play-outs (`trapRate`) + minimum docks needed. Each level is generated against a target band per tier (easy / medium / hard / very hard); a "Hard" badge never appears before level 10.
11. **Tutorial**: level 1 shows a pointing hand on the best move (computed by the solver) and tips; levels 2–3 are generated so that at least one wagon must park on a dock (teaches docks and relaunching).
12. **Continue after "Station full!"** gives the stuck wagon a dock *and* one free dock (otherwise the player is immediately stuck again — found in the blind playtest).
13. **Boosters** unlock at levels 6 (dock), 9 (shuffle), 14 (rainbow), with 2 free on unlock; the daily challenge uses the player's real progress for unlocks.
14. **Ads (CrazyGames only)**: midgame between levels at most every 3 min and never before 2 finished levels; rewarded for "continue" and "double coins"; never both a rewarded and a midgame for the same level transition; adblock shows a notice. Web/itch builds have no ads (coins only).
15. **Name**: kept "Paint Train". Alternatives considered: "Paint Loop", "Splash Express", "Color Coaster".
16. **Audio** unlocks on `pointerup`/`touchend`/`keydown` (the gestures that carry user activation), never on `pointerdown`, to avoid AudioContext warnings.
