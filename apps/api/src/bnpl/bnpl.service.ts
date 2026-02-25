// apps/api/src/bnpl/bnpl.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import crypto from "crypto";

import type { BnplPlan } from "./bnpl.types";
import { BnplRepo, type AuditCtx, type VendorLoanListQuery } from "./bnpl.repo";
import type { EligibilityBodyT, OriginateBodyT, PayBodyT } from "./bnpl.schemas";
import { CommerceOrdersAdapter } from "./adapters/commerce.orders.adapter";

// ============================================================
// Helpers
// ============================================================

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function upper3(v: unknown) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) throw new BadRequestException("currency must be 3 letters");
  return s;
}

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

function parseIsoDay(s: string) {
  const v = safeStr(s, 16);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BadRequestException("date must be YYYY-MM-DD");
  const d = new Date(`${v}T00:00:00.000Z`);
  if (!Number.isFinite(d.getTime())) throw new BadRequestException("invalid date");
  return isoDay(d);
}

function addMonthsUTC(d: Date, months: number) {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const t = new Date(Date.UTC(y, m + months, 1));
  const lastDay = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, lastDay));
  return t;
}

function sha256Hex(s: string) {
  return crypto.createHash("sha256").update(String(s ?? ""), "utf8").digest("hex");
}

function stableKey(parts: string[]) {
  const s = parts.map((x) => safeStr(x, 200)).join("|");
  return crypto.createHash("sha256").update(s).digest("hex").slice(0, 64);
}

/**
 * Defense-in-depth: if this request is acting as a customer, the audit actor must match.
 */
function assertAuditCustomerMatches(audit: AuditCtx, customerId: string) {
  const t = String((audit as any).actorType ?? "").toLowerCase();
  const aid = String((audit as any).actorId ?? "");
  if (t === "customer" && aid && aid !== customerId) throw new ForbiddenException("customerId mismatch");
}

/**
 * Defense-in-depth: if this request is acting as a vendor, the audit actor must match.
 * (Controller should force vendorId from session, but we enforce again here.)
 */
function assertAuditVendorMatches(audit: AuditCtx, vendorId: string) {
  const t = String((audit as any).actorType ?? "").toLowerCase();
  const aid = String((audit as any).actorId ?? "");
  if (t === "vendor" && aid && aid !== vendorId) throw new ForbiddenException("vendorId mismatch");
}

/**
 * Settlement split (vendor paid per installment):
 * - vendor_interest_bps := plan.aprBps
 * - platform_fee_bps   := plan.feeBps
 */
function computeVendorPlatformSplitCents(args: {
  principalCents: number;
  termMonths: number;
  vendorInterestBps: number;
  platformFeeBps: number;
}) {
  const term = clampInt(args.termMonths, 1, 60);

  const vendorInterestTotal = Math.floor(
    (args.principalCents * clampInt(args.vendorInterestBps, 0, 100_000)) / 10_000,
  );
  const platformFeeTotal = Math.floor((args.principalCents * clampInt(args.platformFeeBps, 0, 100_000)) / 10_000);

  // remainder rounded in last installment
  const principalPer = Math.floor(args.principalCents / term);
  const principalLast = args.principalCents - principalPer * (term - 1);

  const viPer = Math.floor(vendorInterestTotal / term);
  const viLast = vendorInterestTotal - viPer * (term - 1);

  const pfPer = Math.floor(platformFeeTotal / term);
  const pfLast = platformFeeTotal - pfPer * (term - 1);

  const installments = Array.from({ length: term }, (_, i) => {
    const n = i + 1;
    const principal = n === term ? principalLast : principalPer;
    const vendorInterest = n === term ? viLast : viPer;
    const platformFee = n === term ? pfLast : pfPer;

    return {
      installmentNo: n,
      vendorCents: principal + vendorInterest,
      platformCents: platformFee,
      principalCents: principal,
      vendorInterestCents: vendorInterest,
      platformFeeCents: platformFee,
    };
  });

  return { vendorInterestTotal, platformFeeTotal, installments };
}

type EligibilityInput = {
  orderId: string | null;
  vendorId: string | null;
  currency: string | null;
  principalCents: number | null;
  planCode: string | null;
};

// Additional eligibility-shape you asked to add (merged safely into ONE method)
type EligibilityInputSimple = {
  currency: string | null;
  amountCents: number | null;
  vendorId: string | null;
  orderId: string | null;
};

type CustomerCreatePaymentIntentInput = {
  loanId: string;
  installmentId: string | null;
  amountCents: number | null;
  currency: string;
  clientKey: string;
  provider: string | null;
};

type CustomerConfirmPaymentInput = {
  provider: string;
  providerEventId: string;
  providerRef: string | null;
  amountCents: number | null;
  currency: string | null;
  loanId: string | null;
};

type PayoffQuoteOut = {
  quoteId: string;
  expiresAt: string;
  loanId: string;
  currency: string;
  amountCents: number;
  breakdown: {
    remainingInstallments: number;
    remainingScheduledCents: number;
    payoffDiscountCents: number;
  };
};

type StatementInput = {
  kind: "statement" | "schedule" | "payments";
  format: "json" | "url";
};

function requirePayoffSecret(): string {
  const secret = safeStr(process.env.BNPL_PAYOFF_SECRET, 500);
  if (!secret) throw new Error("Missing BNPL_PAYOFF_SECRET");
  return secret;
}

// ============================================================
// Admin helpers (added)
// ============================================================

const ADMIN_ALLOWED_STATUS = new Set([
  "draft",
  "pending_approval",
  "approved",
  "active",
  "paused",
  "completed",
  "defaulted",
  "written_off",
  "cancelled",
  "frozen", // if your DB supports it (optional)
]);

function assertStatus(s: string) {
  if (!ADMIN_ALLOWED_STATUS.has(s)) throw new BadRequestException("invalid status");
}

@Injectable()
export class BnplService {
  private readonly log = new Logger("BnplService");

  constructor(
    private readonly repo: BnplRepo,
    private readonly commerce: CommerceOrdersAdapter,
  ) {}

  // ============================================================
  // Plans (customer view)
  // ============================================================

  async listPlans(args: { currency?: string; activeOnly: boolean; limit: number }): Promise<BnplPlan[] | any[]> {
    const currency = args.currency ? upper3(args.currency) : undefined;
    const limit = clampInt(args.limit, 1, 200);

    const plans = await this.repo.listPlans({ currency, activeOnly: !!args.activeOnly, limit });

    return plans.map((p: any) => ({
      code: p.code,
      name: p.name,
      currency: p.currency,
      termMonths: p.termMonths,
      aprBps: p.aprBps,
      feeBps: p.feeBps,
      lateFeeCents: p.lateFeeCents,
      lateFeeCapCents: p.lateFeeCapCents,
      minPrincipalCents: p.minPrincipalCents,
      maxPrincipalCents: p.maxPrincipalCents,
      isActive: p.isActive,
      planVersion: p.planVersion ?? null,
      updatedAt: p.updatedAt ?? null,
    }));
  }

  // ============================================================
  // ADDED: Customer list plans (audit-safe wrapper)
  // ============================================================

  async customerListPlans(audit: AuditCtx, q: { currency: string | null; activeOnly: boolean; limit: number }) {
    const currency = q.currency ? upper3(q.currency) : undefined;
    const limit = clampInt(q.limit, 1, 200);

    return this.repo.listPlans({
      currency,
      activeOnly: !!q.activeOnly,
      limit,
    });
  }

  // ============================================================
  // Eligibility (legacy: schema-based)
  // ============================================================

