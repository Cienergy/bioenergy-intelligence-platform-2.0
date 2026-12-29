import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { MapPinned, X } from "lucide-react";
import { Eyebrow, MapStage, glass } from "../components/MapStage";
import { PointsMap, type MapPoint, type MapRing } from "../components/PointsMap";
import { Button } from "../components/ui";
import { useData } from "../lib/DataContext";
import { buildLocationCatchment, type LocationCatchment } from "../lib/locationCatchment";
import { catchmentBounds } from "../lib/mapCamera";
import { locationHref, siteId, useSite, type SelectedSite } from "../lib/SiteContext";
import { findDistrictInState } from "../lib/types";
import { priceFor, stateCodeOf } from "../lib/feedCatalog";
import { feedLabel } from "../lib/deskFormat";
import { DESKTOP_QUERY, useMediaQuery } from "../lib/useMediaQuery";
import { cn, fmt } from "../lib/utils";

const PIN_COLORS = ["#2f6b4f", "#b5722e", "#3b6ea5"];
const LETTERS = ["A", "B", "C"];

type Row = { delivered: number; pin: SelectedSite; catchment: LocationCatchment | null; id: string; color: string; letter: string };

type Metric = {
  label: string;
  hint?: string;
  value: (c: LocationCatchment, r: Row) => number | null;
  show: (v: number, c: LocationCatchment) => ReactNode;
  better: "high" | "low" | null;
};

