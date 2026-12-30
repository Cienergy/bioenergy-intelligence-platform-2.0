import { useMemo, useState } from "react";
import { ActionButton, FilterBar, FilterField, PageHeading, KPI_TONES, selectClass } from "../components/SiteFilters";
import { carbonForPlant } from "../lib/plantCarbon";
import { useData } from "../lib/DataContext";
import { DEFAULT_SIZE, defaultShares, mixFromShares } from "../lib/economics";
import { designPlant } from "../lib/plantDesign";
import { useInventory } from "../lib/plantInventory";
import { usePlantCase } from "../lib/plantCase";
import { siteKey } from "../lib/SiteContext";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { CBG_DAYS, ktpa, PELLET_DAYS, tpdToKtpa, withKtpa } from "../lib/deskFormat";
import { fmt } from "../lib/utils";

export function CarbonMrvPage() {
  const { mode, loading, error, data } = useData();
  const { inventory } = useInventory();
  const { site, district, pool } = useSiteCatchment();
  const saved = usePlantCase();
  const [ready, setReady] = useState(false);
  const key = siteKey(site);
  const product = mode === "pellet" ? "pellet" : "cbg";
  const target = saved?.siteKey === key && saved.targetOutputTpd ? saved.targetOutputTpd : DEFAULT_SIZE[product];

  const mix = useMemo(() => {
    if (!pool.length) return [];
    if (saved?.siteKey === key && saved.mix.length && saved.product === product) return saved.mix;
    return district ? mixFromShares(defaultShares(pool, product, district, inventory), pool, product, target, inventory) : [];
  }, [pool, saved, key, product, district, target, inventory]);

  const result = useMemo(() => {
    if (!ready || !site || !district || !mix.length) return null;
    const design = designPlant({ product, mix, inv: inventory, targetOutputTpd: target, stateCode: district.stateCode });
    return carbonForPlant(design, site.radiusKm);
  }, [ready, site, district, mix, product, inventory, target]);

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  return (
    <div className="fit-page">
      <PageHeading title="Carbon & MRV" />
      <FilterBar>
        <FilterField label="State" className="lg:max-w-[170px]">
          <div className={selectClass + " flex items-center"}>{site?.state || "—"}</div>
        </FilterField>
        <FilterField label="District" className="lg:max-w-[160px]">
          <div className={selectClass + " flex items-center"}>{site?.district || "—"}</div>
        </FilterField>
        <FilterField label="Tehsil" className="lg:max-w-[180px]">
          <div className={selectClass + " flex items-center"}>{site?.taluka || site?.label || "—"}</div>
        </FilterField>
        <FilterField label="Plant capacity" className="max-w-[160px]">
          <div className={selectClass + " flex items-center"}>{withKtpa(tpdToKtpa(target, product === "cbg" ? CBG_DAYS : PELLET_DAYS))}</div>
        </FilterField>
        <ActionButton onClick={() => setReady(true)} disabled={!site || !mix.length}>
          Calculate
        </ActionButton>
      </FilterBar>

      {!result ? (
        <div className="desk-empty">Calculate to see the carbon balance, credits, and credit value for the active site.</div>
      ) : (
        <div className="fit-col flex-1 gap-3">
          <div className="grid shrink-0 gap-3 md:grid-cols-4">
            {([
              ["Baseline (CO2e)", result.baselineT],
              ["Project emissions (CO2e)", result.projectT],
              ["Net reduction (CO2e)", result.netT],
              ["Issuable credits", result.issuable],
            ] as const).map(([label, value], index) => (
              <div key={label} className="rounded-lg px-3.5 py-2.5 text-white shadow-deck" style={{ background: KPI_TONES[index] }}>
                <div className="text-sm font-bold">{withKtpa(value / 1000)}</div>
                <div className="text-[11px]">{label}</div>
              </div>
            ))}
          </div>
          <div className="desk-stat shrink-0 px-3 py-2.5">
            <div className="deck-label">Credit value</div>
            <p className="mt-1 text-xs text-ink">
              ₹ {fmt(result.revenueInr, 0)} at ₹ {fmt(result.priceInr, 0)} per credit, before the handling loss. After loss: ₹ {fmt(result.revenueAfterLossInr, 0)}.
            </p>
          </div>
          <div className="fit-body grid gap-3 lg:grid-cols-2">
            {([["Baseline (KTPA CO2e)", result.baselineLines], ["Project (KTPA CO2e)", result.projectLines]] as const).map(([title, lines]) => (
              <section key={title} className="fit-col">
                <h2 className="deck-bar bg-[#00bca1] text-left normal-case tracking-normal">{title}</h2>
                <ul className="scroller scroller-fixed text-xs">
                  {lines.map((line, index) => (
                    <li key={line.label} className={`flex justify-between gap-3 border-b border-[#e4eeeb] px-3 py-1.5 ${index % 2 ? "bg-[#f4f7f6]" : "bg-white"}`}>
                      <span>{line.label}</span>
                      <span className="font-bold tabular-nums text-navy">{ktpa(line.tco2e / 1000)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
