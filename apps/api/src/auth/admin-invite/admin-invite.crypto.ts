// apps/api/src/auth/admin-invite/admin-invite.crypto.ts
import crypto from "crypto";

function mustEnv(name: string): string {
  const v = String(process.env[name] ?? "").trim();
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

/**
 * ENCRYPTION KEY
 * - Set ADMIN_INVITE_ENC_KEY_B64 to 32 bytes base64 (AES-256-GCM).
 *   Example generation:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */
function getKey(): Buffer {
  const b64 = mustEnv("ADMIN_INVITE_ENC_KEY_B64");
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error("ADMIN_INVITE_ENC_KEY_B64 must be 32 bytes (base64)");
  return key;
}

export function encryptText(plain: string): string {
  const key = getKey();
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from("zanira:admin-invite:v1");
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);

  const ct = Buffer.concat([cipher.update(Buffer.from(plain, "utf8")), cipher.final()]);
  const tag = cipher.getAuthTag();

  // version.iv.tag.ct
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    ct.toString("base64url"),
  ].join(".");
}

export function decryptText(token: string): string {
  const key = getKey();
  const parts = String(token ?? "").split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("BAD_TOKEN");

  const iv = Buffer.from(parts[1]!, "base64url");
  const tag = Buffer.from(parts[2]!, "base64url");
  const ct = Buffer.from(parts[3]!, "base64url");

  const aad = Buffer.from("zanira:admin-invite:v1");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);

  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString("utf8");
}
