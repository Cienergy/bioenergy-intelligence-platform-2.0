import fs from "node:fs";

/**
 * Fills tehsil coverage outside the four states in the Agro-Residue sheet and
 * resolves the tehsil of each CBG plant and pellet unit.
 */

export function readCsv(file) {
  const [head, ...lines] = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  return lines.map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(cols.map((c, i) => [c, cells[i]]));
  });
}

const tok = (v) => String(v || "").toLowerCase().replace(/[^a-z]/g, "");
const stateTok = (v) => tok(String(v || "").replace(/&/g, "and"));
const key = (state, district) => `${stateTok(state)}|${tok(district)}`;
const words = (v) => String(v || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z]+/g, " ").trim();

/** Loose spelling key: Shikhoabad ~ Shikohabad, Barabanki ~ Bara Banki. */
function loose(v) {
  return tok(v)
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/w/g, "v")
    .replace(/ph/g, "f")
    .replace(/z/g, "j")
    .replace(/q/g, "k")
    .replace(/h/g, "")
    .replace(/(.)\1+/g, "$1");
}

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function similar(a, b) {
  const x = loose(a);
  const y = loose(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const len = Math.min(x.length, y.length);
  if (len < 6 || Math.abs(x.length - y.length) > 2) return false;
  return editDistance(x, y) <= (len >= 9 ? 2 : 1);
}

function km(lat1, lon1, lat2, lon2) {
  const dx = (lon2 - lon1) * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(lat2 - lat1, dx) * 111.2;
}

const DISTRICT_ALIASES = {
  ahmadabad: "ahmedabad",
  aravalli: "arvalli",
  dohad: "dahod",
  dang: "dangs",
  nellore: "sripottisriramulunellore",
  sasaramrohtas: "rohtas",
  kabeerdham: "kawardhakabirdham",
  north: "northdistt",
  south: "southdistt",
  southwest: "southwestdistt",
  gurgaon: "gurugram",
  bagalkot: "bagalkote",
  belgaum: "belagavi",
  mangaloredakshinakannada: "dakshinakannada",
  vijayapur: "vijayapura",
  jalor: "jalore",
  jagitial: "jagtial",
  jangoan: "jangaon",
  mahabubnagar: "mahbubnagar",
  lakhimpurkheri: "kheri",
  northparganas: "northparaganas",
  southparganas: "southparaganas",
  paschimmedinipur: "midnapurwest",
};

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);

/** District master rows from CBG_Location_shortlist. */
export function parseShortlist(rows) {
  const out = new Map();
  for (const r of rows.slice(3)) {
    if (!r?.[1] || !r?.[3]) continue;
    out.set(`${String(r[1]).trim()}|${tok(r[3])}`, {
      lat: r[5],
      lon: r[6],
      rice: num(r[27]),
      wheat: num(r[28]),
      mustard: num(r[29]),
      maize: num(r[30]),
      cane: num(r[31]),
      pressMud: num(r[32]),
      soybean: num(r[33]),
      ofmsw: num(r[34]),
      energyCrop: ["High", "Medium", "Low"].includes(r[41]) ? r[41] : null,
    });
  }
  return out;
}

// The app derives OFMSW as MSW × 0.5 × 0.7, so store the equivalent MSW.
const OFMSW_SHARE = 0.35;

/**
 * Tehsils for districts without Agro-Residue rows. District surplus is shared
 * across the district's tehsils in proportion to area.
 */
export function allocateTehsils(locations, districts, shortlist) {
  const byDistrict = new Map();
  for (const row of locations) {
    const k = key(row.state, row.district);
    if (!byDistrict.has(k)) byDistrict.set(k, []);
    byDistrict.get(k).push(row);
  }
  const out = [];
  for (const d of districts) {
    const rows = byDistrict.get(key(d.state, d.district));
    if (!rows) continue;
    const s = shortlist.get(`${d.stateCode}|${tok(rows[0].shortlist_district)}`) || {};
    const total = {
      riceT: (s.rice || num(d.riceSurplus)) * 1000,
      wheatT: (s.wheat || num(d.wheatSurplus)) * 1000,
      maizeT: (s.maize || num(d.maizeSurplus)) * 1000,
      mustardT: (s.mustard || 0) * 1000,
      sugarcaneT: (s.cane || 0) * 1000,
      soybeanT: (s.soybean || 0) * 1000,
    };
    const area = rows.reduce((sum, r) => sum + Number(r.area_km2), 0) || 1;
    for (const r of rows) {
      const share = Number(r.area_km2) / area;
      const crops = Object.fromEntries(Object.entries(total).map(([f, v]) => [f, Math.round(v * share)]));
      const totalSurplusT = Object.values(crops).reduce((a, b) => a + b, 0);
      out.push({
        state: d.state,
        district: d.district,
        taluka: r.tehsil,
        totalSurplusT,
        totalSurplusKtpa: totalSurplusT / 1000,
        cropProductionT: 0,
        sawdustT: 0,
        lat: Number(r.lat),
        lon: Number(r.lon),
        napierT: 0,
        mswT: Math.round(((s.ofmsw || 0) * 1000 * share) / OFMSW_SHARE),
        cottonT: 0,
        ...crops,
        pressMudT: Math.round((s.pressMud || 0) * 1000 * share),
        allocated: true,
      });
    }
  }
  return out;
}

