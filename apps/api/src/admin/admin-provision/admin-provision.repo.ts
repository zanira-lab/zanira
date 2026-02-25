// apps/api/src/admin/admin-provision/admin-provision.repo.ts
import { Inject, Injectable } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_IAM } from "../../db/db.tokens";
import type { AdminRequestRow, AdminRequestStatus } from "./admin-provision.types";

@Injectable()
export class AdminProvisionRepo {
  constructor(@Inject(DB_IAM) private readonly db: Pool) {}

  async list(args: { status?: AdminRequestStatus; limit: number; cursor?: string }) {
    const where: string[] = [];
    const params: any[] = [];
    let i = 1;

    if (args.status) {
      where.push(`r.status = $${i++}`);
      params.push(args.status);
    }
    if (args.cursor) {
      where.push(`r.created_at < $${i++}::timestamptz`);
      params.push(args.cursor);
    }

    const sql = `
      select
        r.id,
        r.first_name,
        r.last_name,
        r.business_email,
        r.status,
        r.created_by,
        r.reviewed_by,
        r.reviewed_at,
        r.review_note,
        r.created_at
      from app.iam_admin_request r
      ${where.length ? `where ${where.join(" and ")}` : ""}
      order by r.created_at desc
      limit $${i++}
    `;

    params.push(args.limit);
    const r = await this.db.query<AdminRequestRow>(sql, params);
    const nextCursor = r.rows.length ? r.rows[r.rows.length - 1]!.created_at : null;
    return { rows: r.rows, nextCursor };
  }

  async getById(id: string): Promise<AdminRequestRow | null> {
    const r = await this.db.query<AdminRequestRow>(
      `
      select
        r.id,
        r.first_name,
        r.last_name,
        r.business_email,
        r.status,
        r.created_by,
        r.reviewed_by,
        r.reviewed_at,
        r.review_note,
        r.created_at
      from app.iam_admin_request r
      where r.id = $1
      `,
      [id],
    );
    return r.rows[0] ?? null;
  }

  async createPending(args: {
    id: string;
    firstName: string;
    lastName: string;
    businessEmail: string;
    createdBy: string;
  }) {
    await this.db.query(
      `
      insert into app.iam_admin_request(
        id, first_name, last_name, business_email,
        status, created_by, created_at
      ) values ($1,$2,$3,$4,'pending',$5,now())
      `,
      [args.id, args.firstName, args.lastName, args.businessEmail, args.createdBy],
    );
    return this.getById(args.id);
  }

  // Transaction: lock row + decide + audit
  async decide(args: {
    requestId: string;
    actorAdminId: string;
    decision: "approve" | "reject";
    note: string | null;
  }) {
    const client = await this.db.connect();
    try {
      await client.query("begin");

      const row = await this.lockRequest(client, args.requestId);
      if (!row) {
        await client.query("rollback");
        return { ok: false as const, reason: "NOT_FOUND" as const };
      }
      if (row.status !== "pending") {
        await client.query("rollback");
        return { ok: false as const, reason: "ALREADY_DECIDED" as const, status: row.status };
      }

      const newStatus: AdminRequestStatus = args.decision === "approve" ? "approved" : "rejected";

      await client.query(
        `
        update app.iam_admin_request
          set status = $2,
              reviewed_by = $3,
              reviewed_at = now(),
              review_note = $4
        where id = $1
        `,
        [args.requestId, newStatus, args.actorAdminId, args.note],
      );

      await client.query(
        `insert into app.iam_audit_log(actor_id, action, meta)
         values ($1, $2, $3::jsonb)`,
        [
          args.actorAdminId,
          args.decision === "approve" ? "admin.provision.approved" : "admin.provision.rejected",
          JSON.stringify({ requestId: args.requestId, status: newStatus, note: args.note }),
        ],
      );

      await client.query("commit");
      return { ok: true as const, status: newStatus };
    } catch (e) {
      await client.query("rollback").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  private async lockRequest(client: PoolClient, id: string): Promise<AdminRequestRow | null> {
    const r = await client.query<AdminRequestRow>(
      `
      select
        r.id,
        r.first_name,
        r.last_name,
        r.business_email,
        r.status,
        r.created_by,
        r.reviewed_by,
        r.reviewed_at,
        r.review_note,
        r.created_at
      from app.iam_admin_request r
      where r.id = $1
      for update
      `,
      [id],
    );
    return r.rows[0] ?? null;
  }
}
