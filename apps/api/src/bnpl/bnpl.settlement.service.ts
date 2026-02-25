// apps/api/src/bnpl/bnpl.settlement.service.ts
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import type {
  AuditCtx,
  BnplOutboxEventRow,
  BnplInstallmentRow,
  BnplLoanRow,
} from "./bnpl.repo";
import { BnplRepo } from "./bnpl.repo";

// ============================================================
// Helpers (safe + deterministic)
// ============================================================

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

function upper3(v: unknown) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) throw new BadRequestException("currency must be 3 letters");
  return s;
}

/**
 * Waterfall: late -> platform fee -> vendor interest -> principal
 * Returns how much of paidTotal is applied to each component (in-order), plus any unallocated remainder.
 */
function breakdownPaid(
  paidTotal: number,
  inst: { late: number; fee: number; interest: number; principal: number },
) {
  let left = Math.max(0, paidTotal);

  const payLate = Math.min(left, Math.max(0, inst.late));
  left -= payLate;

  const payFee = Math.min(left, Math.max(0, inst.fee));
  left -= payFee;

  const payInterest = Math.min(left, Math.max(0, inst.interest));
  left -= payInterest;

  const payPrincipal = Math.min(left, Math.max(0, inst.principal));
  left -= payPrincipal;

  return { payLate, payFee, payInterest, payPrincipal, unallocated: left };
}

function bpsFromSnapshot(snapshot: any, key: string, fallback: number) {
  const v = snapshot?.[key];
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return clampInt(n, 0, 10_000);
}

// ============================================================
// Service
// ============================================================

/**
 * Settlement Allocator (BNPL DB transaction only):
 * - Allocates each captured payment across installments FIFO.
 * - Writes bnpl.allocation rows (vendor benefits source-of-truth) idempotently via externalKey.
 * - Marks payment allocated exactly-once.
 * - Emits a single idempotent ledger outbox event (either bnpl.event ledger.credit.requested OR enqueueOutboxEvent ledger.forward).
 *
 * Allocation order (within an installment):
 *   1) lateFee
 *   2) platformFee
 *   3) vendorInterest
 *   4) principal
 *
 * Notes:
 * - This file assumes repo implements:
 *   - insertAllocationOnce(audit, args)  // idempotent by externalKey
 *   - enqueueOutboxEvent(args) OR createEventOnce(tx, args)
 */
@Injectable()
export class BnplSettlementService {
  private readonly log = new Logger("BnplSettlement");

  constructor(private readonly repo: BnplRepo) {}

  /**
   * Outbox handler entrypoint (optional wiring):
   * Consumes: bnpl.event (handler='settlement', type='payment.captured')
   */
  async handleSettlementOutboxEvent(audit: AuditCtx, ev: BnplOutboxEventRow): Promise<void> {
    if (!ev || ev.type !== "payment.captured") return;

    const paymentId = safeStr((ev as any).paymentId, 80);
    if (!paymentId) throw new BadRequestException("settlement event missing paymentId");

    await this.settleOne(paymentId, audit);
  }

  /**
   * Batch settlement:
   * - Lists unallocated payments in ONE tx
   * - Settles each payment in its OWN tx to keep locks short
   */
  async settleBatch(args: { limit: number }, audit: AuditCtx) {
    const limit = clampInt(args?.limit, 1, 500);

    const paymentIds = await this.repo.withAuditTx(audit, async (c) => {
      const payments = await this.repo.listUnallocatedPayments(c, { limit });
      return payments.map((p: any) => String(p.id));
    });

    const results: Array<{ paymentId: string; settled: boolean; reason?: string }> = [];

    for (const id of paymentIds) {
      try {
        const res = await this.settlePaymentTx(id, audit);
        results.push({ paymentId: id, settled: !!res.settled, reason: res.reason });
      } catch (e) {
        results.push({
          paymentId: id,
          settled: false,
          reason: e instanceof Error ? e.message : String(e),
        });
      }
    }

    return { ok: true, count: results.length, results };
  }

  /**
   * Settlement for one payment. Uses its own audited tx to avoid long locks.
   */
  async settleOne(paymentId: string, audit: AuditCtx) {
    return this.settlePaymentTx(paymentId, audit);
  }

