import { useMemo, useState, type ReactNode } from "react";
import { ActionButton, FilterBar, FilterField, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { CBG_DAYS, ktpa, PELLET_DAYS, tpdToKtpa, withKtpa } from "../lib/deskFormat";
import {
  buildBase,
  DEFAULT_SIZE,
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
import { defaultTaluka } from "../lib/talukaSelect";
import { matchesState } from "../lib/types";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { cn, fmt, fmtCr } from "../lib/utils";

type Panel = "assumptions" | "returns" | "sensitivity";
type Metric = "projectIrr" | "equityIrr" | "dscr" | "paybackYears" | "ebitdaLakh";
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
      digestate: "FOM + LFOM",
      carbon: true,
      feedCosts: {},
    },
    a: DEFAULT_ASSUMPTIONS,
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

  const target = saved?.targetOutputTpd || DEFAULT_SIZE[product];
  const saleMode = saved?.saleMode || "Pipeline Injection";
  const shares = useMemo<FeedShare[]>(() => {
    if (!district) return [];
    return saved ? savedShares(saved, product, inventory) : defaultShares(pool, product, district, inventory);
  }, [saved, district, pool, product, inventory]);

  const persist = (patch: { shares?: FeedShare[]; target?: number; saleMode?: string; digestate?: Digestate }) => {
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
      poolAvail: Object.fromEntries(pool.map((row) => [row.id, row.availableKtpa])),
    });
  };

  const states = useMemo(() => [...new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[])].sort(), [data]);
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
  const util = year === "y1" ? a.utilisationY1 : a.utilisationLater;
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
  const grid = useMemo(
    () =>
      sizeBases.map((b) => {
        if (!b) return null;
        const at = (f: number) => evaluate(b, inputs, inventory, a, draft.subsidy, 1 + draft.capexShift / 100, f);
        const d = draft.feedDelta / 100;
        return { high: at(1 + d), base: at(1), low: at(1 - d) };
      }),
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
  const numField = (label: string, k: keyof ReturnAssumptions, unit: string, min: number, max: number) => (
    <Field label={label} unit={` ${unit}`} value={a[k]} min={min} max={max} onChange={(v) => setA(k, v)} />
  );

  return (
    <div className="fit-page">
      <PageHeading title="Project Economics" subtitle="Scenario-led economics with transparent assumptions and sensitivities" />
      <FilterBar>
        <FilterField label="State" className="lg:max-w-[170px]">
          <select className={selectClass} value={district?.state || ""} onChange={(e) => chooseState(e.target.value)}>
            {district ? null : <option value="">Select State</option>}
            {states.map((s) => <option key={s}>{s}</option>)}
          </select>
        </FilterField>
        <FilterField label="Plant capacity" className="lg:max-w-[140px]">
          <select className={selectClass} value={String(target)} disabled={!shares.length} onChange={(e) => persist({ target: Number(e.target.value) })}>
            {sizes.map((s) => <option key={s} value={s}>{withKtpa(tpdToKtpa(s, days))}</option>)}
          </select>
        </FilterField>
        {panel === "assumptions" ? (
          <FilterField label="Feedstocks" className="lg:max-w-[380px]">
            <div className={cn(selectClass, "block truncate leading-[34px]")}>{shares.map((s) => name(s.id)).join(" + ") || "—"}</div>
          </FilterField>
        ) : null}
        {panel === "sensitivity" ? (
          <FilterField label="Sensitivity" className="lg:max-w-[180px]">
            <select className={selectClass} value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
              {Object.entries(METRICS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </FilterField>
        ) : null}
        <ActionButton onClick={() => setPanel("returns")} disabled={!base}>Calculate</ActionButton>
      </FilterBar>

      {base && district ? (
        <div className="mb-2.5 flex shrink-0 flex-wrap items-center gap-1.5">
          {([["assumptions", "Assumptions"], ["returns", "Returns"], ["sensitivity", "Sensitivity"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(id)} className={cn("rounded-lg px-3 py-0.5 text-xs", panel === id ? "bg-[#004870] font-bold text-white" : "bg-[#eaf3f0] text-[#102b3a]")}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-xs text-muted">
            {site?.label === district.district ? district.district : `${site?.label}, ${district.district}`}
            {short ? <span className="ml-2 font-bold text-[#c00000]">Feed limited to {withKtpa(base.design.annualOutputT / 1000)}</span> : null}
          </span>
        </div>
      ) : null}

      {!base || !district ? null : panel === "assumptions" ? (
        <div className="fit-body grid gap-1 lg:grid-cols-[minmax(350px,0.62fr)_minmax(0,1fr)]">
          <section className="fit-col bg-[#e7e6e6]">
            <div className="deck-bar">Feedstock & plant design</div>
            <div className="scroller flex-1 space-y-6 p-3.5">
              <div>
                <div className="deck-label mb-2">Selected feedstocks</div>
                <div className="space-y-2.5">
                  {shares.map((s, i) => {
                    const got = actualOf(s.id);
                    const off = Math.abs(got - s.share) > 3;
                    return (
                      <div key={s.id} className="grid grid-cols-[minmax(0,1fr)_56px_60px_46px] items-center gap-1.5">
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
                        <span className="text-[10px] tracking-wide text-muted">INR/ MT</span>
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
                <div className="deck-label mb-2">Selected products</div>
                <div className="space-y-2.5">
                  <Product label={cbg ? "CBG Sale Mode" : "Pellet Sale"}>
                    {cbg ? (
                      <Pick label="CBG Sale Mode" value={saleMode} options={["Pipeline Injection", "Cascade"]} onChange={(v) => persist({ saleMode: v })} />
                    ) : <span className="deck-chip chip-white text-[#008673]">Ex-Factory</span>}
                    <label className="deck-chip chip-white px-1 text-[#008673]" title="Share of output sold"><Num label="Share of output sold" value={round(inputs.saleShare * 100)} max={100} onChange={(v) => setInput({ saleShare: v / 100 })} fit />%</label>
                  </Product>
                  {cbg ? (
                    <Product label="Digestate Sale">
                      <Pick label="Digestate Sale" value={digestate} options={["FOM + LFOM", "FOM", "LFOM", "None"]} onChange={(v) => persist({ digestate: v as Digestate })} />
                    </Product>
                  ) : null}
                  <Product label="Carbon Credits">
                    <Pick label="Carbon Credits" value={inputs.carbon ? "Yes" : "No"} options={["Yes", "No"]} onChange={(v) => setInput({ carbon: v === "Yes" })} />
                  </Product>
                </div>
              </div>
            </div>
          </section>

          <section className="scroller bg-white">
            <div className="deck-bar bg-[#f2f2f2] text-[#808080]">Operating and revenue assumptions</div>
            <div className="space-y-2.5 px-4 py-2">
              <Group title="Operating details">
                <Field label="Plant Operating Life" suffix="Years" value={a.lifeYears} min={1} max={40} onChange={(v) => setA("lifeYears", v)} />
                <Field label="Construction Period" suffix="Months" value={a.constructionMonths} max={60} onChange={(v) => setA("constructionMonths", v)} />
                <div className="flex flex-wrap items-center gap-1.5 xl:col-span-2">
                  <span className="deck-chip chip-navy w-[160px] shrink-0">Capacity Utilization</span>
                  <Box label="Capacity Utilization Y1" unit="%" value={round(a.utilisationY1 * 100)} max={100} onChange={(v) => setA("utilisationY1", v / 100)} />
                  <span className="mr-4 text-[10px] tracking-wide text-muted">Y1</span>
                  <Box label="Capacity Utilization Y2 Onwards" unit="%" value={round(a.utilisationLater * 100)} max={100} onChange={(v) => setA("utilisationLater", v / 100)} />
                  <span className="text-[10px] tracking-wide text-muted">Y2 Onwards</span>
                </div>
                <Field label="Power Tariff" suffix="INR/ kWh" value={round(inputs.powerTariff ?? base.finance.powerTariff)} onChange={(v) => setInput({ powerTariff: v })} />
              </Group>
              <Group title="Ex-factory product pricing">
                <Field label={cbg ? "CBG" : "Pellets"} suffix="INR/ Kg" value={inputs.productPrice} onChange={(v) => setInput({ productPrice: v })} />
                {cbg && digestate.startsWith("FOM") ? <Field label="FOM" suffix="INR/ Kg" value={inputs.fomPrice} onChange={(v) => setInput({ fomPrice: v })} /> : null}
                {cbg && digestate.includes("LFOM") ? <Field label="LFOM" suffix="INR/ Kg" value={inputs.lfomPrice} onChange={(v) => setInput({ lfomPrice: v })} /> : null}
                {inputs.carbon ? <Field label="Carbon Credits" suffix="USD/ Ton" value={inputs.carbonUsd} onChange={(v) => setInput({ carbonUsd: v })} /> : null}
              </Group>
            </div>
            <div className="deck-bar bg-[#f2f2f2] text-[#808080]">Financial assumptions</div>
            <div className="px-4 py-2">
              <Group title="Financial details">
                {pctField("Debt: Equity Ratio", "debtShare")}
                {pctField("Interest Rate on TL", "interestRate")}
                {numField("Loan Repayment Tenure", "tenureYears", "Y", 1, 40)}
                {pctField("Corporate Tax Rate", "taxRate")}
                {pctField("Depreciation Rate", "depreciationRate")}
                <Field label="Exchange Rate ($/ INR)" value={inputs.fx} min={1} onChange={(v) => setInput({ fx: v })} />
                {numField("Debtor Days", "debtorDays", "Days", 0, 365)}
                {numField("Creditor Days", "creditorDays", "Days", 0, 365)}
                {numField("Inventory Days", "inventoryDays", "Days", 0, 365)}
              </Group>
            </div>
          </section>
        </div>
      ) : results ? (
        <div className="fit-body grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="scroller grid content-start gap-3 sm:grid-cols-3">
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
                ["Subsidy", subsidy > 0 ? cr(subsidy) : "—"],
              ];
              return (
                <div key={id} className="flex flex-col">
                  <div className="deck-label mb-1 flex min-h-[30px] items-end normal-case">{title}</div>
                  <dl title={id === "both" ? base.finance.statePolicy?.note : undefined} className="flex flex-1 flex-col gap-1.5 rounded-r-lg border border-l-[6px] border-line px-3 py-2.5" style={{ background: bg, borderLeftColor: edge }}>
                    {rows.map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-xs text-[#595959]">{label}</dt>
                        <dd className="whitespace-nowrap text-[17px] font-bold leading-tight tabular-nums" style={{ color }}>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
          </div>
          <section className="fit-col">
            <div className="mb-1 flex min-h-[30px] shrink-0 items-end justify-between gap-2">
              <div className="deck-label">{year === "y1" ? "Y1" : "Y2 onwards"} cost sheet</div>
              <div className="flex gap-1">
                {([["y1", `Y1 · ${pct(a.utilisationY1)}`], ["y2", `Y2+ · ${pct(a.utilisationLater)}`]] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={year === id} onClick={() => setYear(id)} className={cn("rounded px-2 py-0.5 text-[11px] font-bold", year === id ? "bg-[#004870] text-white" : "bg-[#eaf3f0]")}>{label}</button>
                ))}
              </div>
            </div>
            <div className="scroller scroller-fixed">
              <table className="w-full border-separate border-spacing-0 text-xs [&_td]:border-b [&_td]:border-r [&_td]:border-white [&_td]:px-2 [&_td]:py-0.5 [&_th]:border-b [&_th]:border-r [&_th]:border-white [&_th]:px-2 [&_th]:py-1.5">
                <thead className="sticky top-0 bg-[#00bca1] text-white">
                  <tr><th className="text-left">Item</th><th>KTPA</th><th>Rate</th><th>₹ Cr</th></tr>
                </thead>
                <tbody>
                  <Head>Revenue</Head>
                  {results.sheet.revenue.map((l, i) => <Line key={l.label} line={l} i={i} />)}
                  <Total label="Total Revenue" v={results.sheet.revenueLakh} />
                  <Head>Operating Costs</Head>
                  {results.sheet.costs.map((l, i) => <Line key={l.label} line={l} i={i} />)}
                  <Total label="Total Operating Cost" v={results.sheet.costLakh} />
                  <Total label="EBITDA" v={results.sheet.ebitdaLakh} strong />
                  <Line i={1} line={{ label: "Weighted Feed Cost", ktpa: (base.design.annualFeedT / 1000) * util, rate: `${fmt(results.sheet.weightedCost, 0)} INR/ MT`, lakh: results.sheet.feedstockLakh }} />
                  <Head>Capital</Head>
                  <Total label="Gross Capex" v={base.finance.capexLakh} />
                  <Line i={1} line={{ label: "Working Capital (Y1)", lakh: results.none.workingCapitalLakh }} />
                  {[...base.design.capexLines.reduce((m, l) => (l.costLakh > 0 ? m.set(l.section, (m.get(l.section) || 0) + l.costLakh) : m), new Map<string, number>())].map(([label, lakh], i) => <Line key={label} i={i} line={{ label, lakh }} />)}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="fit-body grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)] lg:pt-3">
          <aside className="space-y-1.5 text-[13px]">
            <div className="deck-label mb-3">Sensitivity levers</div>
            <label className="flex h-9 items-center justify-between rounded-lg bg-[#eaf3f0] px-3">
              CAPEX
              <span className="flex items-center border-b border-dashed border-[#a6a6a6] font-bold text-navy"><Num label="CAPEX change" value={draft.capexShift} min={-90} max={200} onChange={(v) => setDraft({ capexShift: v })} fit />%</span>
            </label>
            <label className="block rounded-lg bg-[#eaf3f0] px-3 py-1.5">
              Subsidy
              <select className="block w-full bg-transparent font-bold text-navy outline-none" value={draft.subsidy} onChange={(e) => setDraft({ subsidy: e.target.value as SubsidyCase })}>
                {Object.entries(caseNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="flex h-9 items-center justify-between rounded-lg bg-[#eaf3f0] px-3">
              Feedstock Cost
              <span className="flex items-center border-b border-dashed border-[#a6a6a6] font-bold text-navy">±<Num label="Feedstock cost change" value={draft.feedDelta} max={100} onChange={(v) => setDraft({ feedDelta: v })} fit />%</span>
            </label>
            <div className="flex h-9 items-center rounded-lg bg-[#eaf3f0] px-3">Plant Size</div>
          </aside>
          <section className="scroller self-start rounded-lg border border-line bg-[#f2f2f2] px-4 pb-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="deck-label">
                {draft.capexShift === 0 ? "CAPEX base level" : `CAPEX ${draft.capexShift > 0 ? "+" : ""}${draft.capexShift}% from base`}
                {draft.subsidy === "none" ? "" : <span className="normal-case"> · {caseNames[draft.subsidy]}</span>}
              </div>
              <div className="deck-bar">{METRICS[metric]} sensitivity</div>
            </div>
            <table className="mt-5 w-full min-w-[600px] border-separate border-spacing-0 text-xs font-bold">
              <tbody>
                {([
                  ["high", `+${draft.feedDelta}%`, "#c00000", "#c00000"],
                  ["base", "Feedstock Cost Base case", "#647780", "#000000"],
                  ["low", `-${draft.feedDelta}%`, "#3fa119", "#3fa119"],
                ] as const).map(([k, label, color, text]) => (
                  <tr key={k}>
                    <th scope="row" className="w-[110px] border-r border-[#808080] py-6 pr-3 text-right text-[11px] tracking-wide" style={{ color }}>{label}</th>
                    {grid.map((cell, i) => (
                      <td key={i} className="px-1 text-center">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 shrink-0 rounded-full border-2 bg-white" style={{ borderColor: color }} />
                          <span className="min-w-[64px] whitespace-nowrap border border-[#bfbfbf] bg-white px-1.5 py-1 tabular-nums" style={{ color: text }}>{cell ? show(metric, cell[k]) : "—"}</span>
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot className="text-[11px] tracking-wide text-muted">
                <tr>
                  <td />
                  {draft.sizes.map((s, i) => (
                    <td key={i} className="border-t border-[#808080] pt-2 text-center">
                      <span className="inline-block w-14 border-b border-dashed border-[#a6a6a6]">
                        <Num label={`Plant size ${i + 1}`} value={round(tpdToKtpa(s, days))} min={0.1} max={100} onChange={(v) => setDraft({ sizes: draft.sizes.map((o, j) => (j === i ? (v * 1000) / days : o)) })} />
                      </span>
                    </td>
                  ))}
                </tr>
                <tr><td /><td colSpan={draft.sizes.length} className="pt-2 text-center">Plant Size (KTPA)</td></tr>
              </tfoot>
            </table>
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

function Box({ unit, ...p }: NumProps & { unit?: string }) {
  return (
    <span className={cn("deck-chip chip-lime shrink-0 whitespace-pre px-1", unit && unit.length > 2 ? "w-[76px]" : "w-[60px]")}>
      <Num {...p} fit={Boolean(unit)} />
      {unit}
    </span>
  );
}

function Field({ suffix, ...p }: NumProps & { unit?: string; suffix?: string }) {
  return (
    <label className="flex items-center gap-1.5">
      <span className="deck-chip chip-navy w-[160px] shrink-0">{p.label}</span>
      <Box {...p} />
      {suffix ? <span className="whitespace-nowrap text-[10px] tracking-wide text-muted">{suffix}</span> : null}
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="deck-label mb-1.5">{title}</div>
      <div className="grid gap-x-4 gap-y-1.5 xl:grid-cols-2">{children}</div>
    </div>
  );
}

function Product({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_56px] gap-1.5">
      <span className="deck-chip chip-teal">{label}</span>
      {children}
    </div>
  );
}

function Pick({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} className="deck-chip chip-white w-full pl-2 text-[#008673]" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
}

function Head({ children }: { children: ReactNode }) {
  return <tr><td colSpan={4} className="bg-white pt-2! text-[10px] font-bold uppercase tracking-wide text-muted">{children}</td></tr>;
}

const Dash = () => <span className="text-[10px] text-muted">—</span>;

function Line({ line, i }: { line: SheetLine; i: number }) {
  return (
    <tr className={i % 2 ? "bg-[#f2f2f2]" : "bg-[#d9d9d9]"}>
      <td>{line.label}</td>
      <td className="text-center tabular-nums">{line.ktpa == null ? <Dash /> : ktpa(line.ktpa)}</td>
      <td className="whitespace-nowrap text-center">{line.rate ?? <Dash />}</td>
      <td className="text-center tabular-nums">{fmtCr(line.lakh)}</td>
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
