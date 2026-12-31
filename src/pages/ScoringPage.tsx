import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { actionClass, FilterBar, FilterField, PageHeading, selectClass } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { FEED_RADII, tpdToKtpa, withKtpa } from "../lib/deskFormat";
import { priceFor, stateCodeOf } from "../lib/feedCatalog";
import { DEFAULT_SCAN_FILTERS, suggestTalukaLocations, type TalukaSuggestion } from "../lib/scanLocations";
import { bandFromScore } from "../lib/screening";
import { siteId, useSite } from "../lib/SiteContext";
import { matchesMedia } from "../lib/useMediaQuery";
import { cn, fmt } from "../lib/utils";

const ScanMap = lazy(() => import("../components/ScanMap").then((m) => ({ default: m.ScanMap })));

function scoreFor(row: TalukaSuggestion, priority: string) {
  if (priority === "feedstock") return Math.min(100, Math.round(row.biomassInRadiusKtpa));
  if (priority === "demand") return Math.min(100, Math.round(row.demandTpd * 2));
  if (priority === "pipeline") return row.pipelineKm == null ? 40 : Math.max(0, 100 - Math.round(row.pipelineKm));
  return row.score;
}

type Band = "High" | "Medium" | "Low";

function tone(label: Band) {
  if (label === "High") return "bg-[#ddf4e5] text-[#27774d]";
  if (label === "Medium") return "bg-[#fff2cc] text-[#bf9000]";
  return "bg-[#fbe5d6] text-[#c00000]";
}

const MAP_BANDS: [Band, string][] = [
  ["High", "Green Sites"],
  ["Medium", "Yellow Sites"],
  ["Low", "Red Sites"],
];

