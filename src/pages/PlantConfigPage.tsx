import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ActionButton, FilterBar, FilterField, NeedSite, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { FEED_BY_ID, priceFor, stateCodeOf, type FeedId } from "../lib/feedCatalog";
import { designPlant, type MixLine, type ProductKind } from "../lib/plantDesign";
import { useInventory } from "../lib/plantInventory";
import { savePlantCase, usePlantCase } from "../lib/plantCase";
import { siteKey } from "../lib/SiteContext";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { fmt } from "../lib/utils";

const SIZES = [5, 10, 12.5, 15, 20, 25];

export function PlantConfigPage() {
  const { mode, loading, error, data } = useData();
  const { inventory } = useInventory();
  const { site, district, catchment, pool } = useSiteCatchment();
  const saved = usePlantCase();
  const key = siteKey(site);
  const product: ProductKind = mode === "pellet" ? "pellet" : "cbg";
  const available = pool.filter((row) => row.availableKtpa > 0 && (product === "cbg" ? FEED_BY_ID[row.id].cbg : FEED_BY_ID[row.id].pellet));

  const [feeds, setFeeds] = useState<FeedId[]>([]);
  const [shares, setShares] = useState<number[]>([40, 40, 20]);
  const [target, setTarget] = useState(product === "cbg" ? 10 : 20);
  const [designed, setDesigned] = useState(false);

  useEffect(() => {
    const top = [...available].sort((a, b) => b.availableKtpa - a.availableKtpa).slice(0, 3).map((row) => row.id);
    setFeeds(top);
    setDesigned(false);
  }, [key, product, available.map((row) => row.id).join("|")]);

  const mix: MixLine[] = useMemo(() => {
    const totalShare = shares.slice(0, feeds.length).reduce((sum, n) => sum + n, 0) || 1;
    return feeds.map((id, index) => {
      const row = available.find((item) => item.id === id);
      const share = (shares[index] || 0) / totalShare;
      return { id, useKtpa: Math.max(0, (row?.availableKtpa || 0) * share) };
    });
  }, [feeds, shares, available]);

  const design = useMemo(() => {
    if (!district || !mix.length || !designed) return null;
    return designPlant({ product, mix, inv: inventory, targetOutputTpd: target, stateCode: district.stateCode });
  }, [district, mix, designed, product, inventory, target]);

  const createDesign = () => {
    if (!site || !mix.length) return;
    savePlantCase({
      state: site.state,
      district: site.district,
      siteKey: key,
      product,
      mix,
      targetOutputTpd: target,
      poolAvail: Object.fromEntries(pool.map((row) => [row.id, row.availableKtpa])),
    });
    setDesigned(true);
  };

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const stateCode = stateCodeOf(district?.state, district?.stateCode);

  return (
    <div>
      <PageHeading title="Plant Configuration" subtitle="Select process configurations against feedstock and operating conditions" />
      <FilterBar>
        <FilterField label="Active site">
          <div className={selectClass + " flex items-center"}>{site ? `${site.label}, ${site.district}` : "No site pinned"}</div>
        </FilterField>
        <FilterField label="Plant size" className="max-w-[160px]">
          <select className={selectClass} value={String(target)} onChange={(e) => setTarget(Number(e.target.value))}>
            {SIZES.map((size) => (
              <option key={size} value={size}>
                {size} TPD
              </option>
            ))}
          </select>
        </FilterField>
        <ActionButton onClick={createDesign} disabled={!site || !feeds.length}>
          Create Design
        </ActionButton>
      </FilterBar>

      {!site || !catchment ? (
        <NeedSite text="Run a feedstock assessment or pick a scored site before creating a design." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.2fr)]">
          <section className="rounded-lg border border-line bg-[#f7f9fa] p-4">
            <div className="mb-3 bg-[#5d6b73] px-3 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
              Feedstock & location intelligence
            </div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Net available feedstocks</div>
            <div className="mt-2 space-y-2">
              {available.slice(0, 6).map((row) => (
                <div key={row.id} className="flex items-center justify-between rounded-md bg-[#00a78e] px-3 py-2 text-sm text-white">
                  <span>{row.label}</span>
                  <span className="rounded bg-white px-2 py-0.5 text-xs font-semibold text-[#004870]">{fmt(row.availableKtpa * 1000, 0)} MT</span>
                </div>
              ))}
            </div>
            <div className="mt-4 text-sm text-navy">
              Catchment surplus {fmt(catchment.totalSurplusKtpa, 0)} KTPA · pipeline {catchment.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} km`}
            </div>
            <div className="mt-3 text-sm">
              Product demand {fmt(catchment.demandTpd, 1)} TPD
            </div>
          </section>

          <section className="rounded-lg border border-line bg-white p-4">
            <div className="mb-3 bg-[#eef2f4] px-3 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5d6b73]">
              Select feed configuration
            </div>
            <div className="space-y-3">
              {[0, 1, 2].map((index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[1.2fr_0.6fr_0.8fr_0.6fr]">
                  <select
                    className={selectClass}
                    value={feeds[index] || ""}
                    onChange={(e) => {
                      const next = [...feeds];
                      next[index] = e.target.value as FeedId;
                      setFeeds(next.filter(Boolean));
                    }}
                  >
                    <option value="">Feedstock {index + 1}</option>
                    {available.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                  <input
                    className={selectClass}
                    type="number"
                    min={0}
                    max={100}
                    value={shares[index] ?? 0}
                    onChange={(e) => {
                      const next = [...shares];
                      next[index] = Number(e.target.value);
                      setShares(next);
                    }}
                    aria-label={`Share ${index + 1}`}
                  />
                  <div className="flex h-10 items-center rounded-md bg-[#e7f6f3] px-3 text-sm font-semibold text-[#004870]">
                    {feeds[index] ? `₹ ${fmt(priceFor(stateCode, feeds[index], inventory.pelletPrices), 0)}/MT` : "—"}
                  </div>
                  <div className="flex h-10 items-center rounded-md bg-[#e7f6f3] px-3 text-sm text-[#004870]">
                    {feeds[index] ? `${fmt((FEED_BY_ID[feeds[index]]?.moisture || 0) * 100, 0)}% moist` : "—"}
                  </div>
                </div>
              ))}
            </div>

            {design ? (
              <div className="mt-5 space-y-3">
                <div className="text-sm font-semibold text-navy">
                  {design.route} · {fmt(design.outputTpd, 1)} {design.outputUnit} · feed {fmt(design.feedTpd, 1)} TPD
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {design.machines.slice(0, 8).map((machine) => (
                    <div key={machine.id} className="rounded-md bg-[#004870] px-3 py-2 text-sm text-white">
                      <div className="font-semibold">{machine.name}</div>
                      <div className="text-xs text-white/80">
                        {machine.count} × {fmt(machine.ratedCapacity, 1)} {machine.unit} · {machine.section}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {design.balance.slice(0, 6).map((line) => (
                    <div key={line.label} className="rounded-md border border-line px-3 py-2">
                      <div className="text-xs text-muted">{line.label}</div>
                      <div className="font-semibold text-navy">{line.value}</div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-3 text-sm">
                  <Link to="/economics" className="font-semibold text-leaf">
                    Open project economics
                  </Link>
                  <Link to="/inventory" className="font-semibold text-navy">
                    Inventory and settings
                  </Link>
                </div>
                {saved?.siteKey === key ? <p className="text-xs text-muted">This design is saved for the active site.</p> : null}
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">Set the feed shares and create the design to size pretreatment, digestion, upgrading, and by-products.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
