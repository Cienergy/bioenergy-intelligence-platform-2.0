import routeFile from "../data/pipeline-routes.json";

type RouteFile = {
  features: { properties?: { name?: string }; geometry: { coordinates: [number, number][][] } }[];
};

const ROUTES = new Map<string, [number, number][][]>();
for (const feature of (routeFile as unknown as RouteFile).features || []) {
  if (feature.properties?.name) ROUTES.set(feature.properties.name, feature.geometry.coordinates);
}

export function pipelineRoute(name: string | null | undefined) {
  if (!name) return null;
  return ROUTES.get(name) || null;
}

function segmentKm(lat: number, lon: number, a: [number, number], b: [number, number]) {
  const latRad = (lat * Math.PI) / 180;
  const ax = (a[0] - lon) * Math.cos(latRad) * 111.32;
  const ay = (a[1] - lat) * 110.57;
  const bx = (b[0] - lon) * Math.cos(latRad) * 111.32;
  const by = (b[1] - lat) * 110.57;
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, (-ax * dx - ay * dy) / length));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Straight-line distance from a point to the nearest point on a pipeline route. */
export function distanceToLinesKm(lat: number, lon: number, lines: [number, number][][]) {
  let best = Infinity;
  for (const line of lines) {
    if (line.length === 1) {
      best = Math.min(best, segmentKm(lat, lon, line[0], line[0]));
      continue;
    }
    for (let i = 1; i < line.length; i++) best = Math.min(best, segmentKm(lat, lon, line[i - 1], line[i]));
  }
  return Number.isFinite(best) ? best : null;
}

/**
 * Distance from a site to a named pipeline, measured on the traced route.
 * Falls back to the workbook figure only when that pipeline has no traced route.
 */
export function distanceToPipelineKm(
  point: { lat: number; lon: number },
  pipelineName: string | null | undefined,
  fallbackKm: number | null | undefined = null
) {
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return fallbackKm ?? null;
  const lines = pipelineRoute(pipelineName);
  if (lines) return distanceToLinesKm(point.lat, point.lon, lines);
  return fallbackKm ?? null;
}

/** Distance to the closest traced pipeline, or the named-pipeline fallback when no route is traced. */
export function nearestPipelineKm(
  point: { lat: number; lon: number },
  pipelineName?: string | null,
  fallbackKm: number | null | undefined = null
) {
  const nearest = nearestPipeline(point.lat, point.lon);
  if (nearest) return nearest.km;
  return distanceToPipelineKm(point, pipelineName, fallbackKm);
}

/** Closest traced pipeline to a location, and the distance to it. */
export function nearestPipeline(lat: number, lon: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best: { name: string; km: number } | null = null;
  for (const [name, lines] of ROUTES) {
    const km = distanceToLinesKm(lat, lon, lines);
    if (km == null) continue;
    if (!best || km < best.km) best = { name, km };
  }
  return best;
}

export function districtPipelineKm(district: {
  lat?: number | null;
  lon?: number | null;
  pipelineName: string | null;
  pipelineDistanceKm: number | null;
}) {
  if (district.lat == null || district.lon == null) return district.pipelineDistanceKm ?? null;
  return distanceToPipelineKm({ lat: district.lat, lon: district.lon }, district.pipelineName, district.pipelineDistanceKm);
}
