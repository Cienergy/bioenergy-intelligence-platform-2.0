import type { District, Plant, Taluka } from "./types";
import { matchesState, normalizeStateName } from "./types";
import { haversineKm } from "./utils";

export type PlacedPoint = {
  lat: number;
  lon: number;
  distanceKm: number;
  basis: "plant" | "tehsil" | "district";
};

function token(value: string | null | undefined) {
  return (value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** CBG rows usually have no coordinates. Place them on the named tehsil, then the district centroid. */
export function placePlant(
  plant: Plant,
  center: { lat: number; lon: number },
  talukas: Taluka[],
  districts: District[]
): PlacedPoint | null {
  if (plant.lat != null && plant.lon != null) {
    return {
      lat: plant.lat,
      lon: plant.lon,
      distanceKm: haversineKm(center, { lat: plant.lat, lon: plant.lon }),
      basis: "plant",
    };
  }

  const block = token(plant.block);
  if (block) {
    const tehsil = talukas.find(
      (row) =>
        matchesState(row.state, plant.state) &&
        token(row.district) === token(plant.district) &&
        token(row.taluka) === block &&
        row.lat != null &&
        row.lon != null
    );
    if (tehsil?.lat != null && tehsil.lon != null) {
      return {
        lat: tehsil.lat,
        lon: tehsil.lon,
        distanceKm: haversineKm(center, { lat: tehsil.lat, lon: tehsil.lon }),
        basis: "tehsil",
      };
    }
  }

  const district = districts.find(
    (row) => matchesState(row.state, plant.state) && token(row.district) === token(plant.district)
  );
  if (district?.lat != null && district.lon != null) {
    return {
      lat: district.lat,
      lon: district.lon,
      distanceKm: haversineKm(center, { lat: district.lat, lon: district.lon }),
      basis: "district",
    };
  }

  void normalizeStateName;
  return null;
}
