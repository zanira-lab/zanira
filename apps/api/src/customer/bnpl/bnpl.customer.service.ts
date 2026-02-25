// apps/api/src/customer/bnpl/bnpl.customer.service.ts
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import crypto from "crypto";

import type { AuditCtx } from "../../bnpl/bnpl.repo";
import { BnplRepo } from "../../bnpl/bnpl.repo";
import { BnplService } from "../../bnpl/bnpl.service";
import type { BnplPaymentsProvider } from "../../bnpl/provider/bnpl.provider";
import { BNPL_PAYMENTS_PROVIDER } from "../../bnpl/provider/bnpl.provider.tokens";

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

function sha256Hex(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

/**
 * Customer-facing BNPL facade.
 *
 * ✅ Supports BOTH styles (auto-adapts):
 * - New style:    bnpl.eligibility(audit, { customerId, ... })
 * - Legacy style: bnpl.customerEligibility(audit, customerId, { ... })
 *
 * Same idea for previewSchedule.
 *
 * IMPORTANT:
 * - BnplPaymentsProvider is injected via TOKEN because interfaces don't exist at runtime.
 */
@Injectable()
export class BnplCustomerService {
  constructor(
    private readonly bnpl: BnplService,
    private readonly repo: BnplRepo,
    @Inject(BNPL_PAYMENTS_PROVIDER) private readonly provider: BnplPaymentsProvider,
  ) {}

  private db() {
    const db = (this.repo as any).db;
    if (!db || typeof db.query !== "function") {
      throw new BadRequestException("BnplRepo db is not available (repo.db missing)");
    }
    return db as { query: <T = any>(sql: string, params?: any[]) => Promise<{ rows: T[] }> };
  }

  // ----------------------------
  // Eligibility / Plans / Originate
  // ----------------------------

  eligibility(
    audit: AuditCtx,
    customerId: string,
    q: { currency?: string; orderId?: string; vendorId?: string },
  ) {
    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");

    const currency = q.currency ? upper3(q.currency) : undefined;
    const orderId = q.orderId ? safeStr(q.orderId, 140) : undefined;
    const vendorId = q.vendorId ? safeStr(q.vendorId, 80) : undefined;

    // ✅ Preferred (new) signature: eligibility(audit, { customerId, ... })
    const newFn = (this.bnpl as any).eligibility as undefined | Function;
    if (typeof newFn === "function") {
      return newFn.call(this.bnpl, audit, { customerId: cid, currency, orderId, vendorId });
    }

    // ✅ Fallback (legacy) signature: customerEligibility(audit, customerId, { ... })
    const legacyFn = (this.bnpl as any).customerEligibility as undefined | Function;
    if (typeof legacyFn === "function") {
      return legacyFn.call(this.bnpl, audit, cid, {
        currency: currency ?? null,
        orderId: orderId ?? null,
        vendorId: vendorId ?? null,
        // legacy supports more fields; keep null-safe
        principalCents: null,
        planCode: null,
      });
    }

    throw new BadRequestException(
      "BNPL eligibility is not wired (missing bnpl.eligibility or bnpl.customerEligibility)",
    );
  }

  listPlans(_audit: AuditCtx, q: { currency?: string; activeOnly: boolean; limit: number }) {
    const currency = q.currency ? upper3(q.currency) : undefined;
    const limit = Number.isFinite(q.limit) ? Math.max(1, Math.min(200, Math.trunc(q.limit))) : 50;
    return this.repo.listPlans({ currency, activeOnly: !!q.activeOnly, limit });
  }

  previewSchedule(audit: AuditCtx, input: { planCode: string; currency: string; principalCents: number }) {
    const planCode = safeStr(input.planCode, 64).toUpperCase();
    const currency = upper3(input.currency);
    const principalCents = Number(input.principalCents);

    if (!planCode) throw new BadRequestException("planCode required");
    if (!Number.isFinite(principalCents) || principalCents <= 0) {
      throw new BadRequestException("principalCents required");
    }

    // ✅ Preferred (new) name
    const fn = (this.bnpl as any).previewSchedule as undefined | Function;
    if (typeof fn === "function") return fn.call(this.bnpl, audit, { planCode, currency, principalCents });

    // ✅ Legacy alternative (if you used another name earlier)
    const legacy = (this.bnpl as any).preview as undefined | Function;
    if (typeof legacy === "function") return legacy.call(this.bnpl, audit, { planCode, currency, principalCents });

    throw new BadRequestException("BNPL schedule preview is not wired (missing bnpl.previewSchedule)");
  }

  originate(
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
    const originateKey = safeStr(input.originateKey, 220);
    const customerId = safeStr(input.customerId, 80);
    const orderId = safeStr(input.orderId, 140);
    const vendorId = input.vendorId ? safeStr(input.vendorId, 80) : null;
    const planCode = safeStr(input.planCode, 64).toUpperCase();
    const currency = upper3(input.currency);
    const principalCents = Number(input.principalCents);

    if (!originateKey) throw new BadRequestException("originateKey required");
    if (!customerId) throw new BadRequestException("customerId required");
    if (!orderId) throw new BadRequestException("orderId required");
    if (!planCode) throw new BadRequestException("planCode required");
    if (!Number.isFinite(principalCents) || principalCents <= 0) {
      throw new BadRequestException("principalCents required");
    }

    // Your BnplService already has originate(audit, input)
    // IMPORTANT: vendorId is allowed to be null at the edges; core service may enforce non-null.
    return this.bnpl.originate(audit, {
      originateKey,
      customerId,
      orderId,
      vendorId,
      planCode,
      currency,
      principalCents,
      autopayEnabled: !!input.autopayEnabled,
      snapshotJson: input.snapshotJson ?? {},
    } as any);
  }

  // ----------------------------
  // Pay now (init provider checkout)
  // ----------------------------

  async initPayment(
    audit: AuditCtx,
    input: {
      customerId: string;
      loanId: string;
      installmentId: string | null;
      providerEventId: string;
      returnUrl: string;
    },
  ): Promise<{
    paymentId: string;
    provider: string;
    providerRef: string;
    checkoutUrl: string;
    amountCents: number;
    currency: string;
  }> {
    const customerId = safeStr(input.customerId, 80);
    const loanId = safeStr(input.loanId, 80);
    const providerEventId = safeStr(input.providerEventId, 220);
    const returnUrl = safeStr(input.returnUrl, 500);

    if (!customerId) throw new BadRequestException("customerId required");
    if (!loanId) throw new BadRequestException("loanId required");
    if (!providerEventId) throw new BadRequestException("providerEventId required");
    if (!returnUrl) throw new BadRequestException("returnUrl required");

    return this.repo.withAuditTx(audit, async (c) => {
      // ownership + loan snapshot
      const loan = await this.repo.getLoanForCustomer(c, loanId, customerId);

      // select installment
      const pick = await this.repo.customerGetInstallmentPickTx(c, {
        customerId,
        loanId,
        installmentId: input.installmentId ?? null,
        forUpdate: true,
      });

      const amountDue = Number(pick.amountCents) - Number(pick.paidCents);
      if (!Number.isFinite(amountDue) || amountDue <= 0) {
        throw new BadRequestException("nothing due for selected installment");
      }

      // idempotency: if payment exists by providerEventId return it
      const existing = await this.repo.getPaymentByProviderEventIdTx(c, providerEventId);
      if (existing) {
        return {
          paymentId: existing.id,
          provider: existing.provider,
          providerRef: existing.providerRef ?? "",
          checkoutUrl: returnUrl,
          amountCents: Number(existing.amountCents),
          currency: existing.currency,
        };
      }

      // create payment row in initiated state
      const pay = await this.repo.insertPayment(c, {
        loanId: loan.id,
        customerId,
        currency: upper3(loan.currency),
        amountCents: amountDue,
        provider: this.provider.name(),
        providerEventId,
        providerRef: null,
        status: "initiated",
        metaJson: {
          installmentId: pick.id,
          installmentNo: pick.installmentNo,
        },
      });

      const checkout = await this.provider.createCheckout({
        currency: upper3(loan.currency),
        amountCents: amountDue,
        customerId,
        loanId: loan.id,
        paymentId: pay.id,
        providerEventId,
        returnUrl,
        meta: { installmentId: pick.id, orderId: loan.orderId },
      });

      // store providerRef (best-effort)
      await c.query(`update bnpl.payment set provider_ref = $2 where id = $1::uuid`, [
        pay.id,
        safeStr(checkout.providerRef, 200),
      ]);

      return {
        paymentId: pay.id,
        provider: checkout.provider,
        providerRef: checkout.providerRef,
        checkoutUrl: checkout.checkoutUrl,
        amountCents: amountDue,
        currency: upper3(loan.currency),
      };
    });
  }

  // ----------------------------
  // Return landing (optional): verify provider status
  // ----------------------------

  async verifyFromReturn(
    _audit: AuditCtx,
    args: { customerId: string; providerEventId: string },
  ): Promise<{ status: "captured" | "failed" | "pending" }> {
    const customerId = safeStr(args.customerId, 80);
    const providerEventId = safeStr(args.providerEventId, 220);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!providerEventId) throw new BadRequestException("providerEventId required");

    // Read-only provider verification (webhook does the real capture)
    const v = await this.provider.verify(providerEventId);
    return { status: v.status };
  }

  // ----------------------------
  // Autopay toggle
  // ----------------------------

  async setAutopay(
    audit: AuditCtx,
    args: { customerId: string; loanId: string; enabled: boolean; defaultPaymentMethodRef?: string | null },
  ) {
    const customerId = safeStr(args.customerId, 80);
    const loanId = safeStr(args.loanId, 80);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!loanId) throw new BadRequestException("loanId required");

    return this.repo.withAuditTx(audit, async (c) => {
      const out = await this.repo.customerSetAutopayTx(c, {
        customerId,
        loanId,
        enabled: !!args.enabled,
      });

      // future: store defaultPaymentMethodRef safely (tokenized/hashed)
      void args.defaultPaymentMethodRef;

      return out;
    });
  }

  // ----------------------------
  // Loans dashboard (delegate to BnplService)
  // ----------------------------

  async listLoans(audit: AuditCtx, customerId: string, q: any) {
    const cid = safeStr(customerId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    return this.bnpl.customerListLoans(audit, cid, q);
  }

  async getLoan(audit: AuditCtx, customerId: string, loanId: string) {
    const cid = safeStr(customerId, 80);
    const lid = safeStr(loanId, 80);
    if (!cid) throw new BadRequestException("customerId required");
    if (!lid) throw new BadRequestException("loanId required");
    return this.bnpl.customerGetLoan(audit, cid, lid);
  }

  // ----------------------------
  // Receipts / Statements
  // ----------------------------

  async getReceipt(_audit: AuditCtx, args: { customerId: string; paymentId: string }) {
    const customerId = safeStr(args.customerId, 80);
    const paymentId = safeStr(args.paymentId, 80);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!paymentId) throw new BadRequestException("paymentId required");

    const r = await this.db().query<any>(
      `
      select
        p.id::text as "paymentId",
        p.loan_id::text as "loanId",
        p.customer_id::text as "customerId",
        p.currency::text as "currency",
        p.amount_cents::bigint as "amountCents",
        p.provider::text as "provider",
        p.provider_event_id::text as "providerEventId",
        p.provider_ref::text as "providerRef",
        p.status::text as "status",
        p.created_at::timestamptz as "createdAt",
        p.meta_json as "metaJson",
        l.order_id::text as "orderId"
      from bnpl.payment p
      join bnpl.loan l on l.id = p.loan_id
      where p.id = $1::uuid
        and p.customer_id = $2
      limit 1
      `,
      [paymentId, customerId],
    );

    const row = r.rows[0];
    if (!row) throw new NotFoundException("Receipt not found");

    const receiptNo = "RCPT_" + sha256Hex(`${row.paymentId}:${row.createdAt}`).slice(0, 16).toUpperCase();

    return { receiptNo, ...row };
  }

  async getStatement(_audit: AuditCtx, args: { customerId: string; month: string }) {
    const customerId = safeStr(args.customerId, 80);
    const month = safeStr(args.month, 7);
    if (!customerId) throw new BadRequestException("customerId required");
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BadRequestException("month must be YYYY-MM");

    const from = `${month}-01`;

    const r = await this.db().query<any>(
      `
      with bounds as (
        select
          ($1::date)::timestamptz as from_ts,
          (($1::date + interval '1 month')::timestamptz) as to_ts
      )
      select
        p.id::text as "paymentId",
        p.loan_id::text as "loanId",
        l.order_id::text as "orderId",
        p.currency::text as "currency",
        p.amount_cents::bigint as "amountCents",
        p.provider::text as "provider",
        p.provider_event_id::text as "providerEventId",
        p.provider_ref::text as "providerRef",
        p.status::text as "status",
        p.created_at::timestamptz as "createdAt"
      from bnpl.payment p
      join bnpl.loan l on l.id = p.loan_id
      join bounds b on true
      where p.customer_id = $2
        and p.created_at >= b.from_ts
        and p.created_at <  b.to_ts
      order by p.created_at asc
      `,
      [from, customerId],
    );

    const totals = r.rows.reduce(
      (acc: any, x: any) => {
        acc.totalAmountCents += Number(x.amountCents ?? 0);
        acc.count += 1;
        return acc;
      },
      { totalAmountCents: 0, count: 0 },
    );

    const statementNo = "STMT_" + sha256Hex(`${customerId}:${month}`).slice(0, 16).toUpperCase();

    return { statementNo, month, customerId, totals, items: r.rows };
  }
}