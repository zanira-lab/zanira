import crypto from "crypto";

export function sha256Hex(s: string) {
  return crypto.createHash("sha256").update(String(s ?? "")).digest("hex");
}

export function randId() {
  return crypto.randomUUID();
}

export function timingSafeEq(a: string, b: string) {
  const A = Buffer.from(String(a ?? ""));
  const B = Buffer.from(String(b ?? ""));
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}