export function ScoringPage() {
  const { data, mode, loading, error, params } = useData();
  const { pinSite, pins, site, activateSite, setRadius } = useSite();
  const [state, setState] = useState(site?.state || "All India");
  const [priority, setPriority] = useState("score");
  const [radiusKm, setRadiusKm] = useState(site?.radiusKm || 60);
  const [view, setView] = useState<"list" | "map">("list");
  const [mapBand, setMapBand] = useState<Band | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ranking, setRanking] = useState(false);
  const [rows, setRows] = useState<(TalukaSuggestion & { rankScore: number })[]>([]);

  const states = useMemo(() => {
    const names = new Set((data?.districts || []).map((d) => d.state).filter(Boolean) as string[]);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data]);

  useEffect(() => {
    if (!data) return;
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
      const ranked = suggestTalukaLocations(
        data.talukas || [],
        data.districts,
        data.plants,
        data.pelletUnits || [],
        data.closedPlants || [],
        filters,
        params
      )
        .map((row) => ({ ...row, rankScore: scoreFor(row, priority) }))
        .sort((a, b) => b.rankScore - a.rankScore);
      const siteIdForScan = site?.taluka ? `${site.state}|${site.district}|${site.taluka}` : "";
      const siteRow = siteIdForScan ? ranked.find((row) => row.id === siteIdForScan) : null;
      const next = ranked.slice(0, 40);
      if (siteRow && !next.some((row) => row.id === siteRow.id)) next.unshift(siteRow);
      setRows(next);
      if (siteIdForScan) setSelectedId(siteIdForScan);
      setRanking(false);
    }, 0);
    return () => window.clearTimeout(handle);
  }, [data, state, radiusKm, mode, params, priority, site?.state, site?.district, site?.taluka]);

  useEffect(() => {
    if (!site) return;
    setState(site.state);
    setRadiusKm(site.radiusKm);
  }, [site?.state, site?.district, site?.taluka, site?.radiusKm]);

  const bands = MAP_BANDS.filter(([band]) => rows.some((row) => bandFromScore(row.rankScore) === band));
  const shownBand = (bands.find(([band]) => band === mapBand) ?? bands[0])?.[0] ?? "High";
  const mapRows = useMemo(() => rows.map((row) => ({ ...row, score: row.rankScore })), [rows]);
  const bandRows = mapRows.filter((row) => bandFromScore(row.rankScore) === shownBand);
  const selected = rows.find((row) => row.id === selectedId) || (view === "map" ? bandRows[0] : null) || rows[0] || null;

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

  if (loading && !data) return <div className="py-16 text-center text-sm text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-sm text-pass">{error || "Dataset unavailable"}</div>;

  const stateCode = stateCodeOf(selected?.taluka.state, null);
  const delivered = selected ? priceFor(stateCode, "paddy", {}) : 0;
  const feedstockBand = selected ? bandFromScore(Math.min(100, selected.biomassInRadiusKtpa)) : "Low";
  const costBand: Band = selected ? (delivered > 0 && delivered <= 3600 ? "High" : delivered <= 5000 ? "Medium" : "Low") : "Low";
  const demandBand = selected ? bandFromScore(Math.min(100, selected.demandTpd * 2)) : "Low";
  const pipeBand: Band = selected ? (selected.pipelineOk ? "High" : selected.pipelineKm != null && selected.pipelineKm <= 75 ? "Medium" : "Low") : "Low";
  const overall = selected ? bandFromScore(selected.rankScore) : "Low";
  const activeId = site ? siteId(site) : "";

  return (
    <div className="fit-page">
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
        <FilterField label="Ranking priority" className="min-w-[200px] lg:max-w-[240px]">
          <select className={selectClass} value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="score">Overall Feasibility Score</option>
            <option value="feedstock">Feedstock Availability</option>
            <option value="demand">CGD / GA Demand</option>
            <option value="pipeline">Pipeline Injection Optionality</option>
          </select>
        </FilterField>
        <FilterField label="Feed radius" className="min-w-[110px] max-w-[120px]">
          <select className={selectClass} value={String(radiusKm)} onChange={(e) => {
            const next = Number(e.target.value);
            setRadiusKm(next);
            if (site) setRadius(next);
          }}>
            {FEED_RADII.map((km) => (
              <option key={km} value={km}>
                {km} Km
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="View" className="min-w-[110px] max-w-[130px]">
          <select className={selectClass} value={view} onChange={(e) => setView(e.target.value as "list" | "map")}>
            <option value="list">List View</option>
            <option value="map">Map View</option>
          </select>
        </FilterField>
        <Link to="/compare" className={actionClass}>
          Compare Sites
        </Link>
      </FilterBar>

      {pins.length ? (
        <div className="mb-4 flex flex-wrap gap-2 md:hidden">
          {pins.map((pin) => {
            const id = siteId(pin);
            const active = id === activeId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => activateSite(id)}
                className={cn("rounded-md px-3 py-1 text-xs font-semibold", active ? "bg-[#004870] text-white" : "border border-line bg-white text-navy")}
              >
                {active ? "Active" : "Select"} · {pin.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {ranking && rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-white px-5 py-10 text-center text-sm text-muted">
          Loading…
        </div>
      ) : (
        <div className="fit-body grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)] lg:gap-10">
          <div className="desk-panel fit-col overflow-hidden rounded-lg">
            <div className="deck-bar bg-[#6f8480]">
              Location ranking – {view === "list" ? "list view" : state}
            </div>
            {view === "map" ? (
              <div className="fit-col relative flex-1">
                <div className="fit-map h-[360px] md:h-[480px]">
                  <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted">Loading map…</div>}>
                    <ScanMap suggestions={mapRows} selectedId={selected?.id ?? null} radiusKm={radiusKm} onSelect={setSelectedId} inset={matchesMedia("(min-width: 640px)") ? { right: 180 } : undefined} />
                  </Suspense>
                </div>
                <div className="flex max-h-[260px] flex-col gap-1.5 p-2 sm:absolute sm:right-3 sm:top-3 sm:max-h-[75%] sm:w-[170px] sm:p-0">
                  <select aria-label="Sites" className="deck-chip chip-teal w-full shrink-0 font-normal" value={shownBand} onChange={(e) => { setMapBand(e.target.value as Band); setSelectedId(null); }}>
                    {bands.map(([band, label]) => <option key={band} value={band}>{label}</option>)}
                  </select>
                  <div className="scroller min-h-0 max-h-[200px] overflow-y-auto rounded-md border border-[#d7e4e0] bg-white shadow-deck sm:max-h-none">
                    <table className="w-full table-fixed text-xs">
                      <thead className="sticky top-0 bg-[#eef3f1] text-[#404040]">
                        <tr><th className="px-2 py-1 text-left font-bold">Sites</th><th className="w-12 border-l border-[#e1ebe8] py-1 font-bold">Score</th></tr>
                      </thead>
                      <tbody>
                        {bandRows.map((row) => (
                          <tr key={row.id} onClick={() => setSelectedId(row.id)} className={cn("cursor-pointer border-t border-[#e1ebe8]", selected?.id === row.id && "bg-[#f0f6f3] font-bold")}>
                            <td className="truncate"><button type="button" className="w-full truncate px-2 py-1 text-left">{row.taluka.taluka}</button></td>
                            <td className="border-l border-[#e1ebe8] text-center">{row.rankScore}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : (
              <div className="scroller scroller-fixed px-4 py-3">
                {rows.map((row) => {
                  const on = selected?.id === row.id;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSelectedId(row.id)}
                      className={cn("grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_60px] items-center gap-3 rounded-md px-2 py-2 text-left text-sm sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)_64px]", on ? "bg-[#e7f3ef] font-bold ring-1 ring-[#00a78e]/35" : "hover:bg-[#f7faf9]")}
                    >
                      <span className="truncate text-[#102b3a]">{row.taluka.taluka}, {row.district?.stateCode || row.taluka.state}</span>
                      <span className="h-3.5 overflow-hidden rounded-full border border-[#e5eeeb] bg-[#e4eeeb]">
                        <span className={cn("block h-full rounded-full", bandFromScore(row.rankScore) === "High" ? "bg-[#76c943]" : "bg-[#00a78e]")} style={{ width: `${Math.max(4, row.rankScore)}%` }} />
                      </span>
                      <span className="text-[#06466c]">{row.rankScore}/100</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="scroller self-start lg:pt-8">
            <div className="deck-label">
              {selected ? `${selected.taluka.taluka} - screening scorecard` : "Screening scorecard"}
            </div>
            {selected ? (
              <div className="mt-3 max-w-[380px] space-y-1.5">
                {([
                  ["Feedstock Availability", feedstockBand, withKtpa(selected.biomassInRadiusKtpa)],
                  ["Delivered Feedstock Cost", costBand, `${fmt(delivered, 0)} INR/ MT`],
                  ["Cultivation Suitability", selected.district?.energyCropSuitability || bandFromScore(Math.min(100, selected.totalSurplusInRadiusKtpa)), ""],
                  ["CGD / GA Demand", demandBand, withKtpa(tpdToKtpa(selected.demandTpd))],
                  ["Pipeline Injection Optionality", pipeBand, selected.pipelineKm == null ? "—" : `${fmt(selected.pipelineKm, 0)} Km`],
                  ["Overall Feasibility Score", overall, `${selected.rankScore}/100`],
                ] as [string, Band, string][]).map(([label, value, detail], index) => (
                  <div key={label} title={detail || undefined} className={cn("flex items-center justify-between gap-3 rounded-lg border border-[#e1ebe8] px-4 py-2 text-[13px] text-[#102b3a]", index % 2 ? "bg-[#f4f7f6]" : "bg-white")}>
                    <span className="min-w-0">{label}</span>
                    <span className={cn("mr-2 w-[72px] shrink-0 rounded-lg py-1 text-center text-[11px] font-bold sm:mr-6", tone(value))}>{value}</span>
                  </div>
                ))}
                <button type="button" onClick={pinSelected} className="mt-2 h-9 w-full rounded-md bg-[#004870] text-[13px] font-bold text-white hover:bg-[#0b6c76]">
                  Add to compare
                </button>
              </div>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}
