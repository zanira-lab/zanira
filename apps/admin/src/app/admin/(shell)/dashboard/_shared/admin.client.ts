// apps/admin/src/app/admin/(shell)/dashboard/_shared/admin.client.ts

export function qsp(params: Record<string, unknown>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const s = String(v);
    if (!s.trim()) continue;
    sp.set(k, s);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export type ApiErrorShape = {
  error?: string;
  message?: string;
  code?: string;
  requestId?: string;
};

function safeText(e: unknown) {
  if (e instanceof Error) return e.message;
  return String(e ?? "unknown error");
}

async function parseMaybeJson(res: Response) {
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) return res.json();
  const txt = await res.text();
  // try JSON if server forgot content-type
  try {
    return JSON.parse(txt);
  } catch {
    return { message: txt };
  }
}

/**
 * apiGet - secure defaults for admin UI:
 * - credentials included (cookie auth)
 * - no caching (dashboard live data)
 * - throws with meaningful message on errors
 */
export async function apiGet<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      "accept": "application/json",
    },
  });

  if (res.ok) return (await parseMaybeJson(res)) as T;

  const body = (await parseMaybeJson(res)) as ApiErrorShape;
  const msg =
    body?.message ||
    body?.error ||
    `Request failed (${res.status})`;

  throw new Error(msg);
}

/**
 * apiPost - same style as apiGet, but POST json body.
 */
export async function apiPost<T>(url: string, body?: unknown, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    ...init,
    headers: {
      "content-type": "application/json",
      "accept": "application/json",
      ...(init?.headers ?? {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (res.ok) return (await parseMaybeJson(res)) as T;

  const data = (await parseMaybeJson(res)) as ApiErrorShape;
  const msg =
    data?.message ||
    data?.error ||
    `Request failed (${res.status})`;

  throw new Error(msg);
}

/**
 * Small helper: non-throwing wrapper for dashboards
 */
export async function safe<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: safeText(e) };
  }
}
