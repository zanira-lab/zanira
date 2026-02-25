// apps/api/src/audit/audit.redact.ts

const SENSITIVE_KEYS = new Set(
  [
    "password",
    "passwordhash",
    "token",
    "accesstoken",
    "refreshtoken",
    "otp",
    "code",
    "totp",
    "totpsecret",
    "totpsecretenc",
    "secret",
    "authorization",
    "cookie",
    "set-cookie",
    "session",
    "sessionid",
    "apikey",
    "api_key",
    "x-api-key",
  ].map((k) => k.toLowerCase()),
);

function normKey(k: string) {
  return String(k ?? "").trim().toLowerCase();
}

function looksSensitiveString(s: string) {
  const v = s.trim();
  if (/^bearer\s+[a-z0-9\-._~+/]+=*$/i.test(v)) return true;
  if (/^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(v)) return true; // JWT-ish
  if (v.length >= 80 && /^[A-Za-z0-9\-._~+/=]+$/.test(v)) return true; // long token-ish
  return false;
}

type Opts = {
  maxDepth: number;
  maxNodes: number;
  maxArray: number;
  maxString: number;
  maxKeys: number;
};

const DEFAULTS: Opts = {
  maxDepth: 6,
  maxNodes: 2000,
  maxArray: 200,
  maxString: 2000,
  maxKeys: 200,
};

export function redactAuditMeta(input: unknown, opts?: Partial<Opts>): unknown {
  const o: Opts = { ...DEFAULTS, ...(opts ?? {}) };
  if (input == null) return input;

  const seen = new WeakSet<object>();
  let nodes = 0;

  const walk = (v: any, depth: number): any => {
    nodes++;
    if (nodes > o.maxNodes) return "[truncated:node_limit]";
    if (v == null) return v;

    const t = typeof v;

    if (t === "string") {
      const s = v.length > o.maxString ? v.slice(0, o.maxString) + "…[truncated]" : v;
      return looksSensitiveString(s) ? "[redacted]" : s;
    }
    if (t === "number" || t === "boolean") return v;

    if (v instanceof Date) return v.toISOString();
    if (Buffer.isBuffer(v)) return `[buffer:${v.length}]`;

    if (Array.isArray(v)) {
      if (depth >= o.maxDepth) return "[truncated:depth]";
      const out: any[] = [];
      const n = Math.min(v.length, o.maxArray);
      for (let i = 0; i < n; i++) out.push(walk(v[i], depth + 1));
      if (v.length > n) out.push(`[truncated:array:${v.length - n}]`);
      return out;
    }

    if (typeof v === "object") {
      if (seen.has(v)) return "[circular]";
      seen.add(v);

      if (depth >= o.maxDepth) return "[truncated:depth]";

      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) {
        const name = v?.constructor?.name ?? "Object";
        return `[object:${name}]`;
      }

      const entries = Object.entries(v);
      const out: Record<string, any> = {};

      const limit = Math.min(entries.length, o.maxKeys);
      for (let i = 0; i < limit; i++) {
        const [kRaw, val] = entries[i];
        const k = normKey(kRaw);

        if (SENSITIVE_KEYS.has(k)) {
          out[kRaw] = "[redacted]";
          continue;
        }

        if (
          k.includes("token") ||
          k.includes("secret") ||
          k.includes("password") ||
          k.includes("authorization") ||
          k.includes("cookie") ||
          k.includes("session") ||
          k.includes("apikey") ||
          k.includes("api_key")
        ) {
          out[kRaw] = "[redacted]";
          continue;
        }

        out[kRaw] = walk(val, depth + 1);
      }

      if (entries.length > limit) out["__truncated_keys__"] = entries.length - limit;
      return out;
    }

    try {
      return String(v);
    } catch {
      return "[unserializable]";
    }
  };

  return walk(input, 0);
}
