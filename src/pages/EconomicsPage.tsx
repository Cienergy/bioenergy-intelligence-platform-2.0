import { useMemo, useRef, useState, type ReactNode } from "react";
import { actionClass, FilterBar, FilterField, PageHeading, readonlyClass, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { CBG_DAYS, ktpa, PELLET_DAYS, tpdToKtpa, withKtpa } from "../lib/deskFormat";
import {
  buildBase,
  DEFAULT_DIGESTATE,
  DEFAULT_SIZE,
  DIGESTATE_OPTIONS,
  digestateLabel,
  PACKAGING_OPTIONS,
  feedName,
  SENSITIVITY_SIZES,
  defaultShares,
  evaluate,
  feedCost,
  mixFromShares,
  normalise,
  operatingSheet,
  PLANT_SIZES,
  savedShares,
  sharesOf,
  subsidyFor,
  usableFeeds,
  type Digestate,
  type EconInputs,
  type EconProduct,
  type FeedShare,
  type SheetLine,
  type SubsidyCase,
} from "../lib/economics";
import type { FeedId } from "../lib/feedCatalog";
import { savePlantCase, usePlantCase } from "../lib/plantCase";
import { useInventory, type InventoryConfig } from "../lib/plantInventory";
import { DEFAULT_ASSUMPTIONS, type ProjectReturns, type ReturnAssumptions } from "../lib/projectReturns";
import { siteKey, useSite } from "../lib/SiteContext";
import { defaultTaluka, talukasForDistrict } from "../lib/talukaSelect";
import { findDistrictInState, matchesState, type Taluka } from "../lib/types";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { cn, fmt, fmtCr } from "../lib/utils";

type Panel = "assumptions" | "returns" | "sensitivity";
type Metric = "projectIrr" | "equityIrr" | "dscr" | "paybackYears" | "ebitdaLakh";
type Lever = "capex" | "feed" | "size";
type Draft = { inputs: EconInputs; a: ReturnAssumptions; capexShift: number; feedDelta: number; subsidy: SubsidyCase; sizes: number[]; costState?: string | null };

const METRICS: Record<Metric, string> = {
  projectIrr: "Project IRR",
  equityIrr: "Equity IRR",
  dscr: "DSCR",
  paybackYears: "Simple Payback",
  ebitdaLakh: "Annual EBITDA",
};

/** Edits survive moving between pages in the same session. */
const drafts = new Map<EconProduct, Draft>();

function freshDraft(product: EconProduct, inv: InventoryConfig): Draft {
  return {
    inputs: {
      productPrice: product === "cbg" ? inv.cbgPricePerKg : inv.pelletPricePerT / 1000,
      fomPrice: inv.fomPricePerT / 1000,
      lfomPrice: (inv.lfomPricePerT ?? 1000) / 1000,
      carbonUsd: 10,
      fx: 93,
      powerTariff: null,
      saleShare: 1,
      digestate: DEFAULT_DIGESTATE,
      carbon: true,
      feedCosts: {},
    },
    // The deck's 55% steady-state utilisation is for CBG plants.
    a: product === "cbg" ? DEFAULT_ASSUMPTIONS : { ...DEFAULT_ASSUMPTIONS, utilisationLater: 1 },
    capexShift: 0,
    feedDelta: 10,
    subsidy: "none",
    sizes: SENSITIVITY_SIZES[product],
  };
}

const name = feedName;
const pct = (v: number | null) => (v == null ? "—" : `${fmt(v * 100, 1)}%`);
const cr = (v: number) => `₹ ${fmtCr(v)} Cr`;
const round = (v: number) => Math.round(v * 100) / 100;

function show(metric: Metric, r: ProjectReturns) {
  if (metric === "projectIrr" || metric === "equityIrr") return pct(r[metric]);
  if (metric === "dscr") return r.dscr == null ? "—" : `${fmt(r.dscr, 1)}x`;
  if (metric === "paybackYears") return r.paybackYears == null ? "—" : `${fmt(r.paybackYears, 1)} years`;
  return cr(r.ebitdaLakh);
}

export function EconomicsPage() {
  const { mode, loading, error, data } = useData();
  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;
  const product: EconProduct = mode === "pellet" ? "pellet" : "cbg";
  return <Economics key={product} product={product} />;
}

function Economics({ product }: { product: EconProduct }) {
  const { data } = useData();
  const { inventory } = useInventory();
  const { replaceSite } = useSite();
  const { site, district, pool } = useSiteCatchment();
  const stored = usePlantCase();
  const key = siteKey(site);
  const saved = stored?.siteKey === key && stored.product === product && stored.mix.length ? stored : null;
  const cbg = product === "cbg";
  const days = cbg ? CBG_DAYS : PELLET_DAYS;
  const central = cbg ? "MoPNG" : "MNRE";
  const caseNames: Record<SubsidyCase, string> = { none: "No Subsidy", central: `${central} Subsidy`, both: `${central} + State Subsidy` };

  const [panel, setPanel] = useState<Panel>("assumptions");
  const [metric, setMetric] = useState<Metric>("projectIrr");
  const [year, setYear] = useState<"y1" | "y2">("y1");
  const [lever, setLever] = useState<Lever | null>("capex");
  const chart = useRef<HTMLDivElement>(null);
  const [draft, setDraftState] = useState<Draft>(() => drafts.get(product) ?? freshDraft(product, inventory));
  const setDraft = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch };
    drafts.set(product, next);
    setDraftState(next);
  };

  const { a } = draft;
  const digestate = (saved?.digestate as Digestate | undefined) ?? draft.inputs.digestate;
  // Feed costs edited for one state do not carry to another.
  const sameState = draft.costState === district?.state;
  const inputs = useMemo(
    () => ({ ...draft.inputs, digestate, feedCosts: sameState ? draft.inputs.feedCosts : {} }),
    [draft.inputs, digestate, sameState]
  );
  const setInput = (patch: Partial<EconInputs>) => setDraft({ inputs: { ...inputs, ...patch }, costState: district?.state });
  const setA = (k: keyof ReturnAssumptions, v: number) => setDraft({ a: { ...a, [k]: v } });

  const savedTarget = saved?.targetOutputTpd || DEFAULT_SIZE[product];
  const target = PLANT_SIZES[product].includes(savedTarget) ? savedTarget : DEFAULT_SIZE[product];
  const saleMode = saved?.saleMode || "Pipeline Injection";
  const shares = useMemo<FeedShare[]>(() => {
    if (!district) return [];
    return saved ? savedShares(saved, product, inventory) : defaultShares(pool, product, district, inventory);
  }, [saved, district, pool, product, inventory]);

  const persist = (patch: { shares?: FeedShare[]; target?: number; saleMode?: string; digestate?: Digestate; packaging?: string }) => {
    if (!site) return;
    const nextShares = patch.shares ?? shares;
    const nextTarget = patch.target ?? target;
    const mix = mixFromShares(nextShares, pool, product, nextTarget, inventory);
    if (!mix.length) return;
    savePlantCase({
      state: site.state,
      district: site.district,
      siteKey: key,
      product,
      mix,
      shares: normalise(nextShares),
      targetOutputTpd: nextTarget,
      saleMode: patch.saleMode ?? saleMode,
      digestate: patch.digestate ?? digestate,
      packaging: patch.packaging ?? packaging,
      poolAvail: Object.fromEntries(pool.map((row) => [row.id, row.availableKtpa])),
    });
  };

  const states = useMemo(() => [...new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[])].sort(), [data]);
  const districts = useMemo(
    () => (data?.districts || []).filter((d) => matchesState(d.state, district?.state || "") && d.district).sort((a, b) => (a.district || "").localeCompare(b.district || "")),
    [data, district?.state]
  );
  const tehsils = useMemo(
    () => (data && district ? talukasForDistrict(data.talukas || [], data.districts, district.state || "", district.district || "") : []),
    [data, district]
  );
  const choosePlace = (state: string, districtName: string, tehsil?: Taluka) => {
    if (!data) return;
    const host = findDistrictInState(data.districts, state, districtName);
    const row = tehsil || defaultTaluka(data.talukas || [], data.districts, host);
    if (!host || row?.lat == null || row.lon == null) return;
    replaceSite({ state, district: districtName, taluka: row.taluka || undefined, lat: row.lat, lon: row.lon, radiusKm: site?.radiusKm ?? 60, label: row.taluka || districtName, source: "location" });
  };
  const chooseState = (state: string) => {
    if (!data) return;
    // A state-only choice lands on that state's best-supplied district.
    const options = data.districts
      .filter((d) => matchesState(d.state, state) && d.district)
      .sort((x, y) => (y.netSurplusKtpa || 0) - (x.netSurplusKtpa || 0));
    for (const host of options.slice(0, 5)) {
      const row = defaultTaluka(data.talukas || [], data.districts, host);
      if (row?.lat == null || row.lon == null) continue;
      replaceSite({ state, district: host.district!, taluka: row.taluka || undefined, lat: row.lat, lon: row.lon, radiusKm: site?.radiusKm ?? 60, label: row.taluka || host.district!, source: "location" });
      return;
    }
  };

  const base = useMemo(
    () => (district && site ? buildBase({ product, shares, pool, targetTpd: target, inv: inventory, place: district, radiusKm: site.radiusKm }) : null),
    [district, site, product, shares, pool, target, inventory]
  );
  const packaging = saved?.packaging || "Bags";
  const ramps = a.utilisationY1 !== a.utilisationLater;
  const sheetYear = ramps ? year : "y1";
  const util = sheetYear === "y1" ? a.utilisationY1 : a.utilisationLater;
  const results = useMemo(() => {
    if (!base || panel !== "returns") return null;
    const run = (which: SubsidyCase) => evaluate(base, inputs, inventory, a, which);
    return { none: run("none"), central: run("central"), both: run("both"), sheet: operatingSheet(base, inputs, inventory, util) };
  }, [base, panel, inputs, inventory, a, util]);
  const sizeBases = useMemo(
    () =>
      panel === "sensitivity" && district && site
        ? draft.sizes.map((size) => buildBase({ product, shares, pool, targetTpd: size, inv: inventory, place: district, radiusKm: site.radiusKm }))
        : [],
    [panel, district, site, draft.sizes, product, shares, pool, inventory]
  );
  // The chosen capex level comes first; scrolling the chart shows the neighbouring levels.
  const levels = useMemo(
    () =>
      [draft.capexShift, draft.capexShift - 10, draft.capexShift + 10]
        .filter((shift) => shift > -100)
        .map((shift) => ({
          shift,
          grid: sizeBases.map((b) => {
            if (!b) return null;
            const at = (f: number) => evaluate(b, inputs, inventory, a, draft.subsidy, 1 + shift / 100, f);
            const d = draft.feedDelta / 100;
            return { high: at(1 + d), base: at(1), low: at(1 - d) };
          }),
        })),
    [sizeBases, inputs, inventory, a, draft.subsidy, draft.capexShift, draft.feedDelta]
  );

  const feeds = usableFeeds(pool, product);
  const spare = feeds.filter((f) => !shares.some((s) => s.id === f.id));
  const actual = base ? sharesOf(base.design.mix, product, inventory) : [];
  const actualOf = (id: FeedId) => actual.find((s) => s.id === id)?.share ?? 0;
  const swapFeed = (i: number, id: string) =>
    persist({ shares: id ? shares.map((s, j) => (j === i ? { ...s, id: id as FeedId } : s)) : shares.filter((_, j) => j !== i) });
  const setShare = (i: number, v: number) => {
    if (shares.length < 2 || v <= 0) return;
    const rest = shares.reduce((s, row, j) => (j === i ? s : s + row.share), 0) || 1;
    persist({ shares: shares.map((s, j) => ({ ...s, share: j === i ? v : (s.share / rest) * (100 - v) })) });
  };
  const sizes = PLANT_SIZES[product].includes(target) ? PLANT_SIZES[product] : [...PLANT_SIZES[product], target].sort((x, y) => x - y);
  const short = base && base.design.outputTpd < target - 0.1;

  const pctField = (label: string, k: keyof ReturnAssumptions) => (
    <Field label={label} unit="%" value={round(a[k] * 100)} max={100} onChange={(v) => setA(k, v / 100)} />
  );
  const numField = (label: string, k: keyof ReturnAssumptions, unit: string, min: number, max: number, narrow = false) => (
    <Field narrow={narrow} label={label} unit={` ${unit}`} value={a[k]} min={min} max={max} onChange={(v) => setA(k, v)} />
  );

  const digestateChoices = DIGESTATE_OPTIONS.flatMap((d) => (d.startsWith("FOM") ? PACKAGING_OPTIONS.map((p) => digestateLabel(d, p)) : [d]));
  const chooseDigestate = (choice: string) => {
    const [d, p] = choice.split(", ");
    persist({ digestate: d as Digestate, packaging: p });
  };
  const setSize = (i: number, v: number) => setDraft({ sizes: draft.sizes.map((o, j) => (j === i ? (cbg ? v : (v * 1000) / days) : o)) });
  const sizeShown = (tpd: number) => (cbg ? tpd : round(tpdToKtpa(tpd, days)));
  const sizeUnit = cbg ? "TPD" : "KTPA";
  const fom = <Field label="FOM" suffix="INR/ Kg" value={inputs.fomPrice} onChange={(v) => setInput({ fomPrice: v })} />;
  const lfom = <Field label="LFOM" suffix="INR/ Kg" value={inputs.lfomPrice} onChange={(v) => setInput({ lfomPrice: v })} />;
  const capexLines = base
    ? [...base.design.capexLines.reduce((m, l) => (l.costLakh > 0 ? m.set(l.section, (m.get(l.section) || 0) + l.costLakh) : m), new Map<string, number>())]
    : [];

  return (
    <div className="fit-page relative">
      <PageHeading title="Project Economics" subtitle="Scenario-led economics with transparent assumptions and sensitivities" />
      {base && district ? (
        <nav className="mb-2 flex shrink-0 flex-wrap items-center gap-1.5 lg:absolute lg:right-0 lg:top-2 lg:mb-0">
          {short ? <span className="mr-2 text-xs font-bold text-[#c00000]">Feed limited to {withKtpa(base.design.annualOutputT / 1000)}</span> : null}
          {([["assumptions", "Assumptions"], ["returns", "Returns"], ["sensitivity", "Sensitivity"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(id)} className={cn("rounded-lg px-3 py-1 text-xs", panel === id ? "bg-[#004870] font-bold text-white" : "bg-[#eaf3f0] text-[#102b3a]")}>
              {label}
            </button>
          ))}
        </nav>
      ) : null}
      <FilterBar>
        <FilterField label="State" className="lg:max-w-[160px]">
          <select className={selectClass} value={district?.state || ""} onChange={(e) => chooseState(e.target.value)}>
            {district ? null : <option value="">Select State</option>}
            {states.map((s) => <option key={s}>{s}</option>)}
          </select>
        </FilterField>
        <FilterField label="District" className="lg:max-w-[160px]">
          <select className={selectClass} value={district?.district || ""} disabled={!district} onChange={(e) => choosePlace(district?.state || "", e.target.value)}>
            {district ? null : <option value="">Select District</option>}
            {districts.map((row) => <option key={row.district}>{row.district}</option>)}
          </select>
        </FilterField>
        <FilterField label="Tehsil" className="lg:max-w-[170px]">
          <select className={selectClass} value={site?.taluka || ""} disabled={!district} onChange={(e) => choosePlace(district?.state || "", district?.district || "", tehsils.find((row) => row.taluka === e.target.value))}>
            {site?.taluka ? null : <option value="">Select Tehsil</option>}
            {tehsils.map((row) => <option key={row.taluka}>{row.taluka}</option>)}
          </select>
        </FilterField>
        <FilterField label="Plant capacity" className="lg:max-w-[130px]">
          <select className={selectClass} value={String(target)} disabled={!shares.length} onChange={(e) => persist({ target: Number(e.target.value) })}>
            {sizes.map((s) => <option key={s} value={s}>{cbg ? `${s} TPD` : withKtpa(tpdToKtpa(s, days))}</option>)}
          </select>
        </FilterField>
        {panel === "assumptions" ? (
          <FilterField label="Feedstocks" className="lg:max-w-[340px]">
            <div className={readonlyClass}>{shares.map((s) => name(s.id)).join(" + ") || "—"}</div>
          </FilterField>
        ) : null}
        {panel === "sensitivity" ? (
          <FilterField label="Sensitivity" className="lg:max-w-[150px]">
            <select className={selectClass} value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
              {Object.entries(METRICS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </FilterField>
        ) : null}
        <button type="button" className={cn(actionClass, "lg:min-w-[210px]")} onClick={() => setPanel("returns")} disabled={!base}>Calculate</button>
      </FilterBar>

      {!base || !district ? (
        <div className="desk-empty">Pin a site on Feedstock or Location Scoring, then set the economics assumptions.</div>
      ) : panel === "assumptions" ? (
        <div className="fit-body grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(380px,37fr)_minmax(0,58fr)]">
          <section className="desk-panel fit-col min-h-0 rounded-lg">
            <div className="deck-bar">Feedstock & plant design</div>
            <div className="scroller flex-1 space-y-[clamp(20px,5vh,44px)] px-4 py-[clamp(14px,3.5vh,30px)]">
              <div>
                <div className="deck-label mb-2.5">Selected feedstocks</div>
                <div className="econ-rows">
                  {shares.map((s, i) => {
                    const got = actualOf(s.id);
                    const off = Math.abs(got - s.share) > 3;
                    return (
                      <div key={s.id} className="grid grid-cols-[minmax(0,150px)_50px_56px_auto] items-center gap-1.5 sm:grid-cols-[minmax(0,150px)_62px_66px_auto] sm:gap-2">
                        <select aria-label={`Feedstock ${i + 1}`} className="deck-chip chip-teal w-full" value={s.id} onChange={(e) => swapFeed(i, e.target.value)}>
                          {feeds.filter((f) => f.id === s.id || spare.includes(f)).map((f) => <option key={f.id} value={f.id}>{name(f.id)}</option>)}
                          {shares.length > 1 ? <option value="">Remove</option> : null}
                        </select>
                        <label className={cn("deck-chip chip-white px-1", off ? "text-[#ed7d31]" : "text-[#008673]")} title={off ? `${fmt(got, 0)}% achievable with available feed` : "% of output"}>
                          <Num label={`${name(s.id)} share`} value={Math.round(s.share)} min={1} max={100} onChange={(v) => setShare(i, v)} fit />%
                        </label>
                        <span className="deck-chip chip-white px-1 text-[#008673]">
                          <Num label={`${name(s.id)} cost`} value={Math.round(inputs.feedCosts[s.id] ?? feedCost(s.id, product, district, inventory))} onChange={(v) => setInput({ feedCosts: { ...inputs.feedCosts, [s.id]: v } })} />
                        </span>
                        <Unit>INR/ MT</Unit>
                      </div>
                    );
                  })}
                  {shares.length < 3 && spare.length ? (
                    <select aria-label="Add feedstock" className="deck-chip chip-teal w-[150px]" value="" onChange={(e) => e.target.value && persist({ shares: [...shares.map((s) => ({ ...s, share: s.share * 0.8 })), { id: e.target.value as FeedId, share: 20 }] })}>
                      <option value="">+ Feedstock</option>
                      {spare.map((f) => <option key={f.id} value={f.id}>{name(f.id)}</option>)}
                    </select>
                  ) : null}
                </div>
              </div>
              <div>
                <div className="deck-label mb-2.5">Selected products</div>
                <div className="econ-rows">
                  <Product label={cbg ? "CBG Sale Mode" : "Pellet Sale"} value={cbg ? saleMode : "Ex-Factory"} options={cbg ? ["Pipeline Injection", "Cascade"] : []} onChange={(v) => persist({ saleMode: v })}>
                    <label className="deck-chip chip-white px-1 text-[#008673]" title="Share of output sold"><Num label="Share of output sold" value={round(inputs.saleShare * 100)} max={100} onChange={(v) => setInput({ saleShare: v / 100 })} fit />%</label>
                  </Product>
                  {cbg ? <Product label="Digestate Sale" value={digestateLabel(digestate, packaging)} options={digestateChoices} onChange={chooseDigestate} /> : null}
                  <Product label="Carbon Credits" value={inputs.carbon ? "Yes" : "No"} options={["Yes", "No"]} onChange={(v) => setInput({ carbon: v === "Yes" })} />
                </div>
              </div>
            </div>
          </section>

          <section className="scroller scroller-fixed min-h-0 rounded-lg border border-[#e1ebe8] bg-white">
            <div className="econ-page">
              <div className="deck-bar sticky top-0 z-10 bg-[#eef3f1] text-[#5f7278]">Operating and revenue assumptions</div>
              <div className="space-y-[clamp(20px,5vh,44px)] px-4 py-[clamp(14px,3.5vh,30px)] md:px-5">
                <Group
                  title="Operating details"
                  side={<Field narrow label="Power Tariff" suffix="INR/ kWh" value={round(inputs.powerTariff ?? base.finance.powerTariff)} onChange={(v) => setInput({ powerTariff: v })} />}
                  foot={
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={cn("deck-chip chip-navy shrink-0", WIDE)}>Capacity Utilization</span>
                      <Box label="Capacity Utilization Y1" unit="%" value={round(a.utilisationY1 * 100)} max={100} onChange={(v) => setA("utilisationY1", v / 100)} />
                      <span className="mr-4"><Unit>Y1</Unit></span>
                      <Box label="Capacity Utilization Y2 Onwards" unit="%" value={round(a.utilisationLater * 100)} max={100} onChange={(v) => setA("utilisationLater", v / 100)} />
                      <Unit>Y2 Onwards</Unit>
                    </div>
                  }
                >
                  <Field label="Plant Operating Life" suffix="Years" value={a.lifeYears} min={1} max={40} onChange={(v) => setA("lifeYears", v)} />
                  <Field label="Construction Period" suffix="Months" value={a.constructionMonths} max={60} onChange={(v) => setA("constructionMonths", v)} />
                </Group>
                <Group title="Ex-factory product pricing" side={cbg && digestate === "FOM + LFOM" ? <Field narrow label="LFOM" suffix="INR/ Kg" value={inputs.lfomPrice} onChange={(v) => setInput({ lfomPrice: v })} /> : null}>
                  <Field label={cbg ? "CBG" : "Pellets"} suffix="INR/ Kg" value={inputs.productPrice} onChange={(v) => setInput({ productPrice: v })} />
                  {cbg && digestate.startsWith("FOM") ? fom : null}
                  {cbg && digestate === "LFOM" ? lfom : null}
                  {inputs.carbon ? <Field label="Carbon Credits" suffix="USD/ Tons" value={inputs.carbonUsd} onChange={(v) => setInput({ carbonUsd: v })} /> : null}
                </Group>
              </div>
            </div>
            <div className="econ-page">
              <div className="deck-bar sticky top-0 z-10 bg-[#eef3f1] text-[#5f7278]">Financial assumptions</div>
              <div className="space-y-[clamp(24px,7vh,60px)] px-4 py-[clamp(14px,3.5vh,30px)] md:px-5">
                <Group title="Financial details">
                  {pctField("Debt: Equity Ratio", "debtShare")}
                  {pctField("Interest Rate on TL", "interestRate")}
                  {numField("Loan Repayment Tenure", "tenureYears", "Y", 1, 40)}
                </Group>
                <Group
                  side={
                    <>
                      {numField("Debtor Days", "debtorDays", "Days", 0, 365, true)}
                      {numField("Creditor Days", "creditorDays", "Days", 0, 365, true)}
                      {numField("Inventory Days", "inventoryDays", "Days", 0, 365, true)}
                    </>
                  }
                >
                  {pctField("Corporate Tax Rate", "taxRate")}
                  {pctField("Depreciation Rate", "depreciationRate")}
                  <Field label="Exchange Rate ($/ INR)" value={inputs.fx} min={1} onChange={(v) => setInput({ fx: v })} />
                </Group>
              </div>
            </div>
          </section>
        </div>
      ) : results ? (
        <div className="fit-body grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:pt-3">
          <div className="scroller grid content-start gap-x-4 gap-y-1 sm:grid-cols-3 sm:grid-rows-[auto_auto]">
            {([
              ["none", "RETURNS (NO SUBSIDY)", "#eff1f5", "#004870", "#004870"],
              ["central", `RETURNS (${central} SUBSIDY)`, "#e5f4d8", "#00bca1", "#008673"],
              ["both", `RETURNS (${central} + STATE SUBSIDY)`, "#f4faf0", "#8dd255", "#3fa119"],
            ] as const).map(([id, title, bg, edge, color]) => {
              const r = results[id];
              const subsidy = subsidyFor(base.finance, id);
              const rows: [string, string][] = [
                ["Project IRR (Post Tax)", show("projectIrr", r)],
                ["Equity IRR (Post Tax)", show("equityIrr", r)],
                ["DSCR", show("dscr", r)],
                ["Simple Payback", show("paybackYears", r)],
                ["Annual EBITDA", show("ebitdaLakh", r)],
                ["Net Capex", cr(r.netCapexLakh)],
              ];
              return (
                <div key={id} className="grid gap-y-1 sm:row-span-2 sm:grid-rows-subgrid">
                  <div className="deck-label self-end tracking-[0.02em] normal-case xl:whitespace-nowrap">{title}</div>
                  <dl title={id === "both" ? base.finance.statePolicy?.note : undefined} className="flex flex-col gap-[clamp(8px,2.6vh,26px)] rounded-r-lg border border-l-[7px] border-line px-3.5 py-[clamp(10px,2vh,18px)]" style={{ background: bg, borderLeftColor: edge }}>
                    {rows.map(([label, value]) => (
                      <div key={label} title={label === "Net Capex" && subsidy > 0 ? `Subsidy ${cr(subsidy)}` : undefined}>
                        <dt className="text-[13px] leading-tight text-[#595959]">{label}</dt>
                        <dd className="whitespace-nowrap text-[19px] font-bold leading-tight tabular-nums" style={{ color }}>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
          </div>
          <section className="fit-col">
            <div className="mb-1 flex shrink-0 items-end justify-between gap-2">
              <div className="deck-label">{sheetYear === "y1" ? "Y1" : "Y2 onwards"} cost sheet</div>
              {ramps ? (
                <div className="flex gap-1">
                  {([["y1", `Y1 · ${pct(a.utilisationY1)}`], ["y2", `Y2+ · ${pct(a.utilisationLater)}`]] as const).map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={year === id} onClick={() => setYear(id)} className={cn("rounded px-2 py-0.5 text-[11px] font-bold", year === id ? "bg-[#004870] text-white" : "bg-[#eaf3f0]")}>{label}</button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="scroller scroller-fixed">
              <table className="w-full border-separate border-spacing-0 text-xs [&_td]:border-b [&_td]:border-[#e4eeeb] [&_td]:px-2 [&_td]:py-1 [&_th]:border-b [&_th]:border-[#e4eeeb] [&_th]:px-2 [&_th]:py-1.5">
                <thead className="sticky top-0 bg-[#00bca1] text-white">
                  <tr><th className="text-left">Item</th><th>KTPA</th><th>Cost / Price</th><th>₹ Cr</th></tr>
                </thead>
                <tbody>
                  <Head>Capital</Head>
                  <Total label="Gross Capex" v={base.finance.capexLakh} />
                  <Line i={0} line={{ label: `${central} Subsidy`, lakh: base.finance.centralSubsidyLakh }} />
                  <Line i={1} line={{ label: "State Subsidy", lakh: base.finance.stateSubsidyLakh }} />
                  <Head>Revenue</Head>
                  {results.sheet.revenue.map((l, i) => <Line key={l.label} line={l} i={i} />)}
                  <Total label="Total Revenue" v={results.sheet.revenueLakh} />
                  <Head>Operating Costs</Head>
                  {results.sheet.costs.map((l, i) => <Line key={l.label} line={l} i={i} />)}
                  <Total label="Total Operating Cost" v={results.sheet.costLakh} />
                  <Total label="EBITDA" v={results.sheet.ebitdaLakh} strong />
                  <Line i={1} line={{ label: "Weighted Feed Cost", ktpa: (base.design.annualFeedT / 1000) * util, rate: `${fmt(results.sheet.weightedCost, 0)} INR/ MT`, lakh: results.sheet.feedstockLakh }} />
                  <Head>Capex Breakdown</Head>
                  {capexLines.map(([label, lakh], i) => <Line key={label} i={i} line={{ label, lakh }} />)}
                  <Line i={capexLines.length} line={{ label: "Working Capital (Y1)", lakh: results.none.workingCapitalLakh }} />
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="fit-body grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)] lg:pt-5">
          <aside className="scroller space-y-2 text-[14px]">
            <div className="deck-label mb-3 pt-3">Sensitivity levers</div>
            {([["capex", "CAPEX / Subsidy"], ["feed", "Feedstock Cost"], ["size", "Plant Size"]] as const).map(([id, label]) => (
              <button key={id} type="button" aria-expanded={lever === id} onClick={() => setLever(lever === id ? null : id)} className={cn("block h-9 w-full max-w-[170px] rounded-xl border bg-[#eaf3f0] px-3 text-left text-black", lever === id ? "border-[#00a78e]" : "border-[#eaf3f0]")}>
                {label}
              </button>
            ))}
            {lever ? (
              <div className="space-y-2 pt-3 text-xs">
                {lever === "capex" ? (
                  <>
                    <label className="block">
                      <span className="deck-label mb-1 block">CAPEX change (%)</span>
                      <span className={cn(selectClass, "flex items-center bg-none font-bold")}><Num label="CAPEX change" value={draft.capexShift} min={-80} max={200} onChange={(v) => { setDraft({ capexShift: v }); chart.current?.scrollTo({ top: 0 }); }} /></span>
                    </label>
                    <label className="block">
                      <span className="deck-label mb-1 block">Subsidy</span>
                      <select aria-label="Subsidy" className={selectClass} value={draft.subsidy} onChange={(e) => setDraft({ subsidy: e.target.value as SubsidyCase })}>
                        {Object.entries(caseNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                      </select>
                    </label>
                  </>
                ) : lever === "feed" ? (
                  <label className="block">
                    <span className="deck-label mb-1 block">Feedstock cost change (±%)</span>
                    <span className={cn(selectClass, "flex items-center bg-none font-bold")}><Num label="Feedstock cost change" value={draft.feedDelta} max={100} onChange={(v) => setDraft({ feedDelta: v })} /></span>
                  </label>
                ) : (
                  <div>
                    <span className="deck-label mb-1 block">Plant size ({sizeUnit})</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {draft.sizes.map((s, i) => (
                        <span key={i} className={cn(selectClass, "flex items-center bg-none font-bold")}><Num label={`Plant size ${i + 1} (${sizeUnit})`} value={sizeShown(s)} min={0.1} max={100} onChange={(v) => setSize(i, v)} /></span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </aside>
          <section ref={chart} className="scroller h-[340px] snap-y snap-mandatory self-start overflow-y-scroll rounded-lg border border-[#e1ebe8] bg-white">
            {levels.map(({ shift, grid }, n) => {
              const tag = n ? ` at CAPEX ${shift}%` : "";
              return (
                <div key={n} className="flex h-full min-w-[860px] snap-start flex-col px-4 pb-2 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="deck-label">
                    {shift === 0 ? "CAPEX base level" : (
                      <span className="text-[#595959]">CAPEX <span className={shift < 0 ? "text-[#3fa119]" : "text-[#c00000]"}>{shift > 0 ? "+" : ""}{shift}% from base</span></span>
                    )}
                    {draft.subsidy === "none" ? "" : <span className="normal-case"> · {caseNames[draft.subsidy]}</span>}
                  </div>
                  <div className="deck-bar min-w-[260px]">{METRICS[metric]} sensitivity</div>
                </div>
                <table className="mt-3 w-full flex-1 border-separate border-spacing-0 text-xs font-bold">
                  <tbody>
                    {([
                      ["high", "+", "#c00000", "#c00000"],
                      ["base", "", "#647780", "#000000"],
                      ["low", "-", "#3fa119", "#3fa119"],
                    ] as const).map(([k, sign, color, text]) => (
                      <tr key={k}>
                        <th scope="row" className={cn("relative w-[124px] border-r border-[#808080] pr-5 text-[11px] leading-tight tracking-[0.1em]", sign ? "text-right" : "text-left")} style={{ color }}>
                          {sign ? (
                            <label className="inline-flex cursor-text items-center">{sign}<Num label={`Feedstock cost ${sign === "+" ? "increase" : "decrease"}${tag}`} value={draft.feedDelta} max={100} onChange={(v) => setDraft({ feedDelta: v })} fit />%</label>
                          ) : "Feedstock Cost Base case"}
                          <span className="absolute -right-2.5 top-1/2 w-5 border-t border-[#808080]" />
                        </th>
                        {grid.map((cell, i) => (
                          <td key={i} className="px-1 text-center">
                            <span className="inline-flex items-center gap-1">
                              <span className="h-2 w-2 shrink-0 rounded-full border-2 bg-white" style={{ borderColor: color }} />
                              <span className="min-w-[58px] whitespace-nowrap border border-[#bfbfbf] bg-white px-1.5 py-1 tracking-wide tabular-nums" style={{ color: text }}>{cell ? show(metric, cell[k]) : "—"}</span>
                            </span>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="text-[11px] tracking-[0.1em] text-muted">
                    <tr>
                      <td />
                      {draft.sizes.map((s, i) => (
                        <td key={i} className="relative border-t border-[#808080] pt-2.5 text-center">
                          <span className="absolute -top-2.5 left-1/2 h-5 border-l border-[#808080]" />
                          <span className="inline-block w-14">
                            <Num label={`Plant size ${i + 1}${tag}`} value={sizeShown(s)} min={0.1} max={100} onChange={(v) => setSize(i, v)} />
                          </span>
                        </td>
                      ))}
                    </tr>
                    <tr><td /><td colSpan={draft.sizes.length} className="pt-1.5 text-center">Plant Size ({sizeUnit})</td></tr>
                  </tfoot>
                </table>
              </div>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
type NumProps = { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number };

/** Keeps partial input such as "" or "-" while typing and commits valid numbers. */
function Num({ label, value, onChange, min = 0, max = Infinity, fit }: NumProps & { fit?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(value);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      className={cn("deck-num", !fit && "w-full")}
      style={fit ? { width: `calc(${Math.max(1, shown.length)}ch + 2px)` } : undefined}
      value={shown}
      onFocus={(e) => e.target.select()}
      onBlur={() => setText(null)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const v = Number(raw);
        if (raw.trim() !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(v);
      }}
    />
  );
}

const WIDE = "w-[150px] sm:w-[180px]";

function Unit({ children }: { children: ReactNode }) {
  return <span className="whitespace-nowrap text-[10px] tracking-[0.1em] text-muted">{children}</span>;
}

function Box({ unit, ...p }: NumProps & { unit?: string }) {
  return (
    <span className={cn("deck-chip chip-lime shrink-0 whitespace-pre px-1", unit && unit.length > 3 ? "w-[80px]" : "w-[62px]")}>
      <Num {...p} fit={Boolean(unit)} />
      {unit}
    </span>
  );
}

function Field({ suffix, narrow, ...p }: NumProps & { unit?: string; suffix?: string; narrow?: boolean }) {
  return (
    <label className="flex items-center gap-1.5">
      <span className={cn("deck-chip chip-navy shrink-0", narrow ? "w-[130px]" : WIDE)}>{p.label}</span>
      <Box {...p} />
      {suffix ? <Unit>{suffix}</Unit> : null}
    </label>
  );
}

/** One column of fields, with an optional second column beside it. */
function Group({ title, children, side, foot }: { title?: string; children: ReactNode; side?: ReactNode; foot?: ReactNode }) {
  return (
    <div>
      {title ? <div className="deck-label mb-2.5">{title}</div> : null}
      <div className="econ-rows">
        <div className="grid items-start gap-x-4 gap-y-[inherit] xl:grid-cols-[300px_auto] xl:justify-start">
          <div className="econ-rows">{children}</div>
          {side ? <div className="econ-rows">{side}</div> : null}
        </div>
        {foot}
      </div>
    </div>
  );
}

/** The teal chip opens the choices and the white chip shows the one selected. */
function Product({ label, value, options, onChange, children }: { label: string; value: string; options: string[]; onChange: (v: string) => void; children?: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,164px)_100px_58px] gap-2">
      <label className="deck-chip chip-teal relative cursor-pointer whitespace-nowrap pr-6 has-focus-visible:outline-2 has-focus-visible:outline-[#004870]">
        {label}
        {options.length ? (
          <>
            <svg viewBox="0 0 10 6" className="absolute right-2 h-[5px] w-2" aria-hidden><path d="M1 1l4 4 4-4" fill="none" stroke="white" strokeWidth="1.5" /></svg>
            <select aria-label={label} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={value} onChange={(e) => onChange(e.target.value)}>
              {options.map((o) => <option key={o} className="bg-white text-[#102b3a]">{o}</option>)}
            </select>
          </>
        ) : null}
      </label>
      <span className="deck-chip chip-white px-1.5 text-[#008673]">{value}</span>
      {children}
    </div>
  );
}

function Head({ children }: { children: ReactNode }) {
  return <tr><td colSpan={4} className="bg-white pt-2! text-[10px] font-bold uppercase tracking-wide text-muted">{children}</td></tr>;
}

const Dash = () => <span className="text-[10px] text-muted">—</span>;

function Line({ line, i }: { line: SheetLine; i: number }) {
  return (
    <tr className={i % 2 ? "bg-[#f4f7f6]" : "bg-white"}>
      <td>{line.label}</td>
      <td className="text-center tabular-nums">{line.ktpa == null ? <Dash /> : ktpa(line.ktpa)}</td>
      <td className="whitespace-nowrap text-center">{line.rate ?? <Dash />}</td>
      <td className="text-center tabular-nums">{line.lakh ? fmtCr(line.lakh) : <Dash />}</td>
    </tr>
  );
}

function Total({ label, v, strong }: { label: string; v: number; strong?: boolean }) {
  return (
    <tr className={cn("font-bold text-white", strong ? "bg-[#004870]" : "bg-[#808080]")}>
      <td colSpan={3}>{label}</td>
      <td className="text-center tabular-nums">{fmtCr(v)}</td>
    </tr>
  );
}
