// apps/api/src/admin/bnpl/bnpl.admin.loans.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Logger,
  Param,
  Patch,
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
import type { AuditCtx } from "../../bnpl/bnpl.repo";

import {
  AdminApplyLateFeeBody,
  AdminListLoansQuery,
  AdminLoanActionBody,
  AdminLoanIdParam,
  AdminOverdueQuery,
  AdminSetLoanStatusBody,
} from "./bnpl.admin.loan.schemas";

// -----------------------------
// Extra Zod schema (manual payment injection)
// -----------------------------

const Currency3 = z.string().trim().toUpperCase().length(3);

const AdminMarkPaidBody = z.object({
  opKey: z.string().trim().min(8).max(200),

  amountCents: z.coerce.number().int().min(1).max(2_000_000_000),
  currency: Currency3,

  provider: z.string().trim().min(2).max(40).default("platform_manual"),
  providerEventId: z.string().trim().min(6).max(200),
  providerRef: z.string().trim().max(200).optional(),

  note: z.string().trim().max(500).optional(),
  meta: z.record(z.string(), z.any()).optional(),
});

// -----------------------------
// helpers (safe request context)
// -----------------------------

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function reqIp(req: Request) {
  const xf = safeStr(req.headers["x-forwarded-for"], 128);
  if (xf) return xf.split(",")[0]!.trim();
  return safeStr((req as any).ip, 64) || safeStr(req.socket?.remoteAddress, 64);
}

function getRequestId(req: Request) {
  return safeStr((req as any).id ?? (req as any).requestId ?? req.headers["x-request-id"], 128);
}

function getAdminId(req: Request) {
  return (
    safeStr((req as any).user?.adminId, 80) ||
    safeStr((req as any).user?.admin_id, 80) ||
    safeStr((req as any).user?.id, 80) ||
    safeStr((req as any).user?.userId, 80) ||
    safeStr((req as any).user?.sub, 80) ||
    ""
  );
}

function auditCtx(req: Request, adminId: string): AuditCtx {
  return {
    actorType: "admin",
    actorId: adminId,
    requestId: getRequestId(req) || `req:${Date.now()}`,
    ip: reqIp(req),
    ua: safeStr(req.headers["user-agent"], 256),
  };
}

/**
 * Compatibility layer:
 * You currently have mixed service signatures across iterations.
 * This controller supports both shapes by dispatching based on function arity.
 */
