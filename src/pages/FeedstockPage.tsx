import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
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
import { buildLocationCatchment } from "../lib/locationCatchment";
import { defaultTaluka, findTaluka, talukasForDistrict } from "../lib/talukaSelect";
import { findDistrictInState, matchesState } from "../lib/types";
import { useSite } from "../lib/SiteContext";
import { fmt, haversineKm } from "../lib/utils";

const LocationMap = lazy(() => import("../components/LocationMap").then((m) => ({ default: m.LocationMap })));

const RADII = [25, 50, 75, 100, 150];

type View = "map" | "biomass" | "cbg" | "sbf" | "gas";

export function FeedstockPage() {
  const { data, params, mode, loading, error } = useData();
  const { pinSite } = useSite();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState<View>("map");

  const states = useMemo(() => {
    const names = new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[]);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data]);

  const state = searchParams.get("state") || (states.includes("Uttar Pradesh") ? "Uttar Pradesh" : states[0] || "");
  const district = searchParams.get("district") || "";
  const tehsil = searchParams.get("taluka") || "";
  const radiusKm = Number(searchParams.get("radius") || 50) || 50;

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
    setView("map");
  };

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const biomassMt = catchment ? catchment.totalSurplusKtpa * 1000 : 0;
  const cbgOps = catchment?.plants.filter((p) => /functional|operating|completed/i.test(p.status || "")) ?? [];
  const cbgTpd = catchment?.plants.reduce((sum, p) => sum + (p.capacityTpd || 0), 0) ?? 0;
  const pelletOps = catchment?.pellets.filter((p) => /operat|functional/i.test(p.status || "")) ?? [];
  const pelletTpd = catchment?.pellets.reduce((sum, p) => sum + (p.capacityTpd || 0), 0) ?? 0;
  const plantFeedTpd = (plant: { feedstockTpd: number | null; capacityTpd: number | null }) => {
    const capacity = plant.capacityTpd || 0;
    const feed = plant.feedstockTpd || 0;
    // A few source rows store annual tonnes in the daily feedstock field.
    if (feed > 0 && feed <= Math.max(capacity * 80, 2000)) return feed;
    return capacity * 25;
  };
  const demandMt =
    (catchment?.plants.reduce((sum, plant) => sum + plantFeedTpd(plant), 0) ?? 0) * 340 +
    (catchment?.pellets.reduce((sum, plant) => sum + (plant.capacityTpd || 0), 0) ?? 0) * 300;
  const pressMudT = catchment?.mills.reduce((sum, m) => sum + (m.pressMudT || 0), 0) ?? 0;

  return (
    <div>
      <PageHeading
        title="Feedstock & Location Intelligence"
        subtitle="Assess Tehsil-level biomass supply, competition and land suitability"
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
        <ActionButton onClick={runAssessment} disabled={!district}>
          Run assessment
        </ActionButton>
      </FilterBar>

      {!catchment ? (
        <NeedSite text="Choose a district and run the assessment to read the catchment." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <KpiCard tone={0} active={view === "biomass"} value={`${fmt(biomassMt, 0)} MT`} label="Available Biomass In Catchment" onClick={() => setView("biomass")} />
            <KpiCard tone={1} active={view === "map"} value={`${fmt(demandMt, 0)} MT`} label="Aggregate Competitive Demand" onClick={() => setView("map")} />
            <KpiCard
              tone={2}
              active={view === "cbg"}
              value={`${cbgOps.length} Ops. | ${fmt(cbgTpd, 0)} TPD Capacity`}
              label="CBG Plants in Catchment"
              onClick={() => setView("cbg")}
            />
            <KpiCard
              tone={3}
              active={view === "sbf"}
              value={`${pelletOps.length || catchment.pellets.length} Ops. | ${fmt(pelletTpd, 0)} TPD Capacity`}
              label="Solid Biofuels Plants in Catchment"
              onClick={() => setView("sbf")}
            />
            <KpiCard
              tone={4}
              active={view === "gas"}
              value={`${fmt(host?.cngStations ?? 0, 0)} CNG ROs | ${fmt(catchment.demandTpd, 0)} TPD`}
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
                      pellets={catchment.pellets}
                      closed={catchment.closed}
                      plants={catchment.plants
                        .filter((p) => p.lat != null && p.lon != null)
                        .map((p) => ({ lat: p.lat!, lon: p.lon!, label: p.plantName || p.entityName || "CBG plant" }))}
                      basemap="muted"
                    />
                  </Suspense>
                </div>
              </div>
            ) : null}

            {view === "biomass" ? (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">Available biomass in catchment</div>
                <DataTable
                  headers={["District", "Tehsil", "Km", "Total Tehsil", "Press Mud", "Rice Straw", "Cane Trash", "Maize Stover", "Wheat Stalk", "Bagasse", "Soya Stalk"]}
                  rows={catchment.talukas.map((row) => [
                    row.district || "—",
                    row.taluka || "—",
                    fmt(row.distanceKm, 0),
                    fmt((row.totalSurplusT || 0), 0),
                    "—",
                    fmt(row.riceT || 0, 0),
                    fmt(row.sugarcaneT || 0, 0),
                    fmt(row.maizeT || 0, 0),
                    fmt(row.wheatT || 0, 0),
                    "—",
                    fmt(row.soybeanT || 0, 0),
                  ])}
                  total={[
                    "Total",
                    "",
                    "",
                    fmt(catchment.totalSurplusKtpa * 1000, 0),
                    fmt(pressMudT, 0),
                    fmt((catchment.crops.find((c) => c.id === "rice")?.ktpa || 0) * 1000, 0),
                    fmt(catchment.caneKtpa * 1000, 0),
                    fmt((catchment.crops.find((c) => c.id === "maize")?.ktpa || 0) * 1000, 0),
                    fmt((catchment.crops.find((c) => c.id === "wheat")?.ktpa || 0) * 1000, 0),
                    fmt(catchment.bagasseKtpa * 1000, 0),
                    fmt(catchment.soybeanKtpa * 1000, 0),
                  ]}
                />
              </div>
            ) : null}

            {view === "cbg" ? (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">CBG plants in catchment</div>
                <DataTable
                  headers={["District", "Tehsil", "Km", "Plant TPD", "Status", "Owner", "Owner Group"]}
                  rows={catchment.plants.map((plant) => [
                    plant.district || "—",
                    plant.block || "—",
                    plant.lat != null && plant.lon != null ? fmt(haversineKm({ lat, lon }, { lat: plant.lat, lon: plant.lon }), 0) : "—",
                    fmt(plant.capacityTpd, 1),
                    plant.status || "—",
                    plant.plantName || "—",
                    plant.entityName || "—",
                  ])}
                  total={["Total", "", "", fmt(cbgTpd, 1), `${catchment.plants.length} plants`, "", ""]}
                />
              </div>
            ) : null}

            {view === "sbf" ? (
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">Solid biofuel plants in catchment</div>
                <DataTable
                  headers={["District", "Tehsil", "Km", "Plant TPD", "Status", "Owner", "Owner Group"]}
                  rows={catchment.pellets.map((plant) => [
                    plant.district || "—",
                    plant.taluka || "—",
                    fmt(plant.distanceKm, 0),
                    fmt(plant.capacityTpd, 1),
                    plant.status || "—",
                    plant.company || "—",
                    plant.products || "—",
                  ])}
                  total={["Total", "", "", fmt(pelletTpd, 1), `${catchment.pellets.length} plants`, "", ""]}
                />
              </div>
            ) : null}

            {view === "gas" ? (
              <div className="rounded-lg border border-line bg-white p-5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#7b8d97]">Natural gas demand</div>
                <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted">District CNG demand</dt>
                    <dd className="text-xl font-semibold text-navy">{fmt(catchment.demandTpd, 1)} TPD</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">CNG stations</dt>
                    <dd className="text-xl font-semibold text-navy">{fmt(host?.cngStations ?? 0, 0)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Nearest pipeline</dt>
                    <dd className="text-xl font-semibold text-navy">{catchment.pipelineKm == null ? "—" : `${fmt(catchment.pipelineKm, 0)} km`}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Pipeline</dt>
                    <dd className="text-xl font-semibold text-navy">{host?.pipelineName || "Not matched"}</dd>
                  </div>
                </dl>
                <Link to="/ga" className="mt-4 inline-block text-sm font-semibold text-leaf">
                  Open GA and pipeline
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
