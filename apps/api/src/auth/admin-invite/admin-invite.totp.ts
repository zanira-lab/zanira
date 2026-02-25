// apps/api/src/auth/admin-invite/admin-invite.totp.ts
import crypto from "crypto";

/**
 * Minimal RFC6238 TOTP implementation.
 * - SHA1 (standard)
 * - 30s step
 * - 6 digits
 */

export function randomBase32Secret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  return toBase32(buf);
}

export function verifyTotp(args: {
  secretBase32: string;
  code: string;
  nowMs?: number;
  stepSeconds?: number;
  window?: number; // +/- steps
}): boolean {
  const step = args.stepSeconds ?? 30;
  const win = args.window ?? 1;
  const now = args.nowMs ?? Date.now();
  const code = String(args.code ?? "").trim();

  if (!/^\d{6}$/.test(code)) return false;

  for (let w = -win; w <= win; w++) {
    const t = Math.floor(now / 1000 / step) + w;
    const gen = totp(args.secretBase32, t);
    if (timingSafeEq(code, gen)) return true;
  }
  return false;
}

export function totp(secretBase32: string, counter: number): string {
  const key = fromBase32(secretBase32);
  const msg = Buffer.alloc(8);
  // big-endian counter
  msg.writeBigUInt64BE(BigInt(counter));

  const h = crypto.createHmac("sha1", key).update(msg).digest();
  const offset = h[h.length - 1]! & 0x0f;
  const bin =
    ((h[offset]! & 0x7f) << 24) |
    ((h[offset + 1]! & 0xff) << 16) |
    ((h[offset + 2]! & 0xff) << 8) |
    (h[offset + 3]! & 0xff);

  const otp = (bin % 1_000_000).toString().padStart(6, "0");
  return otp;
}

function timingSafeEq(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

// --- Base32 (RFC4648) ---
const ALPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function toBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";

  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPH[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPH[(value << (5 - bits)) & 31];
  return out;
}

function fromBase32(s: string): Buffer {
  const clean = String(s ?? "")
    .trim()
    .toUpperCase()
    .replace(/=+$/g, "")
    .replace(/[\s-]/g, "");

  if (!clean || /[^A-Z2-7]/.test(clean)) throw new Error("BAD_BASE32");

  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (const ch of clean) {
    const idx = ALPH.indexOf(ch);
    if (idx < 0) throw new Error("BAD_BASE32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
