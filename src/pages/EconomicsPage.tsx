import { useMemo, useState } from "react";
import { ActionButton, FilterBar, FilterField, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { CBG_DAYS, feedLabel, ktpa, PELLET_DAYS, tpdToKtpa, withKtpa } from "../lib/deskFormat";
import { FEED_BY_ID, priceFor, stateCodeOf, type FeedId } from "../lib/feedCatalog";
import { defaultMix, designPlant } from "../lib/plantDesign";
import { financePlant, type FinanceResult } from "../lib/plantFinance";
import { useInventory } from "../lib/plantInventory";
import { usePlantCase } from "../lib/plantCase";
import { projectReturns, type ProjectReturns, type ReturnAssumptions } from "../lib/projectReturns";
import { siteKey } from "../lib/SiteContext";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { cn, fmt, fmtCr } from "../lib/utils";

const DEFAULTS: ReturnAssumptions = {
  lifeYears: 15,
  constructionMonths: 12,
  utilisationY1: 0.55,
  utilisationLater: 1,
  debtShare: 0.75,
  interestRate: 0.09,
  tenureYears: 10,
  taxRate: 0.25,
  depreciationRate: 0.15,
};

type CaseView = { finance: FinanceResult; returns: ProjectReturns };

function pct(value: number | null) {
  return value == null ? "—" : `${fmt(value * 100, 1)}%`;
}

export function EconomicsPage() {
  const { mode, loading, error, data } = useData();
  const { inventory } = useInventory();
  const { site, district, pool } = useSiteCatchment();
  const saved = usePlantCase();
  const [panel, setPanel] = useState<"assumptions" | "returns" | "sensitivity">("assumptions");
  const [feedDelta, setFeedDelta] = useState(10);
  const [capexShift, setCapexShift] = useState(0);
  const [assumptions, setAssumptions] = useState<ReturnAssumptions>(DEFAULTS);
  const [cbgPrice, setCbgPrice] = useState(inventory.cbgPricePerKg);
  const [fomPrice, setFomPrice] = useState(inventory.fomPricePerT / 1000);
  const key = siteKey(site);
  const product = mode === "pellet" ? "pellet" : "cbg";
  const days = product === "cbg" ? CBG_DAYS : PELLET_DAYS;
  const target = saved?.siteKey === key && saved.targetOutputTpd ? saved.targetOutputTpd : 20;

  const mix = useMemo(() => {
    if (!pool.length) return [];
    if (saved?.siteKey === key && saved.mix.length && saved.product === product) return saved.mix;
    return defaultMix(pool, product);
  }, [pool, saved, key, product]);

  const pricedInventory = useMemo(
    () => ({ ...inventory, cbgPricePerKg: cbgPrice, fomPricePerT: fomPrice * 1000 }),
    [inventory, cbgPrice, fomPrice]
  );

  const cases = useMemo(() => {
    if (panel === "assumptions" || !district || !mix.length) return null;
    const design = designPlant({ product, mix, inv: pricedInventory, targetOutputTpd: target, stateCode: district.stateCode });
    const run = (central: boolean, stateOn: boolean): CaseView => {
      const finance = financePlant({
        design,
        state: district.state,
        stateCode: district.stateCode,
        govSupport: district.govSupport,
        inv: pricedInventory,
        centralSubsidy: central,
        stateSubsidy: stateOn,
      });
      const steady = finance.ebitdaLakh * assumptions.utilisationLater;
      return {
        finance,
        returns: projectReturns({
          capexLakh: finance.capexLakh,
          subsidyLakh: finance.subsidyLakh,
          ebitdaLakh: steady,
          assumptions,
        }),
      };
    };
    return { design, plain: run(false, false), central: run(true, false), both: run(true, true) };
  }, [panel, district, mix, product, pricedInventory, target, assumptions]);

  const sensitivity = useMemo(() => {
    if (panel !== "sensitivity" || !district || !mix.length) return [];
    const sizes = [10, 12.5, 15, 17.5, 20];
    return sizes.map((size) => {
      const design = designPlant({ product, mix, inv: pricedInventory, targetOutputTpd: size, stateCode: district.stateCode });
      const finance = financePlant({
        design,
        state: district.state,
        stateCode: district.stateCode,
        govSupport: district.govSupport,
        inv: pricedInventory,
      });
      const shift = capexShift / 100;
      const feedMove = feedDelta / 100;
      const irrAt = (feedFactor: number) => {
        const ebitda = finance.ebitdaLakh * assumptions.utilisationLater - finance.feedstockLakh * feedFactor;
        return projectReturns({
          capexLakh: finance.capexLakh * (1 + shift),
          subsidyLakh: finance.subsidyLakh,
          ebitdaLakh: ebitda,
          assumptions,
        }).projectIrr;
      };
      return { size, high: irrAt(feedMove), base: irrAt(0), low: irrAt(-feedMove) };
    });
  }, [panel, district, product, mix, pricedInventory, assumptions, feedDelta, capexShift]);

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const stateCode = stateCodeOf(site?.state, district?.stateCode);
  const shares = mix.map((line) => {
    const total = mix.reduce((sum, item) => sum + item.useKtpa, 0) || 1;
    return Math.round((line.useKtpa / total) * 100);
  });

  const setAssumption = (keyName: keyof ReturnAssumptions, value: number) => {
    setAssumptions((current) => ({ ...current, [keyName]: value }));
  };

  return (
    <div className="fit-page">
      <PageHeading title="Project Economics" subtitle="Scenario-led economics with transparent assumptions and sensitivities" />
      <FilterBar>
        <FilterField label="State" className="lg:max-w-[170px]">
          <div className={selectClass + " flex items-center"}>{site?.state || "—"}</div>
        </FilterField>
        <FilterField label="Plant capacity" className="max-w-[160px]">
          <div className={selectClass + " flex items-center"}>{withKtpa(tpdToKtpa(target, days))}</div>
        </FilterField>
        {panel === "assumptions" ? (
          <FilterField label="Feedstocks" className="lg:max-w-[340px]">
            <div className={cn(selectClass, "block truncate leading-[34px]")}>
              {mix.map((line) => feedLabel(FEED_BY_ID[line.id as FeedId]?.label || line.id)).join(" + ") || "—"}
            </div>
          </FilterField>
        ) : null}
        {panel === "sensitivity" ? (
          <FilterField label="Sensitivity" className="max-w-[180px]">
            <select className={selectClass} value="irr" onChange={() => undefined}>
              <option value="irr">Project IRR</option>
            </select>
          </FilterField>
        ) : null}
        <ActionButton
          onClick={() => {
            setPanel("returns");
          }}
          disabled={!site || !mix.length}
        >
          Calculate
        </ActionButton>
      </FilterBar>

      <div className={cn("mb-2.5 flex shrink-0 flex-wrap gap-1.5", !site && "hidden")}>
        {([
          ["assumptions", "Assumptions"],
          ["returns", "Returns"],
          ["sensitivity", "Sensitivity"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={panel === id}
            onClick={() => setPanel(id)}
            className={cn("rounded-lg px-3 py-0.5 text-xs", panel === id ? "bg-[#004870] font-bold text-white" : "bg-[#eaf3f0] text-[#102b3a]")}
          >
            {label}
          </button>
        ))}
      </div>

      {!site ? (
        null
      ) : panel === "assumptions" ? (
        <div className="fit-body grid gap-1 lg:grid-cols-[minmax(300px,0.65fr)_minmax(0,1fr)]">
          <section className="scroller bg-[#e7e6e6]">
            <div className="deck-bar">Feedstock & plant design</div>
            <div className="space-y-6 p-4">
              <div>
                <div className="deck-label mb-2">Selected feedstocks</div>
                <div className="space-y-2.5">
                  {mix.map((line, index) => (
                    <div key={line.id} className="grid grid-cols-[minmax(0,1.3fr)_52px_60px_48px] items-center gap-1.5">
                      <div className="deck-chip chip-teal">{feedLabel(FEED_BY_ID[line.id as FeedId]?.label || line.id)}</div>
                      <div className="deck-chip chip-white px-1 text-[#008673]">{shares[index]}%</div>
                      <div className="deck-chip chip-white px-1 text-[#008673]">{Math.round(priceFor(stateCode, line.id as FeedId, inventory.pelletPrices))}</div>
                      <span className="text-[10px] tracking-wide text-muted">INR/ MT</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="deck-label mb-2">Selected products</div>
                <div className="space-y-2.5">
                  {([
                    ["CBG Sale Mode", "Pipeline Injection", "100%"],
                    ["Digestate Sale", "FOM, Bags", ""],
                    ["Carbon Credits", "Yes", ""],
                  ]).map(([label, value, extra]) => (
                    <div key={label} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_52px] gap-1.5">
                      <div className="deck-chip chip-teal">{label}</div>
                      <div className="deck-chip chip-white text-[#008673]">{value}</div>
                      {extra ? <div className="deck-chip chip-white px-1 text-[#008673]">{extra}</div> : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
          <section className="scroller bg-white">
            <div className="deck-bar bg-[#f2f2f2] text-[#808080]">Operating and revenue assumptions</div>
            <div className="space-y-4 px-4 py-3">
              <div>
                <div className="deck-label mb-1.5">Operating details</div>
                <div className="grid gap-x-5 gap-y-2 xl:grid-cols-2">
                  <NumberField label="Plant Operating Life" suffix="Years" value={assumptions.lifeYears} onChange={(value) => setAssumption("lifeYears", value)} />
                  <NumberField label="Construction Period" suffix="Months" value={assumptions.constructionMonths} onChange={(value) => setAssumption("constructionMonths", value)} />
                  <div className="flex flex-wrap items-center gap-1.5 xl:col-span-2">
                    <span className="deck-chip chip-navy w-[168px] shrink-0">Capacity Utilization</span>
                    <ValueInput label="Capacity Utilization Y1" unit="%" value={Math.round(assumptions.utilisationY1 * 100)} onChange={(value) => setAssumption("utilisationY1", value / 100)} />
                    <span className="mr-4 text-[10px] tracking-wide text-muted">Y1</span>
                    <ValueInput label="Capacity Utilization Y2 Onwards" unit="%" value={Math.round(assumptions.utilisationLater * 100)} onChange={(value) => setAssumption("utilisationLater", value / 100)} />
                    <span className="text-[10px] tracking-wide text-muted">Y2 Onwards</span>
                  </div>
                </div>
              </div>
              <div>
                <div className="deck-label mb-1.5">Ex-factory product pricing</div>
                <div className="grid gap-x-5 gap-y-2 xl:grid-cols-2">
                  <NumberField label="CBG" suffix="INR/ Kg" value={cbgPrice} onChange={setCbgPrice} />
                  <NumberField label="FOM" suffix="INR/ Kg" value={fomPrice} onChange={setFomPrice} />
                </div>
              </div>
            </div>
            <div className="deck-bar bg-[#f2f2f2] text-[#808080]">Financial assumptions</div>
            <div className="px-4 py-3">
              <div className="deck-label mb-1.5">Financial details</div>
              <div className="grid gap-x-5 gap-y-2 xl:grid-cols-2">
                <NumberField label="Debt: Equity Ratio" unit="%" value={Math.round(assumptions.debtShare * 100)} onChange={(value) => setAssumption("debtShare", value / 100)} />
                <NumberField label="Interest Rate on TL" unit="%" value={Math.round(assumptions.interestRate * 100)} onChange={(value) => setAssumption("interestRate", value / 100)} />
                <NumberField label="Loan Repayment Tenure" unit=" Y" value={assumptions.tenureYears} onChange={(value) => setAssumption("tenureYears", value)} />
                <NumberField label="Corporate Tax Rate" unit="%" value={Math.round(assumptions.taxRate * 100)} onChange={(value) => setAssumption("taxRate", value / 100)} />
                <NumberField label="Depreciation Rate" unit="%" value={Math.round(assumptions.depreciationRate * 100)} onChange={(value) => setAssumption("depreciationRate", value / 100)} />
              </div>
            </div>
          </section>
        </div>
      ) : !cases ? (
        null
      ) : panel === "returns" ? (
        <div className="fit-col flex-1 gap-3">
          <div className="grid shrink-0 gap-4 lg:grid-cols-3 lg:gap-10">
            <ReturnsCard title="RETURNS (NO SUBSIDY)" view={cases.plain} shade={["#eff1f5", "#004870", "#004870"]} />
            <ReturnsCard title="RETURNS (MoPNG SUBSIDY)" view={cases.central} shade={["#e5f4d8", "#00bca1", "#008673"]} />
            <ReturnsCard title="RETURNS (MoPNG + STATE SUBSIDY)" view={cases.both} shade={["#f4faf0", "#8dd255", "#3fa119"]} />
          </div>
          <section className="fit-col flex-1">
            <div className="deck-label mb-1 shrink-0">Y1 cost sheet</div>
            <div className="scroller scroller-fixed">
            <table className="min-w-full border-separate border-spacing-0 text-xs">
              <tbody>
                {[
                  ["Feedstock cost", cases.plain.finance.feedstockLakh],
                  ["Weighted feed cost", null],
                  ["Power", cases.plain.finance.powerLakh],
                  ["Labour", cases.plain.finance.labourLakh],
                  ["Repairs and maintenance", cases.plain.finance.rmLakh],
                  ["Operating cost", cases.plain.finance.opexLakh],
                  ["Revenue", cases.plain.finance.revenueLakh],
                  ["EBITDA", cases.plain.finance.ebitdaLakh],
                  ["Capex", cases.plain.finance.capexLakh],
                ].map(([label, value], index) => (
                  <tr key={String(label)} className={index % 2 ? "bg-[#f2f2f2]" : "bg-[#d9d9d9]"}>
                    <td className="border-b border-r border-white px-3 py-1">{label}</td>
                    <td className="border-b border-white px-3 py-1 text-right font-bold tabular-nums text-navy">
                      {label === "Weighted feed cost" ? `${fmt(cases.plain.finance.weightedPrice, 0)} INR/ MT` : `₹ ${fmtCr(value as number)} Cr`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="fit-body grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:pt-3">
          <aside>
            <div className="deck-label mb-3">Sensitivity levers</div>
            <div className="space-y-1.5 text-[13px]">
              {([["CAPEX / Subsidy", capexShift, setCapexShift], ["Feedstock Cost", feedDelta, setFeedDelta]] as const).map(([label, value, set]) => (
                <label key={label} className="flex h-8 items-center justify-between rounded-lg bg-[#eaf3f0] px-3">
                  {label}
                  <span className="flex font-bold text-navy">
                    <input className="deck-num text-right" style={{ width: `${Math.max(1, String(value).length)}ch` }} type="number" value={value} onChange={(e) => set(Number(e.target.value))} />%
                  </span>
                </label>
              ))}
              <div className="flex h-8 items-center rounded-lg bg-[#eaf3f0] px-3">Plant Size</div>
            </div>
          </aside>
          <section className="scroller self-start rounded-lg border border-line bg-[#f2f2f2] px-4 pb-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="deck-label">
                {capexShift === 0 ? "CAPEX base level" : `CAPEX ${capexShift > 0 ? "+" : ""}${capexShift}% from base`}
              </div>
              <div className="deck-bar">Project IRR sensitivity</div>
            </div>
            <table className="mt-4 w-full min-w-[520px] border-separate border-spacing-0 text-xs font-bold">
              <tbody>
                {([
                  ["high", `+${feedDelta}%`, "#c00000", "#c00000"],
                  ["base", "Feedstock Cost Base case", "#647780", "#000000"],
                  ["low", `-${feedDelta}%`, "#3fa119", "#3fa119"],
                ] as const).map(([keyName, label, color, text]) => (
                  <tr key={keyName}>
                    <th scope="row" className="w-[110px] border-r border-[#808080] py-5 pr-3 text-right text-[11px] tracking-wide" style={{ color }}>{label}</th>
                    {sensitivity.map((row) => (
                      <td key={row.size} className="text-center">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full border-2 bg-white" style={{ borderColor: color }} />
                          <span className="min-w-[52px] border border-[#bfbfbf] bg-white px-1.5 py-1 tabular-nums" style={{ color: text }}>{pct(row[keyName])}</span>
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot className="text-[11px] tracking-wide text-muted">
                <tr>
                  <td />
                  {sensitivity.map((row) => <td key={row.size} className="border-t border-[#808080] pt-2 text-center">{ktpa(tpdToKtpa(row.size, days))}</td>)}
                </tr>
                <tr>
                  <td />
                  <td colSpan={sensitivity.length} className="pt-2 text-center">Plant Size (KTPA)</td>
                </tr>
              </tfoot>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}

type InputProps = { label: string; unit?: string; value: number; onChange: (value: number) => void };

function ValueInput({ label, unit, value, onChange }: InputProps) {
  return (
    <span className="deck-chip chip-lime w-[60px] shrink-0 whitespace-pre px-1">
      <input
        aria-label={label}
        className={cn("deck-num", unit ? "text-right" : "w-full")}
        style={unit ? { width: `${Math.max(1, String(value).length)}ch` } : undefined}
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {unit}
    </span>
  );
}

function NumberField({ suffix, ...input }: InputProps & { suffix?: string }) {
  return (
    <label className="flex items-center gap-1.5">
      <span className="deck-chip chip-navy w-[168px] shrink-0">{input.label}</span>
      <ValueInput {...input} />
      {suffix ? <span className="whitespace-nowrap text-[10px] tracking-wide text-muted">{suffix}</span> : null}
    </label>
  );
}

function ReturnsCard({ title, view, shade: [background, edge, color] }: { title: string; view: CaseView; shade: [string, string, string] }) {
  const items = [
    ["Project IRR (Post Tax)", pct(view.returns.projectIrr)],
    ["Equity IRR (Post Tax)", pct(view.returns.equityIrr)],
    ["DSCR", view.returns.dscr == null ? "—" : `${fmt(view.returns.dscr, 1)}x`],
    ["Simple Payback", view.returns.paybackYears ? `${fmt(view.returns.paybackYears, 1)} years` : "—"],
    ["Annual EBITDA", `₹ ${fmtCr(view.finance.ebitdaLakh)} Cr`],
    ["Capex", `₹ ${fmtCr(view.returns.netCapexLakh)} Cr`],
  ];
  return (
    <div>
      <div className="deck-label mb-1 normal-case">{title}</div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-r-lg border border-l-[6px] border-line px-3 py-2.5" style={{ background, borderLeftColor: edge }}>
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-[#595959]">{label}</dt>
            <dd className="text-lg font-bold leading-tight tabular-nums" style={{ color }}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
