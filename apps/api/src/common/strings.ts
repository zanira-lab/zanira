export function normalizeEmail(email: string) {
  return String(email ?? "").trim().toLowerCase();
}

export function safeKeyPart(s: string, max = 128) {
  const v = String(s ?? "").trim();
  if (!v) return "";
  if (v.length > max) return v.slice(0, max);
  return v;
}
