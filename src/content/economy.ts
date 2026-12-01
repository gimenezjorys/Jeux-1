/** Coins, prices and booster unlocks. */
import type { BoosterId } from '../save/schema.ts';
import type { Tier } from '../engine/types.ts';

export const CONTINUE_COST = 60;
export const COLLECTION_REWARD = 200;
export const DAILY_REWARD = 60;
export const BOOSTER_PRICE: Record<BoosterId, number> = { dock: 80, shuffle: 100, rainbow: 150 };
/** Level at which each booster unlocks (and is gifted). */
export const BOOSTER_UNLOCK: Record<BoosterId, number> = { dock: 6, shuffle: 9, rainbow: 14 };
export const BOOSTER_GIFT = 2;
export const BOOSTERS: BoosterId[] = ['dock', 'shuffle', 'rainbow'];

export function winCoins(tier: Tier): number {
  return [20, 30, 45, 60][tier];
}
export const NO_BOOSTER_BONUS = 10;
