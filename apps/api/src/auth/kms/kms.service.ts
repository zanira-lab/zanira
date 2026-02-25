import { Injectable, InternalServerErrorException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import crypto from "crypto";

type Provider = "local" | "aws" | "gcp";

function mustB64(name: string, v: string | undefined) {
  const s = (v ?? "").trim();
  if (!s) throw new Error(`Missing ${name}`);
  const buf = Buffer.from(s, "base64");
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes base64`);
  return buf;
}

function b64(buf: Buffer) {
  return buf.toString("base64");
}
function fromB64(s: string) {
  return Buffer.from(s, "base64");
}

/**
 * KmsService (high security)
 * - Encrypts/decrypts sensitive secrets (TOTP secret at rest)
 * - Dev: AES-256-GCM with local master key (fast)
 * - Prod: swap to AWS/GCP KMS by wiring SDK in encrypt/decrypt branches
 *
 * Output format: v1:<b64(iv)>.<b64(tag)>.<b64(ciphertext)>
 */
@Injectable()
export class KmsService {
  private readonly provider: Provider;
  private readonly localKey?: Buffer;

  constructor(private readonly config: ConfigService) {
    this.provider = ((this.config.get<string>("KMS_PROVIDER") ?? "local").trim().toLowerCase() as Provider) || "local";
    if (this.provider === "local") {
      this.localKey = mustB64("KMS_LOCAL_MASTER_KEY_B64", this.config.get<string>("KMS_LOCAL_MASTER_KEY_B64") ?? process.env.KMS_LOCAL_MASTER_KEY_B64);
    }
  }

  async encryptText(plaintext: string): Promise<string> {
    const p = String(plaintext ?? "");
    if (!p) throw new InternalServerErrorException("KMS_ENCRYPT_EMPTY");

    if (this.provider === "local") {
      const key = this.localKey!;
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const ct = Buffer.concat([cipher.update(p, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `v1:${b64(iv)}.${b64(tag)}.${b64(ct)}`;
    }

    // Placeholders: wire AWS/GCP SDK later.
    // Keep fail-closed in prod if not wired.
    throw new InternalServerErrorException("KMS_PROVIDER_NOT_IMPLEMENTED");
  }

  async decryptText(ciphertext: string): Promise<string> {
    const s = String(ciphertext ?? "").trim();
    if (!s.startsWith("v1:")) throw new InternalServerErrorException("KMS_BAD_CIPHERTEXT");

    if (this.provider === "local") {
      const key = this.localKey!;
      const body = s.slice(3);
      const [ivB64, tagB64, ctB64] = body.split(".");
      if (!ivB64 || !tagB64 || !ctB64) throw new InternalServerErrorException("KMS_BAD_CIPHERTEXT");

      const iv = fromB64(ivB64);
      const tag = fromB64(tagB64);
      const ct = fromB64(ctB64);

      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
      return pt.toString("utf8");
    }

    throw new InternalServerErrorException("KMS_PROVIDER_NOT_IMPLEMENTED");
  }
}
