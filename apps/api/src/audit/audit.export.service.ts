import { ForbiddenException, Injectable } from "@nestjs/common";
import { AuditRepo } from "./audit.repo";
import { redactAuditMeta } from "./audit.redact";

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function safeNeedle(v: unknown, max = 128) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

type ExportArgs = {
  limit: number;                 // requested total rows
  q?: string | null;             // meta text filter
  includeMeta?: boolean;         // default false (safer)
};

@Injectable()
export class AuditExportService {
  constructor(private readonly repo: AuditRepo) {}

  /**
   * Streams NDJSON lines as an async generator to avoid loading large exports into memory.
   * Controller should pipe these chunks to the HTTP response.
   */
  async *exportNdjson(args: ExportArgs): AsyncGenerator<string> {
    const total = clamp(Number(args.limit ?? 0), 1, 5000); // hard cap
    if (total <= 0) throw new ForbiddenException("BAD_LIMIT");

    const q = safeNeedle(args.q, 128);
    const includeMeta = Boolean(args.includeMeta); // default false if not set

    let remaining = total;
    let cursor: string | null = null;

    while (remaining > 0) {
      const pageSize = Math.min(remaining, 200); // match repo clamp & avoid big responses
      const page = await this.repo.search({ limit: pageSize, cursor, q });

      for (const row of page.rows) {
        // Defense-in-depth: ensure meta is scrubbed and optionally omitted
        const out: any = {
          id: row.id,
          createdAt: row.createdAt,
          actorId: row.actorId,
          actorType: row.actorType,
          action: row.action,
          targetType: row.targetType,
          targetId: row.targetId,
          ip: row.ip,
          ua: row.ua,
          prevHash: row.prevHash,
          hash: row.hash,
        };

        if (includeMeta) out.meta = redactAuditMeta(row.meta);
        // else omit meta entirely to reduce sensitivity surface

        yield JSON.stringify(out) + "\n";

        remaining--;
        if (remaining <= 0) break;
      }

      if (!page.nextCursor || page.rows.length === 0) break;
      cursor = page.nextCursor;
    }
  }
}
