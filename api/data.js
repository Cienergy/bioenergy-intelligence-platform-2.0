/**
 * GET /api/data?file=bootstrap|dataset|summary — the desk dataset.
 * Bootstrap and dataset are served only to a signed-in viewer.
 */
import { gzipSync } from "node:zlib";
import { deskViewer } from "../server/session.js";
import { nodeRequest } from "../server/webHandler.js";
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

function packedBody(body, accept) {
  const raw = Buffer.from(body);
  if (raw.length <= 1024 || !String(accept || "").includes("gzip")) {
    return { bytes: raw, gzip: false };
  }
  let packed = gzipCache.get(body);
  if (!packed) {
    packed = gzipSync(raw);
    gzipCache.set(body, packed);
  }
  return { bytes: packed, gzip: true };
}

async function payloadFor(file, signedIn) {
  if (file === "summary") {
    return { status: 200, body: publicSummary(), cache: "public, max-age=3600" };
  }
  if (!signedIn) {
    return { status: 401, body: JSON.stringify({ ok: false, error: "Sign in to open the desk." }), cache: "private, no-store" };
  }
  const body = FILES[file];
  if (!body) {
    return { status: 400, body: JSON.stringify({ ok: false, error: "file must be summary, bootstrap or dataset" }), cache: "no-store" };
  }
  return { status: 200, body, cache: "private, no-store" };
}

async function handler(req, res) {
  const url = new URL(req.url || "", "http://local");
  const file = url.searchParams.get("file") || "";
  const payload = await payloadFor(file, Boolean(await deskViewer(req)));
  if (payload.status !== 200) return json(req, res, payload.status, JSON.parse(payload.body));
  return sendJson(req, res, 200, payload.body, payload.cache);
}

export async function GET(request) {
  const file = new URL(request.url).searchParams.get("file") || "";
  const payload = await payloadFor(file, Boolean(await deskViewer(nodeRequest(request))));
  const packed = packedBody(payload.body, request.headers.get("accept-encoding"));
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": payload.cache,
    Vary: "Accept-Encoding",
  };
  if (packed.gzip) headers["Content-Encoding"] = "gzip";
  return new Response(packed.bytes, { status: payload.status, headers });
}

export default handler;

export async function dataHandler(req, res) {
  return handler(req, res);
}
