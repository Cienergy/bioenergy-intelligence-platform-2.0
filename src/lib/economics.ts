import { feedLabel, titleCase } from "./deskFormat";
import { FEED_BY_ID, priceFor, stateCodeOf, type FeedId } from "./feedCatalog";
import { rankCrops, topCropFeeds } from "./cropSuitability";
import { rankFeeds } from "./feedRank";
import { carbonForPlant } from "./plantCarbon";
import type { PlantCase } from "./plantCase";
import { designPlant, type MixLine, type PlantDesign } from "./plantDesign";
import { financePlant, type FinanceResult } from "./plantFinance";
import { plantYieldTPerT, type InventoryConfig } from "./plantInventory";
import { projectReturns, type OperatingYear, type ProjectReturns, type ReturnAssumptions } from "./projectReturns";
import { screeningIrr } from "./screening";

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
  cbg: [5, 8, 10, 12, 15, 18, 20, 22, 25, 28, 30],
  pellet: [40, 50, 60, 80, 100, 120, 150, 180, 200, 250],
};
export const DEFAULT_SIZE: Record<EconProduct, number> = { cbg: 20, pellet: 60 };
export const SENSITIVITY_SIZES: Record<EconProduct, number[]> = {
  cbg: [8, 12, 18, 20, 25, 28, 30],
  pellet: [40, 60, 80, 100, 150, 200, 250],
};
export const DEFAULT_SHARES = [40, 40, 20];

type Pool = { id: FeedId; availableKtpa: number }[];
type Place = {
  state?: string | null;
  stateCode?: string | null;
  govSupport?: string | null;
  energyCropSuitability?: "High" | "Medium" | "Low" | null;
};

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
  const usable = usableFeeds(pool, product);
  const code = stateCodeOf(place.state, place.stateCode);
  const crops = rankCrops(usable, {
    stateCode: code,
    state: place.state,
    mode: product,
    pelletPrices: inv.pelletPrices,
    suitability: place.energyCropSuitability,
  });
  const top = topCropFeeds(crops, rankFeeds(usable, code, place.state, product, inv.pelletPrices));
  return normalise(top.map((row, i) => ({ id: row.id, share: DEFAULT_SHARES[i] ?? 0 })));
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

export type CostSheetRow = {
  sr: string;
  label: string;
  uom: string;
  rate: string;
  norm: string;
  perKg: string;
  cr: string;
  kind: "head" | "line" | "total" | "margin" | "return";
  mark?: "rate" | "power" | "payback" | "paybackOn";
};

const n1 = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** Interest during construction: debt drawn evenly across the construction period. */
export function idcLakh(capexLakh: number, a: ReturnAssumptions) {
  return capexLakh * a.debtShare * a.interestRate * (Math.max(0, a.constructionMonths) / 12) * 0.5;
}

function sheetReturn(capexLakh: number, ebitdaLakh: number) {
  const payback = ebitdaLakh > 0 ? capexLakh / ebitdaLakh : null;
  const irr = screeningIrr(capexLakh, ebitdaLakh);
  return {
    payback: payback == null ? "—" : n1(payback),
    irr: irr == null ? "—" : `${Math.round(irr * 1000) / 10}%`,
  };
}

