const SENSITIVE_KEYS = new Set([
  "password",
  "passwordHash",
  "hash",
  "token",
  "accessToken",
  "refreshToken",
  "otp",
  "code",
  "totp",
  "totpSecret",
  "totpSecretEnc",
  "secret",
  "authorization",
  "cookie",
  "set-cookie",
]);

export function redactSecrets(input: unknown): unknown {
  if (input == null) return input;

  const seen = new WeakSet<object>();

  const walk = (v: any): any => {
    if (v == null) return v;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(walk);

    if (typeof v === "object") {
      if (seen.has(v)) return "[circular]";
      seen.add(v);

      const out: Record<string, any> = {};
      for (const [k, val] of Object.entries(v)) {
        if (SENSITIVE_KEYS.has(k.toLowerCase())) out[k] = "[redacted]";
        else out[k] = walk(val);
      }
      return out;
    }
    return String(v);
  };

  return walk(input);
}
