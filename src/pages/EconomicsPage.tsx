import { useMemo, useState } from "react";
import { ActionButton, FilterBar, FilterField, NeedSite, PageHeading, selectClass } from "../components/SiteFilters";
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
  const [ready, setReady] = useState(false);
  const [panel, setPanel] = useState<"assumptions" | "returns" | "sensitivity">("assumptions");
  const [lever, setLever] = useState<"feed" | "capex" | "size">("feed");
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
    if (!ready || !district || !mix.length) return null;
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
  }, [ready, district, mix, product, pricedInventory, target, assumptions]);

  const sensitivity = useMemo(() => {
    if (!cases || !district) return [];
    const sizes = lever === "size" ? [10, 12.5, 15, 17.5, 20] : [target];
    return sizes.map((size) => {
      const design = designPlant({ product, mix, inv: pricedInventory, targetOutputTpd: size, stateCode: district.stateCode });
      const finance = financePlant({
        design,
        state: district.state,
        stateCode: district.stateCode,
        govSupport: district.govSupport,
        inv: pricedInventory,
      });
      const shift = lever === "capex" ? capexShift / 100 : 0;
      const feedMove = lever === "feed" ? feedDelta / 100 : 0;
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
  }, [cases, district, product, mix, pricedInventory, assumptions, lever, feedDelta, capexShift, target]);

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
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
    <div>
      <PageHeading title="Project Economics" subtitle="Scenario-led economics with transparent assumptions and sensitivities" />
      <FilterBar>
        <FilterField label="State">
          <div className={selectClass + " flex items-center"}>{site?.state || "Select a site first"}</div>
        </FilterField>
        <FilterField label="Plant capacity" className="max-w-[160px]">
          <div className={selectClass + " flex items-center"}>{fmt(target, 1)} TPD</div>
        </FilterField>
        <FilterField label="Feedstocks">
          <div className={selectClass + " flex items-center truncate"}>
            {mix.map((line) => feedLabel(FEED_BY_ID[line.id as FeedId]?.label || line.id)).join(" + ") || "No mix yet"}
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
            setReady(true);
            setPanel("returns");
          }}
          disabled={!site || !mix.length}
        >
          Calculate
        </ActionButton>
      </FilterBar>

      <div className="mb-4 flex flex-wrap gap-2">
        {([
          ["assumptions", "Assumptions"],
          ["returns", "Returns and cost sheet"],
          ["sensitivity", "Sensitivity"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPanel(id)}
            className={cn("rounded-md px-3 py-1.5 text-xs font-semibold", panel === id ? "bg-[#004870] text-white" : "bg-[#eef2f4] text-[#5d6b73]")}
          >
            {label}
          </button>
        ))}
      </div>

      {!site ? (
        <NeedSite text="Pin a site and create a plant design before calculating economics." />
      ) : panel === "assumptions" ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.2fr)]">
          <section className="rounded-lg bg-[#f4f6f7] p-4">
            <div className="mb-3 bg-[#5d6b73] px-3 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white">Feedstock & plant design</div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Selected feedstocks</div>
            <div className="mt-2 space-y-2">
              {mix.map((line, index) => (
                <div key={line.id} className="grid grid-cols-[1.2fr_0.5fr_0.7fr] gap-2">
                  <div className="rounded-md bg-[#00a78e] px-3 py-2 text-sm font-semibold text-white">{feedLabel(FEED_BY_ID[line.id as FeedId]?.label || line.id)}</div>
                  <div className="rounded-md border border-line bg-white px-2 py-2 text-center text-sm font-semibold">{shares[index]}%</div>
                  <div className="rounded-md border border-line bg-white px-2 py-2 text-center text-sm">{fmt(priceFor(stateCode, line.id as FeedId, inventory.pelletPrices), 0)} <span className="text-[10px] text-muted">INR/MT</span></div>
                </div>
              ))}
            </div>
            <div className="mt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Selected products</div>
            <div className="mt-2 space-y-2 text-sm">
              <div className="flex justify-between rounded-md bg-white px-3 py-2"><span>CBG sale mode</span><span className="font-semibold">Pipeline injection</span></div>
              <div className="flex justify-between rounded-md bg-white px-3 py-2"><span>Digestate sale</span><span className="font-semibold">FOM, bags</span></div>
              <div className="flex justify-between rounded-md bg-white px-3 py-2"><span>Carbon credits</span><span className="font-semibold">Yes</span></div>
            </div>
          </section>
          <section className="rounded-lg border border-line bg-white p-4">
            <div className="mb-3 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5d6b73]">Operating and revenue assumptions</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField label="Plant operating life" suffix="Years" value={assumptions.lifeYears} onChange={(value) => setAssumption("lifeYears", value)} />
              <NumberField label="Construction period" suffix="Months" value={assumptions.constructionMonths} onChange={(value) => setAssumption("constructionMonths", value)} />
              <NumberField label="Capacity utilisation Y1" suffix="%" value={Math.round(assumptions.utilisationY1 * 100)} onChange={(value) => setAssumption("utilisationY1", value / 100)} />
              <NumberField label="Capacity utilisation Y2 onwards" suffix="%" value={Math.round(assumptions.utilisationLater * 100)} onChange={(value) => setAssumption("utilisationLater", value / 100)} />
              <NumberField label="CBG price" suffix="INR/kg" value={cbgPrice} onChange={setCbgPrice} />
              <NumberField label="FOM price" suffix="INR/kg" value={fomPrice} onChange={setFomPrice} />
            </div>
            <div className="mb-3 mt-5 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5d6b73]">Financial assumptions</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField label="Debt share" suffix="%" value={Math.round(assumptions.debtShare * 100)} onChange={(value) => setAssumption("debtShare", value / 100)} />
              <NumberField label="Interest rate on TL" suffix="%" value={Math.round(assumptions.interestRate * 100)} onChange={(value) => setAssumption("interestRate", value / 100)} />
              <NumberField label="Loan repayment tenure" suffix="Y" value={assumptions.tenureYears} onChange={(value) => setAssumption("tenureYears", value)} />
              <NumberField label="Corporate tax rate" suffix="%" value={Math.round(assumptions.taxRate * 100)} onChange={(value) => setAssumption("taxRate", value / 100)} />
              <NumberField label="Depreciation rate" suffix="%" value={Math.round(assumptions.depreciationRate * 100)} onChange={(value) => setAssumption("depreciationRate", value / 100)} />
            </div>
            <p className="mt-3 text-xs text-muted">Feed prices are costs. Product prices are outputs. Weighted feed cost is shown per tonne after Calculate.</p>
          </section>
        </div>
      ) : !cases ? (
        <NeedSite text="Calculate to read returns, the cost sheet, and sensitivity for this site." />
      ) : panel === "returns" ? (
        <div className="space-y-4">
          <div className="grid gap-3 lg:grid-cols-3">
            <ReturnsCard title="Returns (no subsidy)" view={cases.plain} shade="border-l-[#004870]" />
            <ReturnsCard title="Returns (MoPNG subsidy)" view={cases.central} shade="border-l-[#00a78e]" />
            <ReturnsCard title="Returns (MoPNG + state subsidy)" view={cases.both} shade="border-l-[#7ac943]" />
          </div>
          <section className="overflow-auto rounded-lg border border-line bg-white">
            <div className="bg-[#5d6b73] px-4 py-2 text-center text-xs font-semibold uppercase tracking-[0.14em] text-white">Y1 cost sheet</div>
            <table className="min-w-full text-sm">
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
                    <td className="px-3 py-2 text-muted">{label}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-navy">
                      {label === "Weighted feed cost" ? `₹ ${fmt(cases.plain.finance.weightedPrice, 0)}/MT` : `₹ ${fmtCr(value as number)} Cr`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-xs text-muted">
              Y1 figures use the design year. Returns apply {Math.round(assumptions.utilisationY1 * 100)}% utilisation in year 1 and {Math.round(assumptions.utilisationLater * 100)}% after that. Project IRR and equity IRR are post tax. DSCR is the lowest annual cover over the loan tenure.
            </p>
          </section>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
          <aside className="rounded-lg border border-line bg-white p-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Sensitivity levers</div>
            {([
              ["capex", "CAPEX / Subsidy"],
              ["feed", "Feedstock Cost"],
              ["size", "Plant Size"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setLever(id)}
                className={cn("mb-2 block w-full rounded-md px-3 py-2 text-left text-sm", lever === id ? "bg-[#e7f6f3] font-semibold text-navy" : "text-muted")}
              >
                {label}
              </button>
            ))}
            {lever === "feed" ? (
              <NumberField label="Feed cost move" suffix="%" value={feedDelta} onChange={setFeedDelta} />
            ) : null}
            {lever === "capex" ? (
              <NumberField label="Capex from base" suffix="%" value={capexShift} onChange={setCapexShift} />
            ) : null}
          </aside>
          <section className="overflow-auto rounded-lg border border-line bg-white">
            <div className="bg-[#5d6b73] px-4 py-2 text-center text-xs font-semibold uppercase tracking-[0.14em] text-white">Project IRR sensitivity</div>
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-[#f4f7f8] text-xs uppercase tracking-wide text-muted">
                  <th className="px-3 py-2 text-left">Plant size</th>
                  <th className="px-3 py-2 text-center">Feed cost +{feedDelta}%</th>
                  <th className="px-3 py-2 text-center">Base feed cost</th>
                  <th className="px-3 py-2 text-center">Feed cost -{feedDelta}%</th>
                </tr>
              </thead>
              <tbody>
                {sensitivity.map((row) => (
                  <tr key={row.size} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold text-navy">{row.size} TPD</td>
                    <td className="px-3 py-2 text-center tabular-nums">{pct(row.high)}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{pct(row.base)}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{pct(row.low)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-xs text-muted">Sensitivity uses the no-subsidy case. Capex lever shifts capital cost by the entered percent from base.</p>
          </section>
        </div>
      )}
    </div>
  );
}

function NumberField({ label, suffix, value, onChange }: { label: string; suffix: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 rounded-md bg-[#f7fafb] px-3 py-2 text-sm">
      <span className="text-navy">{label}</span>
      <span className="flex items-center gap-1">
        <input
          className="h-8 w-16 rounded-md bg-[#8fd14f] px-2 text-center text-sm font-semibold text-[#123044]"
          type="number"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="text-[10px] text-muted">{suffix}</span>
      </span>
    </label>
  );
}

function ReturnsCard({ title, view, shade }: { title: string; view: CaseView; shade: string }) {
  return (
    <div className={`rounded-xl border border-line border-l-4 ${shade} bg-white p-4`}>
      <div className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{title}</div>
      <dl className="mt-3 space-y-2">
        <div><dt className="text-xs text-muted">Project IRR (post tax)</dt><dd className="text-2xl font-semibold text-navy">{pct(view.returns.projectIrr)}</dd></div>
        <div><dt className="text-xs text-muted">Equity IRR (post tax)</dt><dd className="text-xl font-semibold text-navy">{pct(view.returns.equityIrr)}</dd></div>
        <div><dt className="text-xs text-muted">DSCR</dt><dd className="text-xl font-semibold text-navy">{view.returns.dscr == null ? "—" : `${fmt(view.returns.dscr, 1)}x`}</dd></div>
        <div><dt className="text-xs text-muted">Simple payback</dt><dd className="text-xl font-semibold text-navy">{view.returns.paybackYears ? `${fmt(view.returns.paybackYears, 1)} years` : "—"}</dd></div>
        <div><dt className="text-xs text-muted">Annual EBITDA</dt><dd className="text-lg font-semibold text-navy">₹ {fmtCr(view.finance.ebitdaLakh)} Cr</dd></div>
        <div><dt className="text-xs text-muted">Capex</dt><dd className="text-lg font-semibold text-navy">₹ {fmtCr(view.returns.netCapexLakh)} Cr</dd></div>
      </dl>
    </div>
  );
}
