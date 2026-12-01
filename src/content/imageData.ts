/** Decoding of the compact picture format produced by scripts/build-images.ts. */
import type { GenImage } from '../engine/generator.ts';

export interface SizedImage {
  w: number;
  h: number;
  /** Palette (hex). */
  p: string[];
  /** One char per cell: '.' empty, 'a'.. palette index. */
  c: string;
}

export interface ImageEntry {
  key: string;
  col: string;
  sizes: Record<string, SizedImage>;
}

export interface ImageFile {
  source: string;
  images: ImageEntry[];
}

export function decodeImage(key: string, im: SizedImage): GenImage {
  const cells: number[] = new Array(im.c.length);
  for (let i = 0; i < im.c.length; i++) {
    const ch = im.c.charCodeAt(i);
    cells[i] = ch === 46 ? -1 : ch - 97;
  }
  return { key, w: im.w, h: im.h, palette: im.p.slice(), cells };
}

/** Closest available size to the requested one (prefers smaller when tied). */
export function pickSize(entry: ImageEntry, wanted: number): SizedImage | null {
  const sizes = Object.keys(entry.sizes).map(Number);
  if (!sizes.length) return null;
  sizes.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted) || a - b);
  return entry.sizes[String(sizes[0])];
}
