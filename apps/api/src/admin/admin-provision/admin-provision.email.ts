function slugPart(s: string) {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, ".")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.+/g, ".");
}

export function normEmail(s: string) {
  return s.trim().toLowerCase();
}

export function buildBaseLocalPart(firstName: string, lastName: string) {
  const f = slugPart(firstName);
  const l = slugPart(lastName);
  const base = `${f}.${l}`.replace(/\.+/g, ".").replace(/^\.+|\.+$/g, "");
  if (!base || base.length < 3) throw new Error("BAD_ADMIN_NAME");
  if (base.length > 64) return base.slice(0, 64);
  return base;
}

export function buildBusinessEmail(localPart: string, domain: string) {
  const d = normEmail(domain).replace(/^@/, "");
  if (!d || d.length > 200) throw new Error("BAD_ADMIN_EMAIL_DOMAIN");
  return `${localPart}@${d}`;
}
