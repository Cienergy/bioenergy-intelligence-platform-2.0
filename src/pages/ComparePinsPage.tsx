import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { PointsMap, type MapPoint, type MapRing } from "../components/PointsMap";
import { actionClass, PageHeading } from "../components/SiteFilters";
import { useData } from "../lib/DataContext";
import { buildLocationCatchment, type LocationCatchment } from "../lib/locationCatchment";
import { DEFAULT_SCAN_FILTERS, suggestTalukaLocations } from "../lib/scanLocations";
import { catchmentBounds } from "../lib/mapCamera";
import { locationHref, siteId, useSite, type SelectedSite } from "../lib/SiteContext";
import { findDistrictInState, matchesState, type Dataset } from "../lib/types";
import { priceFor, stateCodeOf } from "../lib/feedCatalog";
import { rankCrops } from "../lib/cropSuitability";
import { catchmentFeedPool } from "../lib/districtFeed";
import { useInventory } from "../lib/plantInventory";
import { feedLabel, tpdToKtpa, withKtpa } from "../lib/deskFormat";
import { cn, fmt } from "../lib/utils";

const PIN_COLORS = ["#004870", "#008673", "#3fa119"];
const LETTERS = ["A", "B", "C"];

type Row = { delivered: number; score: number | null; pin: SelectedSite; catchment: LocationCatchment | null; topCrops: string; id: string; color: string; letter: string };

type Metric = {
  label: string;
  hint?: string;
  value: (c: LocationCatchment, r: Row) => number | null;
  show: (v: number, c: LocationCatchment, r: Row) => ReactNode;
  better: "high" | "low" | null;
};

/** The Location Scoring score for the tehsil nearest this pin, at the pin's own radius. */
function rankingScore(
  data: Dataset,
  pin: SelectedSite,
  minBiomassKtpa: number,
  mode: "cbg" | "pellet"
) {
  const rows = suggestTalukaLocations(
    data.talukas || [],
    data.districts,
    data.plants,
    data.pelletUnits || [],
    data.closedPlants || [],
    { ...DEFAULT_SCAN_FILTERS, state: pin.state, district: "", radiusKm: pin.radiusKm, mode, minBiomassKtpa, minScore: 0 },
  );
  if (minBiomassKtpa > 0 && pin.taluka && !rows.some((row) => (row.taluka.taluka || "").toLowerCase() === pin.taluka!.toLowerCase())) {
    return rankingScore(data, pin, 0, mode);
  }
  const named = pin.taluka
    ? rows.find((row) => matchesState(row.taluka.state, pin.state) && (row.taluka.taluka || "").toLowerCase() === pin.taluka!.toLowerCase() && (row.taluka.district || "").toLowerCase() === pin.district.toLowerCase())
    : undefined;
  if (named) return named.score;
  let best: (typeof rows)[number] | null = null;
  let bestKm = Infinity;
  for (const row of rows) {
    if (row.taluka.lat == null || row.taluka.lon == null) continue;
    const km = (row.taluka.lat - pin.lat) ** 2 + (row.taluka.lon - pin.lon) ** 2;
    if (km < bestKm) { bestKm = km; best = row; }
  }
  return best?.score ?? null;
}

