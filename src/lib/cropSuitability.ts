import { FEED_BY_ID, priceFor, type FeedId } from "./feedCatalog";
import { harvestMonths, harvestWindow } from "./feedSeason";
import type { RankedFeed } from "./feedRank";

/** Cultivated crops. Mill residues, MSW, and wood are outside this ranking. */
export const CROP_IDS = new Set<FeedId>(["paddy", "wheat", "maize", "mustard", "cotton", "cane", "soybean", "napier"]);

export type CropRankOpts = {
  stateCode: string;
  state: string | null | undefined;
  mode: "cbg" | "pellet";
  pelletPrices?: Partial<Record<FeedId, number>>;
  suitability?: "High" | "Medium" | "Low" | null;
};

type Candidate = RankedFeed & { digest: number; months: number; suit: number };

function deliveredPrice(id: FeedId, opts: CropRankOpts) {
  const prices = opts.pelletPrices || {};
  if (opts.mode === "pellet" && prices[id] != null) return prices[id]!;
  return priceFor(opts.stateCode, id, prices);
}

/** Napier follows the district energy-crop band. Field crops are suitable where the catchment grows them. */
function suitFactor(id: FeedId, suitability: CropRankOpts["suitability"]) {
  if (id !== "napier") return 1;
  if (suitability === "Low") return 0;
  if (suitability === "Medium") return 0.75;
  return 1;
}

/**
 * Rank crops cultivated in the catchment.
 * Recoverable surplus already nets competing uses. Digestibility is screening BMP for CBG and pellet yield for pellets.
 * Delivered cost is the landed state price. Soil, climate, and water are the cultivation and suitability signals in the workbook.
 * Rank is recoverable surplus × digestibility ÷ delivered cost, then season and Napier suitability.
 */
export function rankCrops(rows: { id: FeedId; availableKtpa: number }[], opts: CropRankOpts): RankedFeed[] {
  const candidates: Candidate[] = rows
    .filter((row) => CROP_IDS.has(row.id) && row.availableKtpa > 0 && (opts.mode === "cbg" ? FEED_BY_ID[row.id].cbg : FEED_BY_ID[row.id].pellet))
    .map((row) => {
      const feed = FEED_BY_ID[row.id];
      const season = harvestWindow(row.id, opts.state).window;
      return {
        id: row.id,
        label: feed.label,
        availableKtpa: row.availableKtpa,
        price: deliveredPrice(row.id, opts),
        moisture: feed.moisture,
        yieldTPerT: opts.mode === "cbg" ? feed.plantCbgTPerT : feed.pelletYield,
        shred: feed.form === "straw" || feed.form === "stalk",
        season,
        score: 0,
        digest: opts.mode === "cbg" ? feed.cbgNm3PerT : feed.pelletYield,
        months: harvestMonths(season),
        suit: suitFactor(row.id, opts.suitability),
      };
    })
    .filter((row) => row.suit > 0);

  return candidates
    .map((row) => {
      const season = 0.85 + 0.15 * (row.months / 12);
      const score = row.price > 0 ? (row.availableKtpa * row.digest * season * row.suit) / row.price : 0;
      return {
        id: row.id,
        label: row.label,
        availableKtpa: row.availableKtpa,
        price: row.price,
        moisture: row.moisture,
        yieldTPerT: row.yieldTPerT,
        shred: row.shred,
        season: row.season,
        score,
      };
    })
    .sort((a, b) => b.score - a.score || b.availableKtpa - a.availableKtpa);
}

/** Top three suitable crops, then other usable feeds if the catchment has fewer than three crops. */
export function topCropFeeds<T extends { id: FeedId }>(crops: T[], fallback: T[], count = 3) {
  const picked = crops.slice(0, count);
  if (picked.length >= count) return picked;
  const seen = new Set(picked.map((row) => row.id));
  return [...picked, ...fallback.filter((row) => !seen.has(row.id))].slice(0, count);
}
