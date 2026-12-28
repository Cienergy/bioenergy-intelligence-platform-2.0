/**
 * GET /api/data?file=bootstrap|dataset|summary — the desk dataset.
 */
import { gzipSync } from "node:zlib";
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
const gzipCache = new Map();

function sendJson(req, res, status, body, cacheControl) {
  const raw = Buffer.from(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", cacheControl);
  res.setHeader("Vary", "Accept-Encoding");
  const accept = String(req.headers?.["accept-encoding"] || "");
  if (raw.length > 1024 && accept.includes("gzip")) {
    let packed = gzipCache.get(body);
    if (!packed) {
      packed = gzipSync(raw);
      gzipCache.set(body, packed);
    }
    res.setHeader("Content-Encoding", "gzip");
    res.end(packed);
    return;
  }
  res.end(raw);
}

function json(req, res, status, body) {
  sendJson(req, res, status, JSON.stringify(body), "no-store");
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
    return sendJson(req, res, 200, publicSummary(), "public, max-age=3600");
  }
  const body = FILES[file];
  if (!body) return json(req, res, 400, { ok: false, error: "file must be summary, bootstrap or dataset" });
  return sendJson(req, res, 200, body, "private, max-age=300");
}

export default handler;

export async function dataHandler(req, res) {
  return handler(req, res);
}
