import { FEED_BY_ID, priceFor, type FeedId } from "./feedCatalog";
import { harvestWindow } from "./feedSeason";

export type RankedFeed = {
  id: FeedId;
  label: string;
  availableKtpa: number;
  price: number;
  moisture: number;
  yieldTPerT: number;
  shred: boolean;
  season: string;
  /** CBG tonnes per lakh rupees of landed feed. Higher is better. */
  score: number;
};

const SHRED = new Set<FeedId>(["paddy", "wheat", "maize", "cane", "cotton", "mustard", "soybean"]);

/** CBG ranking uses yield and landed price. Pellet ranking uses the same yield-and-price rule until a pellet equation is supplied. */
export function rankFeeds(
  rows: { id: FeedId; availableKtpa: number }[],
  stateCode: string,
  state: string | null | undefined,
  mode: "cbg" | "pellet",
  pelletPrices?: Partial<Record<FeedId, number>>
): RankedFeed[] {
  return rows
    .filter((row) => row.availableKtpa > 0 && (mode === "cbg" ? FEED_BY_ID[row.id].cbg : FEED_BY_ID[row.id].pellet))
    .map((row) => {
      const feed = FEED_BY_ID[row.id];
      const price = priceFor(stateCode, row.id, pelletPrices || {});
      const yieldTPerT = mode === "cbg" ? feed.plantCbgTPerT : feed.pelletYield;
      const moisturePenalty = 1 - Math.min(0.45, feed.moisture * 0.35);
      const shredPenalty = SHRED.has(row.id) ? 0.96 : 1;
      const score = price > 0 ? (yieldTPerT * moisturePenalty * shredPenalty * 1e5) / price : 0;
      return {
        id: row.id,
        label: feed.label,
        availableKtpa: row.availableKtpa,
        price,
        moisture: feed.moisture,
        yieldTPerT,
        shred: SHRED.has(row.id),
        season: harvestWindow(row.id, state).window,
        score,
      };
    })
    .sort((a, b) => b.score - a.score || b.availableKtpa - a.availableKtpa);
}
