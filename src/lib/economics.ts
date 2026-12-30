import { feedLabel, titleCase } from "./deskFormat";
import { FEED_BY_ID, priceFor, stateCodeOf, type FeedId } from "./feedCatalog";
import { rankFeeds } from "./feedRank";
import { carbonForPlant } from "./plantCarbon";
import type { PlantCase } from "./plantCase";
import { designPlant, type MixLine, type PlantDesign } from "./plantDesign";
import { financePlant, type FinanceResult } from "./plantFinance";
import { plantYieldTPerT, type InventoryConfig } from "./plantInventory";
import { projectReturns, type OperatingYear, type ProjectReturns, type ReturnAssumptions } from "./projectReturns";

export type EconProduct = "cbg" | "pellet";
export type FeedShare = { id: FeedId; share: number };
export type Digestate = "FOM + LFOM" | "FOM" | "LFOM" | "None";
export const DIGESTATE_OPTIONS: Digestate[] = ["FOM", "FOM + LFOM", "LFOM", "None"];
export const DEFAULT_DIGESTATE: Digestate = "FOM";
export const PACKAGING_OPTIONS = ["Bags", "Bulk"];

/** Digestate choice with its packaging, as "FOM, Bags". */
export function digestateLabel(digestate: Digestate, packaging: string) {
  return digestate.startsWith("FOM") ? `${digestate}, ${packaging}` : digestate;
}

export type SubsidyCase = "none" | "central" | "both";

/** The pellet model's smallest plant is one pair of lines, about 60 TPD. */
export const PLANT_SIZES: Record<EconProduct, number[]> = {
  cbg: [5, 10, 12.5, 15, 17.5, 20, 25, 30, 40, 50, 60, 75, 100],
  pellet: [40, 50, 60, 80, 100, 120, 150, 180, 200, 250],
};
export const DEFAULT_SIZE: Record<EconProduct, number> = { cbg: 20, pellet: 60 };
export const SENSITIVITY_SIZES: Record<EconProduct, number[]> = {
  cbg: [10, 15, 20, 25, 30, 40, 50],
  pellet: [40, 60, 80, 100, 150, 200, 250],
};
export const DEFAULT_SHARES = [40, 40, 20];

type Pool = { id: FeedId; availableKtpa: number }[];
type Place = { state?: string | null; stateCode?: string | null; govSupport?: string | null };

export function feedName(id: FeedId) {
  const label = feedLabel(FEED_BY_ID[id].label);
  return label.includes("/") ? label : titleCase(label).replace("Msw", "MSW");
}

function yieldOf(id: FeedId, product: EconProduct, inv: InventoryConfig) {
  return product === "cbg" ? plantYieldTPerT(inv, id) : FEED_BY_ID[id].pelletYield;
}

export function usableFeeds(pool: Pool, product: EconProduct) {
  return pool.filter((row) => row.availableKtpa > 0 && (product === "cbg" ? FEED_BY_ID[row.id].cbg : FEED_BY_ID[row.id].pellet));
}

export function defaultShares(pool: Pool, product: EconProduct, place: Place, inv: InventoryConfig): FeedShare[] {
  const top = topFeeds(rankFeeds(usableFeeds(pool, product), stateCodeOf(place.state, place.stateCode), place.state, product, inv.pelletPrices), product);
  return normalise(top.map((row, i) => ({ id: row.id, share: DEFAULT_SHARES[i] })));
}

/** Best three feeds, passing over those too scarce to carry a fifth of the default plant. */
export function topFeeds<T extends { availableKtpa: number; yieldTPerT: number }>(ranked: T[], product: EconProduct) {
  const floor = ((DEFAULT_SIZE[product] * (product === "cbg" ? 340 : 300)) / 1000) * 0.2;
  const ample = ranked.filter((row) => row.availableKtpa * row.yieldTPerT >= floor);
  return [...ample, ...ranked.filter((row) => !ample.includes(row))].slice(0, 3);
}

/** Merge duplicates and rescale to 100. */
export function normalise(shares: FeedShare[]): FeedShare[] {
  const merged = new Map<FeedId, number>();
  for (const { id, share } of shares) if (share > 0) merged.set(id, (merged.get(id) || 0) + share);
  const total = [...merged.values()].reduce((s, v) => s + v, 0);
  return total > 0 ? [...merged].map(([id, share]) => ({ id, share: (share / total) * 100 })) : [];
}