  async eligibility(customerId: string, input: EligibilityBodyT) {
    const currency = upper3(input.currency);

    const plans = await this.repo.listPlans({ currency, activeOnly: true, limit: 200 });

    const eligiblePlans = plans.filter((p) => {
      if (String(p.currency).toUpperCase() !== currency) return false;
      if (input.principalCents < p.minPrincipalCents) return false;
      if (input.principalCents > p.maxPrincipalCents) return false;
      return true;
    });

    const autopayRequired = input.principalCents >= 200_000;

    return {
      ok: true,
      customerId,
      currency,
      principalCents: input.principalCents,
      autopayRequired,
      plans: eligiblePlans.map((p) => ({
        ...p,
        preview: computeVendorPlatformSplitCents({
          principalCents: input.principalCents,
          termMonths: p.termMonths,
          vendorInterestBps: p.aprBps,
          platformFeeBps: p.feeBps,
        }).installments.map((x) => ({
          installmentNo: x.installmentNo,
          dueInMonths: x.installmentNo,
          vendorCents: x.vendorCents,
          platformCents: x.platformCents,
          totalDueCents: x.vendorCents + x.platformCents,
        })),
      })),
    };
  }

  // ============================================================
  // Eligibility (merged)
  // ============================================================

  async customerEligibility(audit: AuditCtx, customerId: string, input: EligibilityInput | EligibilityInputSimple) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");

    const asAny = input as any;

    const orderId = asAny?.orderId ? safeStr(asAny.orderId, 120) : "";
    const vendorId = asAny?.vendorId ? safeStr(asAny.vendorId, 128) : null;

    const currency = asAny?.currency ? upper3(asAny.currency) : null;

    const rawAmount =
      typeof asAny?.principalCents === "number"
        ? asAny.principalCents
        : typeof asAny?.amountCents === "number"
          ? asAny.amountCents
          : null;

    const principalCents =
      typeof rawAmount === "number" && Number.isFinite(rawAmount) ? clampInt(rawAmount, 1, 2_000_000_000) : null;

    const requestedPlanCode =
      asAny?.planCode != null && safeStr(asAny.planCode, 64) ? safeStr(asAny.planCode, 64).toUpperCase() : null;

    if (orderId && currency && principalCents != null) {
      await this.commerce.assertOrderEligibleForBnpl({
        orderId,
        customerId: cid,
        vendorId,
        currency,
        principalCents,
        strictMatch: true,
        allowedStatuses: ["created", "pending_payment", "awaiting_payment"],
      });
    }

    const plans = await this.repo.listPlans({
      currency: currency ?? undefined,
      activeOnly: true,
      limit: 200,
    });

    const reasons: string[] = [];

    if (plans.length === 0) {
      reasons.push("No BNPL plans available for this currency.");
      return {
        eligible: false,
        reasons,
        currency,
        principalCents,
        plans: [],
        recommendedPlanCode: null,
        reason: "no_plans",
        maxAmountCents: 0,
        allowedPlans: [] as any[],
      };
    }

    const eligiblePlans =
      principalCents == null
        ? plans
        : plans.filter((p) => principalCents >= p.minPrincipalCents && principalCents <= p.maxPrincipalCents);

    if (principalCents != null && eligiblePlans.length === 0) reasons.push("Amount is outside all plan limits.");

    if (requestedPlanCode) {
      const found = plans.find((p) => p.code === requestedPlanCode);
      if (!found) reasons.push("Requested plan does not exist.");
      else if (!found.isActive) reasons.push("Requested plan is not active.");
      else if (currency && upper3(found.currency) !== currency) reasons.push("Requested plan currency mismatch.");
      else if (
        principalCents != null &&
        (principalCents < found.minPrincipalCents || principalCents > found.maxPrincipalCents)
      ) {
        reasons.push("Amount is outside the requested plan limits.");
      }
    }

    let recommendedPlanCode: string | null = null;
    if (eligiblePlans.length > 0) {
      const sorted = [...eligiblePlans].sort((a, b) => {
        if (a.aprBps !== b.aprBps) return a.aprBps - b.aprBps;
        return a.termMonths - b.termMonths;
      });
      recommendedPlanCode = sorted[0]!.code;
    }

    const eligible = reasons.length === 0 && (principalCents == null || eligiblePlans.length > 0);

    const maxAmountCents = Math.max(...plans.map((p: any) => Number(p.maxPrincipalCents ?? 0)));

