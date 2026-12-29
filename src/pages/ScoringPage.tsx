import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ActionButton, FilterBar, FilterField, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { priceFor, stateCodeOf } from "../lib/feedCatalog";
import { DEFAULT_SCAN_FILTERS, suggestTalukaLocations, type TalukaSuggestion } from "../lib/scanLocations";
import { bandFromScore } from "../lib/screening";
import { siteId, useSite } from "../lib/SiteContext";
import { cn, fmt } from "../lib/utils";

const ScanMap = lazy(() => import("../components/ScanMap").then((m) => ({ default: m.ScanMap })));

const RADII = [25, 40, 50, 60, 75, 100];

function scoreFor(row: TalukaSuggestion, priority: string) {
  if (priority === "feedstock") return Math.min(100, Math.round(row.biomassInRadiusKtpa));
  if (priority === "demand") return Math.min(100, Math.round(row.demandTpd * 2));
  if (priority === "pipeline") return row.pipelineKm == null ? 40 : Math.max(0, 100 - Math.round(row.pipelineKm));
  return row.score;
}

function tone(label: "High" | "Medium" | "Low") {
  if (label === "High") return "bg-[#d9f5df] text-[#1d7a3a]";
  if (label === "Medium") return "bg-[#f8efd0] text-[#8a6a12]";
  return "bg-[#f8dede] text-[#9b3d3d]";
}

