import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";
import { DB_VENDOROPS } from "../../db/db.tokens";
import type { VendorStatus, StatusChangeInput } from "./vendor-status.types";

@Injectable()
export class VendorStatusRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  async getVendor(vendorId: string) {
    const r = await this.db.query<{
      id: string;
      status: VendorStatus;
      deleted_at: string | null;
    }>(`SELECT id, status, deleted_at FROM app.vendors WHERE id=$1 LIMIT 1`, [vendorId]);
    return r.rows[0] ?? null;
  }

  async appendEvent(input: {
    vendorId: string;
    fromStatus: string | null;
    toStatus: string;
    reasonCode: string | null;
    reason: string | null;
    actorType: string;
    actorId: string | null;
  }) {
    await this.db.query(
      `
      INSERT INTO app.vendor_status_events
        (id, vendor_id, from_status, to_status, reason_code, reason, actor_type, actor_id)
      VALUES
        ($1,$2,$3,$4,$5,$6,$7,$8)
      `,
      [
        crypto.randomUUID(),
        input.vendorId,
        input.fromStatus,
        input.toStatus,
        input.reasonCode,
        input.reason,
        input.actorType,
        input.actorId,
      ],
    );
  }

  async updateVendorStatus(tx: Pool, input: {
    vendorId: string;
    toStatus: VendorStatus;
    reasonCode: string | null;
    reason: string | null;
  }) {
    // lifecycle timestamps
    const sets: string[] = ["status=$2", "status_reason_code=$3", "status_reason=$4", "updated_at=now()"];
    if (input.toStatus === "suspended") sets.push("suspended_at=now()");
    if (input.toStatus === "frozen") sets.push("frozen_at=now()");
    if (input.toStatus === "archived") sets.push("archived_at=now()");
    if (input.toStatus === "deleted") sets.push("deleted_at=now()");

    const r = await tx.query(
      `
      UPDATE app.vendors
      SET ${sets.join(", ")}
      WHERE id=$1
      RETURNING id, status
      `,
      [input.vendorId, input.toStatus, input.reasonCode, input.reason],
    );
    return r.rows[0] ?? null;
  }

  /**
   * Atomic change: lock row, validate current state at service layer, then write.
   */
  async changeStatus(input: StatusChangeInput) {
    const client = this.db;
    await client.query("BEGIN");
    try {
      // lock vendor row
      const cur = await client.query<{ id: string; status: VendorStatus; deleted_at: string | null }>(
        `SELECT id, status, deleted_at FROM app.vendors WHERE id=$1 FOR UPDATE`,
        [input.vendorId],
      );
      const vendor = cur.rows[0] ?? null;

      if (!vendor) {
        await client.query("ROLLBACK");
        return null;
      }

      const updated = await this.updateVendorStatus(client, {
        vendorId: input.vendorId,
        toStatus: input.toStatus,
        reasonCode: input.reasonCode ?? null,
        reason: input.reason ?? null,
      });

      await this.appendEvent({
        vendorId: input.vendorId,
        fromStatus: vendor.status ?? null,
        toStatus: input.toStatus,
        reasonCode: input.reasonCode ?? null,
        reason: input.reason ?? null,
        actorType: input.actorType,
        actorId: input.actorId ?? null,
      });

      await client.query("COMMIT");
      return updated;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    }
  }

  async createSignal(input: {
    vendorId: string;
    signalType: string;
    severity: number;
    code?: string | null;
    message?: string | null;
    meta?: any;
  }) {
    const id = crypto.randomUUID();
    await this.db.query(
      `
      INSERT INTO app.vendor_signals
        (id, vendor_id, signal_type, severity, code, message, meta, status)
      VALUES
        ($1,$2,$3,$4,$5,$6,$7,'open')
      `,
      [id, input.vendorId, input.signalType, input.severity, input.code ?? null, input.message ?? null, input.meta ?? null],
    );
    return { id };
  }

  async listOpenSignals(limit: number) {
    const r = await this.db.query(
      `
      SELECT *
      FROM app.vendor_signals
      WHERE status='open'
      ORDER BY severity DESC, created_at ASC
      LIMIT $1
      `,
      [limit],
    );
    return r.rows as any[];
  }

  async markSignalHandled(signalId: string) {
    await this.db.query(
      `
      UPDATE app.vendor_signals
      SET status='handled', handled_at=now()
      WHERE id=$1
      `,
      [signalId],
    );
  }
}