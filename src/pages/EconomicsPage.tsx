import { useMemo, useState } from "react";
import { ActionButton, FilterBar, FilterField, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { feedLabel } from "../lib/deskFormat";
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
        <FilterField label="State">
          <div className={selectClass + " flex items-center"}>{site?.state || "—"}</div>
        </FilterField>
        <FilterField label="Plant capacity" className="max-w-[160px]">
          <div className={selectClass + " flex items-center"}>{fmt(target, 1)} TPD</div>
        </FilterField>
        <FilterField label="Feedstocks">
          <div className={cn(selectClass, "block truncate leading-[30px]")}>
            {mix.map((line) => feedLabel(FEED_BY_ID[line.id as FeedId]?.label || line.id)).join(" + ") || "—"}
          </div>
        </FilterField>
        {panel === "sensitivity" ? (
          <FilterField label="Sensitivity" className="max-w-[180px]">
            <select className={selectClass} value="irr" disabled>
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

      <div className={cn("mb-2 flex shrink-0 flex-wrap gap-2", !site && "hidden")}>
        {([
          ["assumptions", "Assumptions"],
          ["returns", "Returns"],
          ["sensitivity", "Sensitivity"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPanel(id)}
            className={cn("rounded-md px-3 py-1 text-xs font-semibold", panel === id ? "bg-[#004870] text-white" : "bg-[#eef2f4] text-[#5d6b73]")}
          >
            {label}
          </button>
        ))}
      </div>

      {!site ? (
        null
      ) : panel === "assumptions" ? (
        <div className="fit-body grid gap-3 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.2fr)]">
          <section className="scroller rounded-lg bg-[#f4f6f7] p-3">
            <div className="mb-2 bg-[#5d6b73] px-2.5 py-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white">Feedstock & plant design</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Selected feedstocks</div>
            <div className="mt-1.5 space-y-1.5">
              {mix.map((line, index) => (
                <div key={line.id} className="grid grid-cols-[1.2fr_0.5fr_0.7fr] gap-2">
                  <div className="rounded-md bg-[#00a78e] px-2.5 py-1.5 text-xs font-semibold text-white">{feedLabel(FEED_BY_ID[line.id as FeedId]?.label || line.id)}</div>
                  <div className="rounded-md border border-line bg-white px-2 py-1.5 text-center text-xs font-semibold">{shares[index]}%</div>
                  <div className="rounded-md border border-line bg-white px-2 py-1.5 text-center text-xs">{fmt(priceFor(stateCode, line.id as FeedId, inventory.pelletPrices), 0)} <span className="text-[10px] text-muted">INR/MT</span></div>
                </div>
              ))}
            </div>
            <div className="mt-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Selected products</div>
            <div className="mt-1.5 space-y-1.5 text-xs">
              <div className="flex justify-between rounded-md bg-white px-2.5 py-1.5"><span>CBG sale mode</span><span className="font-semibold">Pipeline injection</span></div>
              <div className="flex justify-between rounded-md bg-white px-2.5 py-1.5"><span>Digestate sale</span><span className="font-semibold">FOM, bags</span></div>
              <div className="flex justify-between rounded-md bg-white px-2.5 py-1.5"><span>Carbon credits</span><span className="font-semibold">Yes</span></div>
            </div>
          </section>
          <section className="scroller rounded-lg border border-line bg-white p-3">
            <div className="mb-2 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5d6b73]">Operating and revenue assumptions</div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Operating details</div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              <NumberField label="Plant operating life" suffix="Years" value={assumptions.lifeYears} onChange={(value) => setAssumption("lifeYears", value)} />
              <NumberField label="Construction period" suffix="Months" value={assumptions.constructionMonths} onChange={(value) => setAssumption("constructionMonths", value)} />
              <NumberField label="Capacity Utilization Y1" suffix="%" value={Math.round(assumptions.utilisationY1 * 100)} onChange={(value) => setAssumption("utilisationY1", value / 100)} />
              <NumberField label="Capacity Utilization Y2 Onwards" suffix="%" value={Math.round(assumptions.utilisationLater * 100)} onChange={(value) => setAssumption("utilisationLater", value / 100)} />
            </div>
            <div className="mb-1 mt-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Ex-factory product pricing</div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              <NumberField label="CBG" suffix="INR/ Kg" value={cbgPrice} onChange={setCbgPrice} />
              <NumberField label="FOM" suffix="INR/ Kg" value={fomPrice} onChange={setFomPrice} />
            </div>
            <div className="mb-2 mt-3 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5d6b73]">Financial assumptions</div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Financial details</div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              <NumberField label="Debt: Equity Ratio" suffix="%" value={Math.round(assumptions.debtShare * 100)} onChange={(value) => setAssumption("debtShare", value / 100)} />
              <NumberField label="Interest rate on TL" suffix="%" value={Math.round(assumptions.interestRate * 100)} onChange={(value) => setAssumption("interestRate", value / 100)} />
              <NumberField label="Loan repayment tenure" suffix="Y" value={assumptions.tenureYears} onChange={(value) => setAssumption("tenureYears", value)} />
              <NumberField label="Corporate tax rate" suffix="%" value={Math.round(assumptions.taxRate * 100)} onChange={(value) => setAssumption("taxRate", value / 100)} />
              <NumberField label="Depreciation rate" suffix="%" value={Math.round(assumptions.depreciationRate * 100)} onChange={(value) => setAssumption("depreciationRate", value / 100)} />
            </div>
          </section>
        </div>
      ) : !cases ? (
        null
      ) : panel === "returns" ? (
        <div className="fit-col flex-1 gap-2">
          <div className="grid shrink-0 gap-2 lg:grid-cols-3">
            <ReturnsCard title="Returns (no subsidy)" view={cases.plain} shade="border-l-[#004870]" />
            <ReturnsCard title="Returns (MoPNG subsidy)" view={cases.central} shade="border-l-[#00a78e]" />
            <ReturnsCard title="Returns (MoPNG + state subsidy)" view={cases.both} shade="border-l-[#7ac943]" />
          </div>
          <section className="fit-col flex-1 overflow-hidden rounded-lg border border-line bg-white">
            <div className="shrink-0 bg-[#5d6b73] px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white">Y1 cost sheet</div>
            <div className="scroller scroller-fixed">
            <table className="min-w-full text-xs">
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
                ].map(([label, value]) => (
                  <tr key={String(label)} className="border-t border-line">
                    <td className="px-3 py-0.5 text-muted">{label}</td>
                    <td className="px-3 py-0.5 text-right font-semibold tabular-nums text-navy">
                      {label === "Weighted feed cost" ? `₹ ${fmt(cases.plain.finance.weightedPrice, 0)}/MT` : `₹ ${fmtCr(value as number)} Cr`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="fit-body grid gap-3 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="scroller self-start rounded-lg border border-line bg-white p-3">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Sensitivity levers</div>
            <div className="space-y-1.5">
              <NumberField label="CAPEX / Subsidy" suffix="%" value={capexShift} onChange={setCapexShift} />
              <NumberField label="Feedstock Cost" suffix="%" value={feedDelta} onChange={setFeedDelta} />
              <div className="rounded-md bg-[#f7fafb] px-2.5 py-1.5 text-xs text-navy">Plant Size</div>
            </div>
          </aside>
          <section className="fit-col flex-1 overflow-hidden rounded-lg border border-line bg-white">
            <div className="shrink-0 bg-[#5d6b73] px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white">Project IRR sensitivity</div>
            <div className="px-2.5 py-1.5 text-center text-xs font-semibold uppercase tracking-wide text-navy">
              {capexShift === 0 ? "CAPEX base level" : `CAPEX ${capexShift > 0 ? "+" : ""}${capexShift}% from base`}
            </div>
            <div className="scroller scroller-fixed">
            <table className="min-w-full text-xs">
              <thead className="sticky top-0">
                <tr className="bg-[#f4f7f8] text-xs uppercase tracking-wide text-muted">
                  <th className="px-2.5 py-1.5 text-left">Plant Size (TPD)</th>
                  <th className="px-2.5 py-1.5 text-center">+{feedDelta}%</th>
                  <th className="px-2.5 py-1.5 text-center">Feedstock Cost Base case</th>
                  <th className="px-2.5 py-1.5 text-center">-{feedDelta}%</th>
                </tr>
              </thead>
              <tbody>
                {sensitivity.map((row) => (
                  <tr key={row.size} className="border-t border-line">
                    <td className="px-2.5 py-1.5 font-semibold text-navy">{row.size}</td>
                    <td className="px-2.5 py-1.5 text-center tabular-nums">{pct(row.high)}</td>
                    <td className="px-2.5 py-1.5 text-center tabular-nums">{pct(row.base)}</td>
                    <td className="px-2.5 py-1.5 text-center tabular-nums">{pct(row.low)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function NumberField({ label, suffix, value, onChange }: { label: string; suffix: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 rounded-md bg-[#f7fafb] px-2.5 py-1 text-xs">
      <span className="text-navy">{label}</span>
      <span className="flex items-center gap-1">
        <input
          className="h-7 w-14 rounded-md bg-[#8fd14f] px-1 text-center text-xs font-semibold text-[#123044]"
          type="number"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="w-11 shrink-0 text-[10px] text-muted">{suffix}</span>
      </span>
    </label>
  );
}

function ReturnsCard({ title, view, shade }: { title: string; view: CaseView; shade: string }) {
  return (
    <div className={`rounded-lg border border-line border-l-4 ${shade} bg-white px-3 py-2`}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{title}</div>
      <dl className="mt-1 space-y-0.5">
        <div className="flex items-baseline justify-between gap-2"><dt className="text-xs text-muted">Project IRR (post tax)</dt><dd className="text-sm font-semibold tabular-nums text-navy">{pct(view.returns.projectIrr)}</dd></div>
        <div className="flex items-baseline justify-between gap-2"><dt className="text-xs text-muted">Equity IRR (post tax)</dt><dd className="text-sm font-semibold tabular-nums text-navy">{pct(view.returns.equityIrr)}</dd></div>
        <div className="flex items-baseline justify-between gap-2"><dt className="text-xs text-muted">DSCR</dt><dd className="text-sm font-semibold tabular-nums text-navy">{view.returns.dscr == null ? "—" : `${fmt(view.returns.dscr, 1)}x`}</dd></div>
        <div className="flex items-baseline justify-between gap-2"><dt className="text-xs text-muted">Simple payback</dt><dd className="text-sm font-semibold tabular-nums text-navy">{view.returns.paybackYears ? `${fmt(view.returns.paybackYears, 1)} years` : "—"}</dd></div>
        <div className="flex items-baseline justify-between gap-2"><dt className="text-xs text-muted">Annual EBITDA</dt><dd className="text-sm font-semibold tabular-nums text-navy">₹ {fmtCr(view.finance.ebitdaLakh)} Cr</dd></div>
        <div className="flex items-baseline justify-between gap-2"><dt className="text-xs text-muted">Capex</dt><dd className="text-sm font-semibold tabular-nums text-navy">₹ {fmtCr(view.returns.netCapexLakh)} Cr</dd></div>
      </dl>
    </div>
  );
}
