// apps/api/src/vendor/bnpl/vendor.bnpl.controller.ts
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";

import { VendorOnlyGuard } from "../guards/vendor-only.guard";
import { BnplService } from "../../bnpl/bnpl.service";

// -----------------------------
// Zod schemas
// -----------------------------
const Uuid = z.string().uuid();

const Currency3 = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{3}$/.test(s), "currency must be 3 letters");

const DateYmd = z
  .string()
  .trim()
  .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s), "date must be YYYY-MM-DD");

const ListVendorLoansQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(50_000).default(0),

    status: z.string().trim().min(1).max(40).optional(),
    currency: Currency3.optional(),

    // optional filters
    customerId: Uuid.optional(),
    orderId: z.string().trim().min(1).max(140).optional(),
  })
  .strict();

const RangeQuery = z
  .object({
    from: DateYmd,
    to: DateYmd,
  })
  .strict();

const RangePageQuery = RangeQuery.extend({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(50_000).default(0),
}).strict();

const CreateDisputeBody = z
  .object({
    orderId: z.string().trim().min(1).max(140),
    loanId: Uuid.optional().nullable(),
    customerId: Uuid.optional().nullable(),
    reason: z.string().trim().min(3).max(200),
    details: z.string().trim().max(2000).optional().nullable(),
  })
  .strict();

const ListDisputesQuery = z
  .object({
    status: z.string().trim().min(1).max(30).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(50_000).default(0),
  })
  .strict();

// -----------------------------
// Helpers (controller-scoped)
// -----------------------------
function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function getVendorId(req: Request) {
  // Align with your auth shape (SessionGuard -> req.user)
  const u = (req as any).user;
  return (
    safeStr(u?.vendorId, 80) ||
    safeStr(u?.vendor_id, 80) ||
    safeStr(u?.id, 80) ||
    ""
  );
}

function auditCtx(req: Request, vendorId: string) {
  return {
    actorType: "vendor",
    actorId: vendorId,
    requestId: safeStr(
      (req as any).id ??
        (req as any).requestId ??
        req.headers["x-request-id"],
      128,
    ),
    ip: safeStr((req as any).ip, 64),
    ua: safeStr(req.headers["user-agent"], 256),
  };
}

// ============================================================
// Controller
// ============================================================

@UseGuards(VendorOnlyGuard)
@Controller("vendor/bnpl")
export class VendorBnplController {
  constructor(private readonly bnpl: BnplService) {}

  // ============================================================
  // A) Loans visibility
  // ============================================================

  /**
   * Vendor list loans (scoped)
   * GET /api/vendor/bnpl/loans
   */
  @Get("loans")
  async listLoans(@Query() q: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = ListVendorLoansQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    // ✅ High-security: service enforces audit/vendor match again (defense-in-depth)
    const out = await this.bnpl.vendorListLoans(
      auditCtx(req, vendorId) as any,
      vendorId,
      {
        limit: parsed.data.limit,
        offset: parsed.data.offset,
        status: parsed.data.status,
        currency: parsed.data.currency,
        orderId: parsed.data.orderId,
        customerId: parsed.data.customerId,
      } as any,
    );

    return { ok: true as const, ...out };
  }

  /**
   * Vendor get loan (scoped)
   * GET /api/vendor/bnpl/loans/:loanId
   */
  @Get("loans/:loanId")
  async getLoan(@Param("loanId") loanId: string, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");
    if (!Uuid.safeParse(loanId).success) throw new BadRequestException("invalid loanId");

    const out = await this.bnpl.vendorGetLoan(auditCtx(req, vendorId) as any, vendorId, loanId);
    return { ok: true as const, data: out };
  }

  // ============================================================
  // B) Settlement transparency
  // ============================================================

  /**
   * Settlement summary (scoped)
   * GET /api/vendor/bnpl/settlements/summary?from=YYYY-MM-DD&to=YYYY-MM-DD
   */
  @Get("settlements/summary")
  async settlementSummary(@Query() q: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = RangeQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.vendorSettlementSummary(
      auditCtx(req, vendorId) as any,
      vendorId,
      parsed.data,
    );
    return { ok: true as const, data: out };
  }

