/**
 * GET /api/data?file=bootstrap|dataset|summary — the desk dataset.
 */
import BOOTSTRAP_JSON from "../server/data/bootstrap.js";
import DATASET_JSON from "../server/data/dataset.js";

const FILES = { bootstrap: BOOTSTRAP_JSON, dataset: DATASET_JSON };
const SUMMARY_KEYS = [
  "stateCount",
  "districtCount",
  "talukaCount",
  "plantCount",
  "pelletUnitCount",
  "gaCount",
  "sugarMillCount",
  "sawmillCount",
];
let summary = null;

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function publicSummary() {
  if (!summary) {
    const meta = JSON.parse(BOOTSTRAP_JSON).meta || {};
    summary = JSON.stringify({ meta: Object.fromEntries(SUMMARY_KEYS.map((key) => [key, meta[key] ?? null])) });
  }
  return summary;
}

async function handler(req, res) {
  const url = new URL(req.url || "", "http://local");
  const file = url.searchParams.get("file") || "";
  if (file === "summary") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.end(publicSummary());
  }
  const body = FILES[file];
  if (!body) return json(res, 400, { ok: false, error: "file must be summary, bootstrap or dataset" });
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "private, no-store");
  res.end(body);
}

export default handler;

export async function dataHandler(req, res) {
  return handler(req, res);
}
