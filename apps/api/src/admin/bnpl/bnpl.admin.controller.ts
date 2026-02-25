// apps/api/src/admin/bnpl/bnpl.admin.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";

import { SessionGuard } from "../../security/guards/session.guard";
import { AdminOnlyGuard } from "../guards/admin-only.guard";
import { ScopeGuard } from "../../security/rbac/scope.guard";
import { RequireScope } from "../../security/rbac/require-scope";

import { BnplService } from "../../bnpl/bnpl.service";

// Prefer your existing shared admin schemas (you already have this file)
import {
  AdminListLoansQuery,
  AdminLoanActionBody,
  AdminListOutboxQuery,
  AdminRetryEventBody,
  AdminManualAdjustBody,
  Uuid,
} from "../bnpl/bnpl.admin.schemas";

// -----------------------------
// Small safe helpers
// -----------------------------
function safeStr(v: unknown, max = 256) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function reqIp(req: Request) {
  const xf = safeStr(req.headers["x-forwarded-for"], 256);
  if (xf) return xf.split(",")[0]!.trim();
  return safeStr((req as any).ip, 64) || safeStr(req.socket?.remoteAddress, 64);
}

function getRequestId(req: Request) {
  return safeStr((req as any).id ?? (req as any).requestId ?? req.headers["x-request-id"], 128) || `req:${Date.now()}`;
}

function getAdminId(req: Request) {
  return (
    safeStr((req as any).user?.adminId, 80) ||
    safeStr((req as any).user?.admin_id, 80) ||
    safeStr((req as any).user?.id, 80) ||
    ""
  );
}

function auditCtx(req: Request, adminId: string) {
  return {
    actorType: "admin" as const,
    actorId: adminId,
    requestId: getRequestId(req),
    ip: reqIp(req),
    ua: safeStr(req.headers["user-agent"], 256),
  };
}

// -----------------------------
// Plan governance schemas (admin)
// (Keep them here to avoid “missing export member” issues.)
// -----------------------------
const Upper3 = z
  .string()
  .trim()
  .toUpperCase()
  .refine((s) => /^[A-Z]{3}$/.test(s), "currency must be 3 letters");

const AdminListPlansGovernanceQuery = z
  .object({
    currency: z.string().trim().optional().nullable(),
    activeOnly: z.coerce.boolean().optional().default(false),
    includeExpired: z.coerce.boolean().optional().default(false),
    includeFuture: z.coerce.boolean().optional().default(false),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  })
  .strict();