/** Y1 cost sheet in the unit-cost columns used on the return sheet. */
export function unitCostSheet(
  base: EconBase,
  inputs: EconInputs,
  inv: InventoryConfig,
  util: number,
  a: ReturnAssumptions,
  subsidyOn: boolean
): CostSheetRow[] {
  const { design, finance } = base;
  const cbg = design.product === "cbg";
  const sheet = operatingSheet(base, inputs, inv, util);
  const kg = design.annualOutputT * 1000 * util;
  const perKg = (lakh: number) => (kg > 0 ? (lakh * 1e5) / kg : 0);
  const cr = (lakh: number) => n1(lakh / 100);
  const rows: CostSheetRow[] = [];
  const blank = { uom: "", rate: "", norm: "", perKg: "", cr: "" };

  const revenueLine = (sr: string, label: string, uom: string, rate: number, norm: number, lakh: number, mark?: CostSheetRow["mark"]) => {
    rows.push({ sr, label, uom, rate: n2(rate), norm: n1(norm), perKg: n1(perKg(lakh)), cr: cr(lakh), kind: "line", mark });
  };
  const fixedCost = (sr: string, label: string, lakh: number) => {
    rows.push({
      sr,
      label,
      uom: "INR Cr p.a.",
      rate: n1(lakh / 100),
      norm: "1.0",
      perKg: n1(perKg(lakh)),
      cr: cr(lakh),
      kind: "line",
    });
  };

  rows.push({ sr: "1", label: "Revenue", ...blank, perKg: n1(perKg(sheet.revenueLakh)), cr: cr(sheet.revenueLakh), kind: "head" });
  const productLakh = sheet.revenue.find((line) => line.label === (cbg ? "CBG" : "Pellets"))?.lakh ?? 0;
  revenueLine("1.1", cbg ? "CBG Sales - Avg. Landed Cost" : "Pellet Sales - Avg. Landed Cost", "INR/ Kg", inputs.productPrice, inputs.saleShare, productLakh, "rate");

  let rev = 2;
  if (cbg) {
    const fom = sheet.revenue.find((line) => line.label === "FOM");
    const fomT = fom ? (fom.ktpa ?? 0) * 1000 : 0;
    revenueLine(`1.${rev++}`, "Solid Bio-Fertilizer Sales", "INR/ Kg", inputs.fomPrice, kg > 0 ? (fomT * 1000) / kg : 0, fom?.lakh ?? 0, "rate");
    const lfom = sheet.revenue.find((line) => line.label === "LFOM");
    if (lfom) {
      const lfomT = (lfom.ktpa ?? 0) * 1000;
      revenueLine(`1.${rev++}`, "Liquid Bio-Fertilizer Sales", "INR/ Kg", inputs.lfomPrice, kg > 0 ? (lfomT * 1000) / kg : 0, lfom.lakh, "rate");
    }
  }
  const carbon = sheet.revenue.find((line) => line.label === "Carbon Credits");
  const carbonRate = (inputs.carbonUsd * inputs.fx) / 1000;
  const carbonLakh = carbon?.lakh ?? 0;
  const carbonPerKg = perKg(carbonLakh);
  revenueLine(`1.${rev}`, "Estimated Carbon Credits", "INR/ Kg", carbonRate, carbonRate > 0 ? carbonPerKg / carbonRate : 0, carbonLakh, "rate");

  const feedT = finance.lines.reduce((s, line) => s + line.tonnes, 0) * util;
  const feedKgRate = sheet.weightedCost / 1000;
  const powerT = inputs.powerTariff ?? finance.powerTariff;
  const kwh = (design.dailyKwh > 0 ? design.dailyKwh : design.runningKw * design.hoursPerDay) * design.operatingDays * util;
  const powerLakh = (kwh * powerT) / 1e5;
  const omLakh = finance.rmLakh + finance.dryerLakh * util + finance.loaderLakh;
  const sgaLakh = finance.overheadLakh + finance.corporateLakh + finance.rentLakh;
  const transportLakh = finance.transportLakh * util;

  rows.push({ sr: "2", label: "OPEX", ...blank, perKg: n1(perKg(sheet.costLakh)), cr: cr(sheet.costLakh), kind: "head" });
  rows.push({
    sr: "2.1",
    label: "Feedstock Cost",
    uom: "INR/ Kg Feed",
    rate: n2(feedKgRate),
    norm: n1(kg > 0 ? (feedT * 1000) / kg : 0),
    perKg: n1(perKg(sheet.feedstockLakh)),
    cr: cr(sheet.feedstockLakh),
    kind: "line",
    mark: "rate",
  });
  rows.push({
    sr: "2.2",
    label: "Electricity Cost",
    uom: "INR/ kWh",
    rate: n2(powerT),
    norm: n1(kg > 0 ? kwh / kg : 0),
    perKg: n1(perKg(powerLakh)),
    cr: cr(powerLakh),
    kind: "line",
    mark: "power",
  });
  fixedCost("2.3", "Direct Manpower Cost", finance.labourLakh);
  fixedCost("2.4", "Plant O&M Consumables", omLakh);
  fixedCost("2.5", "SG&A, Insurance.", sgaLakh);
  rows.push({
    sr: "2.6",
    label: "Transport Cost (incl. DCU)",
    uom: "INR/ Kg",
    rate: n2(kg > 0 ? (transportLakh * 1e5) / kg : 0),
    norm: "1.0",
    perKg: n1(perKg(transportLakh)),
    cr: cr(transportLakh),
    kind: "line",
  });

  rows.push({ sr: "3", label: "EBITDA", ...blank, perKg: n1(perKg(sheet.ebitdaLakh)), cr: cr(sheet.ebitdaLakh), kind: "total" });
  const margin = sheet.revenueLakh > 0 ? `${Math.round((sheet.ebitdaLakh / sheet.revenueLakh) * 100)}%` : "—";
  rows.push({ sr: "4", label: "EBITDA Margin", uom: "%", rate: "", norm: "", perKg: margin, cr: margin, kind: "margin" });

  const gross = finance.capexLakh + idcLakh(finance.capexLakh, a);
  const subsidy = subsidyOn ? finance.centralSubsidyLakh + finance.stateSubsidyLakh : 0;
  const net = Math.max(0, gross - subsidy);
  const plain = sheetReturn(gross, sheet.ebitdaLakh);
  const supported = sheetReturn(net, sheet.ebitdaLakh);

  rows.push({ sr: "5", label: "Project Return W/o Incentives", ...blank, kind: "return" });
  rows.push({ sr: "5.1", label: "Total CAPEX incl. IDC", uom: "INR Cr", rate: "", norm: "", perKg: "", cr: cr(gross), kind: "line" });
  rows.push({ sr: "5.2", label: "Simple Payback", uom: "Years", rate: "", norm: "", perKg: "", cr: plain.payback, kind: "line", mark: "payback" });
  rows.push({ sr: "5.3", label: "Project IRR (10 years)", uom: "%", rate: "", norm: "", perKg: "", cr: plain.irr, kind: "line" });
  rows.push({ sr: "6", label: "Project Return with Incentives", ...blank, kind: "return" });
  rows.push({ sr: "6.1", label: "Total CAPEX incl. IDC + Subsidy", uom: "INR Cr", rate: "", norm: "", perKg: "", cr: cr(net), kind: "line" });
  rows.push({ sr: "6.2", label: "Simple Payback", uom: "Years", rate: "", norm: "", perKg: "", cr: supported.payback, kind: "line", mark: "paybackOn" });
  rows.push({ sr: "6.3", label: "Project IRR (10 years)", uom: "%", rate: "", norm: "", perKg: "", cr: supported.irr, kind: "line" });
  return rows;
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
