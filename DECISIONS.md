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