const AdminUpsertPlanGovernanceBody = z
  .object({
    code: z.string().trim().min(2).max(64),
    name: z.string().trim().min(2).max(120),
    termMonths: z.coerce.number().int().min(1).max(60),
    aprBps: z.coerce.number().int().min(0).max(100_000),
    feeBps: z.coerce.number().int().min(0).max(100_000),
    lateFeeCents: z.coerce.number().int().min(0).max(2_000_000_000),
    lateFeeCapCents: z.coerce.number().int().min(0).max(2_000_000_000),
    isActive: z.coerce.boolean(),
    currency: z.string().trim().default("XOF"),
    minPrincipalCents: z.coerce.number().int().min(1).max(2_000_000_000),
    maxPrincipalCents: z.coerce.number().int().min(1).max(2_000_000_000),
    expectedPlanVersion: z.coerce.number().int().min(0).optional().nullable(),
    effectiveFrom: z.string().trim().optional().nullable(), // YYYY-MM-DD (validated in repo/service)
    effectiveTo: z.string().trim().optional().nullable(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const cur = String(v.currency ?? "").trim().toUpperCase();
    if (cur && !/^[A-Z]{3}$/.test(cur)) ctx.addIssue({ code: "custom", path: ["currency"], message: "invalid currency" });
    if (v.maxPrincipalCents < v.minPrincipalCents) {
      ctx.addIssue({ code: "custom", path: ["maxPrincipalCents"], message: "maxPrincipalCents must be >= minPrincipalCents" });
    }
  });

const AdminSetPlanActiveBody = z
  .object({
    code: z.string().trim().min(2).max(64),
    isActive: z.coerce.boolean(),
  })
  .strict();

const AdminBulkSetPlansActiveBody = z
  .object({
    codes: z.array(z.string().trim().min(2).max(64)).min(1).max(200),
    isActive: z.coerce.boolean(),
  })
  .strict();

const AdminSetPlanEffectiveDatesBody = z
  .object({
    code: z.string().trim().min(2).max(64),
    effectiveFrom: z.string().trim().min(10).max(16),
    effectiveTo: z.string().trim().min(10).max(16).optional().nullable(),
    expectedPlanVersion: z.coerce.number().int().min(0).optional().nullable(),
  })
  .strict();

// -----------------------------
// Disputes schemas (admin)
// -----------------------------
const HoldBody = z
  .object({
    hold: z.coerce.boolean(),
    reason: z.string().trim().max(200).optional().nullable(),
  })
  .strict();

const DisputeStatusBody = z
  .object({
    status: z.enum(["open", "under_review", "resolved", "rejected"]),
  })
  .strict();

// ============================================================
// Controller
// ============================================================

@UseGuards(SessionGuard, AdminOnlyGuard, ScopeGuard)
@Controller("admin/bnpl")
export class BnplAdminController {
  constructor(private readonly bnpl: BnplService) {}

  // ==========================================================
  // Plans (Governance)
  // ==========================================================

  /**
   * Governance list (supports includeFuture/includeExpired)
   * GET /api/admin/bnpl/plans/governance
   */
  @RequireScope("bnpl:plans:read")
  @Get("plans/governance")
  async listPlansGovernance(@Query() q: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminListPlansGovernanceQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminListPlansGovernance({
      currency: parsed.data.currency ?? null,
      activeOnly: !!parsed.data.activeOnly,
      includeExpired: !!parsed.data.includeExpired,
      includeFuture: !!parsed.data.includeFuture,
      limit: parsed.data.limit,
    });

    return { ok: true as const, data: out };
  }

  /**
   * Get plan by code
   * GET /api/admin/bnpl/plans/:code
   */
  @RequireScope("bnpl:plans:read")
  @Get("plans/:code")
  async getPlan(@Param("code") code: string) {
    const c = safeStr(code, 64).toUpperCase();
    if (!c) throw new BadRequestException("code required");
    const plan = await this.bnpl.adminGetPlanByCode(c);
    return { ok: true as const, data: plan };
  }

  /**
   * Upsert plan + optional effective dates
   * POST /api/admin/bnpl/plans/upsert
   */
  @RequireScope("bnpl:plans:write")
  @Post("plans/upsert")
  @HttpCode(200)
  async upsertPlan(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminUpsertPlanGovernanceBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    // hard-enforce XOF-only in controller too (service enforces again)
    const currency = Upper3.safeParse(parsed.data.currency ?? "XOF");
    if (!currency.success) return { ok: false as const, error: currency.error.flatten() };
    if (currency.data !== "XOF") throw new BadRequestException("currency must be XOF");

    const out = await this.bnpl.adminUpsertPlan(auditCtx(req, adminId), {
      ...parsed.data,
      currency: "XOF",
      expectedPlanVersion: parsed.data.expectedPlanVersion ?? undefined,
      effectiveFrom: parsed.data.effectiveFrom ?? null,
      effectiveTo: parsed.data.effectiveTo ?? null,
    });

    return { ok: true as const, data: out };
  }

  /**
   * Set single plan active
   * POST /api/admin/bnpl/plans/active
   */
  @RequireScope("bnpl:plans:write")
  @Post("plans/active")
  @HttpCode(200)
  async setPlanActive(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminSetPlanActiveBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminSetPlanActive(auditCtx(req, adminId), parsed.data.code, !!parsed.data.isActive);
    return { ok: true as const, data: out ?? { updated: true } };
  }

  /**
   * Bulk enable/disable plans
   * POST /api/admin/bnpl/plans/bulk-active
   */
  @RequireScope("bnpl:plans:write")
  @Post("plans/bulk-active")
  @HttpCode(200)
  async bulkSetPlansActive(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminBulkSetPlansActiveBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminBulkSetPlansActive(auditCtx(req, adminId), parsed.data.codes, !!parsed.data.isActive);
    return { ok: true as const, data: out };
  }

  /**
   * Set effective dates (schedule)
   * POST /api/admin/bnpl/plans/effective-dates
   */
  @RequireScope("bnpl:plans:write")
  @Post("plans/effective-dates")
  @HttpCode(200)
  async setPlanEffectiveDates(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminSetPlanEffectiveDatesBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminSetPlanEffectiveDates(
      auditCtx(req, adminId),
      parsed.data.code,
      parsed.data.effectiveFrom,
      parsed.data.effectiveTo ?? null,
      typeof parsed.data.expectedPlanVersion === "number" ? parsed.data.expectedPlanVersion : null,
    );

    return { ok: true as const, data: out };
  }

  // ==========================================================
  // Loan ops console
  // ==========================================================

  @RequireScope("bnpl:loans:read")
  @Get("loans")
  async listLoans(@Query() q: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminListLoansQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminListLoans(auditCtx(req, adminId), {
      limit: parsed.data.limit,
      offset: parsed.data.offset,
      status: parsed.data.status ?? null,
      customerId: parsed.data.customerId ?? null,
      vendorId: parsed.data.vendorId ?? null,
      orderId: parsed.data.orderId ?? null,
      from: (parsed.data as any).from ?? null,
      to: (parsed.data as any).to ?? null,
    });

    return { ok: true as const, data: out };
  }

  @RequireScope("bnpl:loans:read")
  @Get("loans/:loanId")
  async getLoan(@Param("loanId") loanId: string, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");
    if (!Uuid.safeParse(loanId).success) throw new BadRequestException("invalid loanId");

    const out = await this.bnpl.adminGetLoanFull(auditCtx(req, adminId), loanId);
    return { ok: true as const, data: out };
  }

  // Actions: approve/decline/activate/pause/writeoff/close/freeze
  @RequireScope("bnpl:loans:write")
  @Post("loans/action")
  @HttpCode(200)
  async loanAction(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminLoanActionBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminLoanAction(auditCtx(req, adminId), {
      loanId: parsed.data.loanId,
      action: parsed.data.action,
      reason: parsed.data.reason ?? null,
    });

    return { ok: true as const, data: out };
  }

  // Rare: manual adjust (guarded + idempotent)
  @RequireScope("bnpl:loans:write")
  @Post("loans/manual-adjust")
  @HttpCode(200)
  async manualAdjust(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminManualAdjustBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminManualAdjust(auditCtx(req, adminId), parsed.data);
    return { ok: true as const, data: out };
  }

  // ==========================================================
  // Queue viewers + retries
  // ==========================================================

  @RequireScope("bnpl:queues:read")
  @Get("outbox")
  async listOutbox(@Query() q: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminListOutboxQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminListOutbox(auditCtx(req, adminId), parsed.data);
    return { ok: true as const, data: out };
  }

  @RequireScope("bnpl:queues:write")
  @Post("outbox/retry")
  @HttpCode(200)
  async retryOutbox(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminRetryEventBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminRetryOutboxEvent(auditCtx(req, adminId), parsed.data.eventId, {
      availableNow: !!parsed.data.availableNow,
    });

    return { ok: true as const, data: out };
  }

  // Convenience endpoints for UI tabs:
  @RequireScope("bnpl:queues:read")
  @Get("queues/provider-events")
  async providerQueue(@Query() q: unknown, @Req() req: Request) {
    return this.listOutbox({ ...(q as any), handler: "payment_provider" }, req);
  }

  @RequireScope("bnpl:queues:read")
  @Get("queues/settlement")
  async settlementQueue(@Query() q: unknown, @Req() req: Request) {
    return this.listOutbox({ ...(q as any), handler: "settlement" }, req);
  }

  @RequireScope("bnpl:queues:read")
  @Get("queues/ledger-forwarder")
  async ledgerQueue(@Query() q: unknown, @Req() req: Request) {
    return this.listOutbox({ ...(q as any), handler: "ledger_forwarder" }, req);
  }

  // ==========================================================
  // Reconciliation / mismatches
  // ==========================================================

  @RequireScope("bnpl:loans:read")
  @Get("recon/captured-not-allocated")
  async capturedNotAllocated(@Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");
    const out = await this.bnpl.adminCapturedNotAllocated(auditCtx(req, adminId));
    return { ok: true as const, data: out };
  }

  @RequireScope("bnpl:loans:read")
  @Get("recon/allocation-missing-ledger-event")
  async allocMissingLedger(@Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");
    const out = await this.bnpl.adminAllocationMissingLedgerEvent(auditCtx(req, adminId));
    return { ok: true as const, data: out };
  }

  // ==========================================================
  // Disputes (admin)
  // ==========================================================

  /**
   * POST /api/admin/bnpl/disputes/:id/hold
   */
  @RequireScope("bnpl:disputes:write")
  @Post("disputes/:id/hold")
  @HttpCode(200)
  async setDisputeHold(@Param("id") id: string, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");
    if (!Uuid.safeParse(id).success) throw new BadRequestException("invalid id");

    const parsed = HoldBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    await this.bnpl.adminSetDisputeHold(auditCtx(req, adminId), id, !!parsed.data.hold, parsed.data.reason ?? null);
    return { ok: true as const };
  }

  /**
   * POST /api/admin/bnpl/disputes/:id/status
   */
  @RequireScope("bnpl:disputes:write")
  @Post("disputes/:id/status")
  @HttpCode(200)
  async setDisputeStatus(@Param("id") id: string, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");
    if (!Uuid.safeParse(id).success) throw new BadRequestException("invalid id");

    const parsed = DisputeStatusBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    await this.bnpl.adminSetDisputeStatus(auditCtx(req, adminId), id, parsed.data.status);
    return { ok: true as const };
  }
}