// apps/api/src/audit/audit.service.ts
import {
  BadRequestException,
  Injectable,
  ForbiddenException,
} from "@nestjs/common";
import type { AuditSearchQuery, AuditWrite } from "./audit.types";
import { AuditRepo } from "./audit.repo";
import { redactAuditMeta } from "./audit.redact";
import { assertKnownAuditAction, metaSeemsSafe } from "./audit.taxonomy";

function clamp(n: number, min: number, max: number) {
  const x = Number.isFinite(n) ? n : min;
  return Math.max(min, Math.min(x, max));
}

function safeStr(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

type WriteCtx = {
  ip?: string;
  ua?: string;
  requestId?: string;
  sessionId?: string;
};

@Injectable()
export class AuditService {
  constructor(private readonly repo: AuditRepo) {}

  /**
   * High-security ABAC-aware search wrapper.
   * - Admin: unrestricted (no dept scope required)
   * - Subadmin: MUST have abacScope.departmentIds and repo must enforce it in SQL
   *
   * IMPORTANT: never trust departmentId filters coming from input body/query.
   */
  async searchAudit(principal: any, input: AuditSearchQuery, abacScope: any) {
    const userType = String(principal?.userType ?? "");

    let deptIds: string[] | null = null;
    if (userType === "subadmin") {
      const scoped = abacScope?.departmentIds;
      if (!Array.isArray(scoped) || scoped.length === 0) {
        throw new ForbiddenException("ABAC_SCOPE_MISSING");
      }
      // normalize to strings + cap size to prevent abuse
      deptIds = scoped.map((x: any) => String(x)).slice(0, 50);
    }

    // Cap expensive inputs
    const limit = clamp(Number(input.limit ?? 50), 1, 200);
    const needle = safeStr((input as any).q, 128);

    // NOTE: Repo must implement dept scoping using deptIds if present:
    // WHERE department_id = ANY($deptIds)
    return this.repo.search({
      ...(input as any),
      limit,
      cursor: (input as any).cursor ? String((input as any).cursor) : null,
      actorId: (input as any).actorId ? String((input as any).actorId) : null,
      action: (input as any).action ? String((input as any).action).slice(0, 128) : null,
      actionPrefix: (input as any).actionPrefix
        ? String((input as any).actionPrefix).slice(0, 64)
        : null,
      targetType: (input as any).targetType ? String((input as any).targetType).slice(0, 64) : null,
      targetId: (input as any).targetId ? String((input as any).targetId).slice(0, 128) : null,
      q: needle,

      // ABAC scope (repo uses it)
      departmentIds: deptIds, // <-- add this field in repo input type if needed
    } as any);
  }

  /**
   * ✅ Preferred API: audit with request context attached.
   * Controllers/guards should call this so we never miss ip/ua/requestId.
   */
  write(e: AuditWrite, ctx?: WriteCtx) {
    const action = safeStr((e as any).action, 128);
    if (!action) throw new BadRequestException("AUDIT_ACTION_REQUIRED");

    // Taxonomy enforcement (throws if unknown)
    assertKnownAuditAction(action);

    const actorType = safeStr((e as any).actorType, 32);
    if (!actorType) throw new BadRequestException("AUDIT_ACTOR_TYPE_REQUIRED");

    // Defense-in-depth: scrub + validate meta
    const meta = redactAuditMeta((e as any).meta);
    if (!metaSeemsSafe(meta)) throw new BadRequestException("AUDIT_META_FORBIDDEN");

    // Attach context (cap lengths to avoid abuse)
    const ip = safeStr(ctx?.ip ?? (e as any).ip, 128);
    const ua = safeStr(ctx?.ua ?? (e as any).ua, 512);
    const requestId = safeStr(ctx?.requestId, 80);
    const sessionId = safeStr(ctx?.sessionId, 80);

    const metaWithCtx =
      requestId || sessionId
        ? ({
            ...(meta as any),
            requestId: requestId ?? undefined,
            sessionId: sessionId ?? undefined,
          } as any)
        : meta;

    return this.repo.write({
      ...(e as any),
      action,
      actorType,
      actorId: (e as any).actorId ?? null,
      targetType: safeStr((e as any).targetType, 64),
      targetId: safeStr((e as any).targetId, 128),
      ip: ip ?? null,
      ua: ua ?? null,
      meta: metaWithCtx,
    });
  }

  /**
   * Legacy search (not ABAC-scoped).
   * Keep if other internal callers rely on it.
   * Prefer searchAudit(principal, input, abacScope).
   */
  search(q: AuditSearchQuery) {
    const limit = clamp(Number(q.limit ?? 50), 1, 200);
    const needle = safeStr((q as any).q, 128);

    return this.repo.search({
      ...(q as any),
      limit,
      cursor: (q as any).cursor ? String((q as any).cursor) : null,
      actorId: (q as any).actorId ? String((q as any).actorId) : null,
      action: (q as any).action ? String((q as any).action).slice(0, 128) : null,
      actionPrefix: (q as any).actionPrefix
        ? String((q as any).actionPrefix).slice(0, 64)
        : null,
      targetType: (q as any).targetType ? String((q as any).targetType).slice(0, 64) : null,
      targetId: (q as any).targetId ? String((q as any).targetId).slice(0, 128) : null,
      q: needle,
    } as any);
  }

  /**
   * Verify hash chain integrity for a bounded number of recent rows.
   * PERFORMANCE:
   * - Default small, cap at 5000
   * SECURITY:
   * - No secrets returned; repo should return only boolean + counts / first mismatch id.
   */
  verifyChain(limit?: number) {
    const lim = clamp(Number(limit ?? 500), 1, 5000);
    return this.repo.verifyChain(lim);
  }
}
