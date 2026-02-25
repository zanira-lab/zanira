import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";

import { DB_VENDOROPS } from "../../db/db.tokens";

function safeStr(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}
function clampInt(v: unknown, min: number, max: number) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

type GlobalMode = "auto" | "manual" | "paused";
type Cadence = "weekly" | "monthly";

@Injectable()
export class VendorPayoutVendoropsRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  // ------------------------------------------------------------
  // Vendor identity
  // ------------------------------------------------------------
  async vendorIdByOwner(ownerUserId: string): Promise<{
    vendor_id: string;
    vendor_status: string;
  } | null> {
    const r = await this.db.query<{ vendor_id: string; vendor_status: string }>(
      `
      SELECT id as vendor_id, status as vendor_status
      FROM app.vendors
      WHERE owner_user_id=$1
      LIMIT 1
      `,
      [ownerUserId],
    );
    return r.rows[0] ?? null;
  }

  // ------------------------------------------------------------
  // Global payout policy (single row)
  // ------------------------------------------------------------
  async getPolicy(): Promise<any | null> {
    const r = await this.db.query(
      `SELECT * FROM app.vendor_payout_policy WHERE id='global' LIMIT 1`,
    );
    return r.rows[0] ?? null;
  }

  async patchPolicy(input: {
    globalMode: GlobalMode | null;
    cadence: Cadence | null;
    weekday: number | null;
    monthday: number | null;
    runHourUtc: number | null;
    minPayoutMinor: string | null;
    maxPayoutMinor: string | null;
    maxPayoutsPerRun: number | null;
  }) {
    const r = await this.db.query(
      `
      INSERT INTO app.vendor_payout_policy
        (id, global_mode, cadence, weekday, monthday, run_hour_utc, min_payout_amount, max_payout_amount, max_payouts_per_run)
      VALUES
        ('global',
         COALESCE($1,'manual'),
         COALESCE($2,'weekly'),
         $3, $4,
         COALESCE($5, 3),
         COALESCE($6,'0'),
         COALESCE($7,'9000000000'),
         COALESCE($8, 2000)
        )
      ON CONFLICT (id) DO UPDATE SET
        global_mode = COALESCE($1, app.vendor_payout_policy.global_mode),
        cadence     = COALESCE($2, app.vendor_payout_policy.cadence),
        weekday     = COALESCE($3, app.vendor_payout_policy.weekday),
        monthday    = COALESCE($4, app.vendor_payout_policy.monthday),
        run_hour_utc= COALESCE($5, app.vendor_payout_policy.run_hour_utc),
        min_payout_amount = COALESCE($6, app.vendor_payout_policy.min_payout_amount),
        max_payout_amount = COALESCE($7, app.vendor_payout_policy.max_payout_amount),
        max_payouts_per_run = COALESCE($8, app.vendor_payout_policy.max_payouts_per_run),
        updated_at = now()
      RETURNING *
      `,
      [
        input.globalMode,
        input.cadence,
        input.weekday,
        input.monthday,
        input.runHourUtc,
        input.minPayoutMinor,
        input.maxPayoutMinor,
        input.maxPayoutsPerRun,
      ],
    );
    return r.rows[0];
  }

  // ------------------------------------------------------------
  // Vendor payout profile (per vendor)
  // ------------------------------------------------------------
  async getVendorPayoutProfile(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT *
      FROM app.vendor_payout_profiles
      WHERE vendor_id=$1
      LIMIT 1
      `,
      [vendorId],
    );
    return r.rows[0] ?? null;
  }

  async upsertVendorPayoutProfile(
    vendorId: string,
    input: {
      payoutEnabled: boolean | null;
      payoutMode: "auto" | "manual" | null;
      minPayoutAmount: string | null;
    },
  ) {
    const r = await this.db.query(
      `
      INSERT INTO app.vendor_payout_profiles
        (vendor_id, payout_enabled, payout_mode, min_payout_amount)
      VALUES
        ($1,
         COALESCE($2, true),
         COALESCE($3, 'manual'),
         COALESCE($4, '0')
        )
      ON CONFLICT (vendor_id) DO UPDATE SET
        payout_enabled   = COALESCE($2, app.vendor_payout_profiles.payout_enabled),
        payout_mode      = COALESCE($3, app.vendor_payout_profiles.payout_mode),
        min_payout_amount= COALESCE($4, app.vendor_payout_profiles.min_payout_amount),
        updated_at=now()
      RETURNING *
      `,
      [vendorId, input.payoutEnabled, input.payoutMode, input.minPayoutAmount],
    );
    return r.rows[0];
  }

  async adminOverrideVendorProfile(
    vendorId: string,
    input: {
      payoutMode: "auto" | "manual" | null;
      payoutEnabled: boolean | null;
      minPayoutAmount: string | null;
      updatedBy: string;
    },
  ) {
    const r = await this.db.query(
      `
      INSERT INTO app.vendor_payout_profiles
        (vendor_id, payout_enabled, payout_mode, min_payout_amount, admin_override_by)
      VALUES
        ($1,
         COALESCE($2, true),
         COALESCE($3, 'manual'),
         COALESCE($4, '0'),
         $5
        )
      ON CONFLICT (vendor_id) DO UPDATE SET
        payout_enabled   = COALESCE($2, app.vendor_payout_profiles.payout_enabled),
        payout_mode      = COALESCE($3, app.vendor_payout_profiles.payout_mode),
        min_payout_amount= COALESCE($4, app.vendor_payout_profiles.min_payout_amount),
        admin_override_by= $5,
        updated_at=now()
      RETURNING *
      `,
      [vendorId, input.payoutEnabled, input.payoutMode, input.minPayoutAmount, input.updatedBy],
    );
    return r.rows[0] ?? null;
  }

  // ------------------------------------------------------------
  // Vendor payout methods (per vendor)
  // provider_token should be encrypted at rest (DB function or app-layer encryption)
  // ------------------------------------------------------------
  async listVendorPayoutMethods(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT id, vendor_id, method_type, label, masked, status, is_default, provider, created_at
      FROM app.vendor_payout_methods
      WHERE vendor_id=$1
      ORDER BY created_at DESC
      `,
      [vendorId],
    );
    return r.rows;
  }

  async createVendorPayoutMethod(
    vendorId: string,
    input: {
      methodType: string;
      label: string;
      provider: string;
      providerToken: string; // encrypted storage recommended
      masked: string;
      isDefault: boolean;
    },
  ) {
    const id = crypto.randomUUID();

    // If default: unset others atomically
    await this.db.query("BEGIN");
    try {
      if (input.isDefault) {
        await this.db.query(
          `UPDATE app.vendor_payout_methods SET is_default=false WHERE vendor_id=$1`,
          [vendorId],
        );
      }

      const r = await this.db.query(
        `
        INSERT INTO app.vendor_payout_methods
          (id, vendor_id, method_type, label, provider, provider_token, masked, status, is_default)
        VALUES
          ($1,$2,$3,$4,$5,$6,$7,'active',$8)
        RETURNING id, vendor_id, method_type, label, masked, status, is_default, provider, created_at
        `,
        [
          id,
          vendorId,
          safeStr(input.methodType, 32),
          safeStr(input.label, 64) ?? "",
          safeStr(input.provider, 32) ?? "stub",
          input.providerToken, // store encrypted in DB (see SQL section)
          safeStr(input.masked, 64) ?? "",
          input.isDefault,
        ],
      );

      await this.db.query("COMMIT");
      return r.rows[0];
    } catch (e) {
      await this.db.query("ROLLBACK");
      throw e;
    }
  }

  async patchVendorPayoutMethod(
    vendorId: string,
    methodId: string,
    input: {
      label: string | null;
      status: "active" | "disabled" | null;
      isDefault: boolean | null;
    },
  ) {
    await this.db.query("BEGIN");
    try {
      if (input.isDefault === true) {
        await this.db.query(
          `UPDATE app.vendor_payout_methods SET is_default=false WHERE vendor_id=$1`,
          [vendorId],
        );
      }

      const r = await this.db.query(
        `
        UPDATE app.vendor_payout_methods
        SET
          label     = COALESCE($3, label),
          status    = COALESCE($4, status),
          is_default= COALESCE($5, is_default),
          updated_at=now()
        WHERE vendor_id=$1 AND id=$2
        RETURNING id, vendor_id, method_type, label, masked, status, is_default, provider, created_at
        `,
        [
          vendorId,
          methodId,
          input.label != null ? safeStr(input.label, 64) ?? "" : null,
          input.status,
          input.isDefault,
        ],
      );

      await this.db.query("COMMIT");
      return r.rows[0] ?? null;
    } catch (e) {
      await this.db.query("ROLLBACK");
      throw e;
    }
  }

  // ------------------------------------------------------------
  // Eligibility list for scheduler
  // ------------------------------------------------------------
  async listEligibleVendorsForAutoPayout(policy: any, limit: number) {
    const max = clampInt(limit, 1, 5000);

    // returns vendor_id, vendor_status, payout_enabled, payout_mode, min_payout_amount, provider, provider_token, method_type, masked
    const r = await this.db.query(
      `
      SELECT
        v.id AS vendor_id,
        v.status AS vendor_status,
        p.payout_enabled,
        p.payout_mode,
        p.min_payout_amount,
        m.provider,
        m.provider_token,
        m.method_type,
        m.masked
      FROM app.vendors v
      JOIN app.vendor_payout_profiles p ON p.vendor_id = v.id
      JOIN LATERAL (
        SELECT *
        FROM app.vendor_payout_methods m
        WHERE m.vendor_id = v.id
          AND m.status='active'
        ORDER BY m.is_default DESC, m.created_at DESC
        LIMIT 1
      ) m ON true
      WHERE v.status='active'
        AND p.payout_enabled=true
        AND p.payout_mode='auto'
      ORDER BY v.created_at ASC
      LIMIT $1
      `,
      [max],
    );
    return r.rows;
  }
}