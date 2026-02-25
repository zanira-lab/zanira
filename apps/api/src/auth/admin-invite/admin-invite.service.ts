// apps/api/src/auth/admin-invite/admin-invite.service.ts
import { BadRequestException, ForbiddenException, Injectable, Logger } from "@nestjs/common";
import crypto from "crypto";
import { AdminInviteRepo } from "./admin-invite.repo";
import { decryptText, encryptText } from "./admin-invite.crypto";
import { randomBase32Secret, verifyTotp } from "./admin-invite.totp";

/**
 * This service implements:
 * - Start: check admin request is approved -> issue short-lived encrypted token
 * - Complete: validate token + password -> store TOTP secret encrypted -> verify OTP -> finalize
 *
 * Notes:
 * - We avoid otplib dependency issues by using our own TOTP.
 * - We do not leak whether an email exists (generic responses).
 */
@Injectable()
export class AdminInviteService {
  private readonly log = new Logger("AdminInviteService");

  constructor(private readonly repo: AdminInviteRepo) {}

  private normEmail(s: string) {
    return String(s ?? "").trim().toLowerCase();
  }

  private mustEnv(name: string): string {
    const v = String(process.env[name] ?? "").trim();
    if (!v) throw new Error(`Missing env ${name}`);
    return v;
  }

  private inviteTtlSeconds(): number {
    const v = Number(process.env.ADMIN_INVITE_TTL_SECONDS ?? "900"); // 15min default
    return Number.isFinite(v) && v >= 60 && v <= 3600 ? v : 900;
  }

  // Password hashing (argon2 would be ideal; if you already have a password service, swap this out)
  private async hashPassword(pw: string): Promise<string> {
    const salt = crypto.randomBytes(16);
    const it = 310_000; // PBKDF2 iterations (strong baseline)
    const dk = crypto.pbkdf2Sync(pw, salt, it, 32, "sha256");
    return `pbkdf2$sha256$${it}$${salt.toString("base64url")}$${dk.toString("base64url")}`;
  }

  async start(args: { email: string }) {
    const email = this.normEmail(args.email);

    // Do not disclose existence:
    const row = await this.repo.getApprovedInviteByEmail(email);

    // If not approved/pending, return generic ok (prevents enumeration)
    if (!row || row.status !== "approved") {
      return { ok: true as const, issued: false as const };
    }

    const now = Date.now();
    const ttl = this.inviteTtlSeconds();
    const payload = JSON.stringify({
      v: 1,
      email,
      ts: now,
      exp: now + ttl * 1000,
      nonce: crypto.randomUUID(),
    });

    const token = encryptText(payload);

    // Also return a TOTP secret to enroll (admin scans QR in UI later)
    // (You can also store it only on completion; here we generate at start for UX)
    const totpSecret = randomBase32Secret(20);

    return {
      ok: true as const,
      issued: true as const,
      token,
      totpSecret, // show once
      ttlSeconds: ttl,
      issuer: "zanira-admin-invite",
    };
  }

  async complete(args: { token: string; password: string; totpCode: string; userId: string }) {
    // userId is the authenticated admin user completing invite (or derived from session)
    // If your flow is anonymous completion, you’ll need lookup by email and create user first.

    // Decode token
    let payload: any;
    try {
      payload = JSON.parse(decryptText(args.token));
    } catch {
      throw new BadRequestException("BAD_INVITE_TOKEN");
    }

    if (!payload?.exp || Date.now() > Number(payload.exp)) throw new BadRequestException("INVITE_EXPIRED");
    const email = this.normEmail(payload.email);

    // Check approved invite still exists
    const row = await this.repo.getApprovedInviteByEmail(email);
    if (!row || row.status !== "approved") throw new ForbiddenException("INVITE_NOT_VALID");

    // Set password + TOTP secret (encrypted) for that admin user
    // You likely already have admin user created; we assume args.userId exists and is admin.
    const pwHash = await this.hashPassword(args.password);

    // Store password + mfa secret in app.iam_user
    // If password_hash column exists (it does in your screenshot).
    const totpSecret = payload?.totpSecret ?? null;

    // If token doesn't include secret, generate here
    const secret = typeof totpSecret === "string" && totpSecret.length >= 16 ? totpSecret : randomBase32Secret(20);

    // Encrypt secret for DB
    // Reuse ADMIN_INVITE_ENC_KEY_B64 for now (better: separate key)
    const secretEnc = encryptText(secret);

    // Update user row safely (no typed generics)
    await this.repo.db.query(
      `update app.iam_user
         set email = $2,
             password_hash = $3,
             password_updated_at = now(),
             mfa_enabled = true,
             mfa_method = 'totp',
             totp_secret_enc = $4,
             updated_at = now()
       where id = $1 and user_type = 'admin'`,
      [args.userId, email, pwHash, secretEnc],
    );

    // Verify TOTP
    const ok = verifyTotp({ secretBase32: secret, code: args.totpCode, window: 1 });
    if (!ok) throw new BadRequestException("BAD_TOTP");

    await this.repo.audit(args.userId, "admin.invite.completed", { email });

    return { ok: true as const };
  }
}