export function ScoringPage() {
  const { data, mode, loading, error, params } = useData();
  const { pinSite, pins, site, activateSite } = useSite();
  const [state, setState] = useState("All India");
  const [priority, setPriority] = useState("score");
  const [radiusKm, setRadiusKm] = useState(60);
  const [view, setView] = useState<"list" | "map">("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ran, setRan] = useState(false);
  const [ranking, setRanking] = useState(false);
  const [rows, setRows] = useState<(TalukaSuggestion & { rankScore: number })[]>([]);

  const states = useMemo(() => {
    const names = new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[]);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data]);

  useEffect(() => {
    if (!data || !ran) return;
    setRanking(true);
    const handle = window.setTimeout(() => {
      const filters = {
        ...DEFAULT_SCAN_FILTERS,
        state: state === "All India" ? "" : state,
        district: "",
        radiusKm,
        mode,
        minBiomassKtpa: params.netBiomassSurplusKtpa,
      };
      const next = suggestTalukaLocations(
        data.talukas || [],
        data.districts,
        data.plants,
        data.pelletUnits || [],
        data.closedPlants || [],
        filters,
        params
      )
        .map((row) => ({ ...row, rankScore: scoreFor(row, priority) }))
        .sort((a, b) => b.rankScore - a.rankScore)
        .slice(0, 40);
      setRows(next);
      setRanking(false);
    }, 0);
    return () => window.clearTimeout(handle);
  }, [data, ran, state, radiusKm, mode, params, priority]);

  const selected = rows.find((row) => row.id === selectedId) || rows[0] || null;

  const pinSelected = () => {
    if (!selected?.taluka.lat || !selected.taluka.lon || !selected.taluka.state || !selected.taluka.district) return;
    pinSite({
      state: selected.taluka.state,
      district: selected.taluka.district,
      taluka: selected.taluka.taluka || undefined,
      lat: selected.taluka.lat,
      lon: selected.taluka.lon,
      radiusKm,
      label: selected.taluka.taluka || selected.taluka.district,
      source: "scan",
    });
  };

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading the desk dataset…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const stateCode = stateCodeOf(selected?.taluka.state, null);
  const delivered = selected ? priceFor(stateCode, "paddy", {}) : 0;
  const feedstockBand = selected ? bandFromScore(Math.min(100, selected.biomassInRadiusKtpa)) : "Low";
  const costBand = selected ? (delivered > 0 && delivered <= 3600 ? "High" : delivered <= 5000 ? "Medium" : "Low") : "Low";
  const demandBand = selected ? bandFromScore(Math.min(100, selected.demandTpd * 2)) : "Low";
  const pipeBand = selected ? (selected.pipelineOk ? "High" : selected.pipelineKm != null && selected.pipelineKm <= 75 ? "Medium" : "Low") : "Low";
  const overall = selected ? bandFromScore(selected.rankScore) : "Low";
  const activeId = site ? siteId(site) : "";

  return (
    <div>
      <PageHeading
        title="Location Scoring for Plant Suitability"
        subtitle="Balance feedstock availability, delivered cost, biofuel offtake and infrastructure access"
      />
      <FilterBar>
        <FilterField label="State">
          <select className={selectClass} value={state} onChange={(e) => setState(e.target.value)}>
            <option>All India</option>
            {states.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Ranking priority" className="min-w-[220px]">
          <select className={selectClass} value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="score">Overall Feasibility Score</option>
            <option value="feedstock">Feedstock Availability</option>
            <option value="demand">CGD / GA Demand</option>
            <option value="pipeline">Pipeline Injection Optionality</option>
          </select>
        </FilterField>
        <FilterField label="Feed radius" className="max-w-[140px]">
          <select className={selectClass} value={String(radiusKm)} onChange={(e) => setRadiusKm(Number(e.target.value))}>
            {RADII.map((km) => (
              <option key={km} value={km}>
                {km} Km
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="View" className="max-w-[150px]">
          <select className={selectClass} value={view} onChange={(e) => setView(e.target.value as "list" | "map")}>
            <option value="list">List View</option>
            <option value="map">Map View</option>
          </select>
        </FilterField>
        <ActionButton
          onClick={() => {
            setRan(true);
            setSelectedId(null);
            setRanking(true);
          }}
          disabled={ranking}
        >
          {ranking ? "Ranking…" : "Rank sites"}
        </ActionButton>
        <Link to="/compare" className="inline-flex h-10 items-center rounded-md bg-[#00a78e] px-4 text-sm font-semibold text-white">
          Compare sites{pins.length ? ` (${pins.length})` : ""}
        </Link>
      </FilterBar>

      {pins.length ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {pins.map((pin) => {
            const id = siteId(pin);
            const active = id === activeId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => activateSite(id)}
                className={cn("rounded-full px-3 py-1 text-xs font-semibold", active ? "bg-[#004870] text-white" : "border border-line bg-white text-navy")}
              >
                {active ? "Active" : "Select"} · {pin.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {!ran ? (
        <div className="rounded-lg border border-dashed border-line bg-white px-5 py-10 text-center text-sm text-muted">
          Choose a state and rank sites to score talukas.
        </div>
      ) : ranking && rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-white px-5 py-10 text-center text-sm text-muted">
          Ranking talukas…
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
          <div className="overflow-hidden rounded-lg border border-line bg-white">
            <div className="bg-[#5d6b73] px-4 py-2 text-center text-xs font-semibold uppercase tracking-[0.14em] text-white">
              Location ranking – {view === "list" ? "list view" : state}
            </div>
            {view === "map" ? (
              <div className="h-[360px] md:h-[480px]">
                <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted">Loading map…</div>}>
                  <ScanMap suggestions={rows} selectedId={selected?.id ?? null} radiusKm={radiusKm} onSelect={setSelectedId} />
                </Suspense>
              </div>
            ) : (
              <div className="max-h-[520px] overflow-auto p-3">
                {rows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedId(row.id)}
                    className={cn("mb-2 flex w-full items-center gap-3 rounded-md px-2 py-2 text-left", selected?.id === row.id && "bg-[#e7f6f3]")}
                  >
                    <span className="min-w-0 flex-1 text-sm font-medium text-navy">
                      <span className="block truncate">{row.taluka.taluka}, {row.taluka.state}</span>
                    </span>
                    <span className="hidden h-3 w-28 shrink-0 overflow-hidden rounded-full bg-[#e6ecef] sm:block sm:w-40 md:flex-1">
                      <span className="block h-full rounded-full bg-[#00a78e]" style={{ width: `${Math.max(4, row.rankScore)}%` }} />
                    </span>
                    <span className="w-16 text-right text-sm font-semibold tabular-nums text-navy">{row.rankScore}/100</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <aside className="rounded-lg border border-line bg-white p-4">
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#7b8d97]">
              {selected ? `${selected.taluka.taluka} - screening scorecard` : "Screening scorecard"}
            </div>
            {selected ? (
              <div className="mt-3 space-y-2">
                <div className="flex items-center justify-between gap-3 rounded-md bg-[#004870] px-3 py-2 text-sm text-white">
                  <span>Overall feasibility score</span>
                  <span className="font-semibold">{selected.rankScore}/100 · {overall}</span>
                </div>
                {[
                  ["Catchment radius", `${radiusKm} km`],
                  ["Feedstock availability", `${fmt(selected.biomassInRadiusKtpa, 0)} KTPA · ${feedstockBand}`],
                  ["Delivered feedstock cost", `₹ ${fmt(delivered, 0)}/MT · ${costBand}`],
                  ["CGD / GA demand", `${fmt(selected.demandTpd, 1)} TPD · ${demandBand}`],
                  ["Pipeline optionality", `${selected.pipelineKm == null ? "—" : `${fmt(selected.pipelineKm, 0)} km`} · ${pipeBand}`],
                  ["Cultivation suitability", bandFromScore(Math.min(100, selected.totalSurplusInRadiusKtpa))],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 rounded-md bg-[#f7fafb] px-3 py-2 text-sm">
                    <span className="min-w-0">{label}</span>
                    <span className={cn("shrink-0 text-xs font-semibold", ["High", "Medium", "Low"].includes(value) ? cn("rounded-full px-2 py-0.5", tone(value as "High" | "Medium" | "Low")) : "text-navy")}>{value}</span>
                  </div>
                ))}
                <p className="pt-2 text-xs text-muted">
                  {selected.competitorsInRadius} operational competitors. Delivered cost uses the state Rice/Paddy Straw price.
                </p>
                <button type="button" onClick={pinSelected} className="mt-2 h-10 w-full rounded-md bg-[#004870] text-sm font-semibold text-white">
                  Add to compare
                </button>
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted">No taluka matched this ranking.</p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
