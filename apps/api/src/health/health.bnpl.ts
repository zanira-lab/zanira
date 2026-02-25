// apps/api/src/health/health.bnpl.ts
import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_BNPL } from "../db/db.tokens";

/**
 * BNPL DB health probe
 * - Very cheap query
 * - Timeout controlled by pg pool query timeout
 * - Does NOT leak credentials
 */
@Injectable()
export class HealthBnpl {
  constructor(@Inject(DB_BNPL) private readonly bnpl: Pool) {}

  async ping() {
    // Ensure schema/tables exist and we can read
    const r = await this.bnpl.query<{ now: string; plan_count: string }>(
      `
      select
        now() as now,
        (select count(*)::text from bnpl.plan) as plan_count
      `
    );

    return {
      ok: true,
      now: r.rows[0]?.now ?? null,
      planCount: Number(r.rows[0]?.plan_count ?? "0"),
    };
  }
}
