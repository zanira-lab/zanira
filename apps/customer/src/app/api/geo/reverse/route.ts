import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseNum(v: string | null) {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function json(resBody: any, init?: ResponseInit) {
  const res = NextResponse.json(resBody, init);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.headers.set("Cache-Control", "private, max-age=60"); // 60s client cache
  return res;
}

/**
 * Basic in-memory rate limit (per server instance).
 * For stronger production: Redis.
 */
const RL_WINDOW_MS = 60_000;
const RL_MAX = 30; // 30 req/min per IP
const rlMap = new Map<string, { count: number; resetAt: number }>();

function rateLimitKey(req: NextRequest) {
  const xff = req.headers.get("x-forwarded-for") || "";
  const ip = xff.split(",")[0]?.trim() || "local";
  return ip;
}

function checkRateLimit(key: string) {
  const now = Date.now();
  const cur = rlMap.get(key);
  if (!cur || now >= cur.resetAt) {
    rlMap.set(key, { count: 1, resetAt: now + RL_WINDOW_MS });
    return { ok: true, remaining: RL_MAX - 1, resetAt: now + RL_WINDOW_MS };
  }
  if (cur.count >= RL_MAX) return { ok: false, remaining: 0, resetAt: cur.resetAt };
  cur.count += 1;
  rlMap.set(key, cur);
  return { ok: true, remaining: RL_MAX - cur.count, resetAt: cur.resetAt };
}

/**
 * Cache by rounded coordinates (privacy + efficiency)
 * 3 decimals ≈ ~110m precision
 */
const cache = new Map<string, { expiresAt: number; value: any }>();
const CACHE_TTL_MS = 5 * 60_000;

function cacheKey(lat: number, lon: number) {
  const rLat = Math.round(lat * 1000) / 1000;
  const rLon = Math.round(lon * 1000) / 1000;
  return `${rLat},${rLon}`;
}

function getCached(key: string) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function setCached(key: string, value: any) {
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

function buildDisplay(addr: any) {
  const city =
    addr.city || addr.town || addr.village || addr.hamlet || addr.municipality || "";
  const state = addr.state || addr.region || "";
  const postcode = addr.postcode || "";
  const country = addr.country || "";

  const parts = [city, state, postcode].filter(Boolean).join(" ");
  return {
    city,
    state,
    postcode,
    country,
    display: parts ? `${parts}${country ? `, ${country}` : ""}` : country || "Unknown location",
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timeout);
  }
}

async function getTimezoneFromTimeApi(lat: number, lon: number, acceptLang: string) {
  // TimeAPI base URL is documented as https://www.timeapi.io/api :contentReference[oaicite:3]{index=3}
  const base = process.env.TIMEAPI_BASE_URL || "https://www.timeapi.io/api";
  const url =
    `${base}/TimeZone/coordinate?latitude=${encodeURIComponent(String(lat))}` +
    `&longitude=${encodeURIComponent(String(lon))}`;

  // TimeAPI returns a TimeZoneData with "timeZone" field :contentReference[oaicite:4]{index=4}
  const r = await fetchWithTimeout(
    url,
    {
      method: "GET",
      headers: {
        "Accept-Language": acceptLang || "en",
        "User-Agent":
          process.env.TIMEAPI_USER_AGENT || "ZaniraCustomerApp/1.0 (timezone)",
      },
      cache: "no-store",
    },
    4500
  );

  if (!r.ok) return undefined;
  const data = await r.json().catch(() => null);
  const tz = data?.timeZone;
  return typeof tz === "string" && tz.length > 0 ? tz : undefined;
}

export async function GET(req: NextRequest) {
  // ---- Rate limit ----
  const key = rateLimitKey(req);
  const rl = checkRateLimit(key);
  if (!rl.ok) {
    const res = json({ message: "Too many requests. Please try again soon." }, { status: 429 });
    res.headers.set("Retry-After", String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
    return res;
  }

  const { searchParams } = new URL(req.url);
  const lat = parseNum(searchParams.get("lat"));
  const lon = parseNum(searchParams.get("lon"));

  if (lat === null || lon === null) {
    return json({ message: "Missing or invalid lat/lon" }, { status: 400 });
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return json({ message: "lat/lon out of range" }, { status: 400 });
  }

  const roundedLat = Math.round(lat * 1000) / 1000;
  const roundedLon = Math.round(lon * 1000) / 1000;

  // ---- Cache ----
  const cKey = cacheKey(lat, lon);
  const cached = getCached(cKey);
  if (cached) return json(cached);

  const UA =
    process.env.NOMINATIM_USER_AGENT ||
    "ZaniraCustomerApp/1.0 (contact: support@zanira.com)";

  const acceptLang = req.headers.get("accept-language") || "en";

  // ---- Reverse geocode (Nominatim) ----
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lon));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");

  try {
    const r = await fetchWithTimeout(
      url.toString(),
      {
        method: "GET",
        headers: {
          "User-Agent": UA,
          "Accept-Language": acceptLang,
        },
        cache: "no-store",
      },
      7000
    );

    if (!r.ok) return json({ message: "Reverse geocode failed" }, { status: 502 });

    const data = await r.json().catch(() => null);
    if (!data) return json({ message: "Reverse geocode invalid response" }, { status: 502 });

    const addr = data.address || {};
    const out = buildDisplay(addr);

    // ---- Timezone (TimeAPI - free) ----
    // Best-effort: if TimeAPI fails, we still return location.
    let timezone: string | undefined = undefined;
    try {
      timezone = await getTimezoneFromTimeApi(roundedLat, roundedLon, acceptLang);
    } catch {
      timezone = undefined;
    }

    const payload = {
      line2: out.display,
      city: out.city,
      state: out.state,
      postcode: out.postcode,
      country: out.country,
      timezone, // IANA timezone string (e.g., "America/New_York")
      source: "nominatim+timeapi",
      lat: roundedLat,
      lon: roundedLon,
    };

    setCached(cKey, payload);
    return json(payload);
  } catch {
    return json({ message: "Reverse geocode timeout/unavailable" }, { status: 504 });
  }
}
