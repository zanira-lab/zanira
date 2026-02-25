import { Injectable, Inject } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_WALLET } from "./../../db/db.tokens";
import type { ReferralLinkRow, ReferralPolicy, PendingReferralRewardRow } from "./referrals.types";

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}

@Injectable()
export class WalletReferralsRepo {
  constructor(@Inject(DB_WALLET) private readonly db: Pool) {}

  async getPolicy(client?: PoolClient): Promise<ReferralPolicy> {
    const c = client ?? this.db;
    const r = await c.query(
      `select
         rewards_enabled,
         referral_enabled,
         referral_mode,
         referral_signup_delay_hours,
         cashback_return_window_days as return_window_days,
         referral_min_order_total_minor,
         referral_referrer_reward_minor,
         referral_referred_reward_minor,
         referral_max_rewards_per_referrer_per_day
       from wallet.reward_policy
       where id = 1`
    );

    if (r.rowCount === 0) {
      return {
        rewardsEnabled: false,
        referralEnabled: false,
        mode: "FIRST_DELIVERED_NO_RETURN",
        signupDelayHours: 72,
        returnWindowDays: 7,
        minOrderTotalMinor: 0,
        referrerRewardMinor: 0,
        referredRewardMinor: 0,
        maxRewardsPerReferrerPerDay: 5,
      };
    }

    const row = r.rows[0] as any;
    return {
      rewardsEnabled: !!row.rewards_enabled,
      referralEnabled: !!row.referral_enabled,
      mode: row.referral_mode === "SIGNUP" ? "SIGNUP" : "FIRST_DELIVERED_NO_RETURN",
      signupDelayHours: clampInt(row.referral_signup_delay_hours, 0, 720),
      returnWindowDays: clampInt(row.return_window_days, 0, 365),
      minOrderTotalMinor: Math.max(0, Number(row.referral_min_order_total_minor ?? 0)),
      referrerRewardMinor: Math.max(0, Number(row.referral_referrer_reward_minor ?? 0)),
      referredRewardMinor: Math.max(0, Number(row.referral_referred_reward_minor ?? 0)),
      maxRewardsPerReferrerPerDay: clampInt(row.referral_max_rewards_per_referrer_per_day, 0, 1000),
    };
  }

  async updatePolicy(
    input: Partial<ReferralPolicy> & { adminId: string; reason?: string | null },
    client?: PoolClient
  ): Promise<void> {
    const c = client ?? this.db;

    const fields: string[] = [];
    const vals: any[] = [];
    let i = 1;
    const add = (col: string, v: any) => {
      fields.push(`${col} = $${i++}`);
      vals.push(v);
    };

    if (typeof input.rewardsEnabled === "boolean") add("rewards_enabled", input.rewardsEnabled);
    if (typeof input.referralEnabled === "boolean") add("referral_enabled", input.referralEnabled);
    if (input.mode) add("referral_mode", input.mode);
    if (typeof input.signupDelayHours === "number") add("referral_signup_delay_hours", input.signupDelayHours);
    if (typeof input.returnWindowDays === "number") add("cashback_return_window_days", input.returnWindowDays);
    if (typeof input.minOrderTotalMinor === "number") add("referral_min_order_total_minor", input.minOrderTotalMinor);
    if (typeof input.referrerRewardMinor === "number") add("referral_referrer_reward_minor", input.referrerRewardMinor);
    if (typeof input.referredRewardMinor === "number") add("referral_referred_reward_minor", input.referredRewardMinor);
    if (typeof input.maxRewardsPerReferrerPerDay === "number")
      add("referral_max_rewards_per_referrer_per_day", input.maxRewardsPerReferrerPerDay);

    add("updated_by", input.adminId);
    add("updated_at", new Date().toISOString());
    add("updated_reason", (input.reason ?? "").slice(0, 200));

    await c.query(`insert into wallet.reward_policy (id) values (1) on conflict (id) do nothing`);
    await c.query(`update wallet.reward_policy set ${fields.join(", ")} where id = 1`, vals);
  }

  async createReferralLink(
    p: { referrerId: string; referredId: string },
    client?: PoolClient
  ): Promise<ReferralLinkRow | null> {
    const c = client ?? this.db;
    const q = await c.query(
      `insert into wallet.referral_links(referrer_id, referred_id)
       values ($1,$2)
       on conflict (referred_id) do nothing
       returning id, referrer_id as "referrerId", referred_id as "referredId", created_at as "createdAt"`,
      [p.referrerId, p.referredId]
    );
    return q.rowCount ? (q.rows[0] as any) : null;
  }

