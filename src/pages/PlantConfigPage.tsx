import { useEffect, useMemo, useState } from "react";
import { ActionButton, FilterBar, FilterField, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { feedLabel } from "../lib/deskFormat";
import { FEED_BY_ID, priceFor, stateCodeOf, type FeedId } from "../lib/feedCatalog";
import { rankFeeds } from "../lib/feedRank";
import { harvestWindow } from "../lib/feedSeason";
import { type MixLine, type ProductKind } from "../lib/plantDesign";
import { useInventory } from "../lib/plantInventory";
import { savePlantCase } from "../lib/plantCase";
import { siteKey, useSite } from "../lib/SiteContext";
import { defaultTaluka, talukasForDistrict } from "../lib/talukaSelect";
import { findDistrictInState, matchesState, type Taluka } from "../lib/types";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { cn, fmt } from "../lib/utils";

const RADII = [25, 40, 50, 60, 75, 100];
const SIZES = [5, 10, 12.5, 15, 20, 25];
const STEPS = [
  { id: "feed", label: "Select Feed Configuration" },
  { id: "plant", label: "Select Plant Configuration" },
  { id: "product", label: "Select Product Configuration" },
] as const;

export function PlantConfigPage() {
  const { mode, loading, error, data } = useData();
  const { inventory } = useInventory();
  const { site, district, catchment, pool } = useSiteCatchment();
  const { replaceSite, setRadius } = useSite();
  const [draftState, setDraftState] = useState<string | null>(null);
  const [draftRadius, setDraftRadius] = useState(60);
  const states = useMemo(() => [...new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[])].sort(), [data]);
  const state = draftState ?? district?.state ?? (states.includes("Uttar Pradesh") ? "Uttar Pradesh" : states[0] || "");
  const chosenDistrict = draftState == null ? district?.district || "" : "";
  const radiusKm = site?.radiusKm ?? draftRadius;
  const districts = useMemo(
    () => (data?.districts || []).filter((d) => matchesState(d.state, state) && d.district).sort((a, b) => (a.district || "").localeCompare(b.district || "")),
    [data, state]
  );
  const tehsils = useMemo(() => (data ? talukasForDistrict(data.talukas || [], data.districts, state, chosenDistrict) : []), [data, state, chosenDistrict]);
  const choose = (name: string, tehsil?: Taluka) => {
    if (!data) return;
    const host = findDistrictInState(data.districts, state, name);
    const row = tehsil || defaultTaluka(data.talukas || [], data.districts, host);
    if (!host || row?.lat == null || row.lon == null) return;
    setDraftState(null);
    replaceSite({ state, district: name, taluka: row.taluka || undefined, lat: row.lat, lon: row.lon, radiusKm, label: row.taluka || name, source: "location" });
  };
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
  }, [key, product, ranked.map((row) => row.id).join("|")]);

  const mix: MixLine[] = useMemo(() => {
    const totalShare = shares.slice(0, feeds.length).reduce((sum, n) => sum + n, 0) || 1;
    return feeds.map((id, index) => {
      const row = available.find((item) => item.id === id);
      const share = (shares[index] || 0) / totalShare;
      return { id, useKtpa: Math.max(0, (row?.availableKtpa || 0) * share) };
    });
  }, [feeds, shares, available]);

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
    setStep((current) => (current === "feed" ? "plant" : current));
  };

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const topFeeds = ranked.slice(0, 3);
  const demandBand = (catchment?.demandTpd || 0) >= 10 ? "High" : (catchment?.demandTpd || 0) >= 3 ? "Med" : "Low";

  return (
    <div className="fit-page">
      <PageHeading title="Plant Configuration" subtitle="Select process configurations against feedstock and operating conditions" />
      <FilterBar>
        <FilterField label="State">
          <select className={selectClass} value={state} onChange={(e) => setDraftState(e.target.value)}>
            {states.map((name) => <option key={name}>{name}</option>)}
          </select>
        </FilterField>
        <FilterField label="District">
          <select className={selectClass} value={chosenDistrict} onChange={(e) => choose(e.target.value)}>
            <option value="">Select District</option>
            {districts.map((row) => <option key={row.district}>{row.district}</option>)}
          </select>
        </FilterField>
        <FilterField label="Tehsil">
          <select className={selectClass} value={chosenDistrict ? site?.taluka || "" : ""} onChange={(e) => choose(chosenDistrict, tehsils.find((row) => row.taluka === e.target.value))}>
            <option value="">Select Tehsil</option>
            {tehsils.map((row) => <option key={row.taluka}>{row.taluka}</option>)}
          </select>
        </FilterField>
        <FilterField label="Feedstock radius" className="min-w-[110px] max-w-[120px]">
          <select className={selectClass} value={String(radiusKm)} onChange={(e) => (site ? setRadius(Number(e.target.value)) : setDraftRadius(Number(e.target.value)))}>
            {RADII.map((km) => <option key={km} value={km}>{km} Km</option>)}
          </select>
        </FilterField>
        <ActionButton onClick={createDesign} disabled={!site || !chosenDistrict || !feeds.length}>
          Create Design
        </ActionButton>
      </FilterBar>

      {!site || !catchment || !chosenDistrict ? (
        null
      ) : (
        <div className="fit-body grid gap-3 lg:grid-cols-[minmax(260px,0.85fr)_minmax(0,1.15fr)]">
          <section className="scroller rounded-lg border border-line bg-[#f7f9fa] p-3">
            <div className="mb-2 bg-[#5d6b73] px-2.5 py-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
              Feedstock & location intelligence
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Net available feedstocks</div>
            <div className="mt-1.5 space-y-1.5">
              {topFeeds.map((row) => {
                const season = harvestWindow(row.id, site.state);
                return (
                  <div key={row.id} className="grid grid-cols-[1.1fr_0.8fr_0.8fr] gap-2">
                    <div className="rounded-md bg-[#00a78e] px-2.5 py-1.5 text-xs font-semibold text-white">{feedLabel(row.label)}</div>
                    <div className="rounded-md border border-line bg-white px-2 py-1.5 text-center text-xs font-semibold text-navy">{fmt(row.availableKtpa * 1000, 0)} MT</div>
                    <div className="rounded-md border border-line bg-white px-2 py-1.5 text-center text-xs text-navy">{season.window}</div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Energy crop suitability</div>
            <div className="mt-1.5 flex gap-2">
              <div className="rounded-md bg-[#00a78e] px-2.5 py-1.5 text-xs font-semibold text-white">Napier Grass</div>
              <div className="rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-navy">
                {district?.energyCropSuitability || ((catchment.napierKtpa || 0) > 0 ? "High" : "—")}
              </div>
            </div>
            <div className="mt-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Product demand</div>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <div className="rounded-md bg-[#00a78e] px-2.5 py-1.5 text-xs font-semibold text-white">CNG</div>
              <div className="rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-navy">{demandBand}</div>
              <div className="rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-navy">{fmt(catchment.demandTpd, 1)} TPD</div>
            </div>
          </section>

          <section className="fit-col rounded-lg border border-line bg-white p-3">
            <div className="mb-2 flex shrink-0 flex-wrap">
              {STEPS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(item.id)}
                  className={cn("flex-1 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]", step === item.id ? "bg-[#004870] text-white" : "bg-[#eef2f4] text-[#5d6b73]")}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="scroller flex-1">
            {step === "feed" ? (
              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Select plant size</div>
                <div className="mb-2 flex flex-wrap items-end gap-2">
                  <div className="rounded-md bg-[#004870] px-2.5 py-1.5 text-xs font-semibold text-white">{product === "cbg" ? "CBG Plant" : "Pellet Plant"}</div>
                  <label className="text-xs text-muted">
                    TPD
                    <select className={cn(selectClass, "mt-0.5 block w-24")} value={String(target)} onChange={(e) => setTarget(Number(e.target.value))}>
                      {SIZES.map((size) => (
                        <option key={size} value={size}>{size}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="space-y-2">
                  {[0, 1, 2].map((index) => (
                    <div key={index} className="grid grid-cols-[1.4fr_0.6fr_0.8fr_0.7fr] items-end gap-x-2 gap-y-0.5">
                      <div className="text-[10px] font-semibold text-muted">Feedstock {index + 1}</div>
                      <div className="text-center text-[10px] font-semibold text-muted">% O/p</div>
                      <div className="text-center text-[10px] font-semibold text-muted">{index === 0 ? "Landed Price INR/ MT" : ""}</div>
                      <div className="text-center text-[10px] font-semibold text-muted">{index === 0 ? "% Moisture" : ""}</div>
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
                      <div className="flex h-8 items-center justify-center rounded-md bg-[#8fd14f] px-2.5 text-xs font-semibold text-[#123044]">
                        {feeds[index] ? fmt(priceFor(stateCode, feeds[index], inventory.pelletPrices), 0) : "—"}
                      </div>
                      <div className="flex h-8 items-center justify-center rounded-md bg-[#8fd14f] px-2.5 text-xs font-semibold text-[#123044]">
                        {feeds[index] ? `${fmt((FEED_BY_ID[feeds[index]]?.moisture || 0) * 100, 0)}%` : "—"}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {step === "plant" ? (
              <div className="space-y-3">
                <ConfigRow label="Pre-treatment" value={pretreat} options={["Shredder + Hammer", "Shredder", "Extruder"]} onChange={setPretreat} extras={[
                  ["Shredder OEM", shredder, ["Primov"], setShredder],
                  ["Hammer OEM", hammer, ["Hi-Tech"], setHammer],
                  ["Extruder OEM", extruder, ["Steer"], setExtruder],
                ]} />
                <ConfigRow label="Anaerobic digestor" value={digester} options={["Digestor + Hydrolyser Tank", "Digestor"]} onChange={setDigester} extras={[
                  ["Digester material", material, ["RCC", "Steel"], setMaterial],
                  ["Tech type", tech, ["Mesophilic", "Thermophilic"], setTech],
                  ["Digester temp.", temp, ["40° C", "55° C"], setTemp],
                ]} />
                <ConfigRow label="Biogas upgradation" value={upgrade} options={["Membrane Technology", "VPSA", "Water scrubbing"]} onChange={setUpgrade} extras={[
                  ["% CH4 Purity", "97.5%", ["97.5%"], () => undefined],
                  ["H2S Removal %", "98%", ["98%"], () => undefined],
                ]} />
                <ConfigRow label="Solid-liquid separation" value="Screw Press + Decanter" options={["Screw Press + Decanter"]} onChange={() => undefined} extras={[
                  ["Screw Press Eff. %", "35%", ["35%"], () => undefined],
                  ["Decanter % Eff.", "60%", ["60%"], () => undefined],
                ]} />
              </div>
            ) : null}

            {step === "product" ? (
              <div className="space-y-3">
                <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">CBG Pipeline</div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="rounded-md bg-[#00a78e] px-2.5 py-1.5 text-xs font-semibold text-white">{catchment.pipelineOk ? "Available in Vicinity" : "—"}</div>
                  <div className="rounded-md border border-line px-2.5 py-1.5 text-xs text-navy">Distance from Plant</div>
                  <div className="rounded-md bg-[#8fd14f] px-2.5 py-1.5 text-center text-xs font-semibold text-[#123044]">
                    {catchment.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} Km`}
                  </div>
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
            </div>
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
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</div>
      <div className="flex flex-wrap items-end gap-2">
        <select className="h-8 max-w-[240px] rounded-md border border-[#004870] bg-[#004870] px-2.5 text-xs font-semibold text-white" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((option) => <option key={option}>{option}</option>)}
        </select>
        {extras.map(([name, current, choices, set]) => (
          <label key={name} className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
            {name}
            {choices.length ? (
              <select className="mt-0.5 block h-8 w-full rounded-md border border-[#8fd14f] bg-[#8fd14f] px-2.5 text-xs font-semibold text-[#123044]" value={current} onChange={(e) => set(e.target.value)}>
                {choices.map((choice) => <option key={choice}>{choice}</option>)}
              </select>
            ) : (
              <div className="mt-0.5 flex h-8 items-center rounded-md bg-[#8fd14f] px-2.5 text-xs font-semibold text-[#123044]">{current}</div>
            )}
          </label>
        ))}
      </div>
    </div>
  );
}