function callCompat<T>(
  fn: any,
  preferred: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> {
  if (typeof fn !== "function") throw new BadRequestException("service method missing");
  // If function expects >= 2 args, it's likely the (input, audit) style.
  // If it expects 1 arg, it's likely the single-object style.
  // If it expects 3 args, it's likely (audit, loanId, body) style.
  const arity = Number(fn.length) || 0;
  if (arity >= 2) return preferred();
  return fallback();
}

// -----------------------------
// Controller (single, merged)
// -----------------------------

@UseGuards(SessionGuard, AdminOnlyGuard, ScopeGuard)
@Controller("admin/bnpl/loans")
export class BnplAdminLoansController {
  private readonly log = new Logger("BnplAdminLoansController");

  constructor(private readonly bnpl: BnplService) {}

  /**
   * List loans (filters + date range + overdueOnly)
   * GET /api/admin/bnpl/loans
   */
  @RequireScope("bnpl:ops:read")
  @Get()
  async list(@Query() q: unknown) {
    const parsed = AdminListLoansQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await (this.bnpl as any).adminListLoans(parsed.data);
    return { ok: true as const, data: out };
  }

  /**
   * Loan detail (schedule + payments + totals)
   * GET /api/admin/bnpl/loans/:loanId
   *
   * Uses adminGetLoanDetail if present, otherwise falls back to adminGetLoan({loanId})
   */
  @RequireScope("bnpl:ops:read")
  @Get(":loanId")
  async detail(@Param() p: unknown) {
    const parsed = AdminLoanIdParam.safeParse(p);
    if (!parsed.success) throw new BadRequestException("invalid loanId");

    const svc: any = this.bnpl;

    if (typeof svc.adminGetLoanDetail === "function") {
      const out = await svc.adminGetLoanDetail(parsed.data.loanId);
      return { ok: true as const, data: out };
    }

    if (typeof svc.adminGetLoan === "function") {
      const out = await svc.adminGetLoan({ loanId: parsed.data.loanId });
      return { ok: true as const, data: out };
    }

    throw new BadRequestException("service method missing: adminGetLoanDetail/adminGetLoan");
  }

  // ------------------------------------------------------------
  // Actions (approve/decline/activate/pause/freeze/unfreeze/writeoff/close)
  // ------------------------------------------------------------

  /**
   * Approve
   * POST /api/admin/bnpl/loans/:loanId/approve
   * PATCH /api/admin/bnpl/loans/:loanId/approve  (back-compat)
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/approve")
  @HttpCode(200)
  async approvePost(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    return this.approveImpl(p, body, req);
  }

  @RequireScope("bnpl:ops:write")
  @Patch(":loanId/approve")
  async approvePatch(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    return this.approveImpl(p, body, req);
  }

  private async approveImpl(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const audit = auditCtx(req, adminId);
    const svc: any = this.bnpl;

    // Preferred: adminApproveLoan({loanId, note?}, audit)
    // Fallback:  adminApproveLoan(audit, loanId, body)
    const out = await callCompat(
      svc.adminApproveLoan,
      async () =>
        svc.adminApproveLoan(
          { loanId: pp.data.loanId, note: (b.data as any).note },
          audit,
        ),
      async () => svc.adminApproveLoan(audit, pp.data.loanId, b.data),
    );

    return { ok: true as const, data: out };
  }

  /**
   * Decline
   * POST /api/admin/bnpl/loans/:loanId/decline
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/decline")
  @HttpCode(200)
  async decline(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const out = await (this.bnpl as any).adminDeclineLoan(auditCtx(req, adminId), pp.data.loanId, b.data);
    return { ok: true as const, data: out };
  }

  /**
   * Activate (approved -> active)
   * POST /api/admin/bnpl/loans/:loanId/activate
   * PATCH /api/admin/bnpl/loans/:loanId/activate (back-compat)
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/activate")
  @HttpCode(200)
  async activatePost(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    return this.activateImpl(p, body, req);
  }

  @RequireScope("bnpl:ops:write")
  @Patch(":loanId/activate")
  async activatePatch(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    return this.activateImpl(p, body, req);
  }

  private async activateImpl(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const audit = auditCtx(req, adminId);
    const svc: any = this.bnpl;

    // Preferred: single-object style you had earlier: adminActivateLoan({ loanId, opKey, note, audit })
    // Fallback: 3-arg ops style: adminActivateLoan(audit, loanId, body)
    const out = await callCompat(
      svc.adminActivateLoan,
      async () =>
        svc.adminActivateLoan({
          loanId: pp.data.loanId,
          ...(b.data as any),
          audit,
        }),
      async () => svc.adminActivateLoan(audit, pp.data.loanId, b.data),
    );

    return { ok: true as const, data: out };
  }

  /**
   * Pause (active -> paused)
   * POST /api/admin/bnpl/loans/:loanId/pause
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/pause")
  @HttpCode(200)
  async pause(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const out = await (this.bnpl as any).adminPauseLoan(auditCtx(req, adminId), pp.data.loanId, b.data);
    return { ok: true as const, data: out };
  }

  /**
   * Freeze (ops safety)
   * POST /api/admin/bnpl/loans/:loanId/freeze
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/freeze")
  @HttpCode(200)
  async freeze(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const out = await (this.bnpl as any).adminFreezeLoan(auditCtx(req, adminId), pp.data.loanId, b.data);
    return { ok: true as const, data: out };
  }

  /**
   * Unfreeze
   * POST /api/admin/bnpl/loans/:loanId/unfreeze
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/unfreeze")
  @HttpCode(200)
  async unfreeze(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const out = await (this.bnpl as any).adminUnfreezeLoan(auditCtx(req, adminId), pp.data.loanId, b.data);
    return { ok: true as const, data: out };
  }

  /**
   * Write-off
   * POST /api/admin/bnpl/loans/:loanId/writeoff
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/writeoff")
  @HttpCode(200)
  async writeoff(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const out = await (this.bnpl as any).adminWriteoffLoan(auditCtx(req, adminId), pp.data.loanId, b.data);
    return { ok: true as const, data: out };
  }

  /**
   * Close (completed)
   * POST /api/admin/bnpl/loans/:loanId/close
   * PATCH /api/admin/bnpl/loans/:loanId/close (back-compat)
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/close")
  @HttpCode(200)
  async closePost(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    return this.closeImpl(p, body, req);
  }

  @RequireScope("bnpl:ops:write")
  @Patch(":loanId/close")
  async closePatch(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    return this.closeImpl(p, body, req);
  }

  private async closeImpl(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const b = AdminLoanActionBody.safeParse(body);
    if (!b.success) return { ok: false as const, error: b.error.flatten() };

    const audit = auditCtx(req, adminId);
    const svc: any = this.bnpl;

    // Preferred: single-object style you had earlier: adminCloseLoan({ loanId, opKey, reason, note, audit })
    // Fallback: 3-arg ops style: adminCloseLoan(audit, loanId, body)
    const out = await callCompat(
      svc.adminCloseLoan,
      async () =>
        svc.adminCloseLoan({
          loanId: pp.data.loanId,
          ...(b.data as any),
          audit,
        }),
      async () => svc.adminCloseLoan(audit, pp.data.loanId, b.data),
    );

    return { ok: true as const, data: out };
  }

  // ------------------------------------------------------------
  // Manual payment injection (mark-paid)
  // ------------------------------------------------------------

  /**
   * Mark paid (manual payment injection)
   * POST /api/admin/bnpl/loans/:loanId/mark-paid
   *
   * Supports your earlier single-object service style:
   *   adminMarkPaid({ loanId, opKey, amountCents, currency, provider..., note?, meta?, audit })
   */
  @RequireScope("bnpl:ops:write")
  @Post(":loanId/mark-paid")
  @HttpCode(200)
  async markPaid(@Param() p: unknown, @Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const pp = AdminLoanIdParam.safeParse(p);
    if (!pp.success) throw new BadRequestException("invalid loanId");

    const parsed = AdminMarkPaidBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await (this.bnpl as any).adminMarkPaid({
      loanId: pp.data.loanId,
      ...parsed.data,
      audit: auditCtx(req, adminId),
    });

    return { ok: true as const, data: out };
  }

  // ------------------------------------------------------------
  // Ops dashboards / rare tools
  // ------------------------------------------------------------

  /**
   * Overdue dashboard
   * GET /api/admin/bnpl/loans/overdue/list
   */
  @RequireScope("bnpl:ops:read")
  @Get("overdue/list")
  async overdue(@Query() q: unknown) {
    const parsed = AdminOverdueQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await (this.bnpl as any).adminListOverdue(parsed.data);
    return { ok: true as const, data: out };
  }

  /**
   * Apply late fee (guarded, auditable)
   * POST /api/admin/bnpl/loans/apply-late-fee
   */
  @RequireScope("bnpl:ops:write")
  @Post("apply-late-fee")
  @HttpCode(200)
  async applyLateFee(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminApplyLateFeeBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await (this.bnpl as any).adminApplyLateFee(auditCtx(req, adminId), parsed.data);
    return { ok: true as const, data: out };
  }

  /**
   * Direct set status (rare; for ops tooling)
   * POST /api/admin/bnpl/loans/set-status
   */
  @RequireScope("bnpl:ops:write")
  @Post("set-status")
  @HttpCode(200)
  async setStatus(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminSetLoanStatusBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await (this.bnpl as any).adminSetLoanStatus(auditCtx(req, adminId), parsed.data);
    return { ok: true as const, data: out };
  }
}