  /**
   * Settlement entries (scoped)
   * GET /api/vendor/bnpl/settlements/entries?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=..&offset=..
   */
  @Get("settlements/entries")
  async settlementEntries(@Query() q: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = RangePageQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.vendorSettlementEntries(
      auditCtx(req, vendorId) as any,
      vendorId,
      parsed.data,
    );
    return { ok: true as const, ...out };
  }

  // ============================================================
  // C) Benefits analytics
  // ============================================================

  /**
   * Benefits daily summary (scoped)
   * GET /api/vendor/bnpl/benefits/summary?from=YYYY-MM-DD&to=YYYY-MM-DD
   */
  @Get("benefits/summary")
  async benefitsDaily(@Query() q: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = RangeQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.vendorBenefitsDaily(
      auditCtx(req, vendorId) as any,
      vendorId,
      parsed.data,
    );
    return { ok: true as const, data: out };
  }

  /**
   * Benefits by product (scoped)
   * GET /api/vendor/bnpl/benefits/by-product?from=...&to=...&limit=..&offset=..
   */
  @Get("benefits/by-product")
  async benefitsByProduct(@Query() q: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = RangePageQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.vendorBenefitsByProduct(
      auditCtx(req, vendorId) as any,
      vendorId,
      parsed.data,
    );
    return { ok: true as const, ...out };
  }

  /**
   * Benefits by customer (scoped)
   * GET /api/vendor/bnpl/benefits/by-customer?from=...&to=...&limit=..&offset=..
   */
  @Get("benefits/by-customer")
  async benefitsByCustomer(@Query() q: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = RangePageQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.vendorBenefitsByCustomer(
      auditCtx(req, vendorId) as any,
      vendorId,
      parsed.data,
    );
    return { ok: true as const, ...out };
  }

  // ============================================================
  // D) Disputes
  // ============================================================

  /**
   * Create dispute (scoped)
   * POST /api/vendor/bnpl/disputes
   */
  @Post("disputes")
  async createDispute(@Body() body: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = CreateDisputeBody.safeParse(body);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.vendorCreateDispute(
      auditCtx(req, vendorId) as any,
      vendorId,
      parsed.data,
    );
    return { ok: true as const, data: out };
  }

  /**
   * List disputes (scoped)
   * GET /api/vendor/bnpl/disputes?status=..&limit=..&offset=..
   */
  @Get("disputes")
  async listDisputes(@Query() q: unknown, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const parsed = ListDisputesQuery.safeParse(q);
    if (!parsed.success) return { ok: false as const, error: parsed.error.flatten() };

    const out = await this.bnpl.vendorListDisputes(
      auditCtx(req, vendorId) as any,
      vendorId,
      parsed.data,
    );
    return { ok: true as const, ...out };
  }

  /**
   * Get dispute (scoped)
   * GET /api/vendor/bnpl/disputes/:id
   */
  @Get("disputes/:id")
  async getDispute(@Param("id") id: string, @Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");
    if (!Uuid.safeParse(id).success) throw new BadRequestException("invalid id");

    const out = await this.bnpl.vendorGetDispute(auditCtx(req, vendorId) as any, vendorId, id);
    return { ok: true as const, data: out };
  }

  // ============================================================
  // Optional: vendor metrics (kept from your original controller)
  // ============================================================

  /**
   * Vendor metrics
   * GET /api/vendor/bnpl/metrics
   *
   * Calls bnpl.vendorMetrics if implemented, otherwise returns safe placeholder.
   */
  @Get("metrics")
  async metrics(@Req() req: Request) {
    const vendorId = getVendorId(req);
    if (!vendorId) throw new BadRequestException("missing vendor identity");

    const audit = auditCtx(req, vendorId);
    const svc: any = this.bnpl as any;

    if (typeof svc.vendorMetrics === "function") {
      const out = await svc.vendorMetrics(audit as any, vendorId);
      return { ok: true as const, ...out };
    }

    return { ok: true as const, data: { note: "vendorMetrics not implemented yet." } };
  }
}
