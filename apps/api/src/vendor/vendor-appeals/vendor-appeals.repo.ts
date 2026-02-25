import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";
import { DB_VENDOROPS } from "../../db/db.tokens";

@Injectable()
export class VendorAppealsRepo {
  constructor(@Inject(DB_VENDOROPS) private readonly db: Pool) {}

  async getVendorByOwner(ownerUserId: string) {
    const r = await this.db.query<{ id: string; status: string }>(
      `SELECT id, status FROM app.vendors WHERE owner_user_id=$1 LIMIT 1`,
      [ownerUserId],
    );
    return r.rows[0] ?? null;
  }

  async countOpenAppeals(vendorId: string) {
    const r = await this.db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM app.vendor_appeals WHERE vendor_id=$1 AND status='open'`,
      [vendorId],
    );
    return Number(r.rows[0]?.c ?? "0");
  }

  async getLatestAppeal(vendorId: string) {
    const r = await this.db.query(
      `
      SELECT *
      FROM app.vendor_appeals
      WHERE vendor_id=$1
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [vendorId],
    );
    return r.rows[0] ?? null;
  }

  async createAppeal(input: {
    vendorId: string;
    type: "unsuspend" | "unfreeze";
    reason: string;
    evidence: any;
    createdByUserId: string;
  }) {
    const id = crypto.randomUUID();
    const r = await this.db.query(
      `
      INSERT INTO app.vendor_appeals
        (id, vendor_id, type, status, reason, evidence, created_by_user_id)
      VALUES
        ($1,$2,$3,'open',$4,$5::jsonb,$6)
      RETURNING *
      `,
      [id, input.vendorId, input.type, input.reason, JSON.stringify(input.evidence ?? {}), input.createdByUserId],
    );

    await this.appendEvent({
      appealId: id,
      fromStatus: null,
      toStatus: "open",
      actorType: "vendor",
      actorId: input.createdByUserId,
      note: "created",
    });

    return r.rows[0];
  }

  async appendEvent(input: {
    appealId: string;
    fromStatus: string | null;
    toStatus: string;
    actorType: string;
    actorId: string | null;
    note: string | null;
  }) {
    await this.db.query(
      `
      INSERT INTO app.vendor_appeal_events
        (id, appeal_id, from_status, to_status, actor_type, actor_id, note)
      VALUES
        ($1,$2,$3,$4,$5,$6,$7)
      `,
      [crypto.randomUUID(), input.appealId, input.fromStatus, input.toStatus, input.actorType, input.actorId, input.note],
    );
  }

  async getAppeal(id: string) {
    const r = await this.db.query(`SELECT * FROM app.vendor_appeals WHERE id=$1 LIMIT 1`, [id]);
    return r.rows[0] ?? null;
  }

  async listMyAppeals(vendorId: string, limit: number) {
    const r = await this.db.query(
      `
      SELECT *
      FROM app.vendor_appeals
      WHERE vendor_id=$1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [vendorId, limit],
    );
    return r.rows as any[];
  }

  async cancelAppeal(input: { id: string; vendorId: string; note: string | null; actorId: string }) {
    const cur = await this.getAppeal(input.id);
    if (!cur || cur.vendor_id !== input.vendorId) return null;
    if (cur.status !== "open") return null;

    const r = await this.db.query(
      `
      UPDATE app.vendor_appeals
      SET status='cancelled'
      WHERE id=$1 AND vendor_id=$2 AND status='open'
      RETURNING *
      `,
      [input.id, input.vendorId],
    );

    await this.appendEvent({
      appealId: input.id,
      fromStatus: "open",
      toStatus: "cancelled",
      actorType: "vendor",
      actorId: input.actorId,
      note: input.note,
    });

    return r.rows[0] ?? null;
  }

  async adminList(q: { status?: string; limit: number; offset: number }) {
    const r = q.status
      ? await this.db.query(
          `
          SELECT *
          FROM app.vendor_appeals
          WHERE status=$1
          ORDER BY created_at DESC
          LIMIT $2 OFFSET $3
          `,
          [q.status, q.limit, q.offset],
        )
      : await this.db.query(
          `
          SELECT *
          FROM app.vendor_appeals
          ORDER BY created_at DESC
          LIMIT $1 OFFSET $2
          `,
          [q.limit, q.offset],
        );

    return r.rows as any[];
  }

  async adminDecide(input: {
    id: string;
    decision: "approve" | "reject";
    reviewerId: string;
    decisionReason: string | null;
  }) {
    const cur = await this.getAppeal(input.id);
    if (!cur || cur.status !== "open") return null;

    const toStatus = input.decision === "approve" ? "approved" : "rejected";

    const r = await this.db.query(
      `
      UPDATE app.vendor_appeals
      SET
        status=$2,
        reviewed_by=$3,
        reviewed_at=now(),
        decision_reason=$4
      WHERE id=$1 AND status='open'
      RETURNING *
      `,
      [input.id, toStatus, input.reviewerId, input.decisionReason],
    );

    await this.appendEvent({
      appealId: input.id,
      fromStatus: "open",
      toStatus,
      actorType: "admin",
      actorId: input.reviewerId,
      note: input.decisionReason,
    });

    return r.rows[0] ?? null;
  }

  async listAppealEvents(appealId: string) {
    const r = await this.db.query(
      `SELECT * FROM app.vendor_appeal_events WHERE appeal_id=$1 ORDER BY created_at ASC`,
      [appealId],
    );
    return r.rows as any[];
  }
}