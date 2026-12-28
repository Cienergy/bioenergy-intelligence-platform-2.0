import { useMemo, useState } from "react";
import { ActionButton, FilterBar, FilterField, NeedSite, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { defaultMix, designPlant } from "../lib/plantDesign";
import { financePlant, type FinanceResult } from "../lib/plantFinance";
import { useInventory } from "../lib/plantInventory";
import { usePlantCase } from "../lib/plantCase";
import { screeningIrr } from "../lib/screening";
import { siteKey } from "../lib/SiteContext";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { fmt, fmtCr } from "../lib/utils";

function ReturnsCard({ title, finance, shade }: { title: string; finance: FinanceResult; shade: string }) {
  const irr = screeningIrr(finance.subsidyLakh > 0 ? finance.netCapexLakh : finance.capexLakh, finance.ebitdaLakh);
  return (
    <div className={`rounded-xl border border-line border-l-4 ${shade} bg-white p-4`}>
      <div className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{title}</div>
      <dl className="mt-3 space-y-3">
        <div>
          <dt className="text-xs text-muted">Screening IRR</dt>
          <dd className="text-2xl font-semibold text-navy">{irr == null ? "—" : `${fmt(irr * 100, 1)}%`}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Annual EBITDA</dt>
          <dd className="text-xl font-semibold text-navy">₹ {fmtCr(finance.ebitdaLakh)} Cr</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Capex</dt>
          <dd className="text-xl font-semibold text-navy">₹ {fmtCr(finance.subsidyLakh > 0 ? finance.netCapexLakh : finance.capexLakh)} Cr</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Simple payback</dt>
          <dd className="text-xl font-semibold text-navy">{finance.paybackYears ? `${fmt(finance.paybackYears, 1)} years` : "No surplus"}</dd>
        </div>
      </dl>
    </div>
  );
}

export function EconomicsPage() {
  const { mode, loading, error, data } = useData();
  const { inventory } = useInventory();
  const { site, district, pool } = useSiteCatchment();
  const saved = usePlantCase();
  const [ready, setReady] = useState(false);
  const key = siteKey(site);
  const product = mode === "pellet" ? "pellet" : "cbg";
  const target = saved?.siteKey === key && saved.targetOutputTpd ? saved.targetOutputTpd : product === "cbg" ? 10 : 20;

  const mix = useMemo(() => {
    if (!pool.length) return [];
    if (saved?.siteKey === key && saved.mix.length && saved.product === product) return saved.mix;
    return defaultMix(pool, product);
  }, [pool, saved, key, product]);

  const cases = useMemo(() => {
    if (!ready || !district || !mix.length) return null;
    const design = designPlant({ product, mix, inv: inventory, targetOutputTpd: target, stateCode: district.stateCode });
    const run = (central: boolean, stateOn: boolean) =>
      financePlant({
        design,
        state: district.state,
        stateCode: district.stateCode,
        govSupport: district.govSupport,
        inv: inventory,
        centralSubsidy: central,
        stateSubsidy: stateOn,
      });
    return { design, plain: run(false, false), central: run(true, false), both: run(true, true) };
  }, [ready, district, mix, product, inventory, target]);

  const sensitivity = useMemo(() => {
    if (!cases || !district) return [];
    const sizes = [10, 12.5, 15, 17.5, 20];
    return sizes.map((size) => {
      const design = designPlant({ product, mix, inv: inventory, targetOutputTpd: size, stateCode: district.stateCode });
      const finance = financePlant({
        design,
        state: district.state,
        stateCode: district.stateCode,
        govSupport: district.govSupport,
        inv: inventory,
      });
      const baseIrr = screeningIrr(finance.capexLakh, finance.ebitdaLakh);
      const highCostEbitda = finance.ebitdaLakh - finance.feedstockLakh * 0.1;
      const lowCostEbitda = finance.ebitdaLakh + finance.feedstockLakh * 0.1;
      return {
        size,
        base: baseIrr,
        high: screeningIrr(finance.capexLakh, highCostEbitda),
        low: screeningIrr(finance.capexLakh, lowCostEbitda),
      };
    });
  }, [cases, district, product, mix, inventory]);

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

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
            {mix.map((line) => line.id).join(" + ") || "No mix yet"}
          </div>
        </FilterField>
        <ActionButton onClick={() => setReady(true)} disabled={!site || !mix.length}>
          Calculate
        </ActionButton>
      </FilterBar>

      {!site ? (
        <NeedSite text="Pin a site and create a plant design before calculating economics." />
      ) : !cases ? (
        <NeedSite text="Calculate to read screening returns for this site and plant case." />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 md:grid-cols-3">
            <ReturnsCard title="Returns (no subsidy)" finance={cases.plain} shade="border-l-[#004870]" />
            <ReturnsCard title="Returns (central subsidy)" finance={cases.central} shade="border-l-[#00a78e]" />
            <ReturnsCard title="Returns (central + state subsidy)" finance={cases.both} shade="border-l-[#7ac943]" />
          </div>

          <section className="rounded-lg border border-line bg-white p-4">
            <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted">Operating and revenue assumptions</h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-xs text-muted">Operating days</dt><dd className="font-semibold text-navy">{inventory.cbgDays}</dd></div>
              <div><dt className="text-xs text-muted">CBG price</dt><dd className="font-semibold text-navy">₹ {fmt(inventory.cbgPricePerKg, 0)}/kg</dd></div>
              <div><dt className="text-xs text-muted">FOM price</dt><dd className="font-semibold text-navy">₹ {fmt(inventory.fomPricePerT, 0)}/t</dd></div>
              <div><dt className="text-xs text-muted">Power tariff</dt><dd className="font-semibold text-navy">₹ {fmt(inventory.powerTariff, 2)}/kWh</dd></div>
              <div><dt className="text-xs text-muted">Feedstock cost</dt><dd className="font-semibold text-navy">₹ {fmtCr(cases.plain.feedstockLakh)} Cr/yr</dd></div>
              <div><dt className="text-xs text-muted">Weighted feed price</dt><dd className="font-semibold text-navy">₹ {fmt(cases.plain.weightedPrice, 0)}/t</dd></div>
              <div><dt className="text-xs text-muted">Revenue</dt><dd className="font-semibold text-navy">₹ {fmtCr(cases.plain.revenueLakh)} Cr/yr</dd></div>
              <div><dt className="text-xs text-muted">Output</dt><dd className="font-semibold text-navy">{fmt(cases.design.outputTpd, 1)} {cases.design.outputUnit}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-muted">
              Screening IRR uses ten equal EBITDA receipts. Tax, debt, and DSCR are outside this desk model. Subsidy cases use the same central and state capital-subsidy rules as the canopy finance sheet.
            </p>
          </section>

          <section className="overflow-auto rounded-lg border border-line bg-white">
            <div className="bg-[#5d6b73] px-4 py-2 text-center text-xs font-semibold uppercase tracking-[0.14em] text-white">Screening IRR sensitivity</div>
            <table className="min-w-full text-sm">
              <thead>
                <tr className="bg-[#f4f7f8] text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-3 py-2">Plant size</th>
                  <th className="px-3 py-2">Feed cost +10%</th>
                  <th className="px-3 py-2">Base feed cost</th>
                  <th className="px-3 py-2">Feed cost -10%</th>
                </tr>
              </thead>
              <tbody>
                {sensitivity.map((row) => (
                  <tr key={row.size} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold text-navy">{row.size} TPD</td>
                    <td className="px-3 py-2">{row.high == null ? "—" : `${fmt(row.high * 100, 1)}%`}</td>
                    <td className="px-3 py-2">{row.base == null ? "—" : `${fmt(row.base * 100, 1)}%`}</td>
                    <td className="px-3 py-2">{row.low == null ? "—" : `${fmt(row.low * 100, 1)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
