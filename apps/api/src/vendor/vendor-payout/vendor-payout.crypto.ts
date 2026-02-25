import crypto from "crypto";

function mustB64(v: string | undefined, name: string) {
  const s = (v ?? "").trim();
  if (!s) throw new Error(`Missing ${name}`);
  const buf = Buffer.from(s, "base64");
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes base64`);
  return buf;
}

/**
 * PAYOUT_ENC_KEY_B64: 32-byte base64 key (AES-256-GCM)
 * PAYOUT_ENC_KID: key id string (for rotation)
 */
const KEY = mustB64(process.env.PAYOUT_ENC_KEY_B64, "PAYOUT_ENC_KEY_B64");
const KID = (process.env.PAYOUT_ENC_KID ?? "k1").trim();

export type EncPayload = {
  kid: string;
  iv: Buffer;
  tag: Buffer;
  payload: Buffer;
};

export function encryptJson(obj: unknown): EncPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), "utf8");
  const payload = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { kid: KID, iv, tag, payload };
}

export function decryptJson(enc: EncPayload): any {
  // In production: use enc.kid to select correct key from a keyring.
  // For now: single active key. Rotation path is built-in.
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, enc.iv);
  decipher.setAuthTag(enc.tag);
  const pt = Buffer.concat([decipher.update(enc.payload), decipher.final()]);
  return JSON.parse(pt.toString("utf8"));
}