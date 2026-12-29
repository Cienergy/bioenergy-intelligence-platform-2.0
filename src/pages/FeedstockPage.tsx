import { lazy, Suspense, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ActionButton,
  DataTable,
  FilterBar,
  FilterField,
  KpiCard,
  NeedSite,
  PageHeading,
  selectClass,
} from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import {
  countsTowardDemand,
  ownerName,
  plantStatus,
  km,
  qty,
  shortName,
  statusRank,
} from "../lib/deskFormat";
import { buildLocationCatchment } from "../lib/locationCatchment";
import { defaultTaluka, findTaluka, talukasForDistrict } from "../lib/talukaSelect";
import { findDistrictInState, matchesState } from "../lib/types";
import { useSite } from "../lib/SiteContext";
import { fmt } from "../lib/utils";

const LocationMap = lazy(() => import("../components/LocationMap").then((m) => ({ default: m.LocationMap })));

const RADII = [25, 40, 50, 60, 75, 100];

type View = "map" | "biomass" | "cbg" | "sbf" | "gas";

function plantFeedTpd(plant: { feedstockTpd: number | null; capacityTpd: number | null }) {
  const capacity = plant.capacityTpd || 0;
  const feed = plant.feedstockTpd || 0;
  if (feed > 0 && feed <= Math.max(capacity * 80, 2000)) return feed;
  return capacity * 25;
}

