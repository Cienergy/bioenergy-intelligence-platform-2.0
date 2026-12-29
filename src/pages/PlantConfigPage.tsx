import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ActionButton, FilterBar, FilterField, NeedSite, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { feedLabel } from "../lib/deskFormat";
import { FEED_BY_ID, priceFor, stateCodeOf, type FeedId } from "../lib/feedCatalog";
import { rankFeeds } from "../lib/feedRank";
import { harvestWindow } from "../lib/feedSeason";
import { designPlant, type MixLine, type ProductKind } from "../lib/plantDesign";
import { useInventory } from "../lib/plantInventory";
import { savePlantCase, usePlantCase } from "../lib/plantCase";
import { siteKey } from "../lib/SiteContext";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { cn, fmt } from "../lib/utils";

const SIZES = [5, 10, 12.5, 15, 20, 25];
const STEPS = [
  { id: "feed", label: "Feed configuration" },
  { id: "plant", label: "Plant configuration" },
  { id: "product", label: "Product configuration" },
] as const;

export function PlantConfigPage() {
  const { mode, loading, error, data } = useData();
  const { inventory } = useInventory();
  const { site, district, catchment, pool } = useSiteCatchment();
  const saved = usePlantCase();
  const key = siteKey(site);
  const product: ProductKind = mode === "pellet" ? "pellet" : "cbg";
  const available = pool.filter((row) => row.availableKtpa > 0 && (product === "cbg" ? FEED_BY_ID[row.id].cbg : FEED_BY_ID[row.id].pellet));
  const stateCode = stateCodeOf(district?.state, district?.stateCode);
  const ranked = useMemo(
    () => rankFeeds(available, stateCode, district?.state, product === "pellet" ? "pellet" : "cbg", inventory.pelletPrices),
    [available, stateCode, district?.state, product, inventory.pelletPrices]
  );

  const [feeds, setFeeds] = useState<FeedId[]>([]);
  const [shares, setShares] = useState<number[]>([40, 40, 20]);
  const [target, setTarget] = useState(product === "cbg" ? 20 : 20);
  const [designed, setDesigned] = useState(false);
  const [step, setStep] = useState<(typeof STEPS)[number]["id"]>("feed");
  const [pretreat, setPretreat] = useState("Shredder + Hammer");
  const [shredder, setShredder] = useState("Primov");
  const [hammer, setHammer] = useState("Hi-Tech");
  const [extruder, setExtruder] = useState("Steer");
  const [digester, setDigester] = useState("Digestor + Hydrolyser Tank");
  const [material, setMaterial] = useState("RCC");
  const [tech, setTech] = useState("Mesophilic");
  const [temp, setTemp] = useState("40° C");
  const [upgrade, setUpgrade] = useState("Membrane Technology");
  const [saleMode, setSaleMode] = useState("Pipeline Injection");
  const [digestate, setDigestate] = useState("FOM");

  useEffect(() => {
    const top = ranked.slice(0, 3).map((row) => row.id);
    setFeeds(top);
    setDesigned(false);
  }, [key, product, ranked.map((row) => row.id).join("|")]);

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
    setStep("plant");
  };

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const topFeeds = ranked.slice(0, 3);
  const demandBand = (catchment?.demandTpd || 0) >= 10 ? "High" : (catchment?.demandTpd || 0) >= 3 ? "Med" : "Low";

  return (
    <div>
      <PageHeading title="Plant Configuration" subtitle="Select process configurations against feedstock and operating conditions" />
      <FilterBar>
        <FilterField label="State">
          <div className={selectClass + " flex items-center"}>{site?.state || "Uttar Pradesh"}</div>
        </FilterField>
        <FilterField label="District">
          <div className={selectClass + " flex items-center"}>{site?.district || "Select District"}</div>
        </FilterField>
        <FilterField label="Tehsil">
          <div className={selectClass + " flex items-center"}>{site?.taluka || site?.label || "Select Tehsil"}</div>
        </FilterField>
        <FilterField label="Feedstock radius" className="max-w-[140px]">
          <div className={selectClass + " flex items-center"}>{site ? `${site.radiusKm} Km` : "Km"}</div>
        </FilterField>
        <ActionButton onClick={createDesign} disabled={!site || !feeds.length}>
          Create Design
        </ActionButton>
      </FilterBar>

      {!site || !catchment ? (
        <NeedSite text="Run a feedstock assessment or pick a scored site before creating a design." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(260px,0.85fr)_minmax(0,1.15fr)]">
          <section className="rounded-lg border border-line bg-[#f7f9fa] p-4">
            <div className="mb-3 bg-[#5d6b73] px-3 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
              Feedstock & location intelligence
            </div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Net available feedstocks</div>
            <div className="mt-2 space-y-2">
              {topFeeds.map((row) => {
                const season = harvestWindow(row.id, site.state);
                return (
                  <div key={row.id} className="grid grid-cols-[1.1fr_0.8fr_0.8fr] gap-2">
                    <div className="rounded-md bg-[#00a78e] px-3 py-2 text-sm font-semibold text-white">{feedLabel(row.label)}</div>
                    <div className="rounded-md border border-line bg-white px-2 py-2 text-center text-xs font-semibold text-navy">{fmt(row.availableKtpa * 1000, 0)} MT</div>
                    <div className="rounded-md border border-line bg-white px-2 py-2 text-center text-xs text-navy">{season.window}</div>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Top 3 crops</div>
            <p className="mt-1 text-xs text-muted">
              Ranked on yield, landed price, moisture, shredding, and harvest window. GCV is not in the current workbook.
            </p>
            <div className="mt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Energy crop suitability</div>
            <div className="mt-2 flex gap-2">
              <div className="rounded-md bg-[#00a78e] px-3 py-2 text-sm font-semibold text-white">Napier Grass</div>
              <div className="rounded-md border border-line bg-white px-3 py-2 text-sm font-semibold text-navy">
                {(catchment.napierKtpa || 0) > 0 ? "High" : "Check"}
              </div>
            </div>
            <div className="mt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Product demand</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <div className="rounded-md bg-[#00a78e] px-3 py-2 text-sm font-semibold text-white">CNG</div>
              <div className="rounded-md border border-line bg-white px-3 py-2 text-sm font-semibold text-navy">{demandBand}</div>
              <div className="rounded-md border border-line bg-white px-3 py-2 text-sm font-semibold text-navy">{fmt(catchment.demandTpd, 1)} TPD</div>
            </div>
            <p className="mt-3 text-xs text-muted">
              {site.label}, {site.district}, {site.state} · {site.radiusKm} km catchment
            </p>
          </section>

          <section className="rounded-lg border border-line bg-white p-4">
            <div className="mb-3 flex flex-wrap gap-2">
              {STEPS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(item.id)}
                  className={cn("rounded-md px-3 py-1.5 text-xs font-semibold", step === item.id ? "bg-[#004870] text-white" : "bg-[#eef2f4] text-[#5d6b73]")}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {step === "feed" ? (
              <div>
                <div className="mb-3 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5d6b73]">Select feed configuration</div>
                <div className="mb-4 flex flex-wrap items-end gap-2">
                  <div className="rounded-md bg-[#004870] px-3 py-2 text-sm font-semibold text-white">{product === "cbg" ? "CBG Plant" : "Pellet Plant"}</div>
                  <label className="text-xs text-muted">
                    TPD
                    <select className={selectClass + " mt-1 w-24"} value={String(target)} onChange={(e) => setTarget(Number(e.target.value))}>
                      {SIZES.map((size) => (
                        <option key={size} value={size}>{size}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="space-y-3">
                  {[0, 1, 2].map((index) => (
                    <div key={index} className="grid gap-2 sm:grid-cols-[1.2fr_0.5fr_0.7fr_0.6fr]">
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
                          <option key={row.id} value={row.id}>{feedLabel(row.label)}</option>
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
                      <div className="flex h-10 items-center justify-center rounded-md bg-[#8fd14f] px-3 text-sm font-semibold text-[#123044]">
                        {feeds[index] ? fmt(priceFor(stateCode, feeds[index], inventory.pelletPrices), 0) : "—"}
                      </div>
                      <div className="flex h-10 items-center justify-center rounded-md bg-[#8fd14f] px-3 text-sm font-semibold text-[#123044]">
                        {feeds[index] ? `${fmt((FEED_BY_ID[feeds[index]]?.moisture || 0) * 100, 0)}%` : "—"}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted">Landed price INR/MT and moisture. Harvest windows are on the left.</p>
              </div>
            ) : null}

            {step === "plant" ? (
              <div className="space-y-4">
                <ConfigRow label="Pre-treatment" value={pretreat} options={["Shredder + Hammer", "Shredder", "Extruder"]} onChange={setPretreat} extras={[
                  ["Shredder OEM", shredder, ["Primov", "Vendor table pending"], setShredder],
                  ["Hammer OEM", hammer, ["Hi-Tech", "Vendor table pending"], setHammer],
                  ["Extruder OEM", extruder, ["Steer", "Vendor table pending"], setExtruder],
                ]} />
                <ConfigRow label="Anaerobic digestor" value={digester} options={["Digestor + Hydrolyser Tank", "Digestor"]} onChange={setDigester} extras={[
                  ["Digester material", material, ["RCC", "Steel"], setMaterial],
                  ["Tech type", tech, ["Mesophilic", "Thermophilic"], setTech],
                  ["Digester temp.", temp, ["40° C", "55° C"], setTemp],
                ]} />
                <ConfigRow label="Biogas upgradation" value={upgrade} options={["Membrane Technology", "VPSA", "Water scrubbing"]} onChange={setUpgrade} extras={[
                  ["CH4 purity", "97.5%", ["97.5%"], () => undefined],
                  ["H2S removal", "98%", ["98%"], () => undefined],
                ]} />
                <ConfigRow label="Solid-liquid separation" value="Screw Press + Decanter" options={["Screw Press + Decanter"]} onChange={() => undefined} extras={[
                  ["Screw press eff.", "35%", ["35%"], () => undefined],
                  ["Decanter eff.", "60%", ["60%"], () => undefined],
                ]} />
                <p className="text-xs text-muted">Vendor rated capacity, actual capacity, hours, and cost will fill from the equipment table when that sheet is added. Thermophilic and GFS digester data are still to be registered.</p>
              </div>
            ) : null}

            {step === "product" ? (
              <div className="space-y-4">
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="rounded-md bg-[#00a78e] px-3 py-2 text-sm font-semibold text-white">Available in vicinity</div>
                  <div className="rounded-md border border-line px-3 py-2 text-sm text-navy">Distance from plant</div>
                  <div className="rounded-md bg-[#8fd14f] px-3 py-2 text-center text-sm font-semibold text-[#123044]">
                    {catchment.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} Km`}
                  </div>
                </div>
                <ConfigRow label="CBG sale mode" value={saleMode} options={["Pipeline Injection", "Cascade"]} onChange={setSaleMode} extras={[
                  ["One way distance", catchment.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} Km`, [], () => undefined],
                  ["Daily idle time", "4 Hrs", ["4 Hrs"], () => undefined],
                ]} />
                <ConfigRow label="CBG transport" value="Cascades" options={["Cascades", "Pipeline"]} onChange={() => undefined} extras={[
                  ["Cascade type", "Type II", ["Type II", "Type III"], () => undefined],
                  ["Residual pressure", "30 Bars", ["30 Bars"], () => undefined],
                ]} />
                <ConfigRow label="Digestate sale" value={digestate} options={["FOM", "LFOM"]} onChange={setDigestate} extras={[
                  ["Packaging", "Bags", ["Bags", "Bulk"], () => undefined],
                  ["Bagging line", "In-House", ["In-House", "Outsourced"], () => undefined],
                ]} />
              </div>
            ) : null}

            {design ? (
              <div className="mt-5 border-t border-line pt-4 text-sm text-navy">
                <div className="font-semibold">{design.route} · {fmt(design.outputTpd, 1)} {design.outputUnit} · feed {fmt(design.feedTpd, 1)} TPD</div>
                <div className="mt-2 flex gap-3">
                  <Link to="/economics" className="font-semibold text-leaf">Open project economics</Link>
                  <Link to="/inventory" className="font-semibold text-navy">Inventory and settings</Link>
                </div>
                {saved?.siteKey === key ? <p className="mt-1 text-xs text-muted">This design is saved for the active site.</p> : null}
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">Set the feed shares and create the design.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function ConfigRow({
  label,
  value,
  options,
  onChange,
  extras,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  extras: [string, string, string[], (value: string) => void][];
}) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className="flex flex-wrap gap-2">
        <select className="h-10 max-w-[240px] rounded-md border border-[#004870] bg-[#004870] px-3 text-sm font-semibold text-white" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((option) => <option key={option}>{option}</option>)}
        </select>
        {extras.map(([name, current, choices, set]) => (
          <label key={name} className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
            {name}
            {choices.length ? (
              <select className="mt-1 h-10 rounded-md border border-[#8fd14f] bg-[#8fd14f] px-3 text-sm font-semibold text-[#123044]" value={current} onChange={(e) => set(e.target.value)}>
                {choices.map((choice) => <option key={choice}>{choice}</option>)}
              </select>
            ) : (
              <div className="mt-1 flex h-10 items-center rounded-md bg-[#8fd14f] px-3 text-sm font-semibold text-[#123044]">{current}</div>
            )}
          </label>
        ))}
      </div>
    </div>
  );
}
