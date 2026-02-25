// apps/api/src/audit/audit.scrub.ts
// High-security audit meta redaction:
// - Case-insensitive key redaction
// - Pattern redaction for tokens/JWT/Bearer/API keys
// - Depth + node + string length limits to prevent DoS / DB bloat
// - Circular reference protection

const SENSITIVE_KEYS = new Set(
  [
    "password",
    "passwordhash",
    "pass",
    "pwd",

    "token",
    "accesstoken",
    "refreshtoken",
    "idtoken",
    "jwttoken",

    "otp",
    "code",
    "totp",
    "totpsecret",
    "totpsecretenc",
    "recoverycode",
    "recoverycodes",

    "secret",
    "clientsecret",
    "apikey",
    "api_key",
    "x-api-key",

    "authorization",
    "cookie",
    "set-cookie",
    "session",
    "sessionid",
    "sid",

    "csrf",
    "csrftoken",
    "xsrf",
    "xsrftoken",

    "privatekey",
    "publickey",
    "signature",
  ].map((k) => k.toLowerCase()),
);

type ScrubOptions = {
  maxDepth: number;
  maxNodes: number;
  maxArray: number;
  maxString: number;
  maxKeysPerObject: number;
};

const DEFAULTS: ScrubOptions = {
  maxDepth: 6,
  maxNodes: 2000,
  maxArray: 200,
  maxString: 2000,
  maxKeysPerObject: 200,
};

function isPlainObject(v: any) {
  if (v === null || typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function truncString(s: string, max: number) {
  if (s.length <= max) return s;
  return s.slice(0, max) + "…[truncated]";
}

// Detect common secret-like strings (even if the key isn't sensitive)
function looksSensitiveString(s: string) {
  const v = s.trim();

  // Bearer tokens
  if (/^bearer\s+[a-z0-9\-._~+/]+=*$/i.test(v)) return true;

  // JWT: header.payload.signature (base64url-ish)
  if (/^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(v)) return true;

  // Very long random/secret-ish strings (API keys, tokens)
  if (v.length >= 80 && /^[A-Za-z0-9\-._~+/=]+$/.test(v)) return true;

  return false;
}

function normalizeKey(k: string) {
  return String(k ?? "").trim().toLowerCase();
}

export function redactAuditMeta(input: unknown, opts?: Partial<ScrubOptions>): unknown {
  const o: ScrubOptions = { ...DEFAULTS, ...(opts ?? {}) };
  if (input == null) return input;

  const seen = new WeakSet<object>();
  let nodes = 0;

  const walk = (v: any, depth: number): any => {
    nodes++;
    if (nodes > o.maxNodes) return "[truncated:node_limit]";

    if (v == null) return v;

    const t = typeof v;

    if (t === "string") {
      const s = truncString(v, o.maxString);
      if (looksSensitiveString(s)) return "[redacted]";
      return s;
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

      // Only serialize plain objects safely; for class instances, serialize minimally
      if (!isPlainObject(v)) {
        // best-effort safe representation without dumping internals
        const name = v?.constructor?.name ?? "Object";
        return `[object:${name}]`;
      }

      const entries = Object.entries(v);
      const out: Record<string, any> = {};

      const limit = Math.min(entries.length, o.maxKeysPerObject);
      for (let i = 0; i < limit; i++) {
        const [kRaw, val] = entries[i];
        const k = normalizeKey(kRaw);

        if (SENSITIVE_KEYS.has(k)) {
          out[kRaw] = "[redacted]";
          continue;
        }

        // Extra: redact if key *contains* sensitive substrings (common in headers)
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

      if (entries.length > limit) {
        out["__truncated_keys__"] = entries.length - limit;
      }

      return out;
    }

    // bigint/symbol/function/unknown
    try {
      return truncString(String(v), o.maxString);
    } catch {
      return "[unserializable]";
    }
  };

  return walk(input, 0);
}
