import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";
import { DB_VENDOROPS } from "../../db/db.tokens";

@Injectable()
export class VendorDashboardRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  async getVendorIdByOwner(ownerUserId: string) {
    const r = await this.db.query<{ id: string }>(
      `SELECT id FROM app.vendors WHERE owner_user_id=$1 LIMIT 1`,
      [ownerUserId],
    );
    return r.rows[0]?.id ?? null;
  }

  async readSnapshot(vendorId: string) {
    const r = await this.db.query(
      `SELECT * FROM app.vendor_dashboard_snapshot WHERE vendor_id=$1 LIMIT 1`,
      [vendorId],
    );
    return r.rows[0] ?? null;
  }

  async upsertSnapshot(vendorId: string, patch: any) {
    await this.db.query(
      `
      INSERT INTO app.vendor_dashboard_snapshot (vendor_id, breakdown)
      VALUES ($1, '{}'::jsonb)
      ON CONFLICT (vendor_id) DO NOTHING
      `,
      [vendorId],
    );

    const cols = Object.keys(patch);
    const vals = cols.map((k) => patch[k]);

    // safe: controlled keys (from service), not user input
    const setSql = cols.map((c, i) => `${c}=$${i + 2}`).join(", ");

    await this.db.query(
      `
      UPDATE app.vendor_dashboard_snapshot
      SET ${setSql}, computed_at=now()
      WHERE vendor_id=$1
      `,
      [vendorId, ...vals],
    );
  }

  async upsertTimeseries(vendorId: string, rows: Array<{
    day: string;
    ordersTotal: number;
    ordersDelivered: number;
    grossRevenue: bigint;
    netRevenue: bigint;
    refunds: bigint;
    fees: bigint;
  }>) {
    for (const row of rows) {
      await this.db.query(
        `
        INSERT INTO app.vendor_dashboard_timeseries
          (vendor_id, bucket_day, orders_total, orders_delivered, gross_revenue, net_revenue, refunds, fees)
        VALUES
          ($1, $2::date, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (vendor_id, bucket_day) DO UPDATE SET
          orders_total=EXCLUDED.orders_total,
          orders_delivered=EXCLUDED.orders_delivered,
          gross_revenue=EXCLUDED.gross_revenue,
          net_revenue=EXCLUDED.net_revenue,
          refunds=EXCLUDED.refunds,
          fees=EXCLUDED.fees
        `,
        [
          vendorId,
          row.day,
          row.ordersTotal,
          row.ordersDelivered,
          row.grossRevenue.toString(),
          row.netRevenue.toString(),
          row.refunds.toString(),
          row.fees.toString(),
        ],
      );
    }
  }

  async readTimeseries(vendorId: string, days: number) {
    const r = await this.db.query(
      `
      SELECT *
      FROM app.vendor_dashboard_timeseries
      WHERE vendor_id=$1
        AND bucket_day >= (current_date - ($2::int - 1))
      ORDER BY bucket_day ASC
      `,
      [vendorId, days],
    );
    return r.rows as any[];
  }

  async listAlerts(vendorId: string, q: { status?: string | null; limit: number; offset: number }) {
    if (q.status) {
      const r = await this.db.query(
        `
        SELECT *
        FROM app.vendor_alerts
        WHERE vendor_id=$1 AND status=$2
        ORDER BY created_at DESC
        LIMIT $3 OFFSET $4
        `,
        [vendorId, q.status, q.limit, q.offset],
      );
      return r.rows as any[];
    }

    const r = await this.db.query(
      `
      SELECT *
      FROM app.vendor_alerts
      WHERE vendor_id=$1
      ORDER BY created_at DESC
      LIMIT $2 OFFSET $3
      `,
      [vendorId, q.limit, q.offset],
    );
    return r.rows as any[];
  }

  async markAlertRead(vendorId: string, alertId: string) {
    const r = await this.db.query(
      `
      UPDATE app.vendor_alerts
      SET status='read', read_at=COALESCE(read_at, now())
      WHERE id=$1 AND vendor_id=$2 AND status='unread'
      RETURNING *
      `,
      [alertId, vendorId],
    );
    return r.rows[0] ?? null;
  }

  async createAlert(input: {
    vendorId: string;
    severity: "info" | "warn" | "high" | "critical";
    type: string;
    title: string;
    message?: string | null;
    meta?: any;
  }) {
    const id = crypto.randomUUID();
    await this.db.query(
      `
      INSERT INTO app.vendor_alerts (id, vendor_id, severity, type, title, message, meta)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
      `,
      [id, input.vendorId, input.severity, input.type, input.title, input.message ?? null, JSON.stringify(input.meta ?? {})],
    );
    return { id };
  }
}