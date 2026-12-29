import type { Plant } from "./types";
import { haversineKm } from "./utils";

export type PlacedPoint = {
  lat: number;
  lon: number;
  distanceKm: number;
  basis: "plant" | "tehsil" | "district";
};

/** CBG rows usually have no coordinates. The data build resolves each one to its tehsil, then the district centroid. */
export function placePlant(plant: Plant, center: { lat: number; lon: number }): PlacedPoint | null {
  if (plant.lat != null && plant.lon != null) {
    return { lat: plant.lat, lon: plant.lon, distanceKm: haversineKm(center, { lat: plant.lat, lon: plant.lon }), basis: "plant" };
  }
  if (plant.tehsilLat == null || plant.tehsilLon == null) return null;
  return {
    lat: plant.tehsilLat,
    lon: plant.tehsilLon,
    distanceKm: haversineKm(center, { lat: plant.tehsilLat, lon: plant.tehsilLon }),
    basis: plant.tehsilBasis === "district" ? "district" : "tehsil",
  };
}