/** Feed mass that delivers each feed's share of output, limited by what the catchment holds. */
export function mixFromShares(shares: FeedShare[], pool: Pool, product: EconProduct, targetTpd: number, inv: InventoryConfig): MixLine[] {
  const days = product === "cbg" ? inv.cbgDays : inv.pelletDays;
  // A small margin lets the design model trim to the exact target.
  const need = ((targetTpd * days) / 1000) * 1.1;
  const lines = normalise(shares)
    .map(({ id, share }) => {
      const y = yieldOf(id, product, inv);
      const avail = pool.find((row) => row.id === id)?.availableKtpa || 0;
      return { id, share, y, cap: avail * y, out: 0 };
    })
    .filter((line) => line.y > 0 && line.cap > 0);
  let left = need;
  let open = lines;
  while (left > 1e-9 && open.length) {
    const weight = open.reduce((s, l) => s + l.share, 0);
    const budget = left;
    for (const line of open) {
      const add = Math.min(line.cap - line.out, (budget * line.share) / weight);
      line.out += add;
      left -= add;
    }
    open = open.filter((line) => line.cap - line.out > 1e-9);
  }
  return lines.filter((l) => l.out > 0).map((l) => ({ id: l.id, useKtpa: l.out / l.y }));
}

export function sharesOf(mix: MixLine[], product: EconProduct, inv: InventoryConfig): FeedShare[] {
  return normalise(mix.map((line) => ({ id: line.id, share: line.useKtpa * yieldOf(line.id, product, inv) })));
}

export function savedShares(saved: PlantCase, product: EconProduct, inv: InventoryConfig) {
  return saved.shares?.length ? saved.shares : sharesOf(saved.mix, product, inv);
}

export function feedCost(id: FeedId, product: EconProduct, place: Place, inv: InventoryConfig) {
  const code = stateCodeOf(place.state, place.stateCode);
  return product === "pellet" && inv.pelletPrices[id] != null ? inv.pelletPrices[id]! : priceFor(code, id, inv.pelletPrices);
}

export type EconInputs = {
  productPrice: number; // INR/kg
  fomPrice: number; // INR/kg
  lfomPrice: number; // INR/kg
  carbonUsd: number;
  fx: number;
  powerTariff: number | null;
  saleShare: number;
  digestate: Digestate;
  carbon: boolean;
  feedCosts: Partial<Record<FeedId, number>>;
};

export type EconBase = { design: PlantDesign; finance: FinanceResult; credits: number; creditKeep: number };

export function buildBase(opts: { product: EconProduct; shares: FeedShare[]; pool: Pool; targetTpd: number; inv: InventoryConfig; place: Place; radiusKm: number }): EconBase | null {
  const { product, inv, place, targetTpd } = opts;
  const mix = mixFromShares(opts.shares, opts.pool, product, targetTpd, inv);
  if (!mix.length) return null;
  const design = designPlant({ product, mix, inv, targetOutputTpd: targetTpd, stateCode: place.stateCode });
  if (!(design.outputTpd > 0)) return null;
  const finance = financePlant({ design, ...place, state: place.state, inv, centralSubsidy: true, stateSubsidy: true });
  const carbon = carbonForPlant(design, opts.radiusKm);
  const credits = Math.max(0, carbon.issuable);
  const creditKeep = carbon.revenueInr > 0 ? carbon.revenueAfterLossInr / carbon.revenueInr : 1;
  return { design, finance, credits, creditKeep };
}

export type SheetLine = { label: string; ktpa?: number; rate?: string; lakh: number };
export type Sheet = {
  revenue: SheetLine[];
  costs: SheetLine[];
  revenueLakh: number;
  costLakh: number;
  feedstockLakh: number;
  ebitdaLakh: number;
  weightedCost: number;
};

const inr = (v: number, unit: string) => `${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })} INR/ ${unit}`;

