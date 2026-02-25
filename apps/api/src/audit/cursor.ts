import crypto from "crypto";

type CursorPayload = { createdAt: string; id: string };

// small helper so cursors can’t be tampered with easily
function hmac(secret: string, data: string) {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function encodeCursor(secret: string, payload: CursorPayload): string {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json, "utf8").toString("base64url");
  const sig = hmac(secret, b64);
  return `${b64}.${sig}`;
}

export function decodeCursor(secret: string, cursor: string): CursorPayload | null {
  const [b64, sig] = cursor.split(".");
  if (!b64 || !sig) return null;

  const expected = hmac(secret, b64);
  // timing-safe compare
  const A = Buffer.from(sig);
  const B = Buffer.from(expected);
  if (A.length !== B.length) return null;
  if (!crypto.timingSafeEqual(A, B)) return null;

  try {
    const json = Buffer.from(b64, "base64url").toString("utf8");
    const p = JSON.parse(json) as CursorPayload;
    if (!p?.createdAt || !p?.id) return null;
    return p;
  } catch {
    return null;
  }
}
