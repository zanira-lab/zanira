import { Injectable, Logger } from "@nestjs/common";

import { WalletRepo } from "../wallet.repo";
import type { AuditCtx, PendingRewardRow, RewardPolicyRow } from "../wallet.types";
import { WalletOrdersAdapter } from "../adapters/wallet.orders.adapter";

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

function addDaysUtcIso(iso: string, days: number): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) throw new Error("invalid deliveredAt");
  const ms = days * 24 * 60 * 60 * 1000;
  return new Date(d.getTime() + ms).toISOString();
}

@Injectable()
export class WalletRewardsService {
  private readonly log = new Logger("WalletRewardsService");

  constructor(
    private readonly repo: WalletRepo,
    private readonly orders: WalletOrdersAdapter,
  ) {}

  async getPolicy(): Promise<RewardPolicyRow> {
    return this.repo.getRewardPolicy();
  }

  async updatePolicy(
    audit: AuditCtx,
    input: {
      reason: string;
      rewardsEnabled?: boolean;
      cashbackEnabled?: boolean;
      cashbackReturnWindowDays?: number;
      cashbackRateBps?: number;
    },
  ): Promise<RewardPolicyRow> {
    if (audit.actorType !== "admin") throw new Error("admin required");
    return this.repo.updateRewardPolicy({
      adminId: audit.actorId ?? "",
      reason: safeStr(input.reason, 200),
      rewardsEnabled: input.rewardsEnabled,
      cashbackEnabled: input.cashbackEnabled,
      cashbackReturnWindowDays: input.cashbackReturnWindowDays,
      cashbackRateBps: input.cashbackRateBps,
    });
  }

  /**
   * Called by Orders domain when order is delivered.
   * Creates/updates a pending cashback row (NO wallet credit yet).
   */
  async onOrderDelivered(
    audit: AuditCtx,
    input: {
      orderId: string;
      customerId: string;
      deliveredAtIso: string;
      orderTotalMinor: bigint;
      vendorId?: string;
    },
  ): Promise<{ pending: PendingRewardRow | null; policy: RewardPolicyRow }>
  {
    const orderId = safeStr(input.orderId, 120);
    const customerId = safeStr(input.customerId, 80);
    if (!orderId || !customerId) throw new Error("invalid order/customer");

    const policy = await this.repo.getRewardPolicy();

    // If globally disabled, record nothing (avoid storage growth). Audit should still record upstream.
    if (!policy.rewardsEnabled || !policy.cashbackEnabled) {
      return { pending: null, policy };
    }

    const windowDays = clampInt(policy.cashbackReturnWindowDays, 0, 365);
    const dueAtIso = addDaysUtcIso(input.deliveredAtIso, windowDays);

    const bps = clampInt(policy.cashbackRateBps, 0, 5000);
    // floor(total * bps / 10000)
    const amount = (input.orderTotalMinor * BigInt(bps)) / 10000n;

    // If cashback = 0, do not create a row.
    if (amount <= 0n) {
      return { pending: null, policy };
    }

    const pending = await this.repo.upsertPendingCashback({
      ownerId: customerId,
      orderId,
      deliveredAtIso: input.deliveredAtIso,
      orderTotalMinor: input.orderTotalMinor,
      campaignId: "cashback_default",
      eligibilityKey: orderId,
      dueAtIso,
      amountMinor: amount,
    });

    // Note: you likely also write to your central audit service here. We keep wallet.txns audit lightweight elsewhere.
    this.log.log(
      `pending cashback created order=${orderId} owner=${customerId} amount=${amount.toString()} due=${dueAtIso} actor=${audit.actorType}:${audit.actorId ?? ""}`,
    );

    return { pending, policy };
  }

  /**
   * Called by Orders domain when order is returned/refunded.
   * Voids a pending cashback if it exists and is not yet granted.
   */
  async onOrderReturned(
    audit: AuditCtx,
    input: { orderId: string; customerId: string; reason: string },
  ): Promise<{ voided: PendingRewardRow | null }>
  {
    const orderId = safeStr(input.orderId, 120);
    const customerId = safeStr(input.customerId, 80);
    const reason = safeStr(input.reason, 200) || "RETURNED";

    const voided = await this.repo.voidPendingCashback({
      orderId,
      ownerId: customerId,
      reason,
    });

    if (voided) {
      this.log.warn(
        `pending cashback VOIDED order=${orderId} owner=${customerId} reason=${reason} actor=${audit.actorType}:${audit.actorId ?? ""}`,
      );
    }

    return { voided };
  }

  /**
   * Job entrypoint. Claims due cashback, re-checks eligibility, then grants.
   *
   * Safe for concurrency: rows are claimed via PROCESSING.
   */
  async processDueCashback(audit: AuditCtx, limit: number): Promise<{ processed: number; granted: number; voided: number }>
  {
    const policy = await this.repo.getRewardPolicy();
    if (!policy.rewardsEnabled || !policy.cashbackEnabled) {
      return { processed: 0, granted: 0, voided: 0 };
    }

    const due = await this.repo.claimDueCashback(limit);
    let granted = 0;
    let voided = 0;

    for (const r of due) {
      try {
        // Safety: re-check order status at grant time.
        const snap = await this.orders.getOrderCashbackSnapshot(r.orderId);

        if (snap.status !== "DELIVERED") {
          await this.repo.markPendingVoided({
            id: r.id,
            reason: `ORDER_STATUS_${snap.status}`,
          });
          voided++;
          continue;
        }

        // Idempotency key: stable per order.
        const idemKey = `reward|cashback|order|${r.orderId}`;

        // NOTE: this grants nonwithdrawable cashback in your SQL.
        const txnId = await this.repo.postRewardGrant({
          idemKey,
          customerId: r.ownerId,
          rewardType: "CASHBACK",
          campaignId: r.campaignId,
          eligibilityKey: r.eligibilityKey,
          amountMinor: BigInt(r.amountMinor),
          referenceType: "ORDER",
          referenceId: r.orderId,
        });

        await this.repo.markPendingGranted({ id: r.id, txnId });
        granted++;
      } catch (e: any) {
        const msg = safeStr(e?.message ?? e, 280) || "processing error";

        // Retry with backoff; after too many attempts, void.
        if ((r.attempts ?? 0) >= 20) {
          await this.repo.markPendingVoided({ id: r.id, reason: `RETRY_EXHAUSTED:${msg}` });
          voided++;
          continue;
        }

        await this.repo.markPendingRetry({ id: r.id, err: msg, delaySeconds: 300 });
        this.log.warn(`cashback grant retry id=${r.id} order=${r.orderId} err=${msg}`);
      }
    }

    return { processed: due.length, granted, voided };
  }
}
