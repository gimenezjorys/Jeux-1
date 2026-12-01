/** Chapter ambiences and cosmetic skins. */

export interface ChapterTheme {
  /** Page background gradient (top, bottom). */
  bg: [string, string];
  /** Soft decorative blobs colour. */
  deco: string;
  /** Board panel colour + its border. */
  board: string;
  boardEdge: string;
  /** Default rail colours for this chapter (used by the classic rail skin). */
  rail: string;
  sleeper: string;
  /** Accent for UI chips. */
  accent: string;
  /** Text colour on the background. */
  ink: string;
  /** Decorative shape drawn in the background. */
  motif: 'dots' | 'hearts' | 'waves' | 'leaves' | 'maple' | 'snow' | 'sun' | 'flowers' | 'lanterns' | 'stars';
}

export const CHAPTERS: ChapterTheme[] = [
  { bg: ['#fff4dc', '#ffe2b8'], deco: '#ffd08a', board: '#fffaf1', boardEdge: '#f1d9b5', rail: '#8a7f78', sleeper: '#c99a6b', accent: '#ff9f43', ink: '#5b4636', motif: 'dots' },
  { bg: ['#ffeaf3', '#ffd3e6'], deco: '#ffb8d6', board: '#fff8fb', boardEdge: '#f3c9dc', rail: '#9a8190', sleeper: '#e7a4c2', accent: '#ff6fa6', ink: '#6a3d55', motif: 'hearts' },
  { bg: ['#e4f6ff', '#c8ecfb'], deco: '#a6dcf5', board: '#f7fcff', boardEdge: '#c3e1ef', rail: '#7d8b96', sleeper: '#d4b48c', accent: '#2fa9e0', ink: '#2f4f63', motif: 'waves' },
  { bg: ['#eefbe4', '#d6f2c4'], deco: '#bfe6a3', board: '#fbfff7', boardEdge: '#d4e9c2', rail: '#7f8a77', sleeper: '#b98f62', accent: '#5bbf4a', ink: '#3b5530', motif: 'leaves' },
  { bg: ['#fff0e0', '#ffd9b5'], deco: '#f9b98a', board: '#fffaf4', boardEdge: '#efcfae', rail: '#86776d', sleeper: '#a8704a', accent: '#e8743b', ink: '#5e3d2a', motif: 'maple' },
  { bg: ['#eef5ff', '#dbe8fb'], deco: '#ffffff', board: '#fbfdff', boardEdge: '#cfdcef', rail: '#7d8696', sleeper: '#b7a18c', accent: '#5d8fe0', ink: '#34465f', motif: 'snow' },
  { bg: ['#fff1de', '#ffcfa8'], deco: '#ffb27d', board: '#fffaf2', boardEdge: '#f0caa0', rail: '#8d7867', sleeper: '#c98f5a', accent: '#f0773a', ink: '#5f3a26', motif: 'sun' },
  { bg: ['#f4eeff', '#e3d6fb'], deco: '#cdb8f5', board: '#fcfaff', boardEdge: '#dcd0f1', rail: '#857e96', sleeper: '#b99ad6', accent: '#9a6ee0', ink: '#45385f', motif: 'flowers' },
  { bg: ['#2d2a4a', '#1f1c36'], deco: '#ffcf6b', board: '#f8f4ec', boardEdge: '#544e7a', rail: '#b9b2c9', sleeper: '#7a5c45', accent: '#ffb84d', ink: '#fdf3df', motif: 'lanterns' },
  { bg: ['#1c2747', '#121a33'], deco: '#fff2b3', board: '#f6f7fb', boardEdge: '#3f4f7c', rail: '#aab6d3', sleeper: '#6b5b7c', accent: '#8fb8ff', ink: '#eef2ff', motif: 'stars' },
];

export function chapterOf(level: number): number {
  return Math.floor((level - 1) / 10) % CHAPTERS.length;
}

export interface RailSkin {
  id: string;
  price: number;
  rail: string | null; // null = chapter default
  sleeper: string | null;
  /** Sleeper style. */
  style: 'wood' | 'stripes' | 'flowers' | 'glow' | 'ice';
  glow?: string;
}

export interface WagonSkin {
  id: string;
  price: number;
  shape: 'tub' | 'steam' | 'bubble' | 'crate' | 'rocket' | 'cloud';
}

export const RAIL_SKINS: RailSkin[] = [
  { id: 'rail-classic', price: 0, rail: null, sleeper: null, style: 'wood' },
  { id: 'rail-candy', price: 250, rail: '#e4487a', sleeper: '#ffffff', style: 'stripes' },
  { id: 'rail-garden', price: 350, rail: '#6f8f55', sleeper: '#9b7650', style: 'flowers' },
  { id: 'rail-ice', price: 450, rail: '#8fc9e8', sleeper: '#e6f6ff', style: 'ice' },
  { id: 'rail-gold', price: 600, rail: '#d9a521', sleeper: '#8a5a2b', style: 'wood', glow: '#ffe28a' },
  { id: 'rail-neon', price: 800, rail: '#4ef0ff', sleeper: '#3a2f63', style: 'glow', glow: '#4ef0ff' },
];

export const WAGON_SKINS: WagonSkin[] = [
  { id: 'wagon-classic', price: 0, shape: 'tub' },
  { id: 'wagon-crate', price: 250, shape: 'crate' },
  { id: 'wagon-bubble', price: 350, shape: 'bubble' },
  { id: 'wagon-steam', price: 500, shape: 'steam' },
  { id: 'wagon-cloud', price: 650, shape: 'cloud' },
  { id: 'wagon-rocket', price: 800, shape: 'rocket' },
];

export function railSkin(id: string): RailSkin {
  return RAIL_SKINS.find((s) => s.id === id) ?? RAIL_SKINS[0];
}
export function wagonSkin(id: string): WagonSkin {
  return WAGON_SKINS.find((s) => s.id === id) ?? WAGON_SKINS[0];
}