  /**
   * Public helper for external callers (jobs/tests) that want to record a single allocation row.
   * Idempotent via externalKey.
   */
  async recordAllocation(args: {
    audit?: AuditCtx;

    paymentId: string;
    loanId: string;
    installmentId: string | null;

    orderId: string;
    vendorId: string;
    customerId: string;

    currency: string;
    kind: "installment" | "late_fee" | "extra";

    amountCents: number;
    principalCents: number;
    vendorEarnedCents: number;
    platformFeeCents: number;

    externalKey: string; // REQUIRED deterministic idempotency key

    // optional extension (if your schema supports per-product allocation rows)
    productId?: string | null;
  }) {
    const audit = (args.audit ?? { actorType: "system" }) as AuditCtx;

    const paymentId = safeStr(args.paymentId, 80);
    const loanId = safeStr(args.loanId, 80);
    const orderId = safeStr(args.orderId, 80);
    const vendorId = safeStr(args.vendorId, 80);
    const customerId = safeStr(args.customerId, 80);
    const currency = upper3(args.currency);
    const externalKey = safeStr(args.externalKey, 256);

    if (!paymentId) throw new BadRequestException("paymentId required");
    if (!loanId) throw new BadRequestException("loanId required");
    if (!orderId) throw new BadRequestException("orderId required");
    if (!vendorId) throw new BadRequestException("vendorId required");
    if (!customerId) throw new BadRequestException("customerId required");
    if (!externalKey) throw new BadRequestException("externalKey required (<=256)");

    const amountCents = Math.trunc(Number(args.amountCents));
    const principalCents = Math.trunc(Number(args.principalCents));
    const vendorEarnedCents = Math.trunc(Number(args.vendorEarnedCents));
    const platformFeeCents = Math.trunc(Number(args.platformFeeCents));

    if (!Number.isFinite(amountCents) || amountCents < 0)
      throw new BadRequestException("amountCents invalid");
    if (!Number.isFinite(principalCents) || principalCents < 0)
      throw new BadRequestException("principalCents invalid");
    if (!Number.isFinite(vendorEarnedCents) || vendorEarnedCents < 0)
      throw new BadRequestException("vendorEarnedCents invalid");
    if (!Number.isFinite(platformFeeCents) || platformFeeCents < 0)
      throw new BadRequestException("platformFeeCents invalid");
    if (vendorEarnedCents + platformFeeCents > amountCents)
      throw new BadRequestException("allocation sum exceeds amountCents");

    const installmentId =
      args.installmentId == null ? null : safeStr(args.installmentId, 80) || null;

    const productId = args.productId == null ? null : safeStr(args.productId, 120) || null;

    return (this.repo as any).insertAllocationOnce(audit, {
      paymentId,
      loanId,
      installmentId,
      orderId,
      vendorId,
      customerId,
      currency,
      kind: args.kind,
      amountCents,
      principalCents,
      vendorEarnedCents,
      platformFeeCents,
      externalKey,
      productId,
    });
  }

  // ============================================================
  // Core settlement implementation
  // ============================================================

