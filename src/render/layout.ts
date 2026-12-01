/** Screen layout for the game board, docks and depot (portrait and landscape). */

export interface Pt {
  x: number;
  y: number;
}

export interface Layout {
  W: number;
  H: number;
  landscape: boolean;
  /** Cell size and grid origin. */
  cs: number;
  gx: number;
  gy: number;
  gw: number;
  gh: number;
  /** Distance from the grid edge to the rail centre line. */
  ro: number;
  /** Board panel rectangle. */
  board: { x: number; y: number; w: number; h: number; r: number };
  /** Size of wagons on the rail. */
  railWagon: number;
  /** Waiting spot for wagons queued at the gate. */
  gateWait: Pt;
  docks: Pt[];
  dockSize: number;
  docksPanel: { x: number; y: number; w: number; h: number };
  /** Rail counter position (centre). */
  counter: Pt;
  depotPanel: { x: number; y: number; w: number; h: number };
  /** Head slot position of each file, and spacing between slots. */
  files: Pt[];
  slotStep: number;
  depotWagon: number;
  visibleSlots: number;
  /** Booster bar rectangle (DOM). */
  boosterBar: { x: number; y: number; w: number; h: number };
}

export const HUD_H = 60;

export function computeLayout(
  W: number,
  H: number,
  gridW: number,
  gridH: number,
  nFiles: number,
  nDocks: number,
): Layout {
  const landscape = W > H * 1.08;
  const pad = Math.max(10, Math.min(W, H) * 0.025);
  const ring = 2.1; // rail ring thickness in cells (each side)
  let boardArea: { x: number; y: number; w: number; h: number };
  let side: { x: number; y: number; w: number; h: number };
  const barH = 72;
  if (landscape) {
    const top = HUD_H + 4;
    const availH = H - top - pad;
    const panelW = Math.min(Math.max(300, W * 0.34), 460);
    const bw = Math.min(W - panelW - pad * 3, availH * 1.15);
    const used = bw + panelW + pad;
    const left = Math.max(pad, (W - used) / 2);
    boardArea = { x: left, y: top, w: bw, h: availH };
    side = { x: left + bw + pad, y: top, w: panelW, h: availH };
  } else {
    const top = HUD_H + 2;
    const bottom = H - barH - pad * 0.5;
    const avail = bottom - top;
    const bh = Math.min(W - pad * 2, avail * 0.56) ;
    boardArea = { x: pad, y: top, w: W - pad * 2, h: bh };
    side = { x: pad, y: top + bh + pad * 0.5, w: W - pad * 2, h: bottom - (top + bh + pad * 0.5) };
  }
  // cell size from the board area
  const cs = Math.max(4, Math.min(boardArea.w / (gridW + ring * 2), boardArea.h / (gridH + ring * 2)));
  const gw = gridW * cs;
  const gh = gridH * cs;
  const gx = boardArea.x + (boardArea.w - gw) / 2;
  const gy = boardArea.y + (boardArea.h - gh) / 2;
  const ro = cs * 1.05 + Math.max(0, 10 - cs) * 0.6;
  const railWagon = Math.max(22, Math.min(40, cs * 1.7));
  const m = ro + railWagon * 0.62;
  const board = { x: gx - m, y: gy - m, w: gw + m * 2, h: gh + m * 2, r: Math.min(28, m * 0.8) };

  // side panel: docks row, counter, depot, booster bar
  const dockRowH = Math.min(Math.max(70, H * 0.08), Math.max(52, side.h * 0.2));
  const docksPanel = { x: side.x, y: side.y, w: side.w, h: dockRowH };
  const slots = Math.max(nDocks, 5);
  const dockSize = Math.min(Math.max(54, H * 0.06), (side.w - 16) / slots - 8, dockRowH - 14);
  const docks: Pt[] = [];
  const gap = (side.w - dockSize * nDocks) / (nDocks + 1);
  for (let i = 0; i < nDocks; i++)
    docks.push({ x: side.x + gap + dockSize / 2 + i * (dockSize + gap), y: side.y + dockRowH / 2 });
  const counter = { x: side.x + side.w / 2, y: side.y + dockRowH + 14 };
  let boosterBar: Layout['boosterBar'];
  let depotTop = side.y + dockRowH + 30;
  let depotBottom: number;
  if (landscape) {
    boosterBar = { x: side.x, y: side.y + side.h - barH, w: side.w, h: barH };
    depotBottom = boosterBar.y - 6;
  } else {
    boosterBar = { x: 0, y: H - barH - 4, w: W, h: barH };
    depotBottom = boosterBar.y - 4;
    depotTop = side.y + dockRowH + 28;
  }
  const depotPanel = { x: side.x, y: depotTop, w: side.w, h: Math.max(60, depotBottom - depotTop) };
  const colW = depotPanel.w / nFiles;
  const depotWagon = Math.max(30, Math.min(Math.max(62, H * 0.075), colW * 0.62, depotPanel.h / 2.6));
  const slotStep = depotWagon * 1.08;
  const visibleSlots = Math.max(1, Math.floor((depotPanel.h - depotWagon * 0.5) / slotStep));
  const files: Pt[] = [];
  for (let f = 0; f < nFiles; f++)
    files.push({ x: depotPanel.x + colW * (f + 0.5), y: depotPanel.y + depotWagon * 0.62 });
  const gateWait = { x: gx - ro - railWagon * 0.2, y: Math.min(board.y + board.h + railWagon * 0.1, gy + gh + ro + railWagon * 0.9) };
  return {
    W,
    H,
    landscape,
    cs,
    gx,
    gy,
    gw,
    gh,
    ro,
    board,
    railWagon,
    gateWait,
    docks,
    dockSize,
    docksPanel,
    counter,
    depotPanel,
    files,
    slotStep,
    depotWagon,
    visibleSlots,
    boosterBar,
  };
}

