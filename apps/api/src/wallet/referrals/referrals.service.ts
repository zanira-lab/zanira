import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_WALLET } from "./../../db/db.tokens";
import { WalletReferralsRepo } from "./referrals.repo";
import type { ReferralPolicy, ReferralQualificationSnapshot } from "./referrals.types";
import { WalletReferralsOrdersAdapter } from "./referrals.adapter";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function addDaysISO(iso: string, days: number) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function addHoursISO(iso: string, hours: number) {
  const d = new Date(iso);
  d.setUTCHours(d.getUTCHours() + hours);
  return d.toISOString();
}

@Injectable()
export class WalletReferralsService {
  private readonly log = new Logger("WalletReferralsService");

  constructor(
    private readonly repo: WalletReferralsRepo,
    private readonly orders: WalletReferralsOrdersAdapter,
    @Inject(DB_WALLET) private readonly db: Pool
  ) {}

  async onSignup(input: { referredId: string; referrerId: string; signedUpAtIso: string }) {
    const referredId = safeStr(input.referredId, 140);
    const referrerId = safeStr(input.referrerId, 140);
    if (!referredId || !referrerId || referredId === referrerId) throw new BadRequestException("invalid referral");

    const policy = await this.repo.getPolicy();
    if (!policy.rewardsEnabled || !policy.referralEnabled) return { ok: true, scheduled: false };

    const link = await this.repo.createReferralLink({ referrerId, referredId });
    if (!link) return { ok: true, scheduled: false, reason: "already_linked" };

    const todayCount = await this.repo.countGrantedForReferrerToday(referrerId);
    if (todayCount >= policy.maxRewardsPerReferrerPerDay) return { ok: true, scheduled: false, reason: "rate_limited" };

    const campaignId = "referral_v1";
    const eligibilityKey = `${referrerId}|${referredId}`;

    const dueAt =
      policy.mode === "SIGNUP"
        ? addHoursISO(input.signedUpAtIso, policy.signupDelayHours)
        : new Date("2999-01-01T00:00:00.000Z").toISOString();

    await this.repo.upsertPendingReferralReward({
      referrerId,
      referredId,
      dueAt,
      orderId: null,
      amountReferrerMinor: String(policy.referrerRewardMinor),
      amountReferredMinor: String(policy.referredRewardMinor),
      campaignId,
      eligibilityKey,
    });

    return { ok: true, scheduled: true, mode: policy.mode, dueAt };
  }

  async onOrderInvalidated(input: { referredId: string; reason: string }) {
    const referredId = safeStr(input.referredId, 140);
    const reason = safeStr(input.reason, 200);
    if (!referredId) throw new BadRequestException("invalid referredId");
    const n = await this.repo.voidPendingByReferred(referredId, reason || "ORDER_INVALIDATED");
    return { ok: true, voided: n };
  }

  async processDue(limit = 100) {
    const policy = await this.repo.getPolicy();
    if (!policy.rewardsEnabled || !policy.referralEnabled) return { ok: true, processed: 0, reason: "policy_disabled" };

    const claimed = await this.repo.claimDue(limit);
    if (!claimed.length) return { ok: true, processed: 0 };

    let processed = 0;
    for (const row of claimed) {
      try {
        await this.processOne(policy, row);
        processed += 1;
      } catch (e: any) {
        this.log.warn(`processOne failed id=${row.id}: ${e?.message ?? e}`);
        try { await this.repo.markVoidedById(row.id, "PROCESSING_ERROR"); } catch {}
      }
    }

    return { ok: true, processed };
  }

  private async processOne(policy: ReferralPolicy, row: any) {
    if (policy.mode === "FIRST_DELIVERED_NO_RETURN") {
      const snap = await this.orders.getReferralQualificationSnapshot(row.referredId);
      const decision = this.evaluateQualification(policy, snap);

      if (!decision.qualified) {
        await this.repo.markVoidedById(row.id, decision.reason);
        return;
      }

      const dueAt = decision.dueAtIso!;
      if (new Date(dueAt).getTime() > Date.now()) {
        await this.repo.upsertPendingReferralReward({
          referrerId: row.referrerId,
          referredId: row.referredId,
          dueAt,
          orderId: decision.orderId ?? null,
          amountReferrerMinor: row.amountReferrerMinor,
          amountReferredMinor: row.amountReferredMinor,
          campaignId: "referral_v1",
          eligibilityKey: `${row.referrerId}|${row.referredId}`,
        });
        await this.repo.markVoidedById(row.id, "RESCHEDULED");
        return;
      }
    }

    const campaignId = "referral_v1";
    const eligibilityKey = `${row.referrerId}|${row.referredId}`;
    const idemBase = `reward|referral|${campaignId}|${eligibilityKey}`;

    const txns: { referrer: string | null; referred: string | null } = { referrer: null, referred: null };

    await this.db.query("begin");
    try {
      if (Number(row.amountReferrerMinor) > 0) {
        const q1 = await this.db.query(
          `select app.post_wallet_reward_grant($1,$2,$3,$4,$5,$6,$7,$8) as txn_id`,
          [`${idemBase}|referrer`, row.referrerId, "REFERRAL_REWARD", campaignId, eligibilityKey, String(row.amountReferrerMinor), "REFERRAL", row.referredId]
        );
        txns.referrer = q1.rows[0].txn_id;
      }

      if (Number(row.amountReferredMinor) > 0) {
        const q2 = await this.db.query(
          `select app.post_wallet_reward_grant($1,$2,$3,$4,$5,$6,$7,$8) as txn_id`,
          [`${idemBase}|referred`, row.referredId, "REFERRAL_REWARD", campaignId, eligibilityKey, String(row.amountReferredMinor), "REFERRAL", row.referrerId]
        );
        txns.referred = q2.rows[0].txn_id;
      }

      await this.repo.markGranted({ id: row.id, txnReferrerId: txns.referrer, txnReferredId: txns.referred });
      await this.db.query("commit");
    } catch (e) {
      await this.db.query("rollback");
      throw e;
    }
  }

  private evaluateQualification(policy: ReferralPolicy, snap: ReferralQualificationSnapshot) {
    if (!snap || !snap.referredId) return { qualified: false, reason: "NO_SNAPSHOT" };
    if (!snap.qualified) return { qualified: false, reason: "NOT_QUALIFIED" };
    if (snap.invalidated) return { qualified: false, reason: "ORDER_INVALIDATED" };

    const total = Number(snap.orderTotalMinor ?? 0);
    if (total < policy.minOrderTotalMinor) return { qualified: false, reason: "MIN_ORDER_NOT_MET" };

    const deliveredAt = snap.deliveredAt;
    if (!deliveredAt) return { qualified: false, reason: "NO_DELIVERED_AT" };

    const dueAt = snap.returnWindowClosesAt ? snap.returnWindowClosesAt : addDaysISO(deliveredAt, policy.returnWindowDays);
    return { qualified: true, reason: "OK", orderId: snap.orderId ?? undefined, dueAtIso: dueAt };
  }
}
