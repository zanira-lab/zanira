import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_VENDOROPS } from "../../db/db.tokens";

@Injectable()
export class VendorPolicyRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  async get(key: string) {
    const r = await this.db.query<{ key: string; value: any; updated_at: string; updated_by: string | null }>(
      `SELECT key, value, updated_at, updated_by FROM app.vendor_policy_config WHERE key=$1 LIMIT 1`,
      [key],
    );
    return r.rows[0] ?? null;
  }

  async upsert(input: { key: string; value: any; updatedBy: string | null }) {
    const r = await this.db.query(
      `
      INSERT INTO app.vendor_policy_config (key, value, updated_by)
      VALUES ($1, $2::jsonb, $3)
      ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value,
            updated_by = EXCLUDED.updated_by,
            updated_at = now()
      RETURNING key, value, updated_at, updated_by
      `,
      [input.key, JSON.stringify(input.value), input.updatedBy],
    );
    return r.rows[0];
  }

  async list(prefix?: string | null) {
    const r = prefix
      ? await this.db.query(`SELECT key, value, updated_at, updated_by FROM app.vendor_policy_config WHERE key LIKE $1 ORDER BY key ASC`, [`${prefix}%`])
      : await this.db.query(`SELECT key, value, updated_at, updated_by FROM app.vendor_policy_config ORDER BY key ASC`);
    return r.rows as any[];
  }
}