/** Position of a station (rail stop) on screen. */
export function stationPoint(L: Layout, gridW: number, gridH: number, s: number): Pt {
  const { gx, gy, cs, ro } = L;
  const P = 2 * gridW + 2 * gridH;
  s = ((s % P) + P) % P;
  if (s < gridH) return { x: gx - ro, y: gy + (gridH - 1 - s + 0.5) * cs };
  if (s < gridH + gridW) return { x: gx + (s - gridH + 0.5) * cs, y: gy - ro };
  if (s < 2 * gridH + gridW) return { x: gx + gridW * cs + ro, y: gy + (s - gridH - gridW + 0.5) * cs };
  return { x: gx + (gridW - 1 - (s - 2 * gridH - gridW) + 0.5) * cs, y: gy + gridH * cs + ro };
}

function sideOf(gridW: number, gridH: number, s: number): number {
  const P = 2 * gridW + 2 * gridH;
  s = ((s % P) + P) % P;
  if (s < gridH) return 0;
  if (s < gridH + gridW) return 1;
  if (s < 2 * gridH + gridW) return 2;
  return 3;
}

/** Continuous position along the loop (u in stations, may be fractional / negative). */
export function loopPoint(L: Layout, gridW: number, gridH: number, u: number): Pt & { side: number } {
  const s0 = Math.floor(u);
  const f = u - s0;
  const a = stationPoint(L, gridW, gridH, s0);
  const b = stationPoint(L, gridW, gridH, s0 + 1);
  const sa = sideOf(gridW, gridH, s0);
  const sb = sideOf(gridW, gridH, s0 + 1);
  if (sa === sb) return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, side: sa };
  // corner: quadratic curve through the rail corner
  const { gx, gy, cs, ro } = L;
  const corners = [
    { x: gx - ro, y: gy - ro }, // after left side (0->1)
    { x: gx + gridW * cs + ro, y: gy - ro }, // 1->2
    { x: gx + gridW * cs + ro, y: gy + gridH * cs + ro }, // 2->3
    { x: gx - ro, y: gy + gridH * cs + ro }, // 3->0
  ];
  const c = corners[sa];
  const it = 1 - f;
  return {
    x: it * it * a.x + 2 * it * f * c.x + f * f * b.x,
    y: it * it * a.y + 2 * it * f * c.y + f * f * b.y,
    side: f < 0.5 ? sa : sb,
  };
}
