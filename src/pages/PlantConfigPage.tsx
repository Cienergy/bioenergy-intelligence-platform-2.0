import { useEffect, useMemo, useRef, useState } from "react";
import { ActionButton, FilterBar, FilterField, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { FEED_RADII, feedLabel, withKtpa, withTpd } from "../lib/deskFormat";
import { FEED_BY_ID, priceFor, stateCodeOf, type FeedId } from "../lib/feedCatalog";
import { rankCrops, topCropFeeds } from "../lib/cropSuitability";
import { rankFeeds } from "../lib/feedRank";
import { harvestWindow } from "../lib/feedSeason";
import { DEFAULT_DIGESTATE, DEFAULT_SHARES, DEFAULT_SIZE, DIGESTATE_OPTIONS, PACKAGING_OPTIONS, feedCost, mixFromShares, normalise, PLANT_SIZES } from "../lib/economics";
import { SBF_FEED } from "../lib/pelletCosting";
import { designPlant, type MixLine, type PlantDesign, type ProductKind } from "../lib/plantDesign";
import { useInventory } from "../lib/plantInventory";
import { loadPlantCase, savePlantCase } from "../lib/plantCase";
import { siteKey, useSite } from "../lib/SiteContext";
import { defaultTaluka, talukasForDistrict } from "../lib/talukaSelect";
import { findDistrictInState, matchesState, type Taluka } from "../lib/types";
import { useSiteCatchment } from "../lib/useSiteCatchment";
import { cn, fmt } from "../lib/utils";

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
  const available = pool.filter((row) => row.availableKtpa > 0 && (product === "cbg" ? FEED_BY_ID[row.id]?.cbg : FEED_BY_ID[row.id]?.pellet));
  const availableIds = available.map((row) => row.id).join("|");
  const stateCode = stateCodeOf(district?.state, district?.stateCode);
  const ranked = useMemo(
    () => rankFeeds(available, stateCode, district?.state, product === "pellet" ? "pellet" : "cbg", inventory.pelletPrices),
    [available, stateCode, district?.state, product, inventory.pelletPrices]
  );
  const rankedCrops = useMemo(
    () => rankCrops(available, {
      stateCode,
      state: district?.state,
      mode: product === "pellet" ? "pellet" : "cbg",
      pelletPrices: inventory.pelletPrices,
      suitability: district?.energyCropSuitability,
    }),
    [available, stateCode, district?.state, district?.energyCropSuitability, product, inventory.pelletPrices]
  );
  const shownFeeds = topCropFeeds(rankedCrops, ranked);
  const shownIds = shownFeeds.map((row) => row.id).join("|");

  const [feeds, setFeeds] = useState<FeedId[]>([]);
  const [shares, setShares] = useState<number[]>([...DEFAULT_SHARES]);
  const [designNote, setDesignNote] = useState("");
  const [design, setDesign] = useState<PlantDesign | null>(null);
  const stepPanel = useRef<HTMLElement>(null);
  const designBlock = useRef<HTMLDivElement>(null);
  const kind = product === "cbg" ? "cbg" : "pellet";
  const SIZES = PLANT_SIZES[kind];
  const [target, setTarget] = useState(DEFAULT_SIZE[kind]);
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
  const [digestate, setDigestate] = useState<string>(DEFAULT_DIGESTATE);
  const [transport, setTransport] = useState("Cascades");
  const [cascade, setCascade] = useState("Type II");
  const [packaging, setPackaging] = useState("Bags");
  const [bagging, setBagging] = useState("In-House");

  useEffect(() => {
    const saved = loadPlantCase();
    const usable = new Set((availableIds ? availableIds.split("|") : []) as FeedId[]);
    const savedShares = (saved?.shares || []).filter((row) => usable.has(row.id) && row.share > 0);
    if (saved?.siteKey === key && saved.product === product && savedShares.length) {
      setFeeds(savedShares.map((row) => row.id));
      setShares([0, 1, 2].map((i) => Math.round(savedShares[i]?.share ?? 0)));
      const savedSize = saved.targetOutputTpd || DEFAULT_SIZE[kind];
      setTarget(PLANT_SIZES[kind].includes(savedSize) ? savedSize : DEFAULT_SIZE[kind]);
      setSaleMode(saved.saleMode || "Pipeline Injection");
      setDigestate(saved.digestate || DEFAULT_DIGESTATE);
      setPackaging(saved.packaging || "Bags");
      setBagging(saved.bagging || "In-House");
      setPretreat(saved.pretreat || "Shredder + Hammer");
      setShredder(saved.shredder || "Primov");
      setHammer(saved.hammer || "Hi-Tech");
      setExtruder(saved.extruder || "Steer");
      setDigester(saved.digester || "Digestor + Hydrolyser Tank");
      setMaterial(saved.material || "RCC");
      setTech(saved.tech || "Mesophilic");
      setTemp(saved.temp || "40° C");
      setUpgrade(saved.upgrade || "Membrane Technology");
      setTransport(saved.transport || "Cascades");
      setCascade(saved.cascade || "Type II");
      setDesignNote("");
      return;
    }
    setFeeds((shownIds ? shownIds.split("|") : []) as FeedId[]);
    setShares([...DEFAULT_SHARES]);
    setTarget((t) => (PLANT_SIZES[kind].includes(t) ? t : DEFAULT_SIZE[kind]));
    setDesignNote("");
  }, [key, product, shownIds, availableIds, kind]);

  useEffect(() => {
    setStep("feed");
    setDesign(null);
  }, [key, product]);

  useEffect(() => {
    if (!design) return;
    designBlock.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [design]);

  const outputShares = useMemo(() => normalise(feeds.map((id, i) => ({ id, share: shares[i] || 0 }))), [feeds, shares]);
  const mix: MixLine[] = useMemo(() => mixFromShares(outputShares, pool, kind, target, inventory), [outputShares, pool, kind, target, inventory]);

  const designFields = () => ({
    saleMode,
    digestate,
    packaging,
    bagging,
    pretreat,
    shredder,
    hammer,
    extruder,
    digester,
    material,
    tech,
    temp,
    upgrade,
    transport,
    cascade,
  });

  const persist = (patch: { saleMode?: string; digestate?: string; packaging?: string } = {}) => {
    if (!site || !mix.length) return;
    savePlantCase({
      state: site.state,
      district: site.district,
      siteKey: key,
      product,
      mix,
      shares: outputShares,
      targetOutputTpd: target,
      poolAvail: Object.fromEntries(pool.map((row) => [row.id, row.availableKtpa])),
      ...designFields(),
      ...patch,
    });
  };

  const createDesign = () => {
    if (!site) return;
    let nextShares = outputShares;
    let nextMix = mixFromShares(nextShares, pool, kind, target, inventory);
    if (!nextMix.length && shownFeeds.length) {
      const fallbackIds = shownFeeds.map((row) => row.id);
      nextShares = normalise(fallbackIds.map((id, index) => ({ id, share: DEFAULT_SHARES[index] ?? 0 })));
      nextMix = mixFromShares(nextShares, pool, kind, target, inventory);
      if (nextMix.length) {
        setFeeds(fallbackIds);
        setShares([...DEFAULT_SHARES]);
      }
    }
    if (!nextMix.length) {
      setDesignNote("No usable feedstock is available inside this radius.");
      return;
    }
    setDesignNote("");
    savePlantCase({
      state: site.state,
      district: site.district,
      siteKey: key,
      product,
      mix: nextMix,
      shares: nextShares,
      targetOutputTpd: target,
      poolAvail: Object.fromEntries(pool.map((row) => [row.id, row.availableKtpa])),
      ...designFields(),
    });
    const sized = designPlant({
      product,
      mix: nextMix,
      inv: inventory,
      targetOutputTpd: target,
      stateCode: district?.stateCode,
    });
    if (!sized.feedTpd) {
      setDesign(null);
      setDesignNote("The selected feedstock cannot size a plant.");
      return;
    }
    setDesign(sized);
    stepPanel.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const suitability = district?.energyCropSuitability || ((catchment?.napierKtpa || 0) > 0 ? "High" : "—");
  const pipeKm = catchment?.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} Km`;
  const pelletDemandTpd = (catchment?.pellets || []).reduce((sum, plant) => sum + (plant.capacityTpd || 0), 0);
  const demandTpd = product === "pellet" ? pelletDemandTpd : catchment?.demandTpd || 0;
  const demandBand = demandTpd >= 10 ? "High" : demandTpd >= 3 ? "Med" : "Low";
  const pelletFeeds = feeds.filter((id) => SBF_FEED[id]);
  const needsShredder = pelletFeeds.some((id) => SBF_FEED[id]?.shredder);
  const needsDryer = pelletFeeds.some((id) => (SBF_FEED[id]?.moisture ?? 0) >= 0.15);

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
        <FilterField label="Feedstock radius" className="min-w-[130px] max-w-[130px]">
          <select className={selectClass} value={String(radiusKm)} onChange={(e) => (site ? setRadius(Number(e.target.value)) : setDraftRadius(Number(e.target.value)))}>
            {FEED_RADII.map((km) => <option key={km} value={km}>{km} Km</option>)}
          </select>
        </FilterField>
        <ActionButton onClick={createDesign} disabled={!site || !chosenDistrict || (!feeds.length && !shownFeeds.length)}>
          Create Design
        </ActionButton>
      </FilterBar>
      {designNote ? <div className="mb-2 text-[13px] text-[#c00000]">{designNote}</div> : null}

      {!site || !catchment || !chosenDistrict ? (
        <div className="desk-empty">Select a tehsil to configure feed, plant, and product.</div>
      ) : (
        <div className="fit-body grid gap-3 lg:grid-cols-[minmax(300px,0.62fr)_minmax(0,1fr)]">
          <section className="desk-panel scroller min-h-0 rounded-lg">
            <div className="deck-bar">Feedstock & location intelligence</div>
            <div className="space-y-6 p-4">
              <div>
                <div className="deck-label mb-2">Top 3 crops</div>
                <div className="space-y-2.5">
                  {shownFeeds.map((row) => (
                    <div key={row.id} className="grid grid-cols-[1.2fr_1fr_0.9fr] gap-2">
                      <div className="deck-chip chip-teal">{feedLabel(row.label)}</div>
                      <div className="deck-chip chip-white">{withKtpa(row.availableKtpa)}</div>
                      <div className="deck-chip chip-white">{harvestWindow(row.id, site.state).window}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="deck-label mb-2">Energy crop suitability</div>
                <div className="grid grid-cols-[1.5fr_0.7fr_0.9fr] gap-2">
                  <div className="deck-chip chip-teal">Napier Grass</div>
                  <div className={cn("deck-chip chip-white px-1", bandColor(suitability))}>{suitability}</div>
                </div>
              </div>
              <div>
                <div className="deck-label mb-2">Product demand</div>
                <div className="grid grid-cols-[1.5fr_0.7fr_0.9fr] gap-2">
                  <div className="deck-chip chip-teal">{product === "pellet" ? "Pellets" : "CNG"}</div>
                  <div className={cn("deck-chip chip-white", bandColor(demandBand))}>{demandBand}</div>
                  <div className="deck-chip chip-white">{withTpd(demandTpd)}</div>
                </div>
              </div>
            </div>
          </section>

          <section ref={stepPanel} className="fit-col min-h-0 rounded-lg border border-[#e1ebe8] bg-white">
            <div className="flex shrink-0 flex-wrap rounded-t-lg bg-[#eef3f1]">
              {STEPS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={step === item.id}
                  onClick={() => {
                    setDesign(null);
                    setStep(item.id);
                  }}
                  className={cn("flex-1 border-b-2 px-2 py-1 text-[11px] font-bold uppercase tracking-[0.04em]", step === item.id ? "border-[#00a78e] text-[#595959]" : "border-transparent text-[#8c8c8c] hover:text-[#595959]")}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="scroller flex-1 p-4">
            {design ? <div ref={designBlock}><PlantDesignResult design={design} /></div> : null}
            {!design && step === "feed" ? (
              <div className="max-w-[560px] space-y-3">
                <div className="mb-8 grid grid-cols-[1.6fr_0.8fr_1.1fr_0.9fr] items-end gap-2">
                  <div>
                    <div className="deck-label mb-1.5 whitespace-nowrap">Select plant size</div>
                    <div className="deck-chip chip-navy">{product === "cbg" ? "CBG Plant" : "Pellet Plant"}</div>
                  </div>
                  <label>
                    <div className="deck-caption mb-1">TPD</div>
                    <select className="deck-chip chip-lime w-full pl-4" value={String(target)} onChange={(e) => setTarget(Number(e.target.value))}>
                      {SIZES.map((size) => (
                        <option key={size} value={size}>{size}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {[0, 1, 2].map((index) => (
                  <div key={index} className="grid grid-cols-[1.6fr_0.8fr_1.1fr_0.9fr] items-end gap-x-2 gap-y-1">
                    <div className="deck-caption text-left">Feedstock {index + 1}</div>
                    <div className="deck-caption">{index === 0 ? "% O/p" : ""}</div>
                    <div className="deck-caption">{index === 0 ? "Landed Price INR/ MT" : ""}</div>
                    <div className="deck-caption">{index === 0 ? "% Moisture" : ""}</div>
                    <select
                      aria-label={`Feedstock ${index + 1}`}
                      className="deck-chip chip-navy w-full"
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
                    <label className="deck-chip chip-lime px-1">
                      <input
                        className="deck-num text-right" style={{ width: `${String(shares[index] ?? 0).length}ch` }}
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
                      />%
                    </label>
                    <div className="deck-chip chip-lime">
                      {feeds[index] ? Math.round(product === "pellet" && district ? feedCost(feeds[index], "pellet", district, inventory) : priceFor(stateCode, feeds[index], inventory.pelletPrices)) : "—"}
                    </div>
                    <div className="deck-chip chip-lime">
                      {feeds[index] ? `${fmt((FEED_BY_ID[feeds[index]]?.moisture || 0) * 100, 0)}%` : "—"}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {!design && step === "plant" && product === "pellet" ? (
              <div className="space-y-6">
                <ConfigRow label="Feed preparation" value={needsShredder ? "Shredder system" : "Belt feeders and conveyors"} options={needsShredder ? ["Shredder system"] : ["Belt feeders and conveyors"]} onChange={() => undefined} extras={[
                  ["Dryer", needsDryer ? "On" : "Off", [needsDryer ? "On" : "Off"], () => undefined],
                  ["Inlet moisture", needsDryer ? "15%" : "Below 15%", [needsDryer ? "15%" : "Below 15%"], () => undefined],
                ]} />
                <ConfigRow label="Size reduction" value="Hammer mill system" options={["Hammer mill system"]} onChange={() => undefined} extras={[
                  ["Hammer inlet", needsDryer ? "15%" : "As received", [needsDryer ? "15%" : "As received"], () => undefined],
                ]} />
                <ConfigRow label="Pellet line" value="Two presses" options={["Two presses"]} onChange={() => undefined} extras={[
                  ["Line pair", "2 lines", ["2 lines"], () => undefined],
                ]} />
                <ConfigRow label="Material handling" value="Tractor with loader" options={["Tractor with loader"]} onChange={() => undefined} extras={[
                  ["Grabber", "Included", ["Included"], () => undefined],
                  ["Weigh bridge", "Included", ["Included"], () => undefined],
                ]} />
              </div>
            ) : null}

            {!design && step === "plant" && product === "cbg" ? (
              <div className="space-y-6">
                <ConfigRow label="Pre-treatment" value={pretreat} options={["Shredder + Hammer", "Shredder", "Extruder"]} onChange={setPretreat} extras={[
                  ["Shredder OEM", shredder, ["Primov"], setShredder],
                  ["Hammer OEM", hammer, ["Hi-Tech"], setHammer],
                  ["Extruder OEM", extruder, ["Steer"], setExtruder],
                ]} />
                <ConfigRow label="Anaerobic digestor" value={digester} options={["Digestor + Hydrolyser Tank", "Digestor"]} onChange={setDigester} extras={[
                  ["Digester Material", material, ["RCC", "Steel"], setMaterial],
                  ["Tech Type", tech, ["Mesophilic", "Thermophilic"], setTech],
                  ["Digester Temp.", temp, ["40° C", "55° C"], setTemp],
                ]} />
                <ConfigRow label="Biogas upgradation" value={upgrade} options={["Membrane Technology", "VPSA", "Water scrubbing"]} onChange={setUpgrade} extras={[
                  ["% CH4 Purity", "97.5%", ["97.5%"], () => undefined],
                  ["H2S Removal %", "98%", ["98%"], () => undefined],
                ]} />
                <ConfigRow label="Solid-liquid separation" value="Screw Press + Decanter" options={["Screw Press + Decanter"]} onChange={() => undefined} extras={[
                  ["Screw Press Eff.", "35%", ["35%"], () => undefined],
                  ["Decanter % Eff.", "60%", ["60%"], () => undefined],
                ]} />
              </div>
            ) : null}

            {!design && step === "product" && product === "pellet" ? (
              <div className="space-y-6">
                <ConfigRow label="Pellet sale" value="Ex-Factory" options={["Ex-Factory"]} onChange={() => undefined} extras={[
                  ["Share of output", "100%", ["100%"], () => undefined],
                ]} />
                <ConfigRow label="Packaging" value={packaging} options={PACKAGING_OPTIONS} onChange={(value) => { setPackaging(value); persist({ packaging: value }); }} extras={[
                  ["Bagging Line", bagging, ["In-House", "Outsourced"], setBagging],
                ]} />
              </div>
            ) : null}

            {!design && step === "product" && product === "cbg" ? (
              <div className="space-y-6">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1.9fr)_minmax(0,3fr)] items-end">
                  <div>
                    <div className="deck-label mb-1.5">CBG Pipeline</div>
                    <div className="deck-chip chip-teal">{catchment.pipelineOk ? "Available in Vicinity" : "—"}</div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <div className="deck-caption mb-1">Distance from Plant</div>
                      <div className="deck-chip chip-white">{pipeKm}</div>
                    </div>
                  </div>
                </div>
                <ConfigRow label="CBG sale mode" value={saleMode} options={["Pipeline Injection", "Cascade"]} onChange={(value) => { setSaleMode(value); persist({ saleMode: value }); }} extras={[
                  ["One way Distance", pipeKm, [], () => undefined],
                  ["Daily Idle Time", "4 Hrs", ["4 Hrs"], () => undefined],
                ]} />
                <ConfigRow label="CBG transport" value={transport} options={["Cascades", "Pipeline"]} onChange={setTransport} extras={[
                  ["Cascade Type", cascade, ["Type II", "Type III"], setCascade],
                  ["Residual Pressure", "30 Bars", ["30 Bars"], () => undefined],
                ]} />
                <ConfigRow label="Digestate sale" value={digestate} options={DIGESTATE_OPTIONS} onChange={(value) => { setDigestate(value); persist({ digestate: value }); }} extras={[
                  ["Packaging", packaging, PACKAGING_OPTIONS, (value) => { setPackaging(value); persist({ packaging: value }); }],
                  ["Bagging Line", bagging, ["In-House", "Outsourced"], setBagging],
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

function PlantDesignResult({ design }: { design: PlantDesign }) {
  const digester = design.tanks.find((tank) => tank.name === "Digester" && tank.count > 0);
  const mill = design.machines.find((machine) => machine.id === "sbf-pellet" && machine.count > 0);
  const tanks = design.tanks.filter((tank) => tank.count > 0);
  const mainLabel = design.product === "cbg" ? "Digestor size" : "Pellet mills";
  const mainValue = design.product === "cbg"
    ? digester
      ? `${digester.count} × ${fmt(digester.volumeM3, 0)} m³`
      : "—"
    : mill
      ? `${mill.count} × ${mill.duty}`
      : "—";

  return (
    <div className="space-y-5">
      <div className="deck-label">Plant design</div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <DesignStat label="Output" value={`${fmt(design.outputTpd, 1)} ${design.outputUnit}`} />
        <DesignStat label="Feed intake" value={`${fmt(design.feedTpd, 1)} TPD`} />
        <DesignStat label={mainLabel} value={mainValue} />
        <DesignStat label="Connected load" value={`${fmt(design.connectedKw, 0)} kW`} />
        <DesignStat label="Land" value={`${fmt(design.land.acres, 2)} acres`} />
        <DesignStat label="Operating days" value={`${design.operatingDays} days`} />
      </div>
      <div>
        <div className="deck-label mb-2">Intake feed</div>
        <div className="space-y-2">
          {design.mix.map((line) => (
            <div key={line.id} className="grid grid-cols-[1.4fr_0.8fr_0.8fr] gap-2">
              <div className="deck-chip chip-teal">{feedLabel(line.label)}</div>
              <div className="deck-chip chip-white">{fmt(line.tpd, 1)} TPD</div>
              <div className="deck-chip chip-white">{withKtpa(line.useKtpa)}</div>
            </div>
          ))}
        </div>
      </div>
      {tanks.length ? (
        <div>
          <div className="deck-label mb-2">{design.product === "cbg" ? "Tanks and digestor" : "Storage"}</div>
          <div className="space-y-2">
            {tanks.map((tank) => (
              <div key={tank.name} className="grid grid-cols-[1.4fr_0.7fr_0.9fr] gap-2">
                <div className="deck-chip chip-navy">{tank.name}</div>
                <div className="deck-chip chip-white">{tank.count}</div>
                <div className="deck-chip chip-white">{fmt(tank.volumeM3, 0)} m³</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DesignStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="deck-caption mb-1">{label}</div>
      <div className="deck-chip chip-lime">{value}</div>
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
    <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1.9fr)_minmax(0,3fr)]">
      <label className="min-w-0">
        <div className="deck-label mb-1.5">{label}</div>
        <select className="deck-chip chip-navy w-full" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-3 items-end gap-2">
        {extras.map(([name, current, choices, set]) => (
          <label key={name} className="min-w-0">
            <div className="deck-caption mb-1">{name}</div>
            {choices.length ? (
              <select className="deck-chip chip-lime w-full pl-3" value={current} onChange={(e) => set(e.target.value)}>
                {choices.map((choice) => <option key={choice}>{choice}</option>)}
              </select>
            ) : (
              <div className="deck-chip chip-lime">{current}</div>
            )}
          </label>
        ))}
      </div>
    </div>
  );
}

function bandColor(band: string) {
  if (band === "High") return "text-[#00bca1]";
  if (band === "Low") return "text-[#c00000]";
  return band === "—" ? "" : "text-[#ed7d31]";
}