export function ComparePinsPage() {
  const { data, params, mode, loading, error } = useData();
  const { site, pins, activateSite, unpinSite } = useSite();
  const [hoverId, setHoverId] = useState<string | null>(null);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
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
      const delivered = district ? priceFor(stateCodeOf(district.state, district.stateCode), "paddy", {}) : 0;
      return { delivered, pin, catchment, id: siteId(pin), color: PIN_COLORS[i % 3], letter: LETTERS[i % 3] };
    });
  }, [data, pins, params, mode]);

  const metrics = useMemo<Metric[]>(
    () => [
      { label: "Feed Radius", value: (_c, r) => r.pin.radiusKm, show: (v) => `${fmt(v, 0)} Km`, better: null },
      {
        label: "Feedstock Availability",
        value: (c) => c.totalSurplusKtpa,
        show: (v) => `${fmt(v, 0)} KTPA`,
        better: "high",
      },
      {
        label: "Top 3 Crops",
        value: (c) => c.topCrop?.ktpa ?? null,
        show: (_v, c) => c.crops.filter((crop) => crop.ktpa > 0).slice(0, 3).map((crop) => feedLabel(crop.label)).join(", "),
        better: null,
      },
      { label: "Delivered Feedstock Cost", value: (_c, r) => r.delivered || null, show: (v) => `₹ ${fmt(v, 0)}/MT`, better: "low" },
      isPellet
        ? {
            label: "Industrial biomass",
            value: (c) => c.industrialKtpa,
            show: (v) => `${fmt(v, 0)} KTPA`,
            better: "high",
          }
        : {
            label: "CGD / GA Demand",
            value: (c) => c.demandTpd,
            show: (v) => `${fmt(v, 1)} TPD`,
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
              show: (v: number) => `${fmt(v, 0)} km`,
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
        label: "Checks passed",
        value: (c) => c.checks.filter((k) => k.pass).length,
        show: (v, c) => `${v} of ${c.checks.length}`,
        better: "high",
      },
    ],
    [isPellet]
  );

  const leaders = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const m of metrics) {
      if (!m.better || rows.length < 2) continue;
      const vals = rows.map((r) => (r.catchment ? m.value(r.catchment, r) : null));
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
    label: `${r.letter}: ${r.pin.label}`,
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
  const boardWidth = rows.length >= 3 ? 600 : 500;
  const mapInset = isDesktop ? { right: rows.length ? boardWidth + 12 : 0 } : {};

  const board = rows.length ? (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl",
        glass,
        isDesktop && "absolute bottom-3 right-3 top-3 z-20"
      )}
      style={isDesktop ? { width: boardWidth } : undefined}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-line/70 px-3 py-2">
        <Eyebrow>Compare Sites</Eyebrow>
      </div>
      <div className="scroller min-h-0 flex-1">
        <table className="w-full table-fixed border-collapse text-xs">
          <colgroup>
            <col className="w-[92px] sm:w-[132px]" />
            {rows.map((r) => (
              <col key={r.id} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b border-line/70 align-top">
              <th scope="col" className="px-3 py-2 text-left">
                <span className="sr-only">Metric</span>
              </th>
              {rows.map((r) => (
                <th
                  key={r.id}
                  scope="col"
                  onMouseEnter={() => setHoverId(r.id)}
                  onMouseLeave={() => setHoverId(null)}
                  className={cn("px-3 py-2 text-left font-normal transition", hoverId === r.id && "bg-mist/70")}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white"
                      style={{ background: r.color }}
                      aria-hidden
                    >
                      {r.letter}
                    </span>
                    <button
                      type="button"
                      aria-label={`Unpin ${r.pin.label}`}
                      onClick={() => unpinSite(r.id)}
                      className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-white hover:text-navy"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1.5 truncate text-sm font-semibold text-navy">{r.pin.label}</div>
                  <div className="truncate text-[11px] text-muted">
                    {r.pin.district}, {r.pin.state}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => {
              const lead = leaders.get(m.label) || [];
              return (
                <tr key={m.label} className="border-b border-dashed border-line/70 last:border-b-0">
                  <th scope="row" className="py-1.5 pl-3 pr-1 text-left font-normal text-muted sm:px-3">
                    {m.label}
                  </th>
                  {rows.map((r) => {
                    const v = r.catchment ? m.value(r.catchment, r) : null;
                    const best = lead.includes(r.id);
                    return (
                      <td
                        key={r.id}
                        className={cn("px-2 py-1.5 tabular text-navy transition sm:px-3", hoverId === r.id && "bg-mist/70")}
                      >
                        <span
                          className={cn(
                            "inline-block rounded-md",
                            best && "-mx-1.5 bg-invest-bg px-1.5 font-semibold text-invest"
                          )}
                        >
                          {r.catchment && v != null && Number.isFinite(v) ? m.show(v, r.catchment) : "—"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div
        className="grid shrink-0 gap-2 border-t border-line/70 px-3 py-2"
        style={{ gridTemplateColumns: `${isDesktop ? 120 : 80}px repeat(${rows.length}, 1fr)` }}
      >
        <span className="self-center text-[11px] text-muted">
        </span>
        {rows.map((r) => {
          const active = site && siteId(site) === r.id;
          return (
            <div key={r.id} className="flex flex-col gap-1.5">
              <Button
                variant={active ? "secondary" : "primary"}
                className={cn("w-full rounded-full px-2 text-xs", !active && "bg-navy hover:bg-navy-2")}
                aria-pressed={Boolean(active)}
                onClick={() => activateSite(r.id)}
              >
                {active ? "Active" : "Select"}
              </Button>
              <Link to={locationHref(r.pin)} className="text-center text-[11px] font-semibold text-leaf hover:underline">
                Feedstock & Location Intelligence
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      <MapStage className="-mx-4 -my-3 md:-mx-5 md:min-h-0 lg:-mx-5">
        <div className="absolute inset-0">
          <PointsMap
            points={points}
            rings={rings}
            highlightId={hoverId}
            onHover={setHoverId}
            focus={focus.length ? focus : undefined}
            focusKey={focusKey}
            maxZoom={10}
            inset={mapInset}
          />
        </div>
        {isDesktop ? board : null}
        {!rows.length ? (
          <div className="absolute inset-0 z-20 grid place-items-center p-4">
            <div className={cn("max-w-sm rounded-2xl p-5 text-center", glass)}>
              <MapPinned className="mx-auto h-6 w-6 text-leaf" />
              <h1 className="mt-2 font-display text-xl font-semibold text-navy">Compare Sites</h1>
              <div className="mt-4 flex justify-center gap-2">
                <Link to="/feedstock">
                  <Button variant="primary" className="rounded-full bg-navy hover:bg-navy-2">
                    Feedstock & Location Intelligence
                  </Button>
                </Link>
                <Link to="/scoring">
                  <Button variant="secondary" className="rounded-full">
                    Location Scoring
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        ) : null}
      </MapStage>
      {!isDesktop ? board : null}
    </div>
  );
}