/** Operating statement at a utilisation. Labour, repairs, rent and overheads stay fixed. */
export function operatingSheet(base: EconBase, inputs: EconInputs, inv: InventoryConfig, util: number, feedFactor = 1): Sheet {
  const { design, finance } = base;
  const cbg = design.product === "cbg";
  const sold = util * inputs.saleShare;
  const keep = 1 - (inv.handlingLoss ?? 0.1);
  const revenue: SheetLine[] = [];
  const sell = (label: string, tonnes: number, perT: number, rate: string) =>
    revenue.push({ label, ktpa: tonnes / 1000, rate, lakh: (tonnes * perT) / 1e5 });

  sell(cbg ? "CBG" : "Pellets", design.annualOutputT * sold, inputs.productPrice * 1000, inr(inputs.productPrice, "Kg"));
  const sellsFom = cbg && (inputs.digestate === "FOM" || inputs.digestate === "FOM + LFOM");
  const sellsLfom = cbg && inputs.digestate.includes("LFOM");
  if (sellsFom) sell("FOM", design.fomTpd * design.operatingDays * keep * util, inputs.fomPrice * 1000, inr(inputs.fomPrice, "Kg"));
  if (sellsLfom) sell("LFOM", design.lfomSellTpd * design.operatingDays * keep * util, inputs.lfomPrice * 1000, inr(inputs.lfomPrice, "Kg"));
  if (inputs.carbon) sell("Carbon Credits", base.credits * util, inputs.carbonUsd * inputs.fx * base.creditKeep, `${inputs.carbonUsd} USD/ Tons`);

  const costs: SheetLine[] = [];
  let feedstockLakh = 0;
  let tonnes = 0;
  for (const line of finance.lines) {
    const cost = (inputs.feedCosts[line.id] ?? line.price) * feedFactor;
    const t = line.tonnes * util;
    const lakh = (t * cost) / 1e5;
    feedstockLakh += lakh;
    tonnes += t;
    costs.push({ label: feedName(line.id), ktpa: t / 1000, rate: inr(cost, "MT"), lakh });
  }
  const tariff = inputs.powerTariff ?? finance.powerTariff;
  const kwh = (design.dailyKwh > 0 ? design.dailyKwh : design.runningKw * design.hoursPerDay) * design.operatingDays * util;
  costs.push({ label: "Power", rate: inr(tariff, "kWh"), lakh: (kwh * tariff) / 1e5 });
  const other: [string, number][] = [
    ["Labour", finance.labourLakh],
    ["Repairs & Maintenance", finance.rmLakh],
    ["Drying", finance.dryerLakh * util],
    ["Transport", finance.transportLakh * util],
    ["Loaders", finance.loaderLakh],
    ["Rent", finance.rentLakh],
    ["Overheads", finance.overheadLakh + finance.corporateLakh],
  ];
  for (const [label, lakh] of other) if (lakh > 0) costs.push({ label, lakh });

  const revenueLakh = revenue.reduce((s, l) => s + l.lakh, 0);
  const costLakh = costs.reduce((s, l) => s + l.lakh, 0);
  return { revenue, costs, revenueLakh, costLakh, feedstockLakh, ebitdaLakh: revenueLakh - costLakh, weightedCost: tonnes > 0 ? (feedstockLakh * 1e5) / tonnes : 0 };
}

export function subsidyFor(finance: FinanceResult, which: SubsidyCase) {
  if (which === "none") return 0;
  return finance.centralSubsidyLakh + (which === "both" ? finance.stateSubsidyLakh : 0);
}

const asYear = (s: Sheet): OperatingYear => ({ revenue: s.revenueLakh, feedstock: s.feedstockLakh, ebitda: s.ebitdaLakh });

export function evaluate(base: EconBase, inputs: EconInputs, inv: InventoryConfig, a: ReturnAssumptions, which: SubsidyCase, capexFactor = 1, feedFactor = 1): ProjectReturns {
  return projectReturns({
    capexLakh: base.finance.capexLakh * capexFactor,
    subsidyLakh: subsidyFor(base.finance, which),
    y1: asYear(operatingSheet(base, inputs, inv, a.utilisationY1, feedFactor)),
    later: asYear(operatingSheet(base, inputs, inv, a.utilisationLater, feedFactor)),
    assumptions: a,
  });
}