  private async settlePaymentTx(paymentId: string, audit: AuditCtx) {
    const pid = safeStr(paymentId, 80);
    if (!pid) throw new BadRequestException("paymentId required");

    return this.repo.withAuditTx(audit, async (c) => {
      const pay = await this.repo.getPaymentForUpdate(c, pid);

      // Only captured payments settle
      if (String(pay.status) !== "captured") {
        return { ok: true, settled: false, reason: `payment not captured (${pay.status})` };
      }

      // Idempotency
      if (pay.isAllocated) return { ok: true, settled: false, reason: "already allocated" };

      const payAmt = Number(pay.amountCents ?? 0);
      if (!Number.isFinite(payAmt) || payAmt <= 0) throw new BadRequestException("invalid payment amount");

      // Lock loan row to serialize settlement
      await this.repo.lockLoan(c, pay.loanId);

      // Fetch loan metadata (for ids + snapshot)
      const loanR = await c.query<BnplLoanRow>(
        `
        select
          id,
          customer_id as "customerId",
          vendor_id as "vendorId",
          order_id as "orderId",
          currency,
          principal_cents as "principalCents",
          status,
          plan_id as "planId",
          snapshot_json as "snapshotJson",
          created_at as "createdAt"
        from bnpl.loan
        where id = $1::uuid
        limit 1
        `,
        [pay.loanId],
      );
      const loan = loanR.rows[0];
      if (!loan) throw new BadRequestException("loan not found");

      // Load installments FOR UPDATE
      const inst = (await this.repo.listInstallmentsForUpdate(c, loan.id)) as unknown as BnplInstallmentRow[];
      if (!inst || inst.length === 0) throw new BadRequestException("loan has no installments");

      // Load loan items (for per-product principal split)
      // If your schema/table differs, adjust here ONLY.
      const itemsR = await c.query<{ productId: string; lineTotalCents: string }>(
        `
        select
          product_id::text as "productId",
          line_total_cents::bigint as "lineTotalCents"
        from bnpl.loan_item
        where loan_id = $1::uuid
        `,
        [loan.id],
      );

      const loanItems = itemsR.rows
        .filter((r) => r.productId)
        .map((r) => ({ productId: String(r.productId), lineTotalCents: Number(r.lineTotalCents ?? 0) }))
        .filter((r) => Number.isFinite(r.lineTotalCents) && r.lineTotalCents > 0);

      const totalItemCents = loanItems.reduce((a, b) => a + b.lineTotalCents, 0);

      // Shares from snapshot (safe defaults)
      // vendorShareBps affects how principal is split (vendor vs platform principal-cut)
      const vendorShareBps = bpsFromSnapshot((loan as any).snapshotJson, "vendorShareBps", 10_000);
      const platformFeeBps = bpsFromSnapshot((loan as any).snapshotJson, "platformFeeBps", 0);

      let remaining = payAmt;

      let vendorCents = 0;
      let platformCents = 0;

      const perInstallment: Array<{
        installmentId: string;
        installmentNo: number;
        appliedCents: number;
        latePaidCents: number;
        feePaidCents: number;
        interestPaidCents: number;
        principalPaidCents: number;
        vendorDeltaCents: number;
        platformDeltaCents: number;
        newPaidCents: number;
        newStatus: string;
        fullyPaid: boolean;
      }> = [];

      // FIFO installments
      for (const i of inst) {
        if (remaining <= 0) break;

        const amountCents = Number((i as any).amountCents ?? 0);
        const paidCents = Number((i as any).paidCents ?? 0);
        if (!Number.isFinite(amountCents) || amountCents <= 0) continue;
        if (!Number.isFinite(paidCents) || paidCents < 0) continue;

        const dueLeft = Math.max(0, amountCents - paidCents);
        if (dueLeft <= 0) continue;

        const apply = Math.min(remaining, dueLeft);
        remaining -= apply;

        const comp = {
          late: Number((i as any).lateFeeCents ?? 0),
          fee: Number((i as any).feeCents ?? 0),
          interest: Number((i as any).interestCents ?? 0),
          principal: Number((i as any).principalCents ?? 0),
        };

        // derive what was already paid per component using the same waterfall
        const already = breakdownPaid(paidCents, comp);

        const rem = {
          late: Math.max(0, comp.late - already.payLate),
          fee: Math.max(0, comp.fee - already.payFee),
          interest: Math.max(0, comp.interest - already.payInterest),
          principal: Math.max(0, comp.principal - already.payPrincipal),
        };

        // apply to remaining components
        const nowPay = breakdownPaid(apply, rem);

        const newPaid = paidCents + apply;
        const fullyPaid = newPaid >= amountCents;

        const newStatus = fullyPaid ? "paid" : "partial";
        const paidAt = fullyPaid ? new Date().toISOString() : null;

        await this.repo.updateInstallmentPaid(c, {
          installmentId: String((i as any).id),
          paidCents: newPaid,
          status: newStatus,
          paidAt,
        });

        const installmentId = String((i as any).id);
        const installmentNo = Number((i as any).installmentNo ?? 0) || 0;
        const baseKey = `alloc:${pay.id}:${installmentId}`;

        // Component allocations:
        // - lateFee: platform
        // - fee: platform
        // - interest: vendor
        // - principal: vendor/platform split via bps + optional product split

        if (nowPay.payLate > 0) {
          platformCents += nowPay.payLate;

          await (this.repo as any).insertAllocationOnce(audit, {
            paymentId: pay.id,
            loanId: loan.id,
            installmentId,
            orderId: String((loan as any).orderId ?? ""),
            vendorId: String((loan as any).vendorId ?? ""),
            customerId: String((loan as any).customerId ?? ""),
            currency: upper3((loan as any).currency),
            kind: "late_fee",
            amountCents: nowPay.payLate,
            principalCents: 0,
            vendorEarnedCents: 0,
            platformFeeCents: nowPay.payLate,
            externalKey: `${baseKey}:late`,
            productId: null,
          });
        }

        if (nowPay.payFee > 0) {
          platformCents += nowPay.payFee;

          await (this.repo as any).insertAllocationOnce(audit, {
            paymentId: pay.id,
            loanId: loan.id,
            installmentId,
            orderId: String((loan as any).orderId ?? ""),
            vendorId: String((loan as any).vendorId ?? ""),
            customerId: String((loan as any).customerId ?? ""),
            currency: upper3((loan as any).currency),
            kind: "extra",
            amountCents: nowPay.payFee,
            principalCents: 0,
            vendorEarnedCents: 0,
            platformFeeCents: nowPay.payFee,
            externalKey: `${baseKey}:fee`,
            productId: null,
          });
        }

        if (nowPay.payInterest > 0) {
          vendorCents += nowPay.payInterest;

          await (this.repo as any).insertAllocationOnce(audit, {
            paymentId: pay.id,
            loanId: loan.id,
            installmentId,
            orderId: String((loan as any).orderId ?? ""),
            vendorId: String((loan as any).vendorId ?? ""),
            customerId: String((loan as any).customerId ?? ""),
            currency: upper3((loan as any).currency),
            kind: "extra",
            amountCents: nowPay.payInterest,
            principalCents: 0,
            vendorEarnedCents: nowPay.payInterest,
            platformFeeCents: 0,
            externalKey: `${baseKey}:interest`,
            productId: null,
          });
        }

        if (nowPay.payPrincipal > 0) {
          const principal = nowPay.payPrincipal;

          // compute vendor/platform cents derived from principal
          const vendorEarn = Math.floor((principal * vendorShareBps) / 10_000);
          const platformFeeFromPrincipal = Math.min(
            principal - vendorEarn,
            Math.floor((principal * platformFeeBps) / 10_000),
          );

          vendorCents += vendorEarn;
          platformCents += platformFeeFromPrincipal;

          if (loanItems.length === 0 || totalItemCents <= 0) {
            await (this.repo as any).insertAllocationOnce(audit, {
              paymentId: pay.id,
              loanId: loan.id,
              installmentId,
              orderId: String((loan as any).orderId ?? ""),
              vendorId: String((loan as any).vendorId ?? ""),
              customerId: String((loan as any).customerId ?? ""),
              currency: upper3((loan as any).currency),
              kind: "installment",
              amountCents: principal,
              principalCents: principal,
              vendorEarnedCents: vendorEarn,
              platformFeeCents: platformFeeFromPrincipal,
              externalKey: `${baseKey}:principal`,
              productId: null,
            });
          } else {
            // proportional split by line totals; remainder to last item
            let left = principal;
            let leftVend = vendorEarn;
            let leftFee = platformFeeFromPrincipal;

            for (let idx = 0; idx < loanItems.length; idx++) {
              const it = loanItems[idx]!;
              const isLast = idx === loanItems.length - 1;

              const share = isLast ? left : Math.floor((principal * it.lineTotalCents) / totalItemCents);
              const shareVend = isLast ? leftVend : Math.floor((vendorEarn * it.lineTotalCents) / totalItemCents);
              const shareFee = isLast
                ? leftFee
                : Math.floor((platformFeeFromPrincipal * it.lineTotalCents) / totalItemCents);

              left -= share;
              leftVend -= shareVend;
              leftFee -= shareFee;

              if (share <= 0 && shareVend <= 0 && shareFee <= 0) continue;

              await (this.repo as any).insertAllocationOnce(audit, {
                paymentId: pay.id,
                loanId: loan.id,
                installmentId,
                orderId: String((loan as any).orderId ?? ""),
                vendorId: String((loan as any).vendorId ?? ""),
                customerId: String((loan as any).customerId ?? ""),
                currency: upper3((loan as any).currency),
                kind: "installment",
                amountCents: share,
                principalCents: share,
                vendorEarnedCents: shareVend,
                platformFeeCents: shareFee,
                externalKey: `${baseKey}:principal:${it.productId}`,
                productId: it.productId,
              });
            }
          }
        }

        // per-installment stats (for debugging / ledger meta)
        const vendorDelta = nowPay.payInterest + Math.floor((nowPay.payPrincipal * vendorShareBps) / 10_000);
        const platformDelta =
          nowPay.payLate +
          nowPay.payFee +
          Math.min(
            nowPay.payPrincipal - Math.floor((nowPay.payPrincipal * vendorShareBps) / 10_000),
            Math.floor((nowPay.payPrincipal * platformFeeBps) / 10_000),
          );

        perInstallment.push({
          installmentId,
          installmentNo,
          appliedCents: apply,
          latePaidCents: nowPay.payLate,
          feePaidCents: nowPay.payFee,
          interestPaidCents: nowPay.payInterest,
          principalPaidCents: nowPay.payPrincipal,
          vendorDeltaCents: Math.max(0, vendorDelta),
          platformDeltaCents: Math.max(0, platformDelta),
          newPaidCents: newPaid,
          newStatus,
          fullyPaid,
        });
      }

      // mark payment allocated (exactly-once)
      await this.repo.markPaymentAllocated(c, pay.id);

      // update loan status
      const anyUnpaid = inst.some(
        (x: any) => Number(x.paidCents ?? 0) < Number(x.amountCents ?? 0),
      );
      await this.repo.setLoanStatusTx(c, loan.id, anyUnpaid ? "active" : "completed");

      // Emit a single idempotent ledger request (choose what your repo supports).
      // 1) Preferred: enqueueOutboxEvent for external ledger forwarder.
      // 2) Fallback: createEventOnce in bnpl.event outbox (ledger.credit.requested).
      const providerEventId = safeStr((pay as any).providerEventId, 220);
      const ledgerExternalKey = `ledger:bnpl:settlement:${providerEventId || pay.id}`;

      const payload = {
        currency: upper3((loan as any).currency),
        memo: `BNPL payment settlement loan=${loan.id} payment=${pay.id}`,
        payment: {
          id: pay.id,
          provider: safeStr((pay as any).provider, 40),
          providerEventId,
          amountCents: payAmt,
        },
        allocation: {
          allocatedCents: payAmt - Math.max(0, remaining),
          unallocatedCents: Math.max(0, remaining),
          vendorCents,
          platformCents,
          perInstallment,
          policy: {
            componentOrder: ["lateFee", "platformFee", "vendorInterest", "principal"],
            fifoInstallments: true,
            principalProductSplit: loanItems.length > 0,
          },
        },
        meta: {
          loanId: loan.id,
          orderId: String((loan as any).orderId ?? ""),
          vendorId: String((loan as any).vendorId ?? ""),
          customerId: String((loan as any).customerId ?? ""),
        },
      };

      let emitted = false;

      if (typeof (this.repo as any).enqueueOutboxEvent === "function") {
        await (this.repo as any).enqueueOutboxEvent({
          type: "ledger.forward",
          handler: "ledger_forwarder",
          externalKey: ledgerExternalKey,

          loanId: loan.id,
          paymentId: pay.id,
          customerId: String((loan as any).customerId ?? ""),

          provider: safeStr((pay as any).provider, 40),
          providerRef: null,
          providerEventId,

          payload,
          meta: { source: "bnpl_settlement" },
          availableAt: new Date(),
        });
        emitted = true;
      } else if (typeof (this.repo as any).createEventOnce === "function") {
        const ledgerEventId = `ledger:settle:${providerEventId || pay.id}`;
        await (this.repo as any).createEventOnce(c, {
          providerEventId: ledgerEventId,
          type: "ledger.credit.requested",
          loanId: loan.id,
          customerId: String((loan as any).customerId ?? ""),
          provider: safeStr((pay as any).provider, 40),
          providerRef: null,
          meta: payload,
        });
        emitted = true;
      }

      if (!emitted) {
        this.log.warn(`No ledger emission method found (enqueueOutboxEvent/createEventOnce). paymentId=${pay.id}`);
      }

      this.log.log(
        `settled paymentId=${pay.id} loanId=${loan.id} allocated=${payAmt - Math.max(
          0,
          remaining,
        )} remaining=${Math.max(0, remaining)} vendor=${vendorCents} platform=${platformCents}`,
      );

      return {
        ok: true,
        settled: true,
        paymentId: pay.id,
        loanId: loan.id,
        allocatedCents: payAmt - Math.max(0, remaining),
        remainingCents: Math.max(0, remaining),
        vendorCents,
        platformCents,
        updatedInstallments: perInstallment.length,
      };
    });
  }
}