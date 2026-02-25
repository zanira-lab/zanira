// apps/api/src/customer/bnpl/bnpl.customer.controller.ts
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
import type { AuthedRequest } from "../../security/http/authed-request";
import { CustomerOnlyGuard } from "../guards/customer-only.guard";

import { BnplService } from "../../bnpl/bnpl.service";
import { BnplCustomerService } from "./bnpl.customer.service";

import {
  AutopayBodySchema,
  EligibilityQuerySchema,
  OriginateBodySchema,
  PaymentsInitBodySchema,
  StatementsQuerySchema,
  // legacy schemas (older file exports)
  AutopayBody,
  EligibilityQuery,
  ListMyLoansQuery,
  MonthYYYYMM,
  OriginateBody,
  PaymentInitBody,
  PaymentReturnQuery,
  PlansQuery,
  PreviewScheduleBody,
  Uuid as LegacyUuid,
} from "./bnpl.customer.schemas";

/**
 * Customer BNPL Controller — Unified + Very High Security
 *
 * ✅ Primary path: BnplCustomerService (new customer-facing facade)
 * ✅ Fallback:     BnplService (legacy/monolith methods)
 *
 * Security principles:
 * - Customer identity forced from session (never accepted from body/query)
 * - Strict validation using Zod schemas
 * - Request audit context includes requestId + ip + ua
 * - Defensive parsing of returnUrl and snapshot payloads
 * - Legacy endpoints supported but constrained and validated
 */

// ============================================================
// Helpers
// ============================================================

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * Accept ANY request-like object to avoid TS structural incompatibilities
 * between Express.Request and your custom AuthedRequest.
 *
 * IMPORTANT:
 * - x-forwarded-for is only trustworthy if your proxy strips/sets it.
 * - Still useful for audit trails.
 */
function reqIp(req: any) {
  const xf = safeStr(req?.headers?.["x-forwarded-for"], 256);
  if (xf) return xf.split(",")[0]!.trim();
  return (
    safeStr(req?.ip, 128) ||
    safeStr(req?.socket?.remoteAddress, 128) ||
    safeStr(req?.connection?.remoteAddress, 128)
  );
}

function getRequestId(req: any) {
  return safeStr(req?.id ?? req?.requestId ?? req?.headers?.["x-request-id"], 128);
}

function auditFromReq(req: any) {
  const r = req as any;
  return {
    actorType: "customer" as const,
    actorId: safeStr(r?.user?.id ?? r?.auth?.userId ?? r?.user?.customerId ?? "", 80) || undefined,
    requestId: getRequestId(req) || undefined,
    ip: reqIp(req) || undefined,
    ua: safeStr(req?.headers?.["user-agent"], 256) || undefined,
  };
}

function mustCustomerId(req: AuthedRequest): string {
  const id =
    safeStr((req as any)?.user?.customerId, 80) ||
    safeStr((req as any)?.user?.customer_id, 80) ||
    safeStr((req as any)?.user?.id, 80);

  if (!id) throw new BadRequestException("missing customer identity");
  return id;
}

// ============================================================
// Zod primitives (local)
// ============================================================

const Uuid = z.string().uuid();

const Currency3 = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{3}$/.test(s), "currency must be 3 letters");

const NonEmptyStr = (min = 1, max = 220) => z.string().trim().min(min).max(max);

