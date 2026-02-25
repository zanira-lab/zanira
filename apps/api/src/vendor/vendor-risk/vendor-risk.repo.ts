import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";
import { DB_VENDOROPS } from "../../db/db.tokens";
import type { RiskTier } from "./vendor-risk.types";

@Injectable()
export class VendorRiskRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  async listOpenSignalsForVendor(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT id, vendor_id, signal_type, severity, code, message, meta, status, created_at
      FROM app.vendor_signals
      WHERE vendor_id=$1 AND status='open'
      ORDER BY severity DESC, created_at ASC
      `,
      [vendorId],
    );
    return r.rows as any[];
  }

  async listVendorsNeedingScore(limit: number) {
    // score missing or older than latest signal
    const r = await this.db.query(
      `
      SELECT v.id AS vendor_id
      FROM app.vendors v
      LEFT JOIN app.vendor_risk_scores rs ON rs.vendor_id = v.id
      LEFT JOIN LATERAL (
        SELECT max(created_at) AS last_signal_at
        FROM app.vendor_signals s
        WHERE s.vendor_id = v.id
      ) sig ON true
      WHERE v.status NOT IN ('deleted')
        AND (
          rs.vendor_id IS NULL OR
          (sig.last_signal_at IS NOT NULL AND rs.computed_at < sig.last_signal_at)
        )
      ORDER BY COALESCE(sig.last_signal_at, v.updated_at) DESC NULLS LAST
      LIMIT $1
      `,
      [limit],
    );
    return r.rows as { vendor_id: string }[];
  }

  async upsertRiskScore(input: {
    vendorId: string;
    score: number;
    tier: RiskTier;
    signalsOpen: number;
    signalsSevere: number;
    lastSignalAt: string | null;
    modelVersion: string;
    breakdown: any;
  }) {
    await this.db.query(
      `
      INSERT INTO app.vendor_risk_scores
        (vendor_id, score, tier, signals_open, signals_severe, last_signal_at, computed_at, model_version, breakdown)
      VALUES
        ($1,$2,$3,$4,$5,$6,now(),$7,$8::jsonb)
      ON CONFLICT (vendor_id) DO UPDATE SET
        score=EXCLUDED.score,
        tier=EXCLUDED.tier,
        signals_open=EXCLUDED.signals_open,
        signals_severe=EXCLUDED.signals_severe,
        last_signal_at=EXCLUDED.last_signal_at,
        computed_at=now(),
        model_version=EXCLUDED.model_version,
        breakdown=EXCLUDED.breakdown
      `,
      [
        input.vendorId,
        input.score,
        input.tier,
        input.signalsOpen,
        input.signalsSevere,
        input.lastSignalAt,
        input.modelVersion,
        JSON.stringify(input.breakdown ?? {}),
      ],
    );

    await this.db.query(
      `
      INSERT INTO app.vendor_risk_score_events
        (id, vendor_id, score, tier, model_version, breakdown)
      VALUES
        ($1,$2,$3,$4,$5,$6::jsonb)
      `,
      [crypto.randomUUID(), input.vendorId, input.score, input.tier, input.modelVersion, JSON.stringify(input.breakdown ?? {})],
    );
  }

  async getRiskScore(vendorId: string) {
    const r = await this.db.query(
      `SELECT * FROM app.vendor_risk_scores WHERE vendor_id=$1 LIMIT 1`,
      [vendorId],
    );
    return r.rows[0] ?? null;
  }

  async listRiskEvents(vendorId: string, limit: number) {
    const r = await this.db.query(
      `
      SELECT *
      FROM app.vendor_risk_score_events
      WHERE vendor_id=$1
      ORDER BY computed_at DESC
      LIMIT $2
      `,
      [vendorId, limit],
    );
    return r.rows as any[];
  }
}