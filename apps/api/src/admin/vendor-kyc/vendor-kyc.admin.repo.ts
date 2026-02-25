import { Inject, Injectable } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_IAM } from "../../db/db.tokens";
import type { KycStatus, VendorKycRow } from "./vendor-kyc.types";

@Injectable()
export class VendorKycAdminRepo {
  constructor(@Inject(DB_IAM) private readonly db: Pool) {}

  async list(args: { status?: KycStatus; limit: number; cursor?: string }) {
    const { status, limit, cursor } = args;

    const where: string[] = [];
    const params: any[] = [];
    let i = 1;

    if (status) {
      where.push(`k.status = $${i++}`);
      params.push(status);
    }
    if (cursor) {
      // cursor = created_at string ISO
      where.push(`k.created_at < $${i++}::timestamptz`);
      params.push(cursor);
    }

    const sql = `
      select
        k.id, k.user_id, k.id_card_number, k.first_name, k.last_name, k.date_of_birth,
        k.id_card_object_key, k.status, k.reviewed_by, k.reviewed_at, k.review_note, k.created_at
      from app.vendor_kyc k
      ${where.length ? `where ${where.join(" and ")}` : ""}
      order by k.created_at desc
      limit $${i++}
    `;
    params.push(limit);

    const r = await this.db.query<VendorKycRow>(sql, params);
    const nextCursor = r.rows.length ? r.rows[r.rows.length - 1]!.created_at : null;
    return { rows: r.rows, nextCursor };
  }

  async getById(id: string): Promise<VendorKycRow | null> {
    const r = await this.db.query<VendorKycRow>(
      `
      select
        k.id, k.user_id, k.id_card_number, k.first_name, k.last_name, k.date_of_birth,
        k.id_card_object_key, k.status, k.reviewed_by, k.reviewed_at, k.review_note, k.created_at
      from app.vendor_kyc k
      where k.id = $1
      `,
      [id],
    );
    return r.rows[0] ?? null;
  }

  // ---- decision transaction ----
  async decide(args: {
    kycId: string;
    actorAdminId: string;
    decision: "approve" | "reject";
    note: string | null;
  }) {
    const client = await this.db.connect();
    try {
      await client.query("begin");

      // Lock the row to prevent double decisions
      const k = await this.lockKyc(client, args.kycId);
      if (!k) {
        await client.query("rollback");
        return { ok: false as const, reason: "NOT_FOUND" as const };
      }

      if (k.status !== "pending") {
        await client.query("rollback");
        return { ok: false as const, reason: "ALREADY_DECIDED" as const, status: k.status };
      }

      const newStatus: KycStatus = args.decision === "approve" ? "approved" : "rejected";

      await client.query(
        `
        update app.vendor_kyc
          set status = $2,
              reviewed_by = $3,
              reviewed_at = now(),
              review_note = $4
        where id = $1
        `,
        [args.kycId, newStatus, args.actorAdminId, args.note],
      );

      // Activate vendor only when approved (and keep pending_kyc for rejected)
      if (newStatus === "approved") {
        await client.query(
          `
          update app.iam_user
            set status = 'active',
                updated_at = now()
          where id = $1
            and user_type = 'vendor'
          `,
          [k.user_id],
        );
      } else {
        // Rejected -> keep status pending_kyc or set frozen? we choose pending_kyc + blocked
        await client.query(
          `
          update app.iam_user
            set status = 'pending_kyc',
                updated_at = now()
          where id = $1
            and user_type = 'vendor'
          `,
          [k.user_id],
        );
      }

      // Audit
      await client.query(
        `insert into app.iam_audit_log(actor_id, action, meta)
         values ($1, $2, $3::jsonb)`,
        [
          args.actorAdminId,
          args.decision === "approve" ? "vendor.kyc.approved" : "vendor.kyc.rejected",
          JSON.stringify({
            kycId: args.kycId,
            vendorUserId: k.user_id,
            note: args.note,
          }),
        ],
      );

      await client.query("commit");
      return { ok: true as const, status: newStatus, vendorUserId: k.user_id };
    } catch (e) {
      await client.query("rollback").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  private async lockKyc(client: PoolClient, kycId: string): Promise<VendorKycRow | null> {
    const r = await client.query<VendorKycRow>(
      `
      select
        k.id, k.user_id, k.id_card_number, k.first_name, k.last_name, k.date_of_birth,
        k.id_card_object_key, k.status, k.reviewed_by, k.reviewed_at, k.review_note, k.created_at
      from app.vendor_kyc k
      where k.id = $1
      for update
      `,
      [kycId],
    );
    return r.rows[0] ?? null;
  }
}