export function FeedstockPage() {
  const { data, params, mode, loading, error } = useData();
  const { pinSite } = useSite();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<View>("map");
  const [includeConstruction, setIncludeConstruction] = useState(false);
  const [pipelineName, setPipelineName] = useState("");

  const states = useMemo(() => {
    const names = new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[]);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data]);

  const state = searchParams.get("state") || (states.includes("Uttar Pradesh") ? "Uttar Pradesh" : states[0] || "");
  const district = searchParams.get("district") || "";
  const tehsil = searchParams.get("taluka") || "";
  const radiusKm = Number(searchParams.get("radius") || 60) || 60;

  const districts = useMemo(
    () => (data?.districts || []).filter((d) => matchesState(d.state, state) && d.district).sort((a, b) => (a.district || "").localeCompare(b.district || "")),
    [data, state]
  );
  const talukas = useMemo(
    () => (data ? talukasForDistrict(data.talukas || [], data.districts, state, district) : []),
    [data, state, district]
  );

  const assessed = Boolean(searchParams.get("lat") && searchParams.get("lon") && district);
  const lat = Number(searchParams.get("lat"));
  const lon = Number(searchParams.get("lon"));

  const host = data && district ? findDistrictInState(data.districts, state, district) : null;
  const catchment = useMemo(() => {
    if (!data || !host || !assessed || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return buildLocationCatchment({
      center: { lat, lon },
      radiusKm,
      talukas: data.talukas || [],
      districts: data.districts,
      plants: data.plants,
      pellets: data.pelletUnits || [],
      closed: data.closedPlants || [],
      mills: data.sugarMills || [],
      sawmills: data.sawmills || [],
      host,
      params,
      mode,
    });
  }, [data, host, assessed, lat, lon, radiusKm, params, mode]);

  const pipelines = useMemo(() => {
    if (!data || !host) return [];
    const stateCode = (host.stateCode || "").toUpperCase();
    return (data.pipelines || []).filter((pipe) => {
      const statesText = `${pipe.states || ""} ${pipe.districts || ""}`.toUpperCase();
      return !stateCode || statesText.includes(stateCode) || (pipe.name || "") === host.pipelineName;
    });
  }, [data, host]);

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next);
  };

  const runAssessment = () => {
    if (!data || !state || !district) return;
    const hostDistrict = findDistrictInState(data.districts, state, district);
    const chosen = tehsil ? findTaluka(data.talukas || [], data.districts, state, district, tehsil) : defaultTaluka(data.talukas || [], data.districts, hostDistrict);
    const pinLat = chosen?.lat ?? hostDistrict?.lat;
    const pinLon = chosen?.lon ?? hostDistrict?.lon;
    if (pinLat == null || pinLon == null || !hostDistrict) return;
    const label = chosen?.taluka || district;
    pinSite({
      state,
      district,
      taluka: chosen?.taluka || undefined,
      lat: pinLat,
      lon: pinLon,
      radiusKm,
      label,
      source: "location",
    });
    setParam({
      state,
      district,
      taluka: chosen?.taluka || "",
      radius: String(radiusKm),
      lat: String(pinLat),
      lon: String(pinLon),
    });
    setPipelineName(hostDistrict.pipelineName || "");
    setView("map");
  };

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const countedPlants = catchment?.plants.filter((plant) => countsTowardDemand(plant.status, includeConstruction)) ?? [];
  const cbgOps = countedPlants.filter((plant) => plantStatus(plant.status) !== "Under Construction");
  const cbgShown = includeConstruction ? countedPlants : cbgOps;
  const cbgTpd = cbgShown.reduce((sum, plant) => sum + (plant.capacityTpd || 0), 0);
  const pelletOps = catchment?.pellets.filter((plant) => /operat|functional/i.test(plant.status || "")) ?? [];
  const pelletTpd = pelletOps.reduce((sum, plant) => sum + (plant.capacityTpd || 0), 0);
  const biomassMt = catchment ? catchment.totalSurplusKtpa * 1000 : 0;
  const demandMt =
    cbgShown.reduce((sum, plant) => sum + plantFeedTpd(plant), 0) * 340 + pelletTpd * 300;
  const pressMudT = catchment?.mills.reduce((sum, mill) => sum + (mill.pressMudT || 0), 0) ?? 0;
  const scopeLabel = includeConstruction ? "Operational and under construction" : "Operational";
  const selectedPipeline = pipelines.find((pipe) => pipe.name === pipelineName) || null;
  const cngDemand = host ? (host.grossTpdCng || 0) * 0.03 : 0;
  const pngDemand = host ? (host.pngHh || 0) * 0.000335 * 0.03 : 0;

  const plantRows = [...(catchment?.plants || [])].sort((a, b) => statusRank(a.status) - statusRank(b.status) || (a.distanceKm ?? 999) - (b.distanceKm ?? 999));

  return (
    <div>
      <PageHeading
        title="Feedstock & Location Intelligence"
        subtitle="Assess Tehsil-level biomass supply, competition and demand"
      />
      <FilterBar>
        <FilterField label="State">
          <select className={selectClass} value={state} onChange={(e) => setParam({ state: e.target.value, district: "", taluka: "", lat: "", lon: "" })}>
            {states.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </FilterField>
        <FilterField label="District">
          <select className={selectClass} value={district} onChange={(e) => setParam({ state, district: e.target.value, taluka: "", lat: "", lon: "" })}>
            <option value="">Select District</option>
            {districts.map((row) => (
              <option key={row.district || ""} value={row.district || ""}>
                {row.district}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Tehsil">
          <select className={selectClass} value={tehsil} onChange={(e) => setParam({ state, district, taluka: e.target.value, lat: "", lon: "" })}>
            <option value="">Select Tehsil</option>
            {talukas.map((row) => (
              <option key={row.taluka || ""} value={row.taluka || ""}>
                {row.taluka}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Feedstock radius" className="max-w-[140px]">
          <select className={selectClass} value={String(radiusKm)} onChange={(e) => setParam({ state, district, taluka: tehsil, radius: e.target.value })}>
            {RADII.map((km) => (
              <option key={km} value={km}>
                {km} Km
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Plant status" className="max-w-[240px]">
          <select className={selectClass} value={includeConstruction ? "construction" : "operational"} onChange={(e) => setIncludeConstruction(e.target.value === "construction")}>
            <option value="operational">Operational</option>
            <option value="construction">Operational + under construction</option>
          </select>
        </FilterField>
        <ActionButton onClick={runAssessment} disabled={!district}>
          Run assessment
        </ActionButton>
      </FilterBar>

      {!catchment ? (
        <NeedSite text="Choose a district and run the assessment to read the catchment." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <KpiCard tone={0} active={view === "biomass"} value={`${fmt(biomassMt, 0)} MT`} label="Available Biomass In Catchment" onClick={() => setView("biomass")} />
            <KpiCard tone={1} active={view === "map"} value={`${fmt(demandMt, 0)} MT`} label="Aggregate Competitive Demand" detail={scopeLabel} onClick={() => setView("map")} />
            <KpiCard
              tone={2}
              active={view === "cbg"}
              value={`${cbgShown.length} ${includeConstruction ? "plants" : "Ops."} | ${fmt(cbgTpd, 0)} TPD Capacity`}
              label="CBG Plants in Catchment"
              onClick={() => setView("cbg")}
            />
            <KpiCard
              tone={3}
              active={view === "sbf"}
              value={`${pelletOps.length} Ops. | ${fmt(pelletTpd, 0)} TPD Capacity`}
              label="Solid Biofuels Plants in Catchment"
              onClick={() => setView("sbf")}
            />
            <KpiCard
              tone={4}
              active={view === "gas"}
              value={`${fmt(host?.cngStations ?? 0, 0)} CNG ROs | ${fmt(catchment.regionDemandTpd, 1)} TPD`}
              label="Natural Gas Demand in the region"
              onClick={() => setView("gas")}
            />
          </div>

          <div className="min-w-0">
            {view === "map" ? (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">Geospatial catchment view</div>
                <div className="h-[360px] overflow-hidden rounded-lg border border-line md:h-[520px]">
                  <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted">Loading map…</div>}>
                    <LocationMap
                      center={{ lat, lon, label: tehsil || district }}
                      radiusKm={radiusKm}
                      talukas={catchment.talukas}
                      pellets={[]}
                      closed={[]}
                      plants={[]}
                      basemap="muted"
                      simple
                    />
                  </Suspense>
                </div>
                <p className="mt-2 text-xs text-muted">
                  Site pin {tehsil || district}, {district}. Catchment {radiusKm} km. Distance is measured from this pin.
                </p>
              </div>
            ) : null}

            {view === "biomass" ? (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">Available biomass in catchment</div>
                <DataTable
                  filterable
                  numeric={[2, 3, 4, 5, 6, 7, 8, 9, 10]}
                  headers={["District", "Tehsil", "Km", "Total tehsil MT", "Press mud", "Rice/Paddy Straw", "Cane trash", "Maize stover", "Wheat stalk", "Bagasse", "Soya stalk"]}
                  rows={catchment.talukas.map((row) => [
                    row.district || "—",
                    row.taluka || "—",
                    km(row.distanceKm),
                    qty(row.totalSurplusT || 0, 0),
                    "—",
                    qty(row.riceT || 0, 0),
                    qty(row.sugarcaneT || 0, 0),
                    qty(row.maizeT || 0, 0),
                    qty(row.wheatT || 0, 0),
                    "—",
                    qty(row.soybeanT || 0, 0),
                  ])}
                  total={[
                    "Total",
                    "",
                    "",
                    qty(catchment.totalSurplusKtpa * 1000, 0),
                    qty(pressMudT, 0),
                    qty((catchment.crops.find((c) => c.id === "rice")?.ktpa || 0) * 1000, 0),
                    qty(catchment.caneKtpa * 1000, 0),
                    qty((catchment.crops.find((c) => c.id === "maize")?.ktpa || 0) * 1000, 0),
                    qty((catchment.crops.find((c) => c.id === "wheat")?.ktpa || 0) * 1000, 0),
                    qty(catchment.bagasseKtpa * 1000, 0),
                    qty(catchment.soybeanKtpa * 1000, 0),
                  ]}
                />
              </div>
            ) : null}

            {view === "cbg" ? (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">CBG plants in catchment</div>
                <p className="mb-2 text-xs text-muted">
                  Totals use {scopeLabel.toLowerCase()} plants. Yet to start projects stay in the list and are left out of the totals. Kilometres use the plant tehsil or district centroid, because plant coordinates are not in the workbook.
                </p>
                <DataTable
                  filterable
                  numeric={[2, 3]}
                  headers={["District", "Tehsil", "Km", "Plant TPD", "Status", "Owner", "Owner group"]}
                  rows={plantRows.map((plant) => [
                    plant.district || "—",
                    plant.block ? shortName(plant.block) : "—",
                    km(plant.distanceKm),
                    qty(plant.capacityTpd, 1),
                    plantStatus(plant.status),
                    shortName(plant.plantName),
                    ownerName(plant.plantName, plant.entityName) === shortName(plant.plantName) ? "—" : ownerName(plant.plantName, plant.entityName),
                  ])}
                  total={["Total", "", "", qty(cbgTpd, 1), `${cbgShown.length} counted`, "", ""]}
                />
              </div>
            ) : null}

            {view === "sbf" ? (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">Solid biofuel plants in catchment</div>
                <DataTable
                  filterable
                  numeric={[2, 3]}
                  headers={["District", "Tehsil", "Km", "Plant TPD", "Status", "Owner", "Owner group"]}
                  rows={catchment.pellets.map((plant) => [
                    plant.district || "—",
                    plant.taluka || "—",
                    km(plant.distanceKm),
                    qty(plant.capacityTpd, 1),
                    plantStatus(plant.status) === "Other" ? shortName(plant.status) : plantStatus(plant.status),
                    shortName(plant.company),
                    shortName(plant.products),
                  ])}
                  total={["Total", "", "", qty(pelletTpd, 1), `${pelletOps.length} operating`, "", ""]}
                />
              </div>
            ) : null}

            {view === "gas" ? (
              <div className="rounded-lg border border-line bg-white p-5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">Natural gas demand and pipeline</div>
                <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted">Host district CBG demand</dt>
                    <dd className="text-xl font-semibold text-navy">{fmt(catchment.demandTpd, 1)} TPD</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Catchment CBG demand</dt>
                    <dd className="text-xl font-semibold text-navy">{fmt(catchment.regionDemandTpd, 1)} TPD</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">CNG at 3%</dt>
                    <dd className="text-xl font-semibold text-navy">{fmt(cngDemand, 1)} TPD</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">PNG households at 3%</dt>
                    <dd className="text-xl font-semibold text-navy">{fmt(pngDemand, 1)} TPD</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">CNG stations</dt>
                    <dd className="text-xl font-semibold text-navy">{fmt(host?.cngStations ?? 0, 0)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Host pipeline distance</dt>
                    <dd className="text-xl font-semibold text-navy">{catchment.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} km`}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-muted">
                  Host demand is CNG gross TPD × 3% plus PNG household use × 3%. The pipeline distance is the host-district figure from the workbook. The selected pin stays on the map.
                </p>
                <label className="mt-4 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7b8d97]">
                  Pipeline
                  <select className={`${selectClass} mt-1`} value={pipelineName} onChange={(e) => setPipelineName(e.target.value)}>
                    <option value="">Select pipeline</option>
                    {pipelines.map((pipe) => (
                      <option key={`${pipe.entity}-${pipe.name}`} value={pipe.name || ""}>
                        {pipe.name}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedPipeline ? (
                  <div className="mt-3 rounded-md bg-[#e7f6f3] px-3 py-2 text-sm text-navy">
                    <div className="font-semibold">{selectedPipeline.name}</div>
                    <div className="text-xs text-muted">
                      {selectedPipeline.entity || "—"} · {selectedPipeline.status || "—"} · {selectedPipeline.operatingKm == null ? "—" : `${fmt(selectedPipeline.operatingKm, 0)} km operating`}
                    </div>
                    <div className="mt-1 text-xs">
                      {selectedPipeline.name === host?.pipelineName
                        ? `Nearest recorded pipeline for ${district}. Distance from the host district is ${catchment.pipelineKm == null ? "not listed" : `${fmt(catchment.pipelineKm, 0)} km`}.`
                        : "This pipeline is listed for the state. Route geometry is not in the workbook, so the map keeps the site pin and the host-district distance."}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