    return {
      eligible,
      reasons,
      currency,
      principalCents,
      plans: eligiblePlans.map((p) => ({
        code: p.code,
        name: p.name,
        currency: p.currency,
        termMonths: p.termMonths,
        aprBps: p.aprBps,
        feeBps: p.feeBps,
        lateFeeCents: p.lateFeeCents,
        lateFeeCapCents: p.lateFeeCapCents,
        minPrincipalCents: p.minPrincipalCents,
        maxPrincipalCents: p.maxPrincipalCents,
      })),
      recommendedPlanCode,

      reason: eligible ? null : reasons[0] ?? "not_eligible",
      maxAmountCents,
      allowedPlans: plans.map((p: any) => ({
        code: p.code,
        name: p.name,
        termMonths: p.termMonths,
        aprBps: p.aprBps,
        feeBps: p.feeBps,
        currency: p.currency,
        minPrincipalCents: p.minPrincipalCents,
        maxPrincipalCents: p.maxPrincipalCents,
      })),
    };
  }

  // ============================================================
  // REQUIRED: Origination (exact signature) + HARD commerce gate
  // ============================================================

  async originate(
    audit: AuditCtx,
    input: {
      originateKey: string;
      customerId: string;
      orderId: string;
      vendorId: string | null;
      planCode: string;
      currency: string;
      principalCents: number;
      autopayEnabled: boolean;
      snapshotJson: any;
    },
  ) {
    assertAuditCustomerMatches(audit, input.customerId);

    const customerId = safeStr(input.customerId, 80);
    const orderId = safeStr(input.orderId, 120);
    const vendorId = safeStr(input.vendorId, 128);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!orderId) throw new BadRequestException("orderId required");
    if (!vendorId) throw new BadRequestException("vendorId required");

    await this.commerce.assertOrderEligibleForBnpl({
      orderId,
      customerId,
      vendorId,
      currency: input.currency,
      principalCents: input.principalCents,
      strictMatch: true,
      allowedStatuses: ["created", "pending_payment", "awaiting_payment"],
    });

    const originateKeyRaw = safeStr(input.originateKey, 220);
    if (!originateKeyRaw) throw new BadRequestException("originateKey required");

    const planCode = safeStr(input.planCode, 64).toUpperCase();
    if (!planCode) throw new BadRequestException("planCode required");

    const plan = await this.repo.getPlanByCode(planCode);
    if (!plan) throw new BadRequestException("Invalid planCode");
    if (!plan.isActive) throw new ForbiddenException("Plan inactive");

    const currency = upper3(input.currency);
    if (upper3(plan.currency) !== currency) throw new BadRequestException("currency mismatch");

    const principal = clampInt(input.principalCents, 1, 2_000_000_000);
    if (principal !== input.principalCents) throw new BadRequestException("principalCents invalid");
    if (principal < plan.minPrincipalCents || principal > plan.maxPrincipalCents) {
      throw new BadRequestException("principalCents out of plan bounds");
    }

    const originateKeyHash = sha256Hex(originateKeyRaw);

    const split = computeVendorPlatformSplitCents({
      principalCents: principal,
      termMonths: plan.termMonths,
      vendorInterestBps: plan.aprBps,
      platformFeeBps: plan.feeBps,
    });

    const now = new Date();
    const schedule = split.installments.map((x) => {
      const due = addMonthsUTC(now, x.installmentNo);
      return {
        installmentNo: x.installmentNo,
        dueDate: isoDay(due),
        principalCents: x.principalCents,
        feeCents: x.platformFeeCents,
        interestCents: x.vendorInterestCents,
        lateFeeCents: 0,
        amountCents: x.vendorCents + x.platformCents,
      };
    });

    const snapshotJson = {
      plan: {
        id: plan.id,
        code: plan.code,
        name: plan.name,
        currency: plan.currency,
        termMonths: plan.termMonths,
        aprBps: plan.aprBps,
        feeBps: plan.feeBps,
        lateFeeCents: plan.lateFeeCents,
        lateFeeCapCents: plan.lateFeeCapCents,
        minPrincipalCents: plan.minPrincipalCents,
        maxPrincipalCents: plan.maxPrincipalCents,
        planVersion: (plan as any).planVersion ?? null,
      },
      origination: {
        customerId,
        orderId,
        vendorId,
        currency,
        principalCents: principal,
        autopayEnabled: !!input.autopayEnabled,
      },
      settlementModel: {
        vendorPaidPerInstallment: true,
        vendorInterestTotalCents: split.vendorInterestTotal,
        platformFeeTotalCents: split.platformFeeTotal,
      },
      schedulePreview: schedule.map((s) => ({
        installmentNo: s.installmentNo,
        dueDate: s.dueDate,
        amountCents: s.amountCents,
      })),
      clientSnapshot: input.snapshotJson ?? null,
      createdAt: new Date().toISOString(),
    };

    return this.repo.withAuditTx(audit, async (c) => {
      await c.query(`select pg_advisory_xact_lock(hashtext($1))`, [orderId]);

      const existing = await this.repo.getLoanByOriginateKey(c, originateKeyHash);
      if (existing) {
        if (String((existing as any).customerId) !== String(customerId)) throw new ForbiddenException("originateKey already used");
        const installments = await this.repo.listInstallmentsByLoanId(c, existing.id);

        await (this.repo as any).enqueueOutboxEvent?.({
          type: "ledger.forward",
          handler: "ledger_forwarder",
          externalKey: `bnpl:originate:${existing.id}`,
          loanId: existing.id,
          customerId,
          provider: "platform",
          providerRef: orderId,
          payload: {
            currency,
            memo: `BNPL originate loan ${existing.id} (order ${orderId})`,
            entries: [],
            meta: { planCode, kind: "bnpl_originate" },
          },
          meta: { kind: "bnpl_originate" },
        });

        return { ok: true, idempotent: true, loan: existing, installments };
      }

      const loan = await this.repo.createLoan(c, {
        originateKey: originateKeyHash,
        customerId,
        vendorId,
        orderId,
        currency,
        principalCents: principal,
        status: "pending_approval",
        planId: plan.id,
        snapshotJson,
        autopayEnabled: !!input.autopayEnabled,
      });

      const installments = await this.repo.createInstallments(c, loan.id, schedule);

      await this.repo.createEventOnce(c, {
        type: "customer.bnpl.originate",
        loanId: loan.id,
        customerId,
        providerEventId: `originate:${originateKeyHash}`,
        provider: "platform",
        providerRef: null,
        payload: {
          loanId: loan.id,
          orderId,
          vendorId,
          planCode,
          currency,
          principalCents: principal,
          status: "pending_approval",
        },
        meta: { requestId: (audit as any)?.requestId ?? null },
      });

      await (this.repo as any).enqueueOutboxEvent?.({
        type: "ledger.forward",
        handler: "ledger_forwarder",
        externalKey: `bnpl:originate:${loan.id}`,
        loanId: loan.id,
        customerId,
        provider: "platform",
        providerRef: orderId,
        payload: {
          currency,
          memo: `BNPL originate loan ${loan.id} (order ${orderId})`,
          entries: [],
          meta: { planCode, kind: "bnpl_originate" },
        },
        meta: { kind: "bnpl_originate" },
      });

      return { ok: true, idempotent: false, loan, installments };
    });
  }

  // ============================================================
  // Legacy origination (compat)
  // ============================================================

  async originateLoan(customerId: string, body: OriginateBodyT, audit: AuditCtx) {
    return this.originate(audit, {
      originateKey: body.originateKey,
      customerId,
      orderId: body.orderId,
      vendorId: body.vendorId ?? "",
      planCode: body.planCode,
      currency: body.currency,
      principalCents: body.principalCents,
      autopayEnabled: !!body.autopayEnabled,
      snapshotJson: (body as any).snapshot ?? null,
    });
  }

  // ============================================================
  // REQUIRED: Customer list loans (exact signature)
  // ============================================================

  async customerListLoans(
    audit: AuditCtx,
    customerId: string,
    q: { limit: number; offset: number; status?: string; currency?: string; orderId?: string; vendorId?: string },
  ) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");

    const limit = clampInt(q.limit, 1, 200);
    const offset = clampInt(q.offset, 0, 50_000);

    const status = q.status ? safeStr(q.status, 40) : null;
    const currency = q.currency ? upper3(q.currency) : null;
    const orderId = q.orderId ? safeStr(q.orderId, 120) : null;
    const vendorId = q.vendorId ? safeStr(q.vendorId, 128) : null;

    return this.repo.withAuditTx(audit, async (c) => {
      const repoMethod = (this.repo as any).customerListLoans as undefined | ((client: any, args: any) => Promise<any[]>);

      if (repoMethod) {
        const loans = await repoMethod(c, {
          customerId: cid,
          status: status ?? undefined,
          currency: currency ?? undefined,
          orderId: orderId ?? undefined,
          vendorId: vendorId ?? undefined,
          limit,
          offset,
        });
        return { ok: true, loans };
      }

      const r = await c.query(
        `
        select
          id,
          order_id as "orderId",
          vendor_id as "vendorId",
          currency,
          principal_cents as "principalCents",
          status,
          created_at as "createdAt",
          autopay_enabled as "autopayEnabled"
        from bnpl.loan
        where customer_id = $1
          and ($2::text is null or status = $2)
          and ($3::char(3) is null or currency = $3::char(3))
          and ($4::text is null or order_id = $4)
          and ($5::text is null or vendor_id::text = $5::text)
        order by created_at desc
        limit $6 offset $7
        `,
        [cid, status, currency, orderId, vendorId, limit, offset],
      );

      return { ok: true, loans: r.rows };
    });
  }

  // ============================================================
  // REQUIRED: Customer get loan (exact signature)
  // ============================================================

  async customerGetLoan(audit: AuditCtx, customerId: string, loanId: string) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const lid = safeStr(loanId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    if (!lid) throw new BadRequestException("loanId required");

    return this.repo.withAuditTx(audit, async (c) => {
      const loan = await this.repo.getLoanForCustomer(c, lid, cid);
      const installments = await this.repo.listInstallmentsByLoanId(c, loan.id);

      const payments =
        (await (this.repo as any).listPaymentsByLoanId?.(c, loan.id)) ??
        (
          await c.query(
            `
            select
              id,
              currency,
              amount_cents as "amountCents",
              provider,
              provider_event_id as "providerEventId",
              provider_ref as "providerRef",
              status,
              created_at as "createdAt"
            from bnpl.payment
            where loan_id = $1::uuid and customer_id = $2
            order by created_at desc
            limit 50
            `,
            [loan.id, cid],
          )
        ).rows;

      return { ok: true, loan, installments, payments };
    });
  }

  // ============================================================
  // ADDED: Customer preview schedule (uses existing plan math)
  // ============================================================

  async customerPreviewSchedule(
    audit: AuditCtx,
    customerId: string,
    input: { planCode: string; currency: string; principalCents: number },
  ) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");

    const planCode = safeStr(input.planCode, 64).toUpperCase();
    const currency = upper3(input.currency);
    const principal = clampInt(input.principalCents, 1, 2_000_000_000);

    const plan = await this.repo.getPlanByCode(planCode);
    if (!plan || !plan.isActive) throw new BadRequestException("plan not available");
    if (upper3(plan.currency) !== currency) throw new BadRequestException("currency mismatch");
    if (principal < plan.minPrincipalCents || principal > plan.maxPrincipalCents)
      throw new BadRequestException("principal outside plan range");

    const split = computeVendorPlatformSplitCents({
      principalCents: principal,
      termMonths: plan.termMonths,
      vendorInterestBps: plan.aprBps,
      platformFeeBps: plan.feeBps,
    });

    const now = new Date();
    const installments = split.installments.map((x) => {
      const due = addMonthsUTC(now, x.installmentNo);
      const amountCents = x.vendorCents + x.platformCents;
      return {
        installmentNo: x.installmentNo,
        dueDate: isoDay(due),
        principalCents: x.principalCents,
        feeCents: x.platformFeeCents,
        interestCents: x.vendorInterestCents,
        lateFeeCents: 0,
        amountCents,
      };
    });

    const total = installments.reduce((a, b) => a + b.amountCents, 0);

    return {
      plan: { code: plan.code, name: plan.name, termMonths: plan.termMonths, currency: plan.currency },
      principalCents: principal,
      totalCostCents: total,
      installments,
    };
  }

  // ============================================================
  // Payment intake (existing)
  // ============================================================

  async pay(customerId: string, body: PayBodyT, audit: AuditCtx) {
    assertAuditCustomerMatches(audit, customerId);

    const currency = upper3(body.currency);

    return this.repo.withAuditTx(audit, async (c) => {
      const loan = await this.repo.getLoanForCustomer(c, body.loanId, customerId);
      if (upper3(loan.currency) !== currency) throw new BadRequestException("currency mismatch");

      const inserted = await this.repo.createEventOnce(c, {
        providerEventId: body.providerEventId,
        type: "payment.received",
        loanId: loan.id,
        customerId,
        provider: body.provider,
        providerRef: body.providerRef ?? null,
        payload: {},
        meta: { amountCents: body.amountCents, currency, note: body.meta?.note ?? null },
      });

      if (!inserted) return { ok: true, idempotent: true };

      const payment = await this.repo.insertPayment(c, {
        loanId: loan.id,
        customerId,
        currency,
        amountCents: body.amountCents,
        provider: body.provider,
        providerEventId: body.providerEventId,
        providerRef: body.providerRef ?? null,
        status: "captured",
        metaJson: body.meta ?? {},
      });

      await this.repo.createEventOnce(c, {
        providerEventId: `ledger:${body.providerEventId}`,
        type: "ledger.credit.requested",
        loanId: loan.id,
        customerId,
        provider: body.provider,
        providerRef: body.providerRef ?? null,
        payload: {},
        meta: { paymentId: payment.id, amountCents: payment.amountCents, currency: payment.currency },
      });

      return { ok: true, idempotent: false, payment };
    });
  }

  // ============================================================
  // CUSTOMER: TOGGLE AUTOPAY (scoped)
  // ============================================================

  async customerToggleAutopay(audit: AuditCtx, customerId: string, loanId: string, enabled: boolean) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const lid = safeStr(loanId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    if (!lid) throw new BadRequestException("loanId required");

    return this.repo.withAuditTx(audit, async (c) => {
      const r = await c.query(
        `
        update bnpl.loan
        set autopay_enabled = $3, updated_at = now()
        where id = $1::uuid and customer_id = $2
        returning id::text as id, autopay_enabled as "autopayEnabled"
        `,
        [lid, cid, !!enabled],
      );
      if (r.rowCount !== 1) throw new NotFoundException("Loan not found");

      await this.repo.createEventOnce(c, {
        type: "customer.bnpl.autopay",
        loanId: lid,
        customerId: cid,
        providerEventId: `autopay:${lid}:${enabled ? "on" : "off"}`,
        provider: "platform",
        providerRef: null,
        payload: { loanId: lid, enabled: !!enabled },
        meta: { requestId: (audit as any)?.requestId ?? null },
      });

      return { ok: true, ...r.rows[0] };
    });
  }

  async customerSetAutopay(audit: AuditCtx, customerId: string, loanId: string, enabled: boolean) {
    return this.customerToggleAutopay(audit, customerId, loanId, enabled);
  }

  // ============================================================
  // CUSTOMER: CREATE PAYMENT INTENT (scoped)
  // ============================================================

  async customerCreatePaymentIntent(audit: AuditCtx, customerId: string, input: CustomerCreatePaymentIntentInput) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");

    const loanId = safeStr(input.loanId, 80);
    if (!loanId) throw new BadRequestException("loanId required");

    const clientKey = safeStr(input.clientKey, 220);
    if (!clientKey) throw new BadRequestException("clientKey required");

    const currency = upper3(input.currency);
    const provider = input.provider ? safeStr(input.provider, 40) : "platform";

    return this.repo.withAuditTx(audit, async (c) => {
      const loan = await this.repo.getLoanForCustomer(c, loanId, cid);
      if (upper3(loan.currency) !== currency) throw new BadRequestException("currency mismatch");

      if (["cancelled", "written_off"].includes(String(loan.status))) throw new ForbiddenException("loan not payable");

      let installmentId: string | null = input.installmentId ? safeStr(input.installmentId, 80) : null;

      const instRows = await c.query<{
        id: string;
        status: string;
        amountCents: number;
        paidCents: number;
        dueDate: string;
      }>(
        `
        select
          id::text as id,
          status,
          amount_cents as "amountCents",
          paid_cents as "paidCents",
          due_date::text as "dueDate"
        from bnpl.installment
        where loan_id = $1::uuid
        order by installment_no asc
        `,
        [loanId],
      );

      const installments = instRows.rows;
      const pick =
        installmentId != null ? installments.find((x) => x.id === installmentId) : installments.find((x) => String(x.status) !== "paid");
      if (!pick) throw new BadRequestException("no payable installments");

      installmentId = pick.id;
      const remaining = Math.max(0, Number(pick.amountCents) - Number(pick.paidCents));
      if (remaining <= 0) throw new BadRequestException("installment already paid");

      const requested =
        typeof input.amountCents === "number" && Number.isFinite(input.amountCents)
          ? clampInt(input.amountCents, 1, 2_000_000_000)
          : remaining;

      const amountDue = Math.min(requested, remaining);
      const providerEventId = `client:${sha256Hex(clientKey)}`;

      let payment: any;
      try {
        payment = await this.repo.insertPayment(c, {
          loanId,
          customerId: cid,
          currency,
          amountCents: amountDue,
          provider,
          providerEventId,
          providerRef: null,
          status: "initiated",
          metaJson: { installmentId, clientKey },
        });
      } catch (e) {
        const ex = await c.query(
          `
          select
            id,
            loan_id as "loanId",
            customer_id as "customerId",
            currency,
            amount_cents as "amountCents",
            provider,
            provider_event_id as "providerEventId",
            provider_ref as "providerRef",
            status,
            created_at as "createdAt"
          from bnpl.payment
          where provider_event_id = $1
          limit 1
          `,
          [providerEventId],
        );
        if (ex.rowCount !== 1) throw e;
        payment = ex.rows[0];
      }

      await (this.repo as any).enqueueOutboxEvent?.({
        type: "payment.intent",
        handler: "payment_provider",
        externalKey: `payment:intent:${payment.id}`,
        loanId,
        paymentId: payment.id,
        customerId: cid,
        provider,
        providerRef: null,
        payload: { paymentId: payment.id, loanId, installmentId, amountCents: amountDue, currency, provider, clientKey },
        meta: { kind: "customer_payment_intent" },
      });

      return { ok: true, payment, intent: { provider, mode: "server_outbox", clientAction: "await_provider" as const } };
    });
  }

  // ============================================================
  // ADDED: customerInitPayment (requested)
  // ============================================================

  async customerInitPayment(
    audit: AuditCtx,
    customerId: string,
    input: { loanId: string; installmentId: string | null; returnUrl: string | null },
  ) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const loanId = safeStr(input.loanId, 80);
    const installmentId = input.installmentId ? safeStr(input.installmentId, 80) : null;
    const returnUrl = input.returnUrl ? safeStr(input.returnUrl, 2000) : null;
    if (!cid) throw new BadRequestException("customerId required");
    if (!loanId) throw new BadRequestException("loanId required");

    const clientKey = `init:${stableKey([cid, loanId, installmentId ?? "auto", returnUrl ?? ""])}`;

    return this.repo.withAuditTx(audit, async (c) => {
      const loan = await this.repo.getLoanForCustomer(c, loanId, cid);
      const currency = upper3(loan.currency);

      const out = await this.customerCreatePaymentIntent(audit, cid, {
        loanId,
        installmentId,
        amountCents: null,
        currency,
        clientKey,
        provider: "platform",
      });

      const paymentId = (out as any)?.payment?.id ?? null;
      if (paymentId && returnUrl) {
        await (this.repo as any).enqueueOutboxEvent?.({
          type: "payment.return_url",
          handler: "payment_provider",
          externalKey: `payment:return_url:${paymentId}`,
          loanId,
          paymentId,
          customerId: cid,
          provider: (out as any)?.payment?.provider ?? "platform",
          providerRef: null,
          payload: { paymentId, returnUrl },
          meta: { kind: "customer_payment_return_url" },
        });
      }

      return { ...out, ok: true };
    });
  }

  // ============================================================
  // CUSTOMER: CONFIRM PAYMENT CAPTURE (idempotent)
  // ============================================================

  async customerConfirmPayment(audit: AuditCtx, customerId: string, input: CustomerConfirmPaymentInput) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");

    const provider = safeStr(input.provider, 40);
    if (!provider) throw new BadRequestException("provider required");

    const providerEventId = safeStr(input.providerEventId, 220);
    if (!providerEventId) throw new BadRequestException("providerEventId required");

    const providerRef = input.providerRef ? safeStr(input.providerRef, 220) : null;

    const loanId = input.loanId ? safeStr(input.loanId, 80) : "";
    if (!loanId) throw new BadRequestException("loanId required for confirm");

    return this.repo.withAuditTx(audit, async (c) => {
      const loan = await this.repo.getLoanForCustomer(c, loanId, cid);
      const currency = input.currency ? upper3(input.currency) : upper3(loan.currency);

      const ex = await c.query(
        `
        select
          id,
          loan_id as "loanId",
          customer_id as "customerId",
          currency,
          amount_cents as "amountCents",
          provider,
          provider_event_id as "providerEventId",
          provider_ref as "providerRef",
          status,
          created_at as "createdAt"
        from bnpl.payment
        where provider_event_id = $1
        limit 1
        `,
        [providerEventId],
      );

      if (ex.rowCount === 1) {
        if (String(ex.rows[0].customerId) !== cid) throw new ForbiddenException("payment not owned");

        if (String(ex.rows[0].status) === "captured") {
          await (this.repo as any).enqueueOutboxEvent?.({
            type: "settlement.allocate",
            handler: "settlement_allocator",
            externalKey: `settlement:allocate:${ex.rows[0].id}`,
            loanId,
            paymentId: ex.rows[0].id,
            customerId: cid,
            provider,
            providerRef,
            payload: { paymentId: ex.rows[0].id, loanId },
            meta: { kind: "settlement_allocate" },
          });
        }

        return { ok: true, payment: ex.rows[0], idempotent: true };
      }

      const amountCents =
        typeof input.amountCents === "number" && Number.isFinite(input.amountCents)
          ? clampInt(input.amountCents, 1, 2_000_000_000)
          : null;
      if (!amountCents) throw new BadRequestException("amountCents required for confirm");

      const payment = await this.repo.insertPayment(c, {
        loanId,
        customerId: cid,
        currency,
        amountCents,
        provider,
        providerEventId,
        providerRef,
        status: "captured",
        metaJson: { source: "customer_confirm" },
      });

      await this.repo.createEventOnce(c, {
        type: "payment.captured",
        loanId,
        paymentId: payment.id,
        customerId: cid,
        providerEventId,
        provider,
        providerRef,
        payload: { paymentId: payment.id, amountCents, currency },
        meta: { requestId: (audit as any)?.requestId ?? null },
      });

      await (this.repo as any).enqueueOutboxEvent?.({
        type: "settlement.allocate",
        handler: "settlement_allocator",
        externalKey: `settlement:allocate:${payment.id}`,
        loanId,
        paymentId: payment.id,
        customerId: cid,
        provider,
        providerRef,
        payload: { paymentId: payment.id, loanId },
        meta: { kind: "settlement_allocate" },
      });

      await (this.repo as any).enqueueOutboxEvent?.({
        type: "ledger.forward",
        handler: "ledger_forwarder",
        externalKey: `bnpl:payment:${payment.id}`,
        loanId,
        paymentId: payment.id,
        customerId: cid,
        provider,
        providerRef,
        payload: {
          currency,
          memo: `BNPL payment captured ${payment.id} for loan ${loanId}`,
          entries: [],
          meta: { kind: "bnpl_payment_captured" },
        },
        meta: { kind: "bnpl_payment_captured" },
      });

      return { ok: true, payment, idempotent: false };
    });
  }

  // ============================================================
  // ADDED: customerPaymentReturnStatus (requested)
  // ============================================================

  async customerPaymentReturnStatus(
    audit: AuditCtx,
    customerId: string,
    q: { provider: string | null; reference: string | null; eventId: string | null },
  ) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");

    const eventId = q.eventId ? safeStr(q.eventId, 220) : "";
    if (!eventId) return { found: false };

    return this.repo.withAuditTx(audit, async (c) => {
      const p = await (this.repo as any).getPaymentByProviderEventIdTx?.(c, eventId);
      if (!p) return { found: false };
      if (String(p.customerId) !== String(cid)) throw new ForbiddenException("forbidden");
      return { found: true, payment: p };
    });
  }

  // ============================================================
  // ADDED: customerGetReceipt / customerGetStatement (requested)
  // ============================================================

  async customerGetReceipt(audit: AuditCtx, customerId: string, paymentId: string) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const pid = safeStr(paymentId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    if (!pid) throw new BadRequestException("paymentId required");

    return this.repo.withAuditTx(audit, async (c) => {
      const fn = (this.repo as any).customerGetReceiptTx as undefined | ((client: any, args: any) => Promise<any>);
      if (!fn) throw new NotFoundException("receipt not supported (missing repo method)");
      return fn(c, { customerId: cid, paymentId: pid });
    });
  }

  async customerGetStatement(audit: AuditCtx, customerId: string, month: string) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const mm = safeStr(month, 10);
    if (!cid) throw new BadRequestException("customerId required");
    if (!/^\d{4}-\d{2}$/.test(mm)) throw new BadRequestException("month must be YYYY-MM");

    return this.repo.withAuditTx(audit, async (c) => {
      const fn = (this.repo as any).customerGetStatementTx as undefined | ((client: any, args: any) => Promise<any>);
      if (!fn) throw new NotFoundException("statement not supported (missing repo method)");
      return fn(c, { customerId: cid, month: mm });
    });
  }

  // ============================================================
  // CUSTOMER: PAYOFF QUOTE (stateless signed quote)
  // ============================================================

  async customerPayoffQuote(audit: AuditCtx, customerId: string, loanId: string, args: { asOf: string | null }) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const lid = safeStr(loanId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    if (!lid) throw new BadRequestException("loanId required");

    const secret = requirePayoffSecret();

    const ttlMs = 10 * 60 * 1000;
    const now = Date.now();
    const exp = now + ttlMs;

    return this.repo.withAuditTx(audit, async (c) => {
      const loan = await this.repo.getLoanForCustomer(c, lid, cid);

      const inst = await this.repo.listInstallmentsByLoanId(c, loan.id);
      const unpaid = inst.filter((x: any) => String(x.status) !== "paid");
      const remainingScheduledCents = unpaid.reduce(
        (acc: number, x: any) => acc + Math.max(0, Number(x.amountCents) - Number(x.paidCents)),
        0,
      );

      const payoffDiscountCents = 0;
      const amountCents = Math.max(0, remainingScheduledCents - payoffDiscountCents);
      if (amountCents <= 0) throw new BadRequestException("nothing to payoff");

      const currency = upper3(loan.currency);

      const payload = { v: 1, loanId: loan.id, customerId: cid, currency, amountCents, exp };
      const raw = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
      const sig = crypto.createHmac("sha256", secret).update(raw).digest("base64url");
      const quoteId = `${raw}.${sig}`;

      const out: PayoffQuoteOut = {
        quoteId,
        expiresAt: new Date(exp).toISOString(),
        loanId: loan.id,
        currency,
        amountCents,
        breakdown: { remainingInstallments: unpaid.length, remainingScheduledCents, payoffDiscountCents },
      };

      await this.repo.createEventOnce(c, {
        type: "customer.bnpl.payoff_quote",
        loanId: loan.id,
        customerId: cid,
        providerEventId: `payoff_quote:${loan.id}:${stableKey([String(exp), String(amountCents)])}`,
        provider: "platform",
        providerRef: null,
        payload: { ...out, quoteId: "redacted" },
        meta: { requestId: (audit as any)?.requestId ?? null },
      });

      return { ok: true, ...out };
    });
  }

  // ============================================================
  // CUSTOMER: PAYOFF PAY (uses quote + creates payment intent)
  // ============================================================

  async customerPayoffPay(
    audit: AuditCtx,
    customerId: string,
    loanId: string,
    args: { quoteId: string; clientKey: string; provider: string | null },
  ) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const lid = safeStr(loanId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    if (!lid) throw new BadRequestException("loanId required");

    const quoteId = safeStr(args.quoteId, 4000);
    if (!quoteId) throw new BadRequestException("quoteId required");

    const clientKey = safeStr(args.clientKey, 220);
    if (!clientKey) throw new BadRequestException("clientKey required");

    const provider = args.provider ? safeStr(args.provider, 40) : "platform";
    const secret = requirePayoffSecret();

    const [raw, sig] = quoteId.split(".");
    if (!raw || !sig) throw new BadRequestException("invalid quoteId");

    const expectSig = crypto.createHmac("sha256", secret).update(raw).digest("base64url");
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectSig))) throw new ForbiddenException("invalid quote signature");

    let payload: any;
    try {
      payload = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    } catch {
      throw new BadRequestException("invalid quote payload");
    }

    const exp = Number(payload?.exp ?? 0);
    if (!Number.isFinite(exp) || exp <= Date.now()) throw new ForbiddenException("quote expired");
    if (String(payload?.customerId ?? "") !== cid) throw new ForbiddenException("quote not owned");
    if (String(payload?.loanId ?? "") !== lid) throw new ForbiddenException("quote loan mismatch");

    const amountCents = clampInt(payload?.amountCents, 1, 2_000_000_000);
    const currency = upper3(payload?.currency);

    const payoffClientKey = `payoff:${clientKey}`;
    const out = await this.customerCreatePaymentIntent(audit, cid, {
      loanId: lid,
      installmentId: null,
      amountCents,
      currency,
      clientKey: payoffClientKey,
      provider,
    });

    return { ...out, ok: true as const, payoff: { loanId, amountCents, currency } };
  }

  // ============================================================
  // CUSTOMER: STATEMENT (json now, url later)
  // ============================================================

  async customerStatement(audit: AuditCtx, customerId: string, loanId: string, input: StatementInput) {
    assertAuditCustomerMatches(audit, customerId);

    const cid = safeStr(customerId, 80);
    const lid = safeStr(loanId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    if (!lid) throw new BadRequestException("loanId required");

    if (input.format === "url") {
      return { ok: true, supported: false, format: "url", note: "URL statements not implemented yet. Use format=json for now." };
    }

    return this.repo.withAuditTx(audit, async (c) => {
      const loan = await this.repo.getLoanForCustomer(c, lid, cid);
      const installments = await this.repo.listInstallmentsByLoanId(c, loan.id);

      const payments = await c.query(
        `
        select
          id,
          currency,
          amount_cents as "amountCents",
          provider,
          provider_event_id as "providerEventId",
          provider_ref as "providerRef",
          status,
          created_at as "createdAt"
        from bnpl.payment
        where loan_id = $1::uuid and customer_id = $2
        order by created_at asc
        `,
        [loan.id, cid],
      );

      if (input.kind === "schedule") return { ok: true, kind: "schedule", loan, installments };
      if (input.kind === "payments") return { ok: true, kind: "payments", loan, payments: payments.rows };

      const remainingCents = installments.reduce(
        (acc: number, x: any) => acc + Math.max(0, Number(x.amountCents) - Number(x.paidCents)),
        0,
      );

      return {
        ok: true,
        kind: "statement",
        loan,
        summary: {
          remainingCents,
          installmentsTotal: installments.length,
          paidInstallments: installments.filter((x: any) => String(x.status) === "paid").length,
        },
        installments,
        payments: payments.rows,
      };
    });
  }

  // ============================================================
  // ADMIN: Plan governance (ADDED/UPGRADED)
  // - XOF-only enforcement
  // - effective dates support
  // - bulk enable/disable
  // - leaves legacy wrappers for existing callers
  // ============================================================

  async adminListPlansGovernance(args: {
    currency: string | null;
    activeOnly: boolean;
    includeExpired: boolean;
    includeFuture: boolean;
    limit: number;
  }) {
    const currency = args.currency ? upper3(args.currency) : "XOF";
    if (currency !== "XOF") throw new BadRequestException("currency must be XOF");

    return (this.repo as any).listPlansGovernance?.({
      currency,
      activeOnly: !!args.activeOnly,
      includeExpired: !!args.includeExpired,
      includeFuture: !!args.includeFuture,
      limit: clampInt(args.limit, 1, 500),
    });
  }

  async adminGetPlanByCode(code: string) {
    const c = String(code ?? "").trim().toUpperCase();
    if (!c) throw new BadRequestException("code required");
    const plan = await this.repo.getPlanByCode(c);
    if (!plan) return null;
    if (String((plan as any).currency ?? "").toUpperCase() !== "XOF") throw new BadRequestException("plan currency invalid");
    return plan;
  }

  /**
   * Governance upsert (preferred).
   * NOTE: keeps name "adminUpsertPlan" but signature is governance style.
   */
  async adminUpsertPlan(
    audit: AuditCtx,
    input: {
      code: string;
      name: string;
      termMonths: number;
      aprBps: number;
      feeBps: number;
      lateFeeCents: number;
      lateFeeCapCents: number;
      isActive: boolean;
      currency: string; // XOF
      minPrincipalCents: number;
      maxPrincipalCents: number;
      expectedPlanVersion?: number;
      effectiveFrom: string | null;
      effectiveTo: string | null;
    },
  ) {
    const currency = upper3(input.currency);
    if (currency !== "XOF") throw new BadRequestException("currency must be XOF");

    const plan = await this.repo.upsertPlan(
      {
        code: input.code,
        name: input.name,
        termMonths: input.termMonths,
        aprBps: input.aprBps,
        feeBps: input.feeBps,
        lateFeeCents: input.lateFeeCents,
        lateFeeCapCents: input.lateFeeCapCents,
        isActive: !!input.isActive,
        currency,
        minPrincipalCents: input.minPrincipalCents,
        maxPrincipalCents: input.maxPrincipalCents,
        expectedPlanVersion: input.expectedPlanVersion,
      },
      audit,
    );

    if (input.effectiveFrom) {
      await (this.repo as any).setPlanEffectiveDates?.(audit, {
        code: plan.code,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
      });
      return this.adminGetPlanByCode(plan.code);
    }

    return plan;
  }

  async adminSetPlanActive(audit: AuditCtx, code: string, isActive: boolean) {
    const c = String(code ?? "").trim().toUpperCase();
    if (!c) throw new BadRequestException("code required");
    await this.repo.setPlanActive(c, !!isActive, audit);
    return { updated: true };
  }

  async adminBulkSetPlansActive(audit: AuditCtx, codes: string[], isActive: boolean) {
    const list = Array.isArray(codes) ? codes.map((x) => String(x ?? "").trim().toUpperCase()).filter(Boolean) : [];
    if (list.length === 0) throw new BadRequestException("codes required");
    return (this.repo as any).bulkSetPlansActive?.(audit, list, !!isActive);
  }

  async adminSetPlanEffectiveDates(
    audit: AuditCtx,
    code: string,
    effectiveFrom: string,
    effectiveTo: string | null,
    expectedPlanVersion: number | null,
  ) {
    const c = String(code ?? "").trim().toUpperCase();
    if (!c) throw new BadRequestException("code required");
    if (!effectiveFrom) throw new BadRequestException("effectiveFrom required");

    return (this.repo as any).setPlanEffectiveDates?.(audit, {
      code: c,
      effectiveFrom,
      effectiveTo: effectiveTo ?? null,
      expectedPlanVersion: typeof expectedPlanVersion === "number" ? expectedPlanVersion : undefined,
    });
  }

  // ============================================================
  // ADMIN: Loans (enterprise methods ADDED)
  // ============================================================

  async adminListLoans(
    audit: AuditCtx,
    q: {
      limit: number;
      offset: number;
      status: string | null;
      customerId: string | null;
      vendorId: string | null;
      orderId: string | null;
      from: string | null;
      to: string | null;
    },
  ) {
    const limit = clampInt(q.limit, 1, 500);
    const offset = clampInt(q.offset, 0, 200_000);

    const status = q.status ? safeStr(q.status, 40) : null;
    if (status) assertStatus(status);

    const customerId = q.customerId ? safeStr(q.customerId, 80) : null;
    const vendorId = q.vendorId ? safeStr(q.vendorId, 128) : null;
    const orderId = q.orderId ? safeStr(q.orderId, 120) : null;

    const from = q.from ? parseIsoDay(q.from) : null;
    const to = q.to ? parseIsoDay(q.to) : null;
    if (from && to && from > to) throw new BadRequestException("from must be <= to");

    // enterprise: optionally record audit read access (if your audit service exists)
    return (this.repo as any).adminListLoans?.({
      limit,
      offset,
      status,
      customerId,
      vendorId,
      orderId,
      from,
      to,
    });
  }

  async adminGetLoanFull(audit: AuditCtx, loanId: string) {
    const lid = safeStr(loanId, 80);
    if (!lid) throw new BadRequestException("loanId required");
    return (this.repo as any).adminGetLoanFull?.(lid);
  }

  async adminLoanAction(
    audit: AuditCtx,
    input: { loanId: string; action: "approve" | "decline" | "activate" | "pause" | "writeoff" | "close" | "freeze"; reason: string | null },
  ) {
    const loanId = safeStr(input.loanId, 80);
    if (!loanId) throw new BadRequestException("loanId required");

    return this.repo.withAuditTx(audit, async (c) => {
      // lock row to prevent race with settlement/delinquency
      await (this.repo as any).lockLoan?.(c, loanId);

      const row = await (this.repo as any).adminGetLoanForUpdate?.(c, loanId);
      if (!row) throw new BadRequestException("loan not found");

      const current = String(row.status ?? "");

      const setStatus = async (next: string) => {
        assertStatus(next);
        await (this.repo as any).adminSetLoanStatus?.(c, loanId, next);

        await (this.repo as any).adminEvent?.(c, {
          type: `admin.loan.${next}`,
          loanId,
          paymentId: null,
          customerId: row.customer_id ?? row.customerId ?? null,
          providerEventId: `admin:${next}:${loanId}:${Date.now()}`,
          metaJson: { reason: input.reason ?? null },
          payload: { from: current, to: next },
        });
      };

      switch (input.action) {
        case "approve":
          if (current !== "pending_approval") throw new ConflictException("loan not in pending_approval");
          await setStatus("approved");
          break;

        case "decline":
          if (!["pending_approval", "approved"].includes(current)) throw new ConflictException("loan not declinable");
          await setStatus("cancelled");
          break;

        case "activate":
          if (!["approved", "paused"].includes(current)) throw new ConflictException("loan not activatable");
          await setStatus("active");
          break;

        case "pause":
          if (!["active"].includes(current)) throw new ConflictException("loan not pausable");
          await setStatus("paused");
          break;

        case "freeze":
          if (!["active", "paused", "approved", "defaulted"].includes(current)) throw new ConflictException("loan not freezable");
          // if DB does not support "frozen", replace with "paused"
          await setStatus(ADMIN_ALLOWED_STATUS.has("frozen") ? "frozen" : "paused");
          break;

        case "writeoff":
          if (!["defaulted", "paused", "active", "frozen"].includes(current)) throw new ConflictException("loan not writeoff-able");
          await setStatus("written_off");
          break;

        case "close":
          if (!["completed"].includes(current)) throw new ConflictException("loan not closable");
          // close == keep completed (or set closed if you add it later)
          await setStatus("completed");
          break;

        default:
          throw new BadRequestException("unknown action");
      }

      const latest = await (this.repo as any).adminGetLoanForUpdate?.(c, loanId);
      return { loanId, action: input.action, status: String(latest?.status ?? "") };
    });
  }

  async adminManualAdjust(
    audit: AuditCtx,
    input: { loanId: string; kind: "manual_fee" | "manual_credit"; amountCents: number; memo: string; externalKey: string },
  ) {
    const loanId = safeStr(input.loanId, 80);
    const externalKey = safeStr(input.externalKey, 200);
    if (!loanId || !externalKey) throw new BadRequestException("missing required fields");

    const amountCents = clampInt(input.amountCents, 1, 2_000_000_000);
    const memo = safeStr(input.memo, 500);
    if (!memo) throw new BadRequestException("memo required");

    return this.repo.withAuditTx(audit, async (c) => {
      await (this.repo as any).lockLoan?.(c, loanId);

      const loan = await (this.repo as any).adminGetLoanForUpdate?.(c, loanId);
      if (!loan) throw new BadRequestException("loan not found");

      const enqueue = (this.repo as any).enqueueOutboxEvent ?? (this.repo as any).enqueueOutboxEvent?.bind(this.repo);
      if (!enqueue) throw new NotFoundException("outbox not supported (missing enqueueOutboxEvent)");

      const enq = await enqueue({
        type: "loan.manual_adjust",
        handler: "ledger_forwarder",
        externalKey: `manual_adj:${externalKey}`,
        loanId,
        customerId: loan.customer_id ?? loan.customerId ?? null,
        provider: "platform",
        providerEventId: `manual_adj:${externalKey}`,
        payload: {
          loanId,
          kind: input.kind,
          amountCents,
          memo,
          currency: String(loan.currency ?? "XOF"),
        },
        meta: { admin: true },
        availableAt: new Date(),
      });

      return { enqueued: !!enq?.enqueued, eventId: enq?.id ?? null };
    });
  }

  async adminListOutbox(audit: AuditCtx, q: { handler: string; status?: any; limit: number; offset: number }) {
    const handler = safeStr(q.handler, 80);
    if (!handler) throw new BadRequestException("handler required");
    return (this.repo as any).adminListOutbox?.({
      handler,
      status: q.status ?? null,
      limit: clampInt(q.limit, 1, 500),
      offset: clampInt(q.offset, 0, 500_000),
    });
  }

  async adminRetryOutboxEvent(audit: AuditCtx, eventId: string, opts: { availableNow: boolean }) {
    const id = safeStr(eventId, 120);
    if (!id) throw new BadRequestException("eventId required");
    return (this.repo as any).adminRetryOutboxEvent?.(audit, id, opts);
  }

  async adminCapturedNotAllocated(audit: AuditCtx) {
    return (this.repo as any).adminCapturedNotAllocated?.();
  }

  async adminAllocationMissingLedgerEvent(audit: AuditCtx) {
    return (this.repo as any).adminAllocationMissingLedgerEvent?.();
  }

  // ============================================================
  // VENDOR: loans visibility + settlements + benefits + disputes
  // ============================================================

  async vendorListLoans(audit: AuditCtx, vendorId: string, q: VendorLoanListQuery) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const limit = clampInt((q as any)?.limit, 1, 200);
    const offset = clampInt((q as any)?.offset, 0, 50_000);

    const status = (q as any)?.status ? safeStr((q as any).status, 40) : undefined;
    const currency = (q as any)?.currency ? upper3((q as any).currency) : undefined;
    const orderId = (q as any)?.orderId ? safeStr((q as any).orderId, 120) : undefined;
    const customerId = (q as any)?.customerId ? safeStr((q as any).customerId, 80) : undefined;

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorListLoans(vid, { status, currency, orderId, customerId, limit, offset } as any);
    });
  }

  async vendorGetLoan(audit: AuditCtx, vendorId: string, loanId: string) {
    const vid = safeStr(vendorId, 128);
    const lid = safeStr(loanId, 80);
    if (!vid) throw new BadRequestException("vendorId required");
    if (!lid) throw new BadRequestException("loanId required");
    assertAuditVendorMatches(audit, vid);

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorGetLoanDetail(vid, lid);
    });
  }

  async vendorSettlementSummary(audit: AuditCtx, vendorId: string, q: { from: string; to: string }) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const from = parseIsoDay(q?.from);
    const to = parseIsoDay(q?.to);
    if (from > to) throw new BadRequestException("from must be <= to");

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorSettlementSummary(vid, from, to);
    });
  }

  async vendorSettlementEntries(audit: AuditCtx, vendorId: string, q: { from: string; to: string; limit: number; offset: number }) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const from = parseIsoDay(q?.from);
    const to = parseIsoDay(q?.to);
    if (from > to) throw new BadRequestException("from must be <= to");

    const limit = clampInt(q?.limit, 1, 200);
    const offset = clampInt(q?.offset, 0, 200_000);

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorSettlementEntries({ vendorId: vid, from, to, limit, offset } as any);
    });
  }

  async vendorBenefitsDaily(audit: AuditCtx, vendorId: string, q: { from: string; to: string }) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const from = parseIsoDay(q?.from);
    const to = parseIsoDay(q?.to);
    if (from > to) throw new BadRequestException("from must be <= to");

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorBenefitsDaily(vid, from, to);
    });
  }

  async vendorBenefitsByProduct(audit: AuditCtx, vendorId: string, q: { from: string; to: string; limit: number; offset: number }) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const from = parseIsoDay(q?.from);
    const to = parseIsoDay(q?.to);
    if (from > to) throw new BadRequestException("from must be <= to");

    const limit = clampInt(q?.limit, 1, 200);
    const offset = clampInt(q?.offset, 0, 200_000);

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorBenefitsByProduct({ vendorId: vid, from, to, limit, offset } as any);
    });
  }

  async vendorBenefitsByCustomer(audit: AuditCtx, vendorId: string, q: { from: string; to: string; limit: number; offset: number }) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const from = parseIsoDay(q?.from);
    const to = parseIsoDay(q?.to);
    if (from > to) throw new BadRequestException("from must be <= to");

    const limit = clampInt(q?.limit, 1, 200);
    const offset = clampInt(q?.offset, 0, 200_000);

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorBenefitsByCustomer({ vendorId: vid, from, to, limit, offset } as any);
    });
  }

  async vendorCreateDispute(
    audit: AuditCtx,
    vendorId: string,
    body: { orderId: string; loanId?: string | null; customerId?: string | null; reason: string; details?: string | null },
  ) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const orderId = safeStr(body?.orderId, 120);
    if (!orderId) throw new BadRequestException("orderId required");

    const loanId = body?.loanId ? safeStr(body.loanId, 80) : null;
    const customerId = body?.customerId ? safeStr(body.customerId, 80) : null;

    const reason = safeStr(body?.reason, 200);
    if (!reason) throw new BadRequestException("reason required");

    const details = body?.details ? safeStr(body.details, 4000) : null;

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorCreateDispute(audit, { vendorId: vid, orderId, loanId, customerId, reason, details } as any);
    });
  }

  async vendorListDisputes(audit: AuditCtx, vendorId: string, q: { status?: string; limit: number; offset: number }) {
    const vid = safeStr(vendorId, 128);
    if (!vid) throw new BadRequestException("vendorId required");
    assertAuditVendorMatches(audit, vid);

    const status = q?.status ? safeStr(q.status, 40) : undefined;
    const limit = clampInt(q?.limit, 1, 200);
    const offset = clampInt(q?.offset, 0, 200_000);

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorListDisputes({ vendorId: vid, status, limit, offset } as any);
    });
  }

  async vendorGetDispute(audit: AuditCtx, vendorId: string, disputeId: string) {
    const vid = safeStr(vendorId, 128);
    const did = safeStr(disputeId, 80);
    if (!vid) throw new BadRequestException("vendorId required");
    if (!did) throw new BadRequestException("disputeId required");
    assertAuditVendorMatches(audit, vid);

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.vendorGetDispute(vid, did);
    });
  }

  // ============================================================
  // Admin operations for disputes
  // ============================================================

  async adminSetDisputeHold(audit: AuditCtx, disputeId: string, hold: boolean, reason?: string | null) {
    const did = safeStr(disputeId, 80);
    if (!did) throw new BadRequestException("disputeId required");
    const note = reason ? safeStr(reason, 500) : null;

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.adminSetDisputeHold(audit, did, !!hold, note);
    });
  }

  async adminSetDisputeStatus(audit: AuditCtx, disputeId: string, status: string) {
    const did = safeStr(disputeId, 80);
    const st = safeStr(status, 40);
    if (!did) throw new BadRequestException("disputeId required");
    if (!st) throw new BadRequestException("status required");

    return this.repo.withAuditTx(audit, async () => {
      return this.repo.adminSetDisputeStatus(audit, did, st);
    });
  }
}