const strip = (v) => String(v || "").replace(/\(.*?\)/g, " ").trim();
const inner = (v) => (String(v || "").match(/\(([^)]+)\)/) || [])[1] || "";

function nameVariants(name) {
  const list = [name, strip(name)];
  const alt = inner(name);
  if (tok(alt).length > 3 && !/^(rural|urban|east|west|north|south)$/i.test(alt)) list.push(alt);
  return [...new Set(list.filter((v) => tok(v)))];
}

const STOP = new Set(["nagar", "road", "mandal", "sadar", "green", "rani", "bali", "city", "town", "east", "west", "north", "south", "rural", "urban", "central", "ghat", "kot", "mahal", "bazar", "bazaar", "energy", "power", "plant", "sugar", "bio", "gas"]);

export function buildResolver({ talukas, districts, blockMap }) {
  const tehsils = new Map();
  const byState = new Map();
  for (const t of talukas) {
    const k = key(t.state, t.district);
    if (!tehsils.has(k)) tehsils.set(k, []);
    tehsils.get(k).push(t);
    const s = stateTok(t.state);
    if (!byState.has(s)) byState.set(s, []);
    byState.get(s).push(t);
  }
  const blocks = new Map();
  for (const b of blockMap) {
    const k = key(b.state, b.district);
    if (!blocks.has(k)) blocks.set(k, []);
    blocks.get(k).push({ ...b, lat: Number(b.lat), lon: Number(b.lon) });
  }
  const districtByKey = new Map(districts.map((d) => [key(d.state, d.district), d]));

  function district(state, name) {
    if (!name) return null;
    const hit = districtByKey.get(key(state, name));
    if (hit) return hit;
    const alias = DISTRICT_ALIASES[tok(name)];
    return alias ? districtByKey.get(`${stateTok(state)}|${alias}`) || null : null;
  }

  function poolFor(state, name) {
    const k = key(state, name);
    if (tehsils.has(k)) return k;
    const d = district(state, name);
    if (!d) return k;
    const dk = key(d.state, d.district);
    if (tehsils.has(dk)) return dk;
    for (const [alias, target] of Object.entries(DISTRICT_ALIASES)) {
      const ak = `${stateTok(state)}|${alias}`;
      if (target === tok(d.district) && tehsils.has(ak)) return ak;
    }
    return dk;
  }

  /** Match a recorded block or tehsil name inside one district. */
  function matchName(k, name) {
    const pool = tehsils.get(k) || [];
    const bl = blocks.get(k) || [];
    const wanted = nameVariants(name);
    const exact = (other) => nameVariants(other).some((o) => wanted.some((w) => tok(o) === tok(w)));
    const near = (other) => nameVariants(other).some((o) => wanted.some((w) => similar(o, w)));
    const fromBlock = (b) => ({ taluka: b.block, lat: b.lat, lon: b.lon });
    for (const test of [exact, near]) {
      const t = pool.find((row) => test(row.taluka));
      if (t) return { ...t, tehsilName: t.taluka };
      const b = bl.find((row) => test(row.block));
      if (b) return fromBlock(b);
    }
    // "Jalandhar-East", "Bagaha-I", "Vadodara (City and Rural)"
    const stem = words(strip(name)).replace(/\s(i+|iv|east|west|north|south|rural|urban|city|sadar|block|\d+)$/, "");
    const t = pool.find((row) => words(strip(row.taluka)).replace(/\s(rural|urban|city|sadar)$/, "") === stem);
    return t || null;
  }

  function findInText(k, text, { allowDistrictName, fuzzy }) {
    const pool = tehsils.get(k) || [];
    const bl = blocks.get(k) || [];
    const tokens = words(text).split(" ").filter(Boolean);
    if (!pool.length || !tokens.length) return null;
    const districtName = k.split("|")[1];
    const candidates = [
      ...pool.map((t) => ({ name: t.taluka, hit: t })),
      ...bl.map((b) => ({ name: b.block, hit: { taluka: b.block, lat: b.lat, lon: b.lon } })),
    ];
    const found = [];
    for (const c of candidates) {
      for (const variant of nameVariants(c.name)) {
        const v = tok(variant);
        if (v.length < 4 || STOP.has(v)) continue;
        const isDistrict = v === districtName || similar(v, districtName) || districtName.includes(v) || v.includes(districtName) ||
          (districtName === "kheri" && v === "lakhimpur");
        if (isDistrict && !allowDistrictName) continue;
        const span = words(variant).split(" ").length;
        for (let i = 0; i < tokens.length; i++) {
          for (const len of new Set([span, 1])) {
            const gram = tokens.slice(i, i + len).join("");
            const before = tokens[i - 1] || "";
            const after = tokens[i + len] || "";
            const after2 = tokens[i + len + 1] || "";
            const tagged = /^(tehsil|tahsil|tehsil|tal|taluka|taluk|taluqa|teh|mandal|mandalam|block|tq)$/.test(before) ||
              /^(tehsil|tahsil|taluka|taluk|taluqa|mandal|mandalam|block)$/.test(after);
            if (/^(dist|distt|district|zilla|jilla)$/.test(before)) continue;
            if (!tagged && /^(dist|distt|district)$/.test(after)) continue;
            if (after === "road" || after === "rd" || after === "highway" || (after2 === "road" && !tagged)) continue;
            const same = gram === v;
            if (!same && !(fuzzy && len === span && v.length >= 7 && gram[0] === v[0] && similar(gram, v))) continue;
            if (!same && editDistance(loose(gram), loose(v)) > 1 && !tagged) continue;
            const score = (tagged ? 100 : 0) + (same ? 20 : 0) + (isDistrict ? -50 : 0) + v.length;
            found.push({ score, hit: c.hit });
          }
        }
      }
    }
    found.sort((a, b) => b.score - a.score);
    const best = found[0];
    if (!best) return null;
    // A bare district name does not single out one of several numbered tehsils.
    if (best.score < 0 && found.some((f) => f.hit.taluka !== best.hit.taluka && f.score === best.score)) return null;
    return best.hit;
  }

  function nearest(state, name, lat, lon, maxKm = 30) {
    const pool = tehsils.get(poolFor(state, name)) || byState.get(stateTok(state)) || talukas;
    let best = null;
    let bestKm = maxKm;
    for (const t of pool) {
      const d = km(lat, lon, t.lat, t.lon);
      if (d <= bestKm) {
        best = t;
        bestKm = d;
      }
    }
    return best;
  }

  /** A recorded tehsil that has since moved to a neighbouring district. */
  function findInState(state, name, d) {
    if (d?.lat == null) return null;
    return (byState.get(stateTok(state)) || []).find((t) => tok(t.taluka) === tok(name) && km(d.lat, d.lon, t.lat, t.lon) < 120) || null;
  }

  return { findInState, district, poolFor, matchName, findInText, nearest, tehsils };
}

