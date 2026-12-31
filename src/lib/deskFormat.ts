/** Display rules agreed for the desk: status order, names, units, and missing values. */

export type PlantStatus = "Functional" | "Commissioned" | "Under Construction" | "Yet to Start" | "Other";

export const STATUS_ORDER: PlantStatus[] = ["Functional", "Commissioned", "Under Construction", "Yet to Start", "Other"];

export function plantStatus(status: string | null | undefined): PlantStatus {
  const value = (status || "").trim().toLowerCase();
  if (!value) return "Other";
  if (/yet to start|not started|proposed/.test(value)) return "Yet to Start";
  if (/under construction|construction/.test(value)) return "Under Construction";
  if (/commission/.test(value)) return "Commissioned";
  if (/functional|operating|completed|operational/.test(value)) return "Functional";
  return "Other";
}

export function statusRank(status: string | null | undefined) {
  return STATUS_ORDER.indexOf(plantStatus(status));
}

export function isOperational(status: string | null | undefined) {
  const bucket = plantStatus(status);
  return bucket === "Functional" || bucket === "Commissioned";
}

export function isUnderConstruction(status: string | null | undefined) {
  return plantStatus(status) === "Under Construction";
}

export function countsTowardDemand(status: string | null | undefined, includeConstruction: boolean) {
  return isOperational(status) || (includeConstruction && isUnderConstruction(status));
}

const SMALL = new Set(["and", "of", "the", "for"]);

export function titleCase(value: string) {
  return value
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => (index > 0 && SMALL.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

/** Short registered name: Pvt. Ltd. / Ltd., without the former-name tail. */
export function shortName(value: string | null | undefined) {
  if (!value) return "—";
  let text = value.replace(/\s+/g, " ").trim();
  text = text.replace(/,?\s*formerly\b.*$/i, "");
  text = text.replace(/\bprivate\s+limited\b/gi, "Pvt. Ltd.");
  text = text.replace(/\bpvt\.?\s*ltd\.?\b/gi, "Pvt. Ltd.");
  text = text.replace(/\blimited\b/gi, "Ltd.");
  text = text.replace(/\bltd\b\.*/gi, "Ltd.");
  text = text.replace(/\bllp\b/gi, "LLP");
  const suffix = text.match(/(?:\sPvt\. Ltd\.|\sLtd\.|\sLLP)$/)?.[0] || "";
  const stem = suffix ? text.slice(0, -suffix.length) : text;
  const pretty = stem === stem.toUpperCase() || stem === stem.toLowerCase() ? titleCase(stem) : stem;
  return `${pretty}${suffix}` || "—";
}

export function ownerName(projectName: string | null | undefined, entityName: string | null | undefined) {
  const project = shortName(projectName);
  const entity = shortName(entityName);
  if (entity !== "—" && project !== "—" && entity !== project) return entity;
  return entity !== "—" ? entity : project;
}

export function dash(value: string | number | null | undefined) {
  if (value == null || value === "" || value === 0) return "—";
  return String(value);
}

/** Operating days behind every TPD to KTPA conversion, matching the plant model defaults. */
export const CBG_DAYS = 340;
export const PELLET_DAYS = 300;

/** Catchment radii offered on the desk, in kilometres. */
export const FEED_RADII = [25, 40, 50, 60, 75, 100, 125, 150, 175, 200];

export function tpdToKtpa(tpd: number | null | undefined, days = CBG_DAYS) {
  return ((tpd || 0) * days) / 1000;
}

export function ktpa(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) return "<0.01";
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return value.toLocaleString("en-IN", { maximumFractionDigits: digits });
}

export function withKtpa(value: number | null | undefined) {
  return `${ktpa(value)} KTPA`;
}

export function withTpd(value: number | null | undefined) {
  return `${ktpa(value)} TPD`;
}

/** Table cell: missing or zero quantities show as a dash. */
export function qty(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value) || value === 0) return "—";
  return ktpa(value);
}

export function km(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return Math.round(value).toLocaleString("en-IN");
}

export function feedLabel(label: string) {
  if (/rice|paddy/i.test(label)) return "Rice/Paddy Straw";
  return label;
}
