import { useMemo, useState } from "react";
import { ActionButton, FilterBar, FilterField, NeedSite, PageHeading, selectClass } from "../components/SiteFilters";
import { carbonForPlant } from "../lib/plantCarbon";
import { useData } from "../lib/DataContext";
import { defaultMix, designPlant } from "../lib/plantDesign";
import { useInventory } from "../lib/plantInventory";
import { usePlantCase } from "../lib/plantCase";
import { siteKey } from "../lib/SiteContext";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { fmt } from "../lib/utils";

export function CarbonMrvPage() {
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

  const result = useMemo(() => {
    if (!ready || !site || !district || !mix.length) return null;
    const design = designPlant({ product, mix, inv: inventory, targetOutputTpd: target, stateCode: district.stateCode });
    return carbonForPlant(design, site.radiusKm);
  }, [ready, site, district, mix, product, inventory, target]);

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  return (
    <div>
      <PageHeading title="Carbon & MRV" subtitle="Baseline emissions, project emissions, and credits for the selected plant" />
      <FilterBar>
        <FilterField label="Active site">
          <div className={selectClass + " flex items-center"}>{site ? `${site.label}, ${site.district}` : "No site pinned"}</div>
        </FilterField>
        <FilterField label="Plant capacity" className="max-w-[160px]">
          <div className={selectClass + " flex items-center"}>{fmt(target, 1)} TPD</div>
        </FilterField>
        <ActionButton onClick={() => setReady(true)} disabled={!site || !mix.length}>
          Calculate credits
        </ActionButton>
      </FilterBar>

      {!site ? (
        <NeedSite text="Pin a site before calculating carbon credits." />
      ) : !result ? (
        <NeedSite text="Calculate credits for the active plant case." />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            {[
              ["Baseline", `${fmt(result.baselineT, 0)} tCO2e`],
              ["Project emissions", `${fmt(result.projectT, 0)} tCO2e`],
              ["Net reduction", `${fmt(result.netT, 0)} tCO2e`],
              ["Issuable credits", `${fmt(result.issuable, 0)} t`],
            ].map(([label, value], index) => (
              <div key={label} className="rounded-lg px-4 py-3 text-white" style={{ background: ["#02594c", "#0b7d6c", "#00a38c", "#00a78e"][index] }}>
                <div className="text-lg font-semibold">{value}</div>
                <div className="text-xs text-white/85">{label}</div>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-line bg-white p-4">
            <div className="text-sm font-semibold text-navy">Credit value</div>
            <p className="mt-1 text-sm text-muted">
              ₹ {fmt(result.revenueInr, 0)} at ₹ {fmt(result.priceInr, 0)} per credit, before the handling loss. After loss: ₹ {fmt(result.revenueAfterLossInr, 0)}.
            </p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-lg border border-line bg-white p-4">
              <h2 className="text-sm font-semibold text-navy">Baseline</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {result.baselineLines.map((line) => (
                  <li key={line.label} className="flex justify-between gap-3">
                    <span>{line.label}</span>
                    <span className="font-semibold tabular-nums">{fmt(line.tco2e, 0)}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-lg border border-line bg-white p-4">
              <h2 className="text-sm font-semibold text-navy">Project</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {result.projectLines.map((line) => (
                  <li key={line.label} className="flex justify-between gap-3">
                    <span>{line.label}</span>
                    <span className="font-semibold tabular-nums">{fmt(line.tco2e, 0)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          {result.notes.length ? (
            <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
              {result.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}