const UrlStr = z
  .string()
  .trim()
  .min(8)
  .max(2048)
  .refine((s) => /^https?:\/\//i.test(s), "returnUrl must start with http(s)://");

// ============================================================
// Legacy request shapes (constrained)
// ============================================================

// legacy: /loans/:loanId/payments/intent
const LegacyCreatePaymentIntentBody = z
  .object({
    installmentId: Uuid.optional().nullable(),
    amountCents: z.coerce.number().int().min(1).max(50_000_000_000).optional().nullable(),
    currency: Currency3,
    clientKey: NonEmptyStr(8, 220),
    provider: NonEmptyStr(2, 40).optional().nullable(),
  })
  .strict();

// legacy: /payments/confirm
const LegacyConfirmPaymentBody = z
  .object({
    provider: NonEmptyStr(2, 40),
    providerEventId: NonEmptyStr(6, 220),
    providerRef: NonEmptyStr(3, 220).optional().nullable(),
    amountCents: z.coerce.number().int().min(1).max(50_000_000_000).optional().nullable(),
    currency: Currency3.optional().nullable(),
    loanId: Uuid.optional().nullable(),
    paymentId: Uuid.optional().nullable(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.loanId && !v.paymentId) {
      ctx.addIssue({
        code: "custom",
        path: ["loanId"],
        message: "loanId or paymentId is required",
      });
    }
  });

// legacy: payoff quote
const LegacyPayoffQuoteBody = z
  .object({
    asOf: z.string().datetime().optional().nullable(),
  })
  .strict();

// legacy: payoff pay
const LegacyPayoffPayBody = z
  .object({
    quoteId: NonEmptyStr(20, 5000),
    clientKey: NonEmptyStr(8, 220),
    provider: NonEmptyStr(2, 40).optional().nullable(),
  })
  .strict();

// legacy: statement by loanId
const LegacyStatementQuery = z
  .object({
    kind: z.enum(["statement", "schedule", "payments"]).default("statement"),
    format: z.enum(["json", "url"]).default("url"),
  })
  .strict();

// tolerant originate: accept either the new schema (snapshotJson) OR legacy-ish payload (snapshot)
const OriginateBodyTolerant = z
  .union([
    OriginateBodySchema, // expects snapshotJson
    z
      .object({
        originateKey: NonEmptyStr(8, 220),
        orderId: NonEmptyStr(1, 140),
        vendorId: Uuid.optional().nullable(),
        planCode: z.string().trim().min(1).max(64).transform((s) => s.toUpperCase()),
        currency: Currency3,
        principalCents: z.coerce.number().int().min(1).max(50_000_000_000),
        autopayEnabled: z.coerce.boolean().optional().default(false),
        // Zod record (legacy snapshot)
        snapshot: z.record(z.string(), z.any()).optional().default({}),
      })
      .strict(),
  ])
  .transform((v) => {
    // normalize to OriginateBodySchema-like shape
    const anyV = v as any;
    if (anyV.snapshotJson !== undefined) return anyV;
    return {
      originateKey: anyV.originateKey,
      orderId: anyV.orderId,
      vendorId: anyV.vendorId,
      planCode: anyV.planCode,
      currency: anyV.currency,
      principalCents: anyV.principalCents,
      autopayEnabled: !!anyV.autopayEnabled,
      snapshotJson: anyV.snapshot ?? {},
    };
  });

/**
 * Defensive snapshot bounding:
 * - strips prototypes / functions
 * - ensures JSON-serializable
 * - prevents extremely large payloads (hard cap)
 */
function boundSnapshot(snapshotJson: unknown, maxBytes = 25_000): Record<string, any> {
  if (!snapshotJson || typeof snapshotJson !== "object") return {};
  let str = "";
  try {
    str = JSON.stringify(snapshotJson);
  } catch {
    return {};
  }
  if (!str) return {};
  if (str.length > maxBytes) {
    // truncate by dropping snapshot rather than partial JSON corruption
    return {};
  }
  try {
    return JSON.parse(str);
  } catch {
    return {};
  }
}

// ============================================================
// Controller
// ============================================================

@Controller("/customer/bnpl")
@UseGuards(SessionGuard, CustomerOnlyGuard)
export class BnplCustomerController {
  constructor(
    private readonly svc: BnplCustomerService,
    private readonly bnpl: BnplService,
  ) {}

  // ============================================================
  // ELIGIBILITY
  // ============================================================
  @Get("/eligibility")
  async eligibility(@Req() req: AuthedRequest, @Query() query: any) {
    const q = EligibilityQuerySchema.safeParse(query);
    if (!q.success) throw new BadRequestException(q.error.flatten());

    const customerId = mustCustomerId(req);

    // Primary: new facade
    const svcFn = (this.svc as any).eligibility as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), customerId, q.data);

    // Fallback: legacy
    const legacyFn = (this.bnpl as any).customerEligibility as undefined | Function;
    if (!legacyFn) {
      throw new BadRequestException(
        "eligibility not supported: implement BnplCustomerService.eligibility()",
      );
    }

    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, {
      currency: (q.data as any).currency ?? null,
      amountCents: (q.data as any).amountCents ?? null,
      vendorId: (q.data as any).vendorId ?? null,
      orderId: (q.data as any).orderId ?? null,
    });
  }

  // ============================================================
  // PLANS
  // ============================================================
  @Get("/plans")
  async plans(@Req() req: AuthedRequest, @Query() query: any) {
    mustCustomerId(req);

    // Prefer strict schema if available; otherwise sanitize like legacy
    const zRes = PlansQuery.safeParse(query);
    if (zRes.success) {
      const out = await this.bnpl.customerListPlans(auditFromReq(req), {
        currency: zRes.data.currency ?? null,
        activeOnly: !!zRes.data.activeOnly,
        limit: zRes.data.limit,
      });
      return { ok: true as const, data: out };
    }

    const currency = query?.currency ? String(query.currency) : undefined;
    const limitRaw = query?.limit ? Number(query.limit) : 50;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, limitRaw)) : 50;

    const svcFn = (this.svc as any).listPlans as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), { currency, activeOnly: true, limit });

    const legacyFn = (this.bnpl as any).listPlans as undefined | Function;
    if (!legacyFn) throw new BadRequestException("plans not supported: implement listPlans()");
    return { plans: await legacyFn.call(this.bnpl, { currency, activeOnly: true, limit }) };
  }

  // Schedule preview (supports BOTH styles: legacy POST body + new GET query style)
  @Post("/preview")
  @HttpCode(200)
  async previewLegacyPost(@Req() req: AuthedRequest, @Body() body: unknown) {
    const customerId = mustCustomerId(req);

    const parsed = PreviewScheduleBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    const out = await this.bnpl.customerPreviewSchedule(auditFromReq(req), customerId, {
      planCode: parsed.data.planCode,
      currency: parsed.data.currency,
      principalCents: parsed.data.principalCents,
    });

    return { ok: true as const, data: out };
  }

  @Get("/plans/preview")
  async preview(@Req() req: AuthedRequest, @Query() query: any) {
    mustCustomerId(req);

    const planCode = String(query?.planCode ?? "").trim().toUpperCase();
    const currency = String(query?.currency ?? "").trim().toUpperCase();
    const principalCents = Number(query?.principalCents ?? 0);

    if (!planCode) throw new BadRequestException("planCode required");
    if (!currency) throw new BadRequestException("currency required");
    if (!Number.isFinite(principalCents) || principalCents <= 0) {
      throw new BadRequestException("principalCents required");
    }

    const svcFn = (this.svc as any).previewSchedule as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), { planCode, currency, principalCents });

    const legacyFn = (this.bnpl as any).previewSchedule as undefined | Function;
    if (!legacyFn) throw new BadRequestException("preview not supported: implement previewSchedule()");
    return legacyFn.call(this.bnpl, auditFromReq(req), { planCode, currency, principalCents });
  }

  // ============================================================
  // ORIGINATE (tolerant)
  // ============================================================
  @Post("/originate")
  @HttpCode(200)
  async originate(@Req() req: AuthedRequest, @Body() body: unknown) {
    const p = OriginateBodyTolerant.safeParse(body);
    if (!p.success) throw new BadRequestException(p.error.flatten());

    const customerId = mustCustomerId(req);

    const snapshotJson = boundSnapshot((p.data as any).snapshotJson ?? {});

    const svcFn = (this.svc as any).originate as undefined | Function;
    if (svcFn) {
      return svcFn.call(this.svc, auditFromReq(req), {
        ...(p.data as any),
        customerId,
        autopayEnabled: !!(p.data as any).autopayEnabled,
        snapshotJson,
      });
    }

    const legacyFn = (this.bnpl as any).originate as undefined | Function;
    if (!legacyFn) throw new BadRequestException("originate not supported: implement originate()");

    return legacyFn.call(this.bnpl, auditFromReq(req), {
      originateKey: (p.data as any).originateKey,
      customerId,
      orderId: (p.data as any).orderId,
      vendorId: (p.data as any).vendorId ?? null,
      planCode: (p.data as any).planCode,
      currency: (p.data as any).currency,
      principalCents: (p.data as any).principalCents,
      autopayEnabled: !!(p.data as any).autopayEnabled,
      snapshotJson,
    });
  }

  // ============================================================
  // PAYMENTS (NEW INIT + RETURN) + LEGACY INTENT + CONFIRM
  // ============================================================
  @Post("/payments/init")
  @HttpCode(200)
  async payInit(@Req() req: AuthedRequest, @Body() body: unknown) {
    const p = PaymentsInitBodySchema.safeParse(body);
    if (!p.success) throw new BadRequestException(p.error.flatten());

    const customerId = mustCustomerId(req);

    const defaultReturnUrl = safeStr(process.env.CUSTOMER_WEB_RETURN_URL, 2048);
    const candidate = safeStr((p.data as any).returnUrl ?? defaultReturnUrl, 2048);

    const returnUrlParsed = UrlStr.safeParse(candidate);
    if (!returnUrlParsed.success) {
      throw new BadRequestException("returnUrl missing/invalid (set CUSTOMER_WEB_RETURN_URL or pass valid https url)");
    }
    const returnUrl = returnUrlParsed.data;

    const svcFn = (this.svc as any).initPayment as undefined | Function;
    if (svcFn) {
      return svcFn.call(this.svc, auditFromReq(req), {
        customerId,
        loanId: p.data.loanId,
        installmentId: p.data.installmentId ?? null,
        providerEventId: p.data.providerEventId,
        returnUrl,
      });
    }

    const legacyFn = (this.bnpl as any).customerInitPayment as undefined | Function;
    if (legacyFn) {
      // If your legacy supports returnUrl directly
      return legacyFn.call(this.bnpl, auditFromReq(req), customerId, {
        loanId: p.data.loanId,
        installmentId: p.data.installmentId ?? null,
        returnUrl,
      });
    }

    const legacyIntentFn = (this.bnpl as any).customerCreatePaymentIntent as undefined | Function;
    if (!legacyIntentFn) throw new BadRequestException("payments/init not supported: implement initPayment()");
    return legacyIntentFn.call(this.bnpl, auditFromReq(req), customerId, {
      loanId: p.data.loanId,
      installmentId: p.data.installmentId ?? null,
      amountCents: null,
      currency: "XOF",
      clientKey: p.data.providerEventId,
      provider: null,
      returnUrl,
    });
  }

  @Get("/payments/return")
  async payReturn(@Req() req: AuthedRequest, @Query() q: any) {
    // Support both styles:
    // - new: ?providerEventId=...
    // - legacy: provider/reference/eventId (PaymentReturnQuery)
    const providerEventId = safeStr(q?.providerEventId, 220);

    const customerId = mustCustomerId(req);

    const svcFn = (this.svc as any).verifyFromReturn as undefined | Function;
    if (svcFn && providerEventId) {
      return svcFn.call(this.svc, auditFromReq(req), { customerId, providerEventId });
    }

    const parsedLegacy = PaymentReturnQuery.safeParse(q);
    if (!parsedLegacy.success) throw new BadRequestException(parsedLegacy.error.flatten());

    const legacyFn = (this.bnpl as any).customerPaymentReturnStatus as undefined | Function;
    if (!legacyFn) throw new BadRequestException("payments/return not supported");
    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, {
      provider: parsedLegacy.data.provider ?? null,
      reference: parsedLegacy.data.reference ?? null,
      eventId: parsedLegacy.data.eventId ?? null,
    });
  }

  // legacy: create payment intent
  @Post("/loans/:loanId/payments/intent")
  @HttpCode(200)
  async legacyCreatePaymentIntent(
    @Req() req: AuthedRequest,
    @Param("loanId") loanId: string,
    @Body() body: unknown,
  ) {
    if (!Uuid.safeParse(loanId).success) throw new BadRequestException("invalid loanId");
    const p = LegacyCreatePaymentIntentBody.safeParse(body);
    if (!p.success) throw new BadRequestException(p.error.flatten());

    const customerId = mustCustomerId(req);

    const legacyFn = (this.bnpl as any).customerCreatePaymentIntent as undefined | Function;
    if (legacyFn) {
      return legacyFn.call(this.bnpl, auditFromReq(req), customerId, {
        loanId,
        installmentId: p.data.installmentId ?? null,
        amountCents: p.data.amountCents ?? null,
        currency: p.data.currency,
        clientKey: p.data.clientKey,
        provider: p.data.provider ?? null,
      });
    }

    const svcFn = (this.svc as any).initPayment as undefined | Function;
    if (svcFn) {
      const returnUrl = safeStr(process.env.CUSTOMER_WEB_RETURN_URL, 2048);
      const okUrl = UrlStr.safeParse(returnUrl);
      if (!okUrl.success) throw new BadRequestException("CUSTOMER_WEB_RETURN_URL missing/invalid");
      return svcFn.call(this.svc, auditFromReq(req), {
        customerId,
        loanId,
        installmentId: p.data.installmentId ?? null,
        providerEventId: p.data.clientKey,
        returnUrl: okUrl.data,
      });
    }

    throw new BadRequestException(
      "payments/intent not supported: implement customerCreatePaymentIntent() or initPayment()",
    );
  }

  // legacy: confirm payment
  @Post("/payments/confirm")
  @HttpCode(200)
  async legacyConfirmPayment(@Req() req: AuthedRequest, @Body() body: unknown) {
    const p = LegacyConfirmPaymentBody.safeParse(body);
    if (!p.success) throw new BadRequestException(p.error.flatten());

    const customerId = mustCustomerId(req);

    const legacyFn = (this.bnpl as any).customerConfirmPayment as undefined | Function;
    if (legacyFn) {
      return legacyFn.call(this.bnpl, auditFromReq(req), customerId, {
        provider: p.data.provider,
        providerEventId: p.data.providerEventId,
        providerRef: p.data.providerRef ?? null,
        amountCents: p.data.amountCents ?? null,
        currency: p.data.currency ?? null,
        loanId: p.data.loanId ?? null,
        paymentId: p.data.paymentId ?? null,
      });
    }

    const svcFn = (this.svc as any).verifyFromReturn as undefined | Function;
    if (svcFn) {
      return svcFn.call(this.svc, auditFromReq(req), {
        customerId,
        providerEventId: p.data.providerEventId,
      });
    }

    throw new BadRequestException(
      "payments/confirm not supported: implement customerConfirmPayment() or verifyFromReturn()",
    );
  }

  // ============================================================
  // AUTOPAY (NEW + LEGACY)
  // ============================================================
  @Post("/autopay")
  @HttpCode(200)
  async autopay(@Req() req: AuthedRequest, @Body() body: unknown) {
    // Support BOTH schemas:
    // - new: AutopayBodySchema
    // - legacy: AutopayBody (if exported)
    const parsedNew = AutopayBodySchema.safeParse(body);
    const parsedLegacy = parsedNew.success ? null : AutopayBody.safeParse(body);

    if (!parsedNew.success && !parsedLegacy?.success) {
      throw new BadRequestException((parsedNew as any).error?.flatten?.() ?? (parsedLegacy as any).error?.flatten?.());
    }

    const data = (parsedNew.success ? parsedNew.data : parsedLegacy!.data) as any;

    const customerId = mustCustomerId(req);

    const svcFn = (this.svc as any).setAutopay as undefined | Function;
    if (svcFn) {
      return svcFn.call(this.svc, auditFromReq(req), {
        customerId,
        loanId: data.loanId,
        enabled: data.enabled,
        defaultPaymentMethodRef: data.defaultPaymentMethodRef ?? null,
      });
    }

    const legacyFn =
      (this.bnpl as any).customerSetAutopay ||
      (this.bnpl as any).customerToggleAutopay;

    if (typeof legacyFn !== "function") {
      throw new BadRequestException(
        "autopay not supported: implement setAutopay() or customerSetAutopay()/customerToggleAutopay()",
      );
    }

    // legacy signatures differ; try safest commonly used one:
    // customerSetAutopay(audit, customerId, loanId, enabled)
    if ((this.bnpl as any).customerSetAutopay) {
      return (this.bnpl as any).customerSetAutopay(auditFromReq(req), customerId, data.loanId, data.enabled);
    }
    return (this.bnpl as any).customerToggleAutopay(auditFromReq(req), customerId, data.loanId, data.enabled);
  }

  @Post("/loans/:loanId/autopay")
  @HttpCode(200)
  async legacyToggleAutopay(
    @Req() req: AuthedRequest,
    @Param("loanId") loanId: string,
    @Body() body: unknown,
  ) {
    if (!Uuid.safeParse(loanId).success) throw new BadRequestException("invalid loanId");
    const parsed = z.object({ enabled: z.coerce.boolean() }).strict().safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    const customerId = mustCustomerId(req);

    const legacyFn = (this.bnpl as any).customerToggleAutopay as undefined | Function;
    const svcFn = (this.svc as any).setAutopay as undefined | Function;

    if (legacyFn) return legacyFn.call(this.bnpl, auditFromReq(req), customerId, loanId, parsed.data.enabled);
    if (svcFn) {
      return svcFn.call(this.svc, auditFromReq(req), {
        customerId,
        loanId,
        enabled: parsed.data.enabled,
        defaultPaymentMethodRef: null,
      });
    }

    throw new BadRequestException("autopay not supported");
  }

  // ============================================================
  // LOANS (LIST + DETAIL) — supports BOTH controller styles
  // ============================================================
  @Get("/loans")
  async listLoans(@Req() req: AuthedRequest, @Query() query: any) {
    const customerId = mustCustomerId(req);

    // Prefer strict schema from legacy file if available
    const legacyParsed = ListMyLoansQuery.safeParse(query);

    const limitRaw = query?.limit ? Number(query.limit) : 20;
    const offsetRaw = query?.offset ? Number(query.offset) : 0;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, limitRaw)) : 20;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;

    const payload = legacyParsed.success
      ? {
          limit: legacyParsed.data.limit,
          offset: legacyParsed.data.offset,
          status: legacyParsed.data.status,
          currency: legacyParsed.data.currency,
          orderId: legacyParsed.data.orderId,
          vendorId: legacyParsed.data.vendorId,
        }
      : {
          limit,
          offset,
          status: query?.status ? String(query.status) : undefined,
          currency: query?.currency ? String(query.currency) : undefined,
          orderId: query?.orderId ? String(query.orderId) : undefined,
          vendorId: query?.vendorId ? String(query.vendorId) : undefined,
        };

    const svcFn = (this.svc as any).listLoans as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), customerId, payload);

    const legacyFn = (this.bnpl as any).customerListLoans as undefined | Function;
    if (!legacyFn) {
      throw new BadRequestException("loans list not supported: implement listLoans() or customerListLoans()");
    }
    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, payload);
  }

  @Get("/loans/:loanId")
  async loan(@Req() req: AuthedRequest, @Param("loanId") loanId: string) {
    const okUuid = Uuid.safeParse(loanId).success || LegacyUuid.safeParse(loanId).success;
    if (!okUuid) throw new BadRequestException("invalid loanId");

    const customerId = mustCustomerId(req);

    const svcFn = (this.svc as any).getLoan as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), customerId, loanId);

    const legacyFn = (this.bnpl as any).customerGetLoan as undefined | Function;
    if (!legacyFn) {
      throw new BadRequestException("loan detail not supported: implement getLoan() or customerGetLoan()");
    }
    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, loanId);
  }

  // ============================================================
  // PAYOFF (legacy endpoints)
  // ============================================================
  @Post("/loans/:loanId/payoff/quote")
  @HttpCode(200)
  async payoffQuote(@Req() req: AuthedRequest, @Param("loanId") loanId: string, @Body() body: unknown) {
    if (!Uuid.safeParse(loanId).success) throw new BadRequestException("invalid loanId");
    const p = LegacyPayoffQuoteBody.safeParse(body);
    if (!p.success) throw new BadRequestException(p.error.flatten());

    const customerId = mustCustomerId(req);

    const svcFn = (this.svc as any).payoffQuote as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), customerId, loanId, { asOf: p.data.asOf ?? null });

    const legacyFn = (this.bnpl as any).customerPayoffQuote as undefined | Function;
    if (!legacyFn) {
      throw new BadRequestException("payoff quote not supported: implement payoffQuote() or customerPayoffQuote()");
    }
    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, loanId, { asOf: p.data.asOf ?? null });
  }

  @Post("/loans/:loanId/payoff/pay")
  @HttpCode(200)
  async payoffPay(@Req() req: AuthedRequest, @Param("loanId") loanId: string, @Body() body: unknown) {
    if (!Uuid.safeParse(loanId).success) throw new BadRequestException("invalid loanId");
    const p = LegacyPayoffPayBody.safeParse(body);
    if (!p.success) throw new BadRequestException(p.error.flatten());

    const customerId = mustCustomerId(req);

    const svcFn = (this.svc as any).payoffPay as undefined | Function;
    if (svcFn) {
      return svcFn.call(this.svc, auditFromReq(req), customerId, loanId, {
        quoteId: p.data.quoteId,
        clientKey: p.data.clientKey,
        provider: p.data.provider ?? null,
      });
    }

    const legacyFn = (this.bnpl as any).customerPayoffPay as undefined | Function;
    if (!legacyFn) {
      throw new BadRequestException("payoff pay not supported: implement payoffPay() or customerPayoffPay()");
    }
    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, loanId, {
      quoteId: p.data.quoteId,
      clientKey: p.data.clientKey,
      provider: p.data.provider ?? null,
    });
  }

  // ============================================================
  // STATEMENTS / RECEIPTS
  // ============================================================
  @Get("/loans/:loanId/statement")
  async legacyLoanStatement(@Req() req: AuthedRequest, @Param("loanId") loanId: string, @Query() query: any) {
    if (!Uuid.safeParse(loanId).success) throw new BadRequestException("invalid loanId");
    const q = LegacyStatementQuery.safeParse(query);
    if (!q.success) throw new BadRequestException(q.error.flatten());

    const customerId = mustCustomerId(req);

    const svcFn = (this.svc as any).loanStatement as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), { customerId, loanId, ...q.data });

    const legacyFn = (this.bnpl as any).customerStatement as undefined | Function;
    if (!legacyFn) {
      throw new BadRequestException("statement not supported: implement loanStatement() or customerStatement()");
    }
    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, loanId, {
      kind: q.data.kind,
      format: q.data.format,
    });
  }

  @Get("/receipts/:paymentId")
  async receipt(@Req() req: AuthedRequest, @Param("paymentId") paymentId: string) {
    const customerId = mustCustomerId(req);

    // accept either strict uuid or legacy schema’s uuid if it differs
    const okPaymentId = Uuid.safeParse(paymentId).success || LegacyUuid.safeParse(paymentId).success;
    if (!okPaymentId) throw new BadRequestException("invalid paymentId");

    const svcFn = (this.svc as any).getReceipt as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), { customerId, paymentId });

    const legacyFn =
      (this.bnpl as any).customerGetReceipt ||
      (this.bnpl as any).customerReceipt;

    if (typeof legacyFn !== "function") {
      throw new BadRequestException("receipt not supported: implement getReceipt() (recommended)");
    }

    if ((this.bnpl as any).customerGetReceipt) {
      return (this.bnpl as any).customerGetReceipt(auditFromReq(req), customerId, paymentId);
    }
    return (this.bnpl as any).customerReceipt(auditFromReq(req), customerId, paymentId);
  }

  @Get("/statements")
  async statements(@Req() req: AuthedRequest, @Query() query: any) {
    // supports BOTH:
    // - new statements schema (StatementsQuerySchema)
    // - legacy statements endpoint: ?month=YYYY-MM
    const qNew = StatementsQuerySchema.safeParse(query);

    const customerId = mustCustomerId(req);

    if (qNew.success) {
      const svcFn = (this.svc as any).getStatement as undefined | Function;
      if (svcFn) return svcFn.call(this.svc, auditFromReq(req), { customerId, month: qNew.data.month });

      const legacyFn = (this.bnpl as any).customerStatements as undefined | Function;
      if (!legacyFn) throw new BadRequestException("statements not supported: implement getStatement()");
      return legacyFn.call(this.bnpl, auditFromReq(req), customerId, qNew.data.month);
    }

    // legacy: month=YYYY-MM
    const month = safeStr((query as any)?.month, 20);
    const m = MonthYYYYMM.safeParse(month);
    if (!m.success) throw new BadRequestException("month must be YYYY-MM");

    const svcFn = (this.svc as any).getStatement as undefined | Function;
    if (svcFn) return svcFn.call(this.svc, auditFromReq(req), { customerId, month: m.data });

    const legacyFn = (this.bnpl as any).customerGetStatement as undefined | Function;
    if (!legacyFn) throw new BadRequestException("statements not supported: implement getStatement()");
    return legacyFn.call(this.bnpl, auditFromReq(req), customerId, m.data);
  }
}