  async claimDue(limit: number, client?: PoolClient): Promise<PendingReferralRewardRow[]> {
    const c = client ?? this.db;
    const q = await c.query(
      `with picked as (
         select id
         from wallet.pending_referral_rewards
         where status='PENDING'
           and due_at <= now()
         order by due_at asc
         limit $1
         for update skip locked
       )
       update wallet.pending_referral_rewards p
       set status='PROCESSING',
           updated_at=now()
       from picked
       where p.id = picked.id
       returning
         p.id,
         p.referrer_id as "referrerId",
         p.referred_id as "referredId",
         p.currency,
         p.status,
         p.due_at as "dueAt",
         p.amount_referrer_minor::text as "amountReferrerMinor",
         p.amount_referred_minor::text as "amountReferredMinor",
         p.order_id as "orderId",
         p.void_reason as "voidReason",
         p.result_txn_referrer_id as "resultTxnReferrerId",
         p.result_txn_referred_id as "resultTxnReferredId",
         p.created_at as "createdAt",
         p.updated_at as "updatedAt"`,
      [Math.max(1, Math.min(limit, 500))]
    );
    return q.rows as any;
  }

  async upsertPendingReferralReward(p: {
    referrerId: string;
    referredId: string;
    dueAt: string;
    orderId?: string | null;
    amountReferrerMinor: string;
    amountReferredMinor: string;
    campaignId: string;
    eligibilityKey: string;
  }, client?: PoolClient): Promise<string> {
    const c = client ?? this.db;
    const q = await c.query(
      `insert into wallet.pending_referral_rewards(
         referrer_id,referred_id,currency,status,due_at,order_id,
         amount_referrer_minor,amount_referred_minor,campaign_id,eligibility_key
       )
       values ($1,$2,'XOF','PENDING',$3,$4,$5::bigint,$6::bigint,$7,$8)
       on conflict (campaign_id, eligibility_key) do update
         set due_at = excluded.due_at,
             order_id = coalesce(wallet.pending_referral_rewards.order_id, excluded.order_id),
             amount_referrer_minor = excluded.amount_referrer_minor,
             amount_referred_minor = excluded.amount_referred_minor,
             updated_at = now()
       returning id`,
      [p.referrerId, p.referredId, p.dueAt, p.orderId ?? null, p.amountReferrerMinor, p.amountReferredMinor, p.campaignId, p.eligibilityKey]
    );
    return q.rows[0].id as string;
  }

  async voidPendingByReferred(referredId: string, reason: string, client?: PoolClient): Promise<number> {
    const c = client ?? this.db;
    const q = await c.query(
      `update wallet.pending_referral_rewards
       set status='VOIDED', void_reason=left($2,200), updated_at=now()
       where referred_id=$1 and status in ('PENDING','PROCESSING')`,
      [referredId, reason]
    );
    return q.rowCount ?? 0;
  }

  async markGranted(p: { id: string; txnReferrerId: string | null; txnReferredId: string | null }, client?: PoolClient) {
    const c = client ?? this.db;
    await c.query(
      `update wallet.pending_referral_rewards
       set status='GRANTED',
           result_txn_referrer_id=$2::uuid,
           result_txn_referred_id=$3::uuid,
           updated_at=now()
       where id=$1`,
      [p.id, p.txnReferrerId, p.txnReferredId]
    );
  }

  async markVoidedById(id: string, reason: string, client?: PoolClient) {
    const c = client ?? this.db;
    await c.query(
      `update wallet.pending_referral_rewards
       set status='VOIDED', void_reason=left($2,200), updated_at=now()
       where id=$1`,
      [id, reason]
    );
  }

  async countGrantedForReferrerToday(referrerId: string, client?: PoolClient): Promise<number> {
    const c = client ?? this.db;
    const q = await c.query(
      `select count(*)::int as n
       from wallet.pending_referral_rewards
       where referrer_id=$1 and status='GRANTED'
         and created_at >= date_trunc('day', now())`,
      [referrerId]
    );
    return q.rows[0]?.n ?? 0;
  }
}
