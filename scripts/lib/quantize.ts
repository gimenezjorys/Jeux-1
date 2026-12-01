/** Colour helpers + palette reduction used by the image pipeline. */

export type RGB = [number, number, number];
export type Lab = [number, number, number];

function srgbToLinear(c: number): number {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function rgbToLab([r, g, b]: RGB): Lab {
  const R = srgbToLinear(r);
  const G = srgbToLinear(g);
  const B = srgbToLinear(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x);
  y = f(y);
  z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function deltaE(a: Lab, b: Lab): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

export function toHex([r, g, b]: RGB): string {
  const h = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

interface Cluster {
  rgb: RGB;
  lab: Lab;
  n: number;
}

/**
 * Reduces a list of colours to at most `maxColors` well separated clusters.
 * Returns the palette and the index of each input colour.
 */
export function quantize(
  pixels: RGB[],
  maxColors: number,
  opts: { minDelta?: number; minShare?: number; minCount?: number; separate?: number } = {},
): { palette: RGB[]; index: number[] } {
  const minDelta = opts.minDelta ?? 20;
  const minShare = opts.minShare ?? 0.012;
  const minCount = opts.minCount ?? 3;
  const labs = pixels.map(rgbToLab);
  // k-means with deterministic farthest-point init, k up to 12
  const k0 = Math.min(12, pixels.length);
  const centers: Lab[] = [];
  // start with the most common-ish colour: the mean
  const mean: Lab = [0, 0, 0];
  for (const l of labs) for (let i = 0; i < 3; i++) mean[i] += l[i] / labs.length;
  let first = 0;
  let bd = Infinity;
  labs.forEach((l, i) => {
    const d = deltaE(l, mean);
    if (d < bd) {
      bd = d;
      first = i;
    }
  });
  centers.push(labs[first]);
  while (centers.length < k0) {
    let far = -1;
    let fd = -1;
    labs.forEach((l, i) => {
      let m = Infinity;
      for (const c of centers) m = Math.min(m, deltaE(l, c));
      if (m > fd) {
        fd = m;
        far = i;
      }
    });
    if (fd < 6) break;
    centers.push(labs[far]);
  }
  let assign = new Array(labs.length).fill(0);
  for (let it = 0; it < 20; it++) {
    assign = labs.map((l) => {
      let best = 0;
      let bdist = Infinity;
      centers.forEach((c, ci) => {
        const d = deltaE(l, c);
        if (d < bdist) {
          bdist = d;
          best = ci;
        }
      });
      return best;
    });
    for (let ci = 0; ci < centers.length; ci++) {
      const acc: Lab = [0, 0, 0];
      let n = 0;
      labs.forEach((l, i) => {
        if (assign[i] === ci) {
          acc[0] += l[0];
          acc[1] += l[1];
          acc[2] += l[2];
          n++;
        }
      });
      if (n) centers[ci] = [acc[0] / n, acc[1] / n, acc[2] / n];
    }
  }
  // Build clusters with average RGB
  let clusters: Cluster[] = centers.map((lab) => ({ rgb: [0, 0, 0] as RGB, lab, n: 0 }));
  pixels.forEach((p, i) => {
    const c = clusters[assign[i]];
    c.rgb = [c.rgb[0] + p[0], c.rgb[1] + p[1], c.rgb[2] + p[2]];
    c.n++;
  });
  clusters = clusters.filter((c) => c.n > 0);
  for (const c of clusters) {
    c.rgb = [c.rgb[0] / c.n, c.rgb[1] / c.n, c.rgb[2] / c.n];
    c.lab = rgbToLab(c.rgb);
  }
  const merge = (a: number, b: number) => {
    const A = clusters[a];
    const B = clusters[b];
    // keep the dominant colour (no muddy averages)
    const keep = A.n >= B.n ? A : B;
    clusters[a] = { rgb: keep.rgb, lab: keep.lab, n: A.n + B.n };
    clusters.splice(b, 1);
  };
  // Merge close colours / tiny clusters / too many colours
  for (;;) {
    const total = clusters.reduce((s, c) => s + c.n, 0);
    let bi = -1;
    let bj = -1;
    let best = Infinity;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const d = deltaE(clusters[i].lab, clusters[j].lab);
        if (d < best) {
          best = d;
          bi = i;
          bj = j;
        }
      }
    const tiny = clusters.findIndex((c) => c.n < Math.max(minCount, minShare * total));
    if (best < minDelta && bi >= 0) {
      merge(bi, bj);
      continue;
    }
    if (tiny >= 0 && clusters.length > 1) {
      // merge the tiny cluster into its nearest neighbour
      let nn = -1;
      let nd = Infinity;
      clusters.forEach((c, i) => {
        if (i === tiny) return;
        const d = deltaE(c.lab, clusters[tiny].lab);
        if (d < nd) {
          nd = d;
          nn = i;
        }
      });
      const t = clusters[tiny];
      clusters[nn].n += t.n;
      clusters.splice(tiny, 1);
      continue;
    }
    if (clusters.length > maxColors && bi >= 0) {
      merge(bi, bj);
      continue;
    }
    break;
  }
  const plabs = clusters.map((c) => c.lab);
  const index = labs.map((l) => {
    let best = 0;
    let bdist = Infinity;
    plabs.forEach((c, ci) => {
      const d = deltaE(l, c);
      if (d < bdist) {
        bdist = d;
        best = ci;
      }
    });
    return best;
  });
  // Readability: push apart colours that are still too close (in lightness), keeping hue.
  const sep = opts.separate ?? 30;
  const outLab = plabs.map((l) => [...l] as Lab);
  for (let it = 0; it < 30; it++) {
    let moved = false;
    for (let i = 0; i < outLab.length; i++)
      for (let j = i + 1; j < outLab.length; j++) {
        const d = deltaE(outLab[i], outLab[j]);
        if (d >= sep) continue;
        const [a, b] = outLab[i][0] >= outLab[j][0] ? [outLab[i], outLab[j]] : [outLab[j], outLab[i]];
        const push = Math.min(4, (sep - d) / 2 + 0.5);
        a[0] = Math.min(97, a[0] + push);
        b[0] = Math.max(12, b[0] - push);
        moved = true;
      }
    if (!moved) break;
  }
  const palette = outLab.map(labToRgb);
  return { palette, index };
}

export function labToRgb([L, a, b]: Lab): RGB {
  let y = (L + 16) / 116;
  let x = a / 500 + y;
  let z = y - b / 200;
  const f = (t: number) => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787);
  x = f(x) * 0.95047;
  y = f(y);
  z = f(z) * 1.08883;
  const R = x * 3.2406 + y * -1.5372 + z * -0.4986;
  const G = x * -0.9689 + y * 1.8758 + z * 0.0415;
  const B = x * 0.0557 + y * -0.204 + z * 1.057;
  const g = (c: number) => 255 * Math.max(0, Math.min(1, c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
  return [g(R), g(G), g(B)];
}
