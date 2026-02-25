// apps/api/src/wallet/integrity/integrity.repo.ts
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Pool } from "pg";

import { DB_WALLET } from "../../db/db.tokens";
import {
  INTEGRITY_VIEWS,
  INTEGRITY_VIEW_META,
  type IntegrityViewKey,
  type IntegrityListResult,
  normalizeSafeOrderBy,
  normalizeSearchTerm,
} from "./integrity.types";
import type { IntegrityListQuery } from "./integrity.schemas";

/**
 * SECURITY: repository uses a hard whitelist for view identifiers.
 * We never interpolate user-supplied identifiers.
 */
@Injectable()
export class IntegrityRepo {
  private readonly log = new Logger("IntegrityRepo");
  constructor(@Inject(DB_WALLET) private readonly db: Pool) {}

  async listFromView(viewKey: IntegrityViewKey, query: IntegrityListQuery): Promise<IntegrityListResult> {
    const view = INTEGRITY_VIEWS[viewKey];
    const meta = INTEGRITY_VIEW_META[viewKey];

    const limit = query.limit;
    const offset = query.offset;

    const orderBy = normalizeSafeOrderBy(viewKey, query.orderBy);
    const dir = query.orderDir === "asc" ? "ASC" : "DESC";

    const q = normalizeSearchTerm(query.q);

    // Optional severity heuristic — applied to `issue` only if view appears to have it
    const severity = query.severity;

    // Build WHERE safely using only predefined searchable columns
    const where: string[] = [];
    const params: any[] = [];

    if (q) {
      const cols = meta.searchableColumns;
      if (cols.length) {
        // (col::text ILIKE $n OR ...)
        const likeParts: string[] = [];
        for (const c of cols) {
          // Safe column id: ensure identifier-like
          if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(c)) continue;
          likeParts.push(`${c}::text ILIKE $${params.length + 1}`);
        }
        if (likeParts.length) {
          params.push(`%${q}%`);
          where.push(`(${likeParts.join(" OR ")})`);
        }
      }
    }

    if (severity) {
      // very conservative heuristic, avoids missing DB columns:
      // we only apply if `issue` is in searchableColumns OR defaultOrderBy includes issue
      const hasIssue =
        meta.searchableColumns.includes("issue") || meta.defaultOrderBy === "issue";

      if (hasIssue) {
        // high: contains 'mismatch', 'missing', 'negative', 'gap'
        // medium: contains 'warn', 'partial'
        // low: everything else
        const col = "issue";
        if (severity === "high") {
          where.push(
            `(${col} ILIKE '%mismatch%' OR ${col} ILIKE '%missing%' OR ${col} ILIKE '%negative%' OR ${col} ILIKE '%gap%')`,
          );
        } else if (severity === "medium") {
          where.push(`(${col} ILIKE '%warn%' OR ${col} ILIKE '%partial%')`);
        } else {
          // low: exclude high/medium patterns
          where.push(
            `NOT (${col} ILIKE '%mismatch%' OR ${col} ILIKE '%missing%' OR ${col} ILIKE '%negative%' OR ${col} ILIKE '%gap%' OR ${col} ILIKE '%warn%' OR ${col} ILIKE '%partial%')`,
          );
        }
      }
    }

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

    // IMPORTANT: view + orderBy are interpolated, but both come from strict allowlists.
    const sql = `
      SELECT *
      FROM ${view}
      ${whereSql}
      ORDER BY ${orderBy} ${dir}
      LIMIT $${params.length + 1}
      OFFSET $${params.length + 2}
    `;

    params.push(limit, offset);

    const res = await this.db.query(sql, params);

    return {
      view,
      tier: meta.tier,
      limit,
      offset,
      rows: res.rows as Record<string, unknown>[],
    };
  }
}