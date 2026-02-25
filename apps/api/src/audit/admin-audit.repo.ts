import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_IAM } from "../db/db.tokens";
import type { AuditRow } from "./admin-audit.schemas";

function maskPgError(e: any) {
  return { code: e?.code ?? "DB_ERR", message: "Audit database error" };
}

function clamp(n: number, min: number, max: number) {
  const x = Number.isFinite(n) ? n : min;
  return Math.max(min, Math.min(x, max));
}

@Injectable()
export class AdminAuditRepo {
  private readonly log = new Logger("AdminAuditRepo");

  constructor(@Inject(DB_IAM) private readonly db: Pool) {}

  /**
   * Schema assumptions:
   * - app.iam_audit_log(id uuid, actor_id uuid null, action text, meta jsonb, created_at timestamptz, ...)
   * - app.iam_user(id uuid, email text, user_type text)
   *
   * If your column names differ, adjust the SELECT + WHERE blocks only.
   */
  async search(args: {
    q?: string;
    action?: string;
    actorId?: string;
    actorEmail?: string;
    from?: string;
    to?: string;
    limit: number;
    sort: "createdAt_desc" | "createdAt_asc";
    cursor?: { createdAt: string; id: string } | null;

    // Optional ABAC scope: if provided, repo enforces it (department_id must exist in table).
    // departmentIds?: string[] | null;
  }): Promise<{ items: AuditRow[] }> {
    const { q, action, actorId, actorEmail, from, to, limit, sort, cursor } = args;

    // allowlisted sort
    const orderDir = sort === "createdAt_asc" ? "ASC" : "DESC";
    const cursorOp = orderDir === "DESC" ? "<" : ">";

    const where: string[] = [];
    const params: any[] = [];
    const p = (v: any) => (params.push(v), `$${params.length}`);

    if (action) where.push(`l.action = ${p(action)}`);
    if (actorId) where.push(`l.actor_id = ${p(actorId)}`);

    if (from) where.push(`l.created_at >= ${p(from)}`);
    if (to) where.push(`l.created_at <= ${p(to)}`);

    if (actorEmail) where.push(`u.email = ${p(actorEmail)}`);

    // q search (cheap): action ILIKE + actor email ILIKE
    if (q) {
      const like = `%${q.replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
      where.push(
        `(l.action ILIKE ${p(like)} ESCAPE '\\' OR u.email ILIKE ${p(like)} ESCAPE '\\')`,
      );
    }

    if (cursor?.createdAt && cursor?.id) {
      where.push(
        `(l.created_at, l.id) ${cursorOp} (${p(cursor.createdAt)}, ${p(cursor.id)})`,
      );
    }

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const sql = `
      SELECT
        l.id,
        l.created_at AS "createdAt",
        l.action,
        l.actor_id   AS "actorId",
        l.meta,
        u.email      AS "actorEmail",
        u.user_type  AS "actorUserType"
      FROM app.iam_audit_log l
      LEFT JOIN app.iam_user u ON u.id = l.actor_id
      ${whereSql}
      ORDER BY l.created_at ${orderDir}, l.id ${orderDir}
      LIMIT ${p(limit)}
    `;

    try {
      const r = await this.db.query<AuditRow>(sql, params);
      return { items: r.rows };
    } catch (e: any) {
      this.log.error({ err: maskPgError(e) }, "audit search failed");
      throw e;
    }
  }

  async ping(): Promise<void> {
    await this.db.query("select 1 as ok");
  }

  /**
   * Verify audit hash-chain integrity for last N rows.
   *
   * REQUIREMENT:
   * Your audit table MUST include chain columns, one of these supported pairs:
   * - chain_hash + prev_chain_hash
   * - hash       + prev_hash
   *
   * If not present => throws (fail-closed), because "verifyChain" would be meaningless.
   *
   * SECURITY:
   * - Returns only ok/checked/firstBadId (never returns hashes).
   *
   * PERF:
   * - Bounded (max 5000)
   * - Selects only minimal columns
   */
  async verifyChain(limit: number): Promise<{
    ok: boolean;
    checked: number;
    firstBadId?: string | null;
  }> {
    const lim = clamp(Number(limit ?? 500), 1, 5000);

    try {
      // Detect which chain columns exist
      const cols = await this.db.query<{ column_name: string }>(
        `
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'app'
          AND table_name   = 'iam_audit_log'
          AND column_name IN ('chain_hash','prev_chain_hash','hash','prev_hash')
        `,
      );

      const set = new Set(cols.rows.map((r) => r.column_name));

      let hashCol: "chain_hash" | "hash" | null = null;
      let prevCol: "prev_chain_hash" | "prev_hash" | null = null;

      if (set.has("chain_hash") && set.has("prev_chain_hash")) {
        hashCol = "chain_hash";
        prevCol = "prev_chain_hash";
      } else if (set.has("hash") && set.has("prev_hash")) {
        hashCol = "hash";
        prevCol = "prev_hash";
      }

      if (!hashCol || !prevCol) {
        // Fail-closed: endpoint exists, but DB doesn’t support chain verification.
        // You must add columns + populate them when writing audit logs.
        throw new Error("AUDIT_CHAIN_COLUMNS_MISSING");
      }

      // Pull last N rows (DESC), then order ASC for verification
      // Note: id::text used so we can return firstBadId safely as string.
      const sql = `
        WITH recent AS (
          SELECT
            id::text     AS id,
            created_at   AS "createdAt",
            ${hashCol}::text AS hash,
            ${prevCol}::text AS "prevHash"
          FROM app.iam_audit_log
          ORDER BY created_at DESC, id DESC
          LIMIT $1
        )
        SELECT * FROM recent
        ORDER BY "createdAt" ASC, id ASC
      `;

      const r = await this.db.query<{
        id: string;
        createdAt: string;
        hash: string | null;
        prevHash: string | null;
      }>(sql, [lim]);

      const rows = r.rows ?? [];
      if (rows.length === 0) return { ok: true, checked: 0, firstBadId: null };

      let checked = 0;

      for (let i = 0; i < rows.length; i++) {
        checked++;

        // First row in the limited window cannot be fully validated unless we fetch one extra row before it.
        // We still validate internal links for i>0.
        if (i === 0) continue;

        const cur = rows[i]!;
        const prev = rows[i - 1]!;

        // If hashes are null/empty, treat as invalid chain
        if (!cur.prevHash || !prev.hash) {
          return { ok: false, checked, firstBadId: cur.id };
        }

        if (cur.prevHash !== prev.hash) {
          return { ok: false, checked, firstBadId: cur.id };
        }
      }

      return { ok: true, checked, firstBadId: null };
    } catch (e: any) {
      const msg = String(e?.message ?? "");
      if (msg === "AUDIT_CHAIN_COLUMNS_MISSING") {
        // Don’t mask this; it’s a controlled, actionable failure.
        // Service will still mask outward errors unless you choose otherwise.
        throw e;
      }

      this.log.error({ err: maskPgError(e) }, "audit verifyChain failed");
      throw e;
    }
  }
}
