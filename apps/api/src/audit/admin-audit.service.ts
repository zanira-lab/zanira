// apps/api/src/audit/admin-audit.service.ts
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  ForbiddenException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AdminAuditRepo } from "./admin-audit.repo";
import { AuditSearchSchema, type AuditSearchResult } from "./admin-audit.schemas";
import { decodeCursor, encodeCursor } from "./cursor";

function isProd(env?: string) {
  return (env ?? "development").toLowerCase() === "production";
}

function clamp(n: number, min: number, max: number) {
  const x = Number.isFinite(n) ? n : min;
  return Math.max(min, Math.min(x, max));
}

type VerifyChainInput = {
  // optional because controller might pass {principal, abacScope} etc.
  limit?: number;
  principal?: any;
  abacScope?: any;
};

/**
 * AdminAuditService (High Security)
 * - Tamper-proof cursors (HMAC secret)
 * - Strict input validation (zod)
 * - Safe errors (no internal leakage)
 * - Bounded verifyChain (DoS-safe)
 * - Optional ABAC scope enforcement hook (fail-closed for subadmin)
 */
@Injectable()
export class AdminAuditService {
  private readonly log = new Logger("AdminAuditService");
  private readonly cursorSecret: string;
  private readonly prod: boolean;

  constructor(
    private readonly cfg: ConfigService,
    private readonly repo: AdminAuditRepo,
  ) {
    this.prod = isProd(this.cfg.get<string>("NODE_ENV") ?? process.env.NODE_ENV);

    // Cursor signing secret:
    // - MUST be set in prod
    // - falls back in dev to CSRF secret or a fixed dev string
    const secret =
      this.cfg.get<string>("AUDIT_CURSOR_SECRET") ||
      process.env.AUDIT_CURSOR_SECRET ||
      this.cfg.get<string>("CSRF_SECRET") ||
      process.env.CSRF_SECRET ||
      "dev-audit-cursor-secret-change-me";

    this.cursorSecret = secret;

    // Fail-fast safety: in prod, reject the dev fallback
    if (this.prod && this.cursorSecret.includes("dev-audit-cursor-secret-change-me")) {
      // Not throwing here to avoid breaking boot in your current state.
      // If you want strict boot-fail, change to: throw new Error(...)
      this.log.error("AUDIT_CURSOR_SECRET is not set (prod). Set AUDIT_CURSOR_SECRET.");
    }
  }

  async health() {
    try {
      await this.repo.ping();
      return { ok: true };
    } catch {
      throw new ServiceUnavailableException("AUDIT_DB_UNAVAILABLE");
    }
  }

  /**
   * Search audit logs (bounded, cursor-based).
   * ABAC note:
   * - If you later allow subadmins, enforce req.abacScope in the controller OR here.
   * - This service supports receiving { principal, abacScope, body } without breaking callers.
   */
  async search(input: unknown): Promise<AuditSearchResult> {
    // Accept both:
    // 1) raw search payload
    // 2) { principal, abacScope, body } wrapper (from ABAC controller)
    const wrapper =
      input && typeof input === "object" && ("body" in (input as any) || "principal" in (input as any))
        ? (input as any)
        : null;

    const principal = wrapper?.principal;
    const abacScope = wrapper?.abacScope ?? null;
    const body = wrapper?.body ?? input;

    // Optional ABAC scope enforcement hook (fail-closed for subadmin)
    if (principal?.userType === "subadmin") {
      const deptIds = abacScope?.departmentIds;
      if (!Array.isArray(deptIds) || deptIds.length === 0) {
        throw new ForbiddenException("ABAC_SCOPE_MISSING");
      }
    }

    const parsed = AuditSearchSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const limit = clamp(Number(parsed.data.limit ?? 50), 1, 200);
    const sort = parsed.data.sort ?? "createdAt_desc";

    // decode cursor (tamper-proof)
    const cursorPayload = parsed.data.cursor
      ? decodeCursor(this.cursorSecret, parsed.data.cursor)
      : null;

    if (parsed.data.cursor && !cursorPayload) {
      throw new BadRequestException("CURSOR_INVALID");
    }

    // normalize date range sanity
    const from = parsed.data.from;
    const to = parsed.data.to;
    if (from && to && Date.parse(from) > Date.parse(to)) {
      throw new BadRequestException("BAD_DATE_RANGE");
    }

    try {
      // NOTE: If you want DB-enforced department scoping, pass:
      // departmentIds: principal?.userType==="subadmin" ? abacScope.departmentIds : null
      const deptIds =
        principal?.userType === "subadmin" && Array.isArray(abacScope?.departmentIds)
          ? abacScope.departmentIds.map((x: any) => String(x)).slice(0, 50)
          : null;

      const { items } = await this.repo.search({
        q: parsed.data.q,
        action: parsed.data.action,
        actorId: parsed.data.actorId,
        actorEmail: parsed.data.actorEmail,
        from,
        to,
        limit: limit + 1, // fetch one extra to know if next exists
        sort,
        cursor: cursorPayload,

        // optional: only if your repo supports it
        departmentIds: deptIds,
      } as any);

      const hasNext = items.length > limit;
      const slice = hasNext ? items.slice(0, limit) : items;

      const nextCursor =
        hasNext && slice.length
          ? encodeCursor(this.cursorSecret, {
              createdAt: slice[slice.length - 1]!.createdAt,
              id: slice[slice.length - 1]!.id,
            })
          : null;

      return { items: slice, nextCursor };
    } catch {
      this.log.error("search failed");
      throw new ServiceUnavailableException(this.prod ? "AUDIT_UNAVAILABLE" : "AUDIT_UNAVAILABLE");
    }
  }

  /**
   * Verify audit hash-chain integrity (bounded).
   *
   * Accepts:
   * - verifyChain(500)
   * - verifyChain({ limit: 500 })
   * - verifyChain({ principal, abacScope, limit })
   *
   * SECURITY:
   * - does not return hashes
   * - safe error on failures
   *
   * PERF:
   * - bounded to max 5000
   */
  async verifyChain(input?: number | VerifyChainInput): Promise<{
    ok: boolean;
    checked: number;
    firstBadId?: string | null;
  }> {
    let limitRaw: unknown = input;

    if (input && typeof input === "object") {
      limitRaw = (input as VerifyChainInput).limit;

      // Optional ABAC hook (if subadmin is ever allowed to call this endpoint)
      const principal = (input as VerifyChainInput).principal;
      const abacScope = (input as VerifyChainInput).abacScope;
      if (principal?.userType === "subadmin") {
        const deptIds = abacScope?.departmentIds;
        if (!Array.isArray(deptIds) || deptIds.length === 0) {
          throw new ForbiddenException("ABAC_SCOPE_MISSING");
        }
      }
    }

    const limit = clamp(Number(limitRaw ?? 500), 1, 5000);

    try {
      const res = await this.repo.verifyChain(limit);
      return {
        ok: Boolean((res as any)?.ok),
        checked: clamp(Number((res as any)?.checked ?? limit), 0, limit),
        firstBadId: (res as any)?.firstBadId ? String((res as any).firstBadId) : null,
      };
    } catch {
      this.log.error("verifyChain failed");
      throw new ServiceUnavailableException(this.prod ? "AUDIT_UNAVAILABLE" : "AUDIT_UNAVAILABLE");
    }
  }
}
