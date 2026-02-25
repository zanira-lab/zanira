import { Inject, Injectable, BadRequestException } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_IAM } from "../db/db.tokens";
import type { AuditEvent, AuditSearchQuery, AuditWrite } from "./audit.types";
import { redactAuditMeta } from "./audit.redact";
import { buildAuditChainHash } from "./audit.hashchain";

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function clampString(s: unknown, max: number) {
  const v = String(s ?? "").trim();
  if (!v) return null;
  return v.length > max ? v.slice(0, max) : v;
}

@Injectable()
export class AuditRepo {
  constructor(@Inject(DB_IAM) private readonly db: Pool) {}

  /**
   * Insert audit log entry (append-only) with a tamper-evident chain.
   *
   * High-security properties:
   * - transaction + lock prevents concurrent fork of prevHash
   * - deterministic ordering uses (created_at, id)
   * - meta is scrubbed before persistence
   */
  async write(input: AuditWrite): Promise<{ id: string; hash: string }> {
    const createdAt = new Date().toISOString();
    const meta = redactAuditMeta(input.meta);

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      // Lock the current chain head so concurrent writers serialize.
      // Deterministic ordering: created_at desc, id desc
      const last = await client.query<{ hash: string }>(
        `
        select hash
        from app.iam_audit_log
        order by created_at desc, id desc
        limit 1
        for update
        `,
      );

      const prevHash = last.rows[0]?.hash ?? null;
      const hash = buildAuditChainHash(prevHash, { ...input, meta }, createdAt);

      const r = await client.query<{ id: string }>(
        `
        insert into app.iam_audit_log
          (actor_id, actor_type, action, target_type, target_id, ip, ua, meta, prev_hash, hash, created_at)
        values
          ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        returning id
        `,
        [
          input.actorId ?? null,
          input.actorType,
          input.action,
          input.targetType ?? null,
          input.targetId ?? null,
          input.ip ?? null,
          input.ua ?? null,
          meta ?? null,
          prevHash,
          hash,
          createdAt,
        ],
      );

      await client.query("COMMIT");
      return { id: r.rows[0]!.id, hash };
    } catch (e: any) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore rollback failure
      }
      throw e;
    } finally {
      client.release();
    }
  }

  async search(q: AuditSearchQuery): Promise<{ rows: AuditEvent[]; nextCursor: string | null }> {
    const limit = clamp(Number(q.limit ?? 50), 1, 200);

    const where: string[] = [];
    const params: any[] = [];

    // cursor must be ISO-ish; we keep it simple and safe
    if (q.cursor) {
      params.push(String(q.cursor));
      where.push(`created_at < $${params.length}`);
    }

    if (q.actorId) {
      params.push(String(q.actorId));
      where.push(`actor_id = $${params.length}`);
    }

    if (q.actorType) {
      params.push(q.actorType);
      where.push(`actor_type = $${params.length}`);
    }

    if (q.action) {
      params.push(String(q.action));
      where.push(`action = $${params.length}`);
    }

    if (q.actionPrefix) {
      // limit prefix length to prevent weird huge LIKE patterns
      const pref = clampString(q.actionPrefix, 64);
      if (pref) {
        params.push(pref + "%");
        where.push(`action like $${params.length}`);
      }
    }

    if (q.targetType) {
      params.push(String(q.targetType));
      where.push(`target_type = $${params.length}`);
    }

    if (q.targetId) {
      params.push(String(q.targetId));
      where.push(`target_id = $${params.length}`);
    }

    if (q.q) {
      // cap to prevent expensive giant patterns
      const needle = clampString(q.q, 128);
      if (needle) {
        // NOTE: meta::text ILIKE is inherently expensive; consider GIN/trgm index if used heavily.
        params.push(`%${needle}%`);
        where.push(`meta::text ilike $${params.length}`);
      }
    }

    // parameterize limit (avoid string interpolation)
    params.push(limit);

    const sql = `
      select
        id,
        created_at as "createdAt",
        actor_id as "actorId",
        actor_type as "actorType",
        action,
        target_type as "targetType",
        target_id as "targetId",
        ip,
        ua,
        prev_hash as "prevHash",
        hash,
        meta
      from app.iam_audit_log
      ${where.length ? "where " + where.join(" and ") : ""}
      order by created_at desc, id desc
      limit $${params.length}
    `;

    const r = await this.db.query<AuditEvent>(sql, params);

    const nextCursor = r.rows.length === limit ? r.rows[r.rows.length - 1]!.createdAt : null;
    return { rows: r.rows, nextCursor };
  }

  /**
   * Verify chain integrity for the last N records (admin-only).
   * Deterministic ordering is required.
   */
  async verifyChain(limit = 500): Promise<{ ok: boolean; checked: number; brokenAtId?: string }> {
    const lim = clamp(Number(limit), 1, 5000);

    const r = await this.db.query<any>(
      `
      select
        id,
        created_at as "createdAt",
        actor_id as "actorId",
        actor_type as "actorType",
        action,
        target_type as "targetType",
        target_id as "targetId",
        ip,
        ua,
        meta,
        prev_hash as "prevHash",
        hash
      from app.iam_audit_log
      order by created_at desc, id desc
      limit $1
      `,
      [lim],
    );

    // reverse to verify forward
    const rows = [...r.rows].reverse();
    let prev: string | null = null;

    for (const row of rows) {
      const computed = buildAuditChainHash(
        prev,
        {
          actorId: row.actorId,
          actorType: row.actorType,
          action: row.action,
          targetType: row.targetType,
          targetId: row.targetId,
          ip: row.ip,
          ua: row.ua,
          meta: row.meta, // already stored scrubbed; hash builder must be canonical
        },
        row.createdAt,
      );

      if (row.prevHash !== prev || row.hash !== computed) {
        return { ok: false, checked: rows.length, brokenAtId: row.id };
      }
      prev = row.hash;
    }

    return { ok: true, checked: rows.length };
  }
}