export function ComparePinsPage() {
  const { data, params, mode, loading, error } = useData();
  const { inventory } = useInventory();
  const { site, pins, activateSite, unpinSite } = useSite();
  const [hoverId, setHoverId] = useState<string | null>(null);
  const isPellet = mode === "pellet";

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    return pins.map((pin, i) => {
      const district = findDistrictInState(data.districts, pin.state, pin.district);
      const catchment = district
        ? buildLocationCatchment({
            center: { lat: pin.lat, lon: pin.lon },
            radiusKm: pin.radiusKm,
            talukas: data.talukas || [],
            districts: data.districts,
            plants: data.plants,
            pellets: data.pelletUnits || [],
            closed: data.closedPlants || [],
            mills: data.sugarMills || [],
            sawmills: data.sawmills || [],
            host: district,
            params,
            mode,
          })
        : null;
      const pool = catchment ? catchmentFeedPool(catchment, inventory) : [];
      const ranked = rankCrops(pool, {
        stateCode: stateCodeOf(district?.state, district?.stateCode),
        state: pin.state,
        mode,
        pelletPrices: inventory.pelletPrices,
        suitability: district?.energyCropSuitability,
      });
      const top = ranked.slice(0, 3);
      const delivered = district ? priceFor(stateCodeOf(district.state, district.stateCode), "paddy", {}) : 0;
      const score = rankingScore(data, pin, params.netBiomassSurplusKtpa, mode);
      return {
        delivered,
        score,
        pin,
        catchment,
        topCrops: top.map((row) => feedLabel(row.label)).join(", "),
        id: siteId(pin),
        color: PIN_COLORS[i % 3],
        letter: LETTERS[i % 3],
      };
    });
  }, [data, pins, params, mode, inventory]);

  const metrics = useMemo<Metric[]>(
    () => [
      { label: "Feed Radius", value: (_c, r) => r.pin.radiusKm, show: (v) => `${fmt(v, 0)} Km`, better: null },
      {
        label: "Feedstock Availability",
        value: (c) => c.totalSurplusKtpa,
        show: (v) => withKtpa(v),
        better: "high",
      },
      {
        label: "Top 3 Crops",
        value: (_c, r) => (r.topCrops ? 1 : null),
        show: (_v, _c, r) => r.topCrops,
        better: null,
      },
      { label: "Delivered Feedstock Cost", value: (_c, r) => r.delivered || null, show: (v) => `${fmt(v, 0)} INR/ MT`, better: "low" },
      isPellet
        ? {
            label: "Industrial biomass",
            value: (c) => c.industrialKtpa,
            show: (v) => withKtpa(v),
            better: "high",
          }
        : {
            label: "CGD / GA Demand",
            value: (c) => c.demandTpd,
            show: (v) => withKtpa(tpdToKtpa(v)),
            better: "high",
          },
      {
        label: isPellet ? "Pellet competition" : "CBG competition",
        value: (c) => c.competitors,
        show: (v) => fmt(v, 0),
        better: "low",
      },
      ...(isPellet
        ? []
        : [
            {
              label: "Pipeline Distance",
              value: (c: LocationCatchment) => c.pipelineKm,
              show: (v: number) => `${fmt(v, 0)} Km`,
              better: "low" as const,
            },
          ]),
      {
        label: "Tehsils in Radius",
        value: (c) => c.talukas.length,
        show: (v) => fmt(v, 0),
        better: null,
      },
      {
        label: "Overall Feasibility Score",
        value: (_c, r) => r.score,
        show: (v) => `${fmt(v, 0)}/100`,
        better: "high",
      },
    ],
    [isPellet]
  );

  const ranked = rows.filter((r) => r.score != null);
  const top = ranked.length ? Math.max(...ranked.map((r) => r.score as number)) : null;
  const winners = top == null ? [] : ranked.filter((r) => r.score === top);
  const verdict =
    rows.length < 2 || top == null
      ? ""
      : winners.length === ranked.length
        ? `All sites score ${top}/100`
        : `${winners.map((r) => r.pin.label).join(" and ")} ${winners.length > 1 ? "score" : "scores"} higher at ${top}/100`;

  const leaders = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const m of metrics) {
      if (!m.better || rows.length < 2) continue;
      const vals = rows.map((r) => (r.catchment || m.label === "Overall Feasibility Score" ? m.value(r.catchment as LocationCatchment, r) : null));
      const nums = vals.filter((v): v is number => v != null && Number.isFinite(v));
      if (nums.length < 2) continue;
      const best = m.better === "high" ? Math.max(...nums) : Math.min(...nums);
      if (nums.every((v) => v === best)) continue;
      out.set(
        m.label,
        rows.filter((_, i) => vals[i] === best).map((r) => r.id)
      );
    }
    return out;
  }, [metrics, rows]);

  if (loading) return <div className="py-16 text-center text-muted">Loading…</div>;
  if (error || !data) return <div className="py-16 text-center text-pass">{error || "No data"}</div>;

  const points: MapPoint[] = rows.map((r) => ({
    id: r.id,
    lat: r.pin.lat,
    lon: r.pin.lon,
    color: r.color,
    label: `${r.letter}: ${r.pin.label}${r.score == null ? "" : ` · ${r.score}/100`}`,
    badge: r.letter,
  }));
  const rings: MapRing[] = rows.map((r) => ({
    id: r.id,
    lat: r.pin.lat,
    lon: r.pin.lon,
    radiusKm: r.pin.radiusKm,
    color: r.color,
  }));
  const focus = rows.flatMap((r) => catchmentBounds(r.pin.lat, r.pin.lon, r.pin.radiusKm));
  const focusKey = rows.map((r) => `${r.id}:${r.pin.radiusKm}`).join("|");

  return (
    <div className="fit-page">
      <PageHeading title="Compare Sites" />
      {!rows.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Link to="/feedstock" className={cn(actionClass, "lg:ml-0")}>Feedstock & Location Intelligence</Link>
          <Link to="/scoring" className={cn(actionClass, "lg:ml-0")}>Location Scoring</Link>
        </div>
      ) : (
        <div className="fit-body grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="desk-panel fit-col overflow-hidden rounded-lg">
            <div className="deck-bar bg-[#6f8480]">Map View</div>
            <div className="fit-map relative h-[320px]">
              <div className="absolute inset-0">
                <PointsMap
                  points={points}
                  rings={rings}
                  highlightId={hoverId}
                  onHover={setHoverId}
                  focus={focus.length ? focus : undefined}
                  focusKey={focusKey}
                  maxZoom={10}
                />
              </div>
            </div>
          </div>
          <div className="fit-col">
            {verdict ? <p className="mb-1 shrink-0 text-sm font-bold text-[#06466c]">{verdict}</p> : null}
            <div className="scroller scroller-fixed">
            <table className="w-full table-fixed border-separate border-spacing-0 text-xs">
              <colgroup>
                <col className="w-[96px] sm:w-[150px]" />
                {rows.map((r) => <col key={r.id} />)}
              </colgroup>
              <thead className="sticky top-0 z-10 bg-[#00bca1] text-white">
                <tr className="align-top">
                  <th scope="col" className="border-r border-white"><span className="sr-only">Metric</span></th>
                  {rows.map((r) => (
                    <th key={r.id} scope="col" onMouseEnter={() => setHoverId(r.id)} onMouseLeave={() => setHoverId(null)} className="border-r border-white px-2 py-1.5 text-left font-normal">
                      <div className="flex items-center justify-between gap-1">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white text-[11px] font-bold" style={{ background: r.color }} aria-hidden>{r.letter}</span>
                        <button type="button" aria-label={`Unpin ${r.pin.label}`} onClick={() => unpinSite(r.id)} className="grid h-6 w-6 place-items-center rounded hover:bg-white/20">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 truncate text-sm font-bold">{r.pin.label}</div>
                      <div className="truncate text-[11px]">{r.pin.district}, {r.pin.state}</div>
                      {r.score == null ? null : <div className="mt-0.5 text-sm font-bold">{r.score}/100</div>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {metrics.map((m, index) => {
                  const lead = leaders.get(m.label) || [];
                  return (
                    <tr key={m.label} className={index % 2 ? "bg-[#f4f7f6]" : "bg-white"}>
                      <th scope="row" className="border-b border-[#e4eeeb] px-2 py-1.5 text-left font-normal">{m.label}</th>
                      {rows.map((r) => {
                        const v = r.catchment ? m.value(r.catchment, r) : m.label === "Overall Feasibility Score" ? r.score : null;
                        return (
                          <td key={r.id} className={cn("border-b border-[#e4eeeb] px-2 py-1.5 text-[#06466c]", hoverId === r.id && "bg-[#f0f6f3]")}>
                            <span className={cn("inline-block rounded-lg", lead.includes(r.id) && "-mx-1.5 bg-invest-bg px-1.5 font-bold text-invest")}>
                              {v != null && Number.isFinite(v) && (r.catchment || m.label === "Overall Feasibility Score") ? m.show(v, r.catchment!, r) : "—"}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 bg-white">
                <tr>
                  <td />
                  {rows.map((r) => {
                    const active = Boolean(site && siteId(site) === r.id);
                    return (
                      <td key={r.id} className="px-1.5 py-2 text-center align-top">
                        <button type="button" aria-pressed={active} onClick={() => activateSite(r.id)} className={cn("h-8 w-full rounded-md text-xs font-bold text-white", active ? "bg-[#004870]" : "bg-[#00a78e]")}>
                          {active ? "Active" : "Select"}
                        </button>
                        <Link to={locationHref(r.pin)} className="mt-1.5 block text-[11px] font-bold text-[#008673] hover:underline">Feedstock & Location Intelligence</Link>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
