import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ActionButton,
  DataTable,
  FilterBar,
  FilterField,
  KpiCard,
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
  CBG_DAYS,
  PELLET_DAYS,
  tpdToKtpa,
  withKtpa,
  shortName,
  statusRank,
} from "../lib/deskFormat";
import { buildLocationCatchment } from "../lib/locationCatchment";
import { defaultTaluka, findTaluka, talukasForDistrict } from "../lib/talukaSelect";
import { findDistrictInState, matchesState } from "../lib/types";
import { useSite } from "../lib/SiteContext";
import { fmt } from "../lib/utils";

const LocationMap = lazy(() => import("../components/LocationMap").then((m) => ({ default: m.LocationMap })));
const PointsMap = lazy(() => import("../components/PointsMap").then((m) => ({ default: m.PointsMap })));

type PipelineRouteFile = {
  features: { properties: { name?: string }; geometry: { coordinates: [number, number][][] } }[];
};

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
  const { pinSite, site } = useSite();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<View>("map");
  const [constructionChoice, setIncludeConstruction] = useState(false);
  const includeConstruction = mode === "cbg" && constructionChoice;
  const [pipelineName, setPipelineName] = useState("");
  const [pipelineRoutes, setPipelineRoutes] = useState<Record<string, [number, number][][]>>({});

  useEffect(() => {
    let cancelled = false;
    fetch(`${import.meta.env.BASE_URL}data/pipeline-routes.json`)
      .then((res) => res.json())
      .then((json: PipelineRouteFile) => {
        if (cancelled) return;
        const next: Record<string, [number, number][][]> = {};
        for (const feature of json.features || []) {
          if (feature.properties?.name) next[feature.properties.name] = feature.geometry.coordinates;
        }
        setPipelineRoutes(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const states = useMemo(() => {
    const names = new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[]);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data]);

  // Returning through the sidebar restores the active site.
  const restored = site && !searchParams.get("state") && !searchParams.get("district") ? site : null;
  const restoredDistrict = restored && data ? findDistrictInState(data.districts, restored.state, restored.district) : null;
  const state = searchParams.get("state") || restoredDistrict?.state || (states.includes("Uttar Pradesh") ? "Uttar Pradesh" : states[0] || "");
  const district = searchParams.get("district") || restoredDistrict?.district || "";
  const tehsil = searchParams.get("taluka") || (restoredDistrict ? restored?.taluka : "") || "";
  const radiusKm = Number(searchParams.get("radius") || restored?.radiusKm || 60) || 60;

  const districts = useMemo(
    () => (data?.districts || []).filter((d) => matchesState(d.state, state) && d.district).sort((a, b) => (a.district || "").localeCompare(b.district || "")),
    [data, state]
  );
  const talukas = useMemo(
    () => (data ? talukasForDistrict(data.talukas || [], data.districts, state, district) : []),
    [data, state, district]
  );

  const assessed = Boolean((restoredDistrict || (searchParams.get("lat") && searchParams.get("lon"))) && district);
  const lat = restoredDistrict && restored ? restored.lat : Number(searchParams.get("lat"));
  const lon = restoredDistrict && restored ? restored.lon : Number(searchParams.get("lon"));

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
    if (restoredDistrict && restored) {
      next.set("radius", String(radiusKm));
      next.set("lat", String(restored.lat));
      next.set("lon", String(restored.lon));
    }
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

  const selectedPipeline = pipelines.find((pipe) => pipe.name === (pipelineName || host?.pipelineName)) || null;
  const pipelineLine = selectedPipeline?.name ? pipelineRoutes[selectedPipeline.name] : undefined;
  const pipelineLines = useMemo(
    () => (pipelineLine && selectedPipeline?.name ? [{ id: selectedPipeline.name, coordinates: pipelineLine, color: "#0b6b4f", width: 3.5 }] : []),
    [pipelineLine, selectedPipeline]
  );
  const pipelinePin = useMemo(
    () => (Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, label: tehsil || district } : null),
    [lat, lon, tehsil, district]
  );
  const pipelineFocus = useMemo(() => {
    const coords: [number, number][] = [];
    for (const part of pipelineLine || []) coords.push(...part);
    if (pipelinePin) coords.push([pipelinePin.lon, pipelinePin.lat]);
    return coords;
  }, [pipelineLine, pipelinePin]);

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const countedPlants = catchment?.plants.filter((plant) => countsTowardDemand(plant.status, includeConstruction)) ?? [];
  const cbgOps = countedPlants.filter((plant) => plantStatus(plant.status) !== "Under Construction");
  const cbgShown = includeConstruction ? countedPlants : cbgOps;
  // Tile capacity counts operational, commissioned and under-construction plants.
  const cbgCapacity = catchment?.plants.filter((plant) => countsTowardDemand(plant.status, true)) ?? [];
  const cbgTpd = cbgCapacity.reduce((sum, plant) => sum + (plant.capacityTpd || 0), 0);
  const pelletOps = catchment?.pellets.filter((plant) => /operat|functional/i.test(plant.status || "")) ?? [];
  const pelletCapacity = catchment?.pellets.filter((plant) => /operat|functional|commission|construction/i.test(plant.status || "")) ?? [];
  const pelletTpd = pelletCapacity.reduce((sum, plant) => sum + (plant.capacityTpd || 0), 0);
  const biomassKtpa = catchment?.totalSurplusKtpa ?? 0;
  const demandKtpa =
    tpdToKtpa(cbgShown.reduce((sum, plant) => sum + plantFeedTpd(plant), 0), CBG_DAYS) + tpdToKtpa(pelletOps.reduce((sum, plant) => sum + (plant.capacityTpd || 0), 0), PELLET_DAYS);
  const cngDemand = host ? (host.grossTpdCng || 0) * 0.03 : 0;
  const pngDemand = host ? (host.pngHh || 0) * 0.000335 * 0.03 : 0;

  const plantRows = [...(catchment?.plants || [])].sort((a, b) => statusRank(a.status) - statusRank(b.status) || (a.distanceKm ?? 999) - (b.distanceKm ?? 999));

  return (
    <div className="fit-page">
      <PageHeading
        navy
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
        <FilterField label="Feedstock radius" className="min-w-[130px] max-w-[130px]">
          <select className={selectClass} value={String(radiusKm)} onChange={(e) => setParam({ state, district, taluka: tehsil, radius: e.target.value })}>
            {RADII.map((km) => (
              <option key={km} value={km}>
                {km} Km
              </option>
            ))}
          </select>
        </FilterField>
        {mode === "cbg" ? (
        <FilterField label="Plant status" className="min-w-[150px] lg:max-w-[240px]">
          <select className={selectClass} value={includeConstruction ? "construction" : "operational"} onChange={(e) => setIncludeConstruction(e.target.value === "construction")}>
            <option value="operational">Operational</option>
            <option value="construction">Operational + under construction</option>
          </select>
        </FilterField>
        ) : null}
        <ActionButton onClick={runAssessment} disabled={!district}>
          Run assessment
        </ActionButton>
      </FilterBar>

      {!catchment ? (
        null
      ) : (
        <div className="fit-body grid gap-3 lg:grid-cols-[232px_minmax(0,1fr)]">
          <div className="scroller flex min-h-0 flex-col gap-3 p-1 pr-1.5">
            <KpiCard tone={0} active={view === "biomass"} value={withKtpa(biomassKtpa)} label="Available Biomass In Catchment" onClick={() => setView("biomass")} />
            <KpiCard tone={1} active={view === "map"} value={withKtpa(demandKtpa)} label="Aggregate Competitive Demand" onClick={() => setView("map")} />
            <KpiCard
              tone={2}
              active={view === "cbg"}
              value={`${cbgCapacity.length} plants | ${withKtpa(tpdToKtpa(cbgTpd))} Capacity`}
              label="CBG Plants in Catchment"
              onClick={() => setView("cbg")}
            />
            <KpiCard
              tone={3}
              active={view === "sbf"}
              value={`${pelletCapacity.length} plants | ${withKtpa(tpdToKtpa(pelletTpd, PELLET_DAYS))} Capacity`}
              label="Solid Biofuels Plants in Catchment"
              onClick={() => setView("sbf")}
            />
            <KpiCard
              tone={4}
              active={view === "gas"}
              value={`${fmt(host?.cngStations ?? 0, 0)} CNG ROs | ${withKtpa(tpdToKtpa(catchment.regionDemandTpd))}`}
              label="Natural Gas Demand in the region"
              onClick={() => setView("gas")}
            />
          </div>

          <div className="fit-col">
            {view === "map" ? (
              <div className="fit-col flex-1">
                <div className="mb-1 shrink-0 text-xs font-bold uppercase text-[#595959]">Geospatial catchment view</div>
                <div className="fit-map h-[360px] overflow-hidden md:h-[480px]">
                  <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted">Loading map…</div>}>
                    <LocationMap
                      center={{ lat, lon, label: tehsil || district }}
                      radiusKm={radiusKm}
                      talukas={catchment.talukas}
                      pellets={[]}
                      closed={[]}
                      plants={[]}
                      basemap="streets"
                      simple
                    />
                  </Suspense>
                </div>
              </div>
            ) : null}

            {view === "biomass" ? (
              <div className="fit-col flex-1">
                <div className="mb-1 shrink-0 text-xs font-bold uppercase text-[#595959]">Available biomass in catchment (KTPA)</div>
                <DataTable
                  filterable
                  numeric={[2, 3, 4, 5, 6, 7, 8, 9, 10]}
                  headers={["District", "Tehsil", "Km", "Total Tehsil", "Press Mud", "Rice/Paddy Straw", "Cane Trash", "Maize Stover", "Wheat Stalk", "Bagasse", "Soya Stalk"]}
                  rows={catchment.talukas.map((row) => [
                    row.district || "—",
                    row.taluka || "—",
                    km(row.distanceKm),
                    qty((row.totalSurplusT || 0) / 1000),
                    qty((row.pressMudT || 0) / 1000),
                    qty((row.riceT || 0) / 1000),
                    qty((row.sugarcaneT || 0) / 1000),
                    qty((row.maizeT || 0) / 1000),
                    qty((row.wheatT || 0) / 1000),
                    "—",
                    qty((row.soybeanT || 0) / 1000),
                  ])}
                  total={[
                    "Total",
                    "",
                    "",
                    qty(catchment.totalSurplusKtpa),
                    qty(catchment.pressMudKtpa),
                    qty((catchment.crops.find((c) => c.id === "rice")?.ktpa || 0)),
                    qty(catchment.caneKtpa),
                    qty((catchment.crops.find((c) => c.id === "maize")?.ktpa || 0)),
                    qty((catchment.crops.find((c) => c.id === "wheat")?.ktpa || 0)),
                    qty(catchment.bagasseKtpa),
                    qty(catchment.soybeanKtpa),
                  ]}
                />
              </div>
            ) : null}

            {view === "cbg" ? (
              <div className="fit-col flex-1">
                <div className="mb-1 shrink-0 text-xs font-bold uppercase text-[#595959]">CBG plants in catchment</div>
                <DataTable
                  filterable
                  numeric={[2, 3]}
                  headers={["District", "Tehsil", "Km", "Plant KTPA", "Status", "Owner"]}
                  rows={plantRows.map((plant) => [
                    shortName(plant.district),
                    plant.block ? shortName(plant.block) : "—",
                    km(plant.distanceKm),
                    qty(tpdToKtpa(plant.capacityTpd)),
                    plantStatus(plant.status),
                    ownerName(plant.plantName, plant.entityName),
                  ])}
                  total={["Total", "", "", qty(tpdToKtpa(cbgTpd)), "", ""]}
                />
              </div>
            ) : null}

            {view === "sbf" ? (
              <div className="fit-col flex-1">
                <div className="mb-1 shrink-0 text-xs font-bold uppercase text-[#595959]">Solid biofuel plants in catchment</div>
                <DataTable
                  filterable
                  numeric={[2, 3]}
                  headers={["District", "Tehsil", "Km", "Plant KTPA", "Status", "Owner"]}
                  rows={catchment.pellets.map((plant) => [
                    plant.district || "—",
                    plant.taluka || "—",
                    km(plant.distanceKm),
                    qty(tpdToKtpa(plant.capacityTpd, PELLET_DAYS)),
                    plantStatus(plant.status) === "Other" ? shortName(plant.status) : plantStatus(plant.status),
                    shortName(plant.company),
                  ])}
                  total={["Total", "", "", qty(tpdToKtpa(pelletTpd, PELLET_DAYS)), "", ""]}
                />
              </div>
            ) : null}

            {view === "gas" ? (
              <div className="scroller">
                <div className="text-xs font-bold uppercase text-[#595959]">Natural gas demand in the region</div>
                <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md border border-line bg-[#f2f2f2] px-3 py-2">
                    <dt className="text-xs text-muted">District CBG Demand</dt>
                    <dd className="text-base font-bold text-navy">{withKtpa(tpdToKtpa(catchment.demandTpd))}</dd>
                  </div>
                  <div className="rounded-md border border-line bg-[#f2f2f2] px-3 py-2">
                    <dt className="text-xs text-muted">Catchment CBG Demand</dt>
                    <dd className="text-base font-bold text-navy">{withKtpa(tpdToKtpa(catchment.regionDemandTpd))}</dd>
                  </div>
                  <div className="rounded-md border border-line bg-[#f2f2f2] px-3 py-2">
                    <dt className="text-xs text-muted">CNG (3%)</dt>
                    <dd className="text-base font-bold text-navy">{withKtpa(tpdToKtpa(cngDemand))}</dd>
                  </div>
                  <div className="rounded-md border border-line bg-[#f2f2f2] px-3 py-2">
                    <dt className="text-xs text-muted">PNG (3%)</dt>
                    <dd className="text-base font-bold text-navy">{withKtpa(tpdToKtpa(pngDemand))}</dd>
                  </div>
                  <div className="rounded-md border border-line bg-[#f2f2f2] px-3 py-2">
                    <dt className="text-xs text-muted">CNG ROs</dt>
                    <dd className="text-base font-bold text-navy">{fmt(host?.cngStations ?? 0, 0)}</dd>
                  </div>
                  <div className="rounded-md border border-line bg-[#f2f2f2] px-3 py-2">
                    <dt className="text-xs text-muted">Pipeline Distance</dt>
                    <dd className="text-base font-bold text-navy">{catchment.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} Km`}</dd>
                  </div>
                </dl>
                <label className="mt-3 block deck-label">
                  Pipeline
                  <select className={`${selectClass} mt-1 font-normal normal-case tracking-normal`} value={pipelineName || host?.pipelineName || ""} onChange={(e) => setPipelineName(e.target.value)}>
                    <option value="">Select Pipeline</option>
                    {pipelines.map((pipe) => (
                      <option key={`${pipe.entity}-${pipe.name}`} value={pipe.name || ""}>
                        {pipe.name}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedPipeline ? (
                  <div className="mt-3 rounded-md bg-[#f0f6f3] px-3 py-2 text-sm text-navy">
                    <div className="font-semibold">{selectedPipeline.name}</div>
                    <div className="text-xs text-muted">
                      {selectedPipeline.entity || "—"} · {selectedPipeline.status || "—"} · {selectedPipeline.operatingKm == null ? "—" : `${fmt(selectedPipeline.operatingKm, 0)} km operating`}
                    </div>
                  </div>
                ) : null}
                {selectedPipeline && pipelinePin ? (
                  <div className="mt-3 h-[360px] overflow-hidden rounded-md border border-line">
                    <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted">Loading map…</div>}>
                      <PointsMap
                        points={[]}
                        lines={pipelineLines}
                        pin={pipelinePin}
                        focus={pipelineFocus}
                        focusKey={`${selectedPipeline.name}:${pipelinePin.lat}:${pipelinePin.lon}`}
                        maxZoom={7}
                        inset={{ top: 48, right: 72, bottom: 24, left: 24 }}
                      />
                    </Suspense>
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
