// apps/api/src/admin/bnpl/bnpl.admin.plan.controller.ts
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

import { SessionGuard } from "../../security/guards/session.guard";
import { AdminOnlyGuard } from "../guards/admin-only.guard";
import { ScopeGuard } from "../../security/rbac/scope.guard";
import { RequireScope } from "../../security/rbac/require-scope";

import { BnplService } from "../../bnpl/bnpl.service";
import {
  AdminBulkSetPlansActiveBody,
  AdminListPlansQuery,
  AdminSetPlanActiveBody,
  AdminSetPlanEffectiveDatesBody,
  AdminUpsertPlanBody,
  PlanCode,
} from "./bnpl.admin.plan.schemas";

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
    ""
  );
}

function auditCtx(req: Request, adminId: string) {
  return {
    actorType: "admin",
    actorId: adminId,
    requestId: getRequestId(req),
    ip: reqIp(req),
    ua: safeStr(req.headers["user-agent"], 256),
  };
}

@UseGuards(SessionGuard, AdminOnlyGuard, ScopeGuard)
@Controller("admin/bnpl/plans")
export class BnplAdminPlanController {
  constructor(private readonly bnpl: BnplService) {}

  /**
   * List plans (governance view)
   * GET /api/admin/bnpl/plans
   */
  @RequireScope("bnpl:pricing:read")
  @Get()
  async list(@Query() q: unknown) {
    const parsed = AdminListPlansQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminListPlansGovernance({
      currency: parsed.data.currency ?? null,
      activeOnly: !!parsed.data.activeOnly,
      limit: parsed.data.limit,
      includeExpired: !!parsed.data.includeExpired,
      includeFuture: !!parsed.data.includeFuture,
    });

    return { ok: true as const, data: out };
  }

  /**
   * Get plan by code
   * GET /api/admin/bnpl/plans/:code
   */
  @RequireScope("bnpl:pricing:read")
  @Get(":code")
  async get(@Param("code") code: string) {
    const c = PlanCode.safeParse(code);
    if (!c.success) throw new BadRequestException("invalid code");

    const out = await this.bnpl.adminGetPlanByCode(c.data);
    return { ok: true as const, data: out };
  }

  /**
   * Upsert plan (with optional expectedPlanVersion + effective dates)
   * POST /api/admin/bnpl/plans/upsert
   */
  @RequireScope("bnpl:pricing:write")
  @Post("upsert")
  @HttpCode(200)
  async upsert(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminUpsertPlanBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminUpsertPlan(
      auditCtx(req, adminId),
      {
        code: parsed.data.code,
        name: parsed.data.name,
        termMonths: parsed.data.termMonths,
        aprBps: parsed.data.aprBps,
        feeBps: parsed.data.feeBps,
        lateFeeCents: parsed.data.lateFeeCents,
        lateFeeCapCents: parsed.data.lateFeeCapCents,
        isActive: parsed.data.isActive,
        currency: parsed.data.currency, // XOF
        minPrincipalCents: parsed.data.minPrincipalCents,
        maxPrincipalCents: parsed.data.maxPrincipalCents,
        expectedPlanVersion: parsed.data.expectedPlanVersion,
        effectiveFrom: parsed.data.effectiveFrom ?? null,
        effectiveTo: parsed.data.effectiveTo ?? null,
      },
    );

    return { ok: true as const, data: out };
  }

  /**
   * Set active flag
   * POST /api/admin/bnpl/plans/active
   */
  @RequireScope("bnpl:pricing:write")
  @Post("active")
  @HttpCode(200)
  async setActive(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminSetPlanActiveBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    await this.bnpl.adminSetPlanActive(auditCtx(req, adminId), parsed.data.code, parsed.data.isActive);
    return { ok: true as const };
  }

  /**
   * Bulk enable/disable
   * POST /api/admin/bnpl/plans/bulk-active
   */
  @RequireScope("bnpl:pricing:write")
  @Post("bulk-active")
  @HttpCode(200)
  async bulkActive(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminBulkSetPlansActiveBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminBulkSetPlansActive(
      auditCtx(req, adminId),
      parsed.data.codes,
      parsed.data.isActive,
    );

    return { ok: true as const, data: out };
  }

  /**
   * Scheduling endpoint (effective_from / effective_to)
   * POST /api/admin/bnpl/plans/effective
   */
  @RequireScope("bnpl:pricing:write")
  @Post("effective")
  @HttpCode(200)
  async setEffective(@Body() body: unknown, @Req() req: Request) {
    const adminId = getAdminId(req);
    if (!adminId) throw new BadRequestException("missing admin identity");

    const parsed = AdminSetPlanEffectiveDatesBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.adminSetPlanEffectiveDates(
      auditCtx(req, adminId),
      parsed.data.code,
      parsed.data.effectiveFrom,
      parsed.data.effectiveTo ?? null,
      parsed.data.expectedPlanVersion ?? null,
    );

    return { ok: true as const, data: out };
  }
}