export function resolvePlant(plant, extra, resolver, overrides) {
  const d = resolver.district(plant.state, plant.district) || resolver.district(plant.state, extra?.district);
  const out = { ...plant };
  if (d && tok(d.district) !== tok(plant.district) && !resolver.tehsils.has(key(plant.state, plant.district))) {
    out.district = d.district;
  }
  const k = resolver.poolFor(plant.state, out.district);
  const pool = resolver.tehsils.get(k) || [];
  const place = (hit, basis) => {
    out.block = hit.taluka;
    out.tehsilLat = Math.round(hit.lat * 1e4) / 1e4;
    out.tehsilLon = Math.round(hit.lon * 1e4) / 1e4;
    if (basis) out.tehsilBasis = basis;
    return out;
  };

  if (plant.block) {
    const hit = resolver.matchName(k, plant.block) || resolver.findInState(plant.state, plant.block, d);
    if (hit) return place({ ...hit, taluka: hit.tehsilName || plant.block });
  } else if (pool.length) {
    const locality = [extra?.village, extra?.gp, plant.address].filter(Boolean).join(", ").replace(/\(\d+\s*\)/g, "");
    const fromAddress = locality && resolver.findInText(k, locality, { allowDistrictName: false, fuzzy: true });
    if (fromAddress) return place(fromAddress, "address");
    const o = overrides.get(String(plant.projectId));
    if (o) return place({ taluka: o.tehsil, lat: Number(o.lat), lon: Number(o.lon) }, o.basis);
    const fromName = resolver.findInText(k, plant.plantName, { allowDistrictName: false, fuzzy: true });
    if (fromName) return place(fromName, "name");
    const fallback = locality && resolver.findInText(k, locality, { allowDistrictName: true, fuzzy: false });
    if (fallback) return place(fallback, "address");
    if (pool.length === 1) return place(pool[0], "single");
  }
  if (d?.lat != null && d.lon != null) {
    out.tehsilLat = Math.round(d.lat * 1e4) / 1e4;
    out.tehsilLon = Math.round(d.lon * 1e4) / 1e4;
    out.tehsilBasis = "district";
  }
  return out;
}

export function resolvePellet(unit, resolver) {
  if (unit.taluka) return unit;
  const k = resolver.poolFor(unit.state, unit.district);
  const text = [unit.place, unit.address].filter(Boolean).join(", ");
  const hit =
    (text && resolver.findInText(k, text, { allowDistrictName: true, fuzzy: true })) ||
    (unit.lat != null && unit.lon != null ? resolver.nearest(unit.state, unit.district, unit.lat, unit.lon) : null) ||
    resolver.findInText(k, unit.company, { allowDistrictName: false, fuzzy: false });
  return hit ? { ...unit, taluka: hit.taluka } : unit;
}
