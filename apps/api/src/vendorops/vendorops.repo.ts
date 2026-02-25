// apps/api/src/vendorops/vendorops.repo.ts
import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";

import { DB_VENDOROPS } from "../db/db.tokens";

function b64url(buf: Buffer) {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

/**
 * Hash API keys using scrypt (built-in, strong).
 * Store format: scrypt$N$r$p$salt$hash (base64url)
 */
function scryptHash(secret: string) {
  const salt = crypto.randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const key = crypto.scryptSync(secret, salt, 32, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${b64url(salt)}$${b64url(key)}`;
}

@Injectable()
export class VendorOpsRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  // ---------------- Vendor ----------------
  async getVendorByOwner(ownerUserId: string) {
    const r = await this.db.query(
      `
      SELECT id, owner_user_id, business_name, display_name, phone_e164, email,
             status, country_code, currency, verified_badge, verified_until,
             created_at, updated_at
      FROM app.vendors
      WHERE owner_user_id = $1
      LIMIT 1
      `,
      [ownerUserId],
    );
    return r.rows[0] ?? null;
  }

  async createVendor(input: {
    ownerUserId: string;
    businessName: string;
    displayName: string;
    phoneE164?: string | null;
    email?: string | null;
    countryCode?: string | null;
  }) {
    const id = crypto.randomUUID();
    const r = await this.db.query(
      `
      INSERT INTO app.vendors
        (id, owner_user_id, business_name, display_name, phone_e164, email, status, country_code, currency)
      VALUES
        ($1, $2, $3, $4, $5, $6, 'pending', $7, 'XOF')
      RETURNING id, owner_user_id, business_name, display_name, phone_e164, email,
                status, country_code, currency, verified_badge, verified_until,
                created_at, updated_at
      `,
      [
        id,
        input.ownerUserId,
        input.businessName,
        input.displayName,
        input.phoneE164 ?? null,
        input.email ?? null,
        input.countryCode ?? null,
      ],
    );
    return r.rows[0];
  }

  async patchVendorByOwner(ownerUserId: string, patch: {
    displayName?: string | null;
    phoneE164?: string | null;
    email?: string | null;
  }) {
    const r = await this.db.query(
      `
      UPDATE app.vendors
      SET
        display_name = COALESCE($2, display_name),
        phone_e164   = COALESCE($3, phone_e164),
        email        = COALESCE($4, email)
      WHERE owner_user_id = $1
      RETURNING id, owner_user_id, business_name, display_name, phone_e164, email,
                status, country_code, currency, verified_badge, verified_until,
                created_at, updated_at
      `,
      [ownerUserId, patch.displayName ?? null, patch.phoneE164 ?? null, patch.email ?? null],
    );
    return r.rows[0] ?? null;
  }

  // ---------------- KYC ----------------
  async getLatestKyc(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT id, vendor_id, status, submitted_at, reviewed_at, reviewer_id, rejection_reason, created_at, updated_at
      FROM app.vendor_kyc_requests
      WHERE vendor_id = $1
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [vendorId],
    );
    return r.rows[0] ?? null;
  }

  async createSubmittedKyc(vendorId: string) {
    const id = crypto.randomUUID();
    const r = await this.db.query(
      `
      INSERT INTO app.vendor_kyc_requests
        (id, vendor_id, status, submitted_at)
      VALUES
        ($1, $2, 'submitted', now())
      RETURNING id, vendor_id, status, submitted_at, reviewed_at, reviewer_id, rejection_reason, created_at, updated_at
      `,
      [id, vendorId],
    );
    return r.rows[0];
  }

  // ---------------- Features ----------------
  async ensureFeatures(vendorId: string) {
    await this.db.query(
      `INSERT INTO app.vendor_features (vendor_id) VALUES ($1) ON CONFLICT (vendor_id) DO NOTHING`,
      [vendorId],
    );
  }

  async getFeatures(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT vendor_id, sponsored_search, marketing_boost, platform_fulfillment, fast_payout, updated_at
      FROM app.vendor_features
      WHERE vendor_id = $1
      LIMIT 1
      `,
      [vendorId],
    );
    return r.rows[0] ?? null;
  }

  async adminPatchFeatures(vendorId: string, patch: Partial<{
    sponsoredSearch: boolean;
    marketingBoost: boolean;
    platformFulfillment: boolean;
    fastPayout: boolean;
  }>) {
    const r = await this.db.query(
      `
      UPDATE app.vendor_features
      SET
        sponsored_search     = COALESCE($2, sponsored_search),
        marketing_boost      = COALESCE($3, marketing_boost),
        platform_fulfillment = COALESCE($4, platform_fulfillment),
        fast_payout          = COALESCE($5, fast_payout),
        updated_at           = now()
      WHERE vendor_id = $1
      RETURNING vendor_id, sponsored_search, marketing_boost, platform_fulfillment, fast_payout, updated_at
      `,
      [
        vendorId,
        patch.sponsoredSearch ?? null,
        patch.marketingBoost ?? null,
        patch.platformFulfillment ?? null,
        patch.fastPayout ?? null,
      ],
    );
    return r.rows[0] ?? null;
  }

  // ---------------- API Keys ----------------
  async listApiKeys(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT id, vendor_id, name, key_prefix, created_at, last_used_at, revoked_at
      FROM app.vendor_api_keys
      WHERE vendor_id = $1
      ORDER BY created_at DESC
      LIMIT 200
      `,
      [vendorId],
    );
    return r.rows;
  }

  async createApiKey(vendorId: string, name: string) {
    const id = crypto.randomUUID();
    const rawKey = `zanira_vk_${b64url(crypto.randomBytes(24))}`;
    const keyPrefix = rawKey.slice(0, 12);
    const keyHash = scryptHash(rawKey);

    const r = await this.db.query(
      `
      INSERT INTO app.vendor_api_keys (id, vendor_id, name, key_prefix, key_hash)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, vendor_id, name, key_prefix, created_at, last_used_at, revoked_at
      `,
      [id, vendorId, name, keyPrefix, keyHash],
    );

    return { apiKey: r.rows[0], rawKey };
  }

  async revokeApiKey(vendorId: string, apiKeyId: string) {
    const r = await this.db.query(
      `
      UPDATE app.vendor_api_keys
      SET revoked_at = now()
      WHERE vendor_id = $1 AND id = $2 AND revoked_at IS NULL
      RETURNING id, vendor_id, name, key_prefix, created_at, last_used_at, revoked_at
      `,
      [vendorId, apiKeyId],
    );
    return r.rows[0] ?? null;
  }

  // ---------------- Webhooks ----------------
  async listWebhooks(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT id, vendor_id, url, status, created_at, updated_at
      FROM app.vendor_webhooks
      WHERE vendor_id = $1
      ORDER BY created_at DESC
      LIMIT 200
      `,
      [vendorId],
    );
    return r.rows;
  }

  async createWebhook(vendorId: string, url: string) {
    const id = crypto.randomUUID();
    const secret = `whsec_${b64url(crypto.randomBytes(24))}`;

    const r = await this.db.query(
      `
      INSERT INTO app.vendor_webhooks (id, vendor_id, url, status, secret)
      VALUES ($1, $2, $3, 'active', $4)
      RETURNING id, vendor_id, url, status, created_at, updated_at
      `,
      [id, vendorId, url, secret],
    );

    return { webhook: r.rows[0], secret };
  }

  async patchWebhook(vendorId: string, webhookId: string, patch: { url?: string | null; status?: string | null }) {
    const r = await this.db.query(
      `
      UPDATE app.vendor_webhooks
      SET
        url = COALESCE($3, url),
        status = COALESCE($4, status),
        updated_at = now()
      WHERE vendor_id = $1 AND id = $2
      RETURNING id, vendor_id, url, status, created_at, updated_at
      `,
      [vendorId, webhookId, patch.url ?? null, patch.status ?? null],
    );
    return r.rows[0] ?? null;
  }

  async deleteWebhook(vendorId: string, webhookId: string) {
    const r = await this.db.query(
      `DELETE FROM app.vendor_webhooks WHERE vendor_id = $1 AND id = $2 RETURNING id`,
      [vendorId, webhookId],
    );
    return r.rows[0]?.id ?? null;
  }

  // ---------------- Admin ----------------
  async adminListVendors(q: { status?: string; limit: number; offset: number }) {
    const where = q.status ? `WHERE status = $1` : ``;
    const params = q.status ? [q.status, q.limit, q.offset] : [q.limit, q.offset];
    const lim = q.status ? 2 : 1;
    const off = q.status ? 3 : 2;

    const r = await this.db.query(
      `
      SELECT id, owner_user_id, business_name, display_name, phone_e164, email,
             status, country_code, currency, verified_badge, verified_until,
             created_at, updated_at
      FROM app.vendors
      ${where}
      ORDER BY created_at DESC
      LIMIT $${lim} OFFSET $${off}
      `,
      params,
    );
    return r.rows;
  }

  async adminSetVendorStatus(vendorId: string, status: string) {
    const r = await this.db.query(
      `
      UPDATE app.vendors
      SET status = $2, updated_at = now()
      WHERE id = $1
      RETURNING id, owner_user_id, business_name, display_name, status, updated_at
      `,
      [vendorId, status],
    );
    return r.rows[0] ?? null;
  }

  async adminListKyc(q: { status?: string; limit: number; offset: number }) {
    const where = q.status ? `WHERE r.status = $1` : ``;
    const params = q.status ? [q.status, q.limit, q.offset] : [q.limit, q.offset];
    const lim = q.status ? 2 : 1;
    const off = q.status ? 3 : 2;

    const r = await this.db.query(
      `
      SELECT
        r.id, r.vendor_id, r.status, r.submitted_at, r.reviewed_at, r.reviewer_id, r.rejection_reason,
        v.business_name, v.display_name
      FROM app.vendor_kyc_requests r
      JOIN app.vendors v ON v.id = r.vendor_id
      ${where}
      ORDER BY r.created_at DESC
      LIMIT $${lim} OFFSET $${off}
      `,
      params,
    );
    return r.rows;
  }

  async adminReviewKyc(input: { kycId: string; reviewerId: string; decision: "approve" | "reject"; rejectionReason?: string | null }) {
    const status = input.decision === "approve" ? "approved" : "rejected";
    const r = await this.db.query(
      `
      UPDATE app.vendor_kyc_requests
      SET
        status = $2,
        reviewed_at = now(),
        reviewer_id = $3,
        rejection_reason = CASE WHEN $2='rejected' THEN $4 ELSE NULL END,
        updated_at = now()
      WHERE id = $1 AND status IN ('submitted','draft')
      RETURNING id, vendor_id, status, reviewed_at, reviewer_id, rejection_reason
      `,
      [input.kycId, status, input.reviewerId, input.rejectionReason ?? null],
    );
    return r.rows[0] ?? null;
  }
}