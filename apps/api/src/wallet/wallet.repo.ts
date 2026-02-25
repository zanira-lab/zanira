// apps/api/src/wallet/wallet.repo.ts
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";

import { DB_WALLET } from "../db/db.tokens";
import { mapPgError } from "./wallet.errors";

import type {
  AuditCtx,
  LedgerEntryRow,
  PendingRewardRow,
  ProviderEventRow,
  RewardPolicyRow,
  WalletAccountRow,
  WithdrawalRow,
} from "./wallet.types";
import {
  asLedgerEntryType,
  asProviderEventStatus,
  asSourceType,
  asWalletAccountStatus,
  asWithdrawalStatus,
} from "./wallet.types";

type QRow = Record<string, any>;

// ============================================================
// Small, defensive helpers (no throwing)
// ============================================================

function toIso(v: any): string {
  const d = v instanceof Date ? v : new Date(v);
  return Number.isFinite(d.getTime()) ? d.toISOString() : new Date(0).toISOString();
}

function toBool(v: any): boolean {
  return v === true || v === "t" || v === 1 || v === "1";
}

function toNum(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function safeStr(v: any, max: number): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function clampInt(v: any, min: number, max: number, fallback: number): number {
  const x = Math.trunc(Number(v));
  if (!Number.isFinite(x)) return fallback;
  return Math.max(min, Math.min(max, x));
}

// ============================================================
// Row mappers
// ============================================================

function toAccountRow(r: QRow): WalletAccountRow {
  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    currency: "XOF",
    status: asWalletAccountStatus(r.status),
    earnBlocked: toBool(r.earn_blocked),
    withdrawBlocked: toBool(r.withdraw_blocked),
    suspicious: toBool(r.suspicious),
    balanceMinor: toNum(r.balance_minor),
    withdrawableMinor: toNum(r.withdrawable_minor),
    nonwithdrawableMinor: toNum(r.nonwithdrawable_minor),
    heldMinor: toNum(r.held_minor),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function toWithdrawalRow(r: QRow): WithdrawalRow {
  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    currency: "XOF",
    amountMinor: toNum(r.amount_minor),
    status: asWithdrawalStatus(r.status),
    idemKey: String(r.idem_key),
    payoutRef: r.payout_ref ? String(r.payout_ref) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function toProviderEventRow(r: QRow): ProviderEventRow {
  return {
    id: String(r.id),
    provider: String(r.provider),
    eventId: String(r.event_id),
    eventType: String(r.event_type),
    receivedAt: toIso(r.received_at),
    verified: toBool(r.verified),
    verificationErr: r.verification_err ? String(r.verification_err) : null,
    headersJson: r.headers_json,
    payloadJson: r.payload_json,
    currency: "XOF",
    ownerId: r.owner_id ? String(r.owner_id) : null,
    amountMinor: r.amount_minor == null ? null : toNum(r.amount_minor),
    externalRef: r.external_ref ? String(r.external_ref) : null,
    status: asProviderEventStatus(r.status),
    resultTxnId: r.result_txn_id ? String(r.result_txn_id) : null,
    processedAt: r.processed_at ? toIso(r.processed_at) : null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function toLedgerEntryRow(r: QRow): LedgerEntryRow {
  return {
    id: String(r.id),
    accountId: String(r.account_id),
    txnId: String(r.txn_id),
    type: asLedgerEntryType(r.type),
    currency: "XOF",
    amountMinor: toNum(r.amount_minor),
    sourceType: asSourceType(r.source_type),
    withdrawable: toBool(r.withdrawable),
    uniqKey: String(r.uniq_key),
    metaJson: r.meta_json,
    createdAt: toIso(r.created_at),
  };
}

function toRewardPolicyRow(r: QRow): RewardPolicyRow {
  return {
    rewardsEnabled: toBool(r.rewards_enabled),
    cashbackEnabled: toBool(r.cashback_enabled),
    cashbackReturnWindowDays: clampInt(r.cashback_return_window_days, 0, 365, 0),
    cashbackRateBps: clampInt(r.cashback_rate_bps, 0, 5000, 0),
    updatedAt: toIso(r.updated_at),
  };
}

function toPendingRewardRow(r: QRow): PendingRewardRow {
  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    orderId: String(r.order_id),
    status: String(r.status) as any,

    campaignId: String(r.campaign_id),
    eligibilityKey: String(r.eligibility_key),

    deliveredAtIso: toIso(r.delivered_at),
    dueAtIso: toIso(r.due_at),

    orderTotalMinor: String(r.order_total_minor),
    amountMinor: String(r.amount_minor),

    attempts: clampInt(r.attempts, 0, 1_000_000, 0),
    lastErr: r.last_err ? String(r.last_err) : null,

    txnId: r.txn_id ? String(r.txn_id) : null,

    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

// ============================================================
// Repo
// ============================================================

@Injectable()
export class WalletRepo {
  private readonly log = new Logger("WalletRepo");
  constructor(@Inject(DB_WALLET) private readonly db: Pool) {}

  // ------------------------------------------------------------
  // Tx helper (production-hardened)
  // ------------------------------------------------------------
  async withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.db.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL lock_timeout = '5s'");
      await c.query("SET LOCAL statement_timeout = '120s'");
      await c.query("SET LOCAL idle_in_transaction_session_timeout = '60s'");
      await c.query("SET LOCAL TIME ZONE 'UTC'");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  // ------------------------------------------------------------
  // Reads
  // ------------------------------------------------------------
  async getAccount(ownerId: string): Promise<WalletAccountRow> {
    const oid = safeStr(ownerId, 80);
    if (!oid) throw new Error("invalid ownerId");

    try {
      const { rows } = await this.db.query(
        `select *
         from wallet.wallet_accounts
         where owner_id=$1 and currency='XOF'
         limit 1`,
        [oid],
      );

      if (!rows[0]) {
        throw { code: "02000", message: "wallet account not found" };
      }

      return toAccountRow(rows[0]);
    } catch (e) {
      mapPgError(e);
    }
  }

  async listLedger(ownerId: string, limit: number, before?: string): Promise<LedgerEntryRow[]> {
    const oid = safeStr(ownerId, 80);
    if (!oid) throw new Error("invalid ownerId");

    const lim = Math.max(1, Math.min(200, Math.trunc(limit || 50)));
    const beforeIso = before ? safeStr(before, 64) : "";

    try {
      const params: any[] = [oid, lim];
      let where = "a.owner_id=$1 AND a.currency='XOF'";

      if (beforeIso) {
        params.push(beforeIso);
        where += ` AND e.created_at < $${params.length}`;
      }

      const { rows } = await this.db.query(
        `select e.*
         from wallet.ledger_entries e
         join wallet.wallet_accounts a on a.id = e.account_id
         where ${where}
         order by e.created_at desc
         limit $2`,
        params,
      );

      return rows.map(toLedgerEntryRow);
    } catch (e) {
      mapPgError(e);
    }
  }

  async listWithdrawals(ownerId: string, limit: number): Promise<WithdrawalRow[]> {
    const oid = safeStr(ownerId, 80);
    if (!oid) throw new Error("invalid ownerId");

    const lim = Math.max(1, Math.min(100, Math.trunc(limit || 50)));
    try {
      const { rows } = await this.db.query(
        `select *
         from wallet.withdrawals
         where owner_id=$1 and currency='XOF'
         order by created_at desc
         limit $2`,
        [oid, lim],
      );
      return rows.map(toWithdrawalRow);
    } catch (e) {
      mapPgError(e);
    }
  }

  async listProviderEvents(provider: string, limit: number): Promise<ProviderEventRow[]> {
    const p = safeStr(provider, 20).toUpperCase();
    if (!p) throw new Error("invalid provider");

    const lim = Math.max(1, Math.min(200, Math.trunc(limit || 50)));
    try {
      const { rows } = await this.db.query(
        `select *
         from wallet.provider_events
         where provider=$1
         order by received_at desc
         limit $2`,
        [p, lim],
      );
      return rows.map(toProviderEventRow);
    } catch (e) {
      mapPgError(e);
    }
  }

  // ------------------------------------------------------------
  // Writes (call SQL functions)
  // ------------------------------------------------------------
  async postTopupDirect(input: {
    idemKey: string;
    customerId: string;
    amountMinor: bigint;
    externalRef: string;
  }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_topup($1,$2,'XOF',$3::text,$4) as txn_id`,
        [
          safeStr(input.idemKey, 120),
          safeStr(input.customerId, 80),
          input.amountMinor.toString(),
          safeStr(input.externalRef, 200),
        ],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async upsertProviderEvent(input: {
    provider: string;
    eventId: string;
    eventType: string;
    verified: boolean;
    verificationErr?: string;
    headersJson: any;
    payloadJson: any;
    ownerId?: string;
    amountMinor?: number;
    externalRef?: string;
  }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select wallet.upsert_provider_event($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10) as id`,
        [
          safeStr(input.provider, 20).toUpperCase(),
          safeStr(input.eventId, 140),
          safeStr(input.eventType, 140),
          Boolean(input.verified),
          safeStr(input.verificationErr ?? "", 300),
          JSON.stringify(input.headersJson ?? {}),
          JSON.stringify(input.payloadJson ?? {}),
          safeStr(input.ownerId ?? "", 80),
          input.amountMinor ?? null,
          safeStr(input.externalRef ?? "", 200),
        ],
      );
      return String(rows[0]?.id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async confirmTopupFromEvent(provider: string, eventId: string): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_topup_confirm_from_event($1,$2) as txn_id`,
        [safeStr(provider, 20).toUpperCase(), safeStr(eventId, 140)],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async withdrawRequest(input: { idemKey: string; customerId: string; amountMinor: bigint }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_withdraw_request($1,$2,$3::text) as withdrawal_txn`,
        [safeStr(input.idemKey, 120), safeStr(input.customerId, 80), input.amountMinor.toString()],
      );
      return String(rows[0]?.withdrawal_txn);
    } catch (e) {
      mapPgError(e);
    }
  }

  async withdrawApprove(input: {
    adminId: string;
    customerId: string;
    withdrawalId: string;
    payoutRef: string;
  }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_withdraw_approve($1,$2,$3::uuid,$4) as txn_id`,
        [
          safeStr(input.adminId, 140),
          safeStr(input.customerId, 80),
          safeStr(input.withdrawalId, 80),
          safeStr(input.payoutRef, 200),
        ],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async withdrawReject(input: {
    adminId: string;
    customerId: string;
    withdrawalId: string;
    reason: string;
  }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_withdraw_reject($1,$2,$3::uuid,$4) as txn_id`,
        [
          safeStr(input.adminId, 140),
          safeStr(input.customerId, 80),
          safeStr(input.withdrawalId, 80),
          safeStr(input.reason, 200),
        ],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async withdrawFailFromEvent(provider: string, eventId: string): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_withdraw_fail_from_event($1,$2) as txn_id`,
        [safeStr(provider, 20).toUpperCase(), safeStr(eventId, 140)],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async withdrawSettleFromEvent(provider: string, eventId: string): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_withdraw_settle_from_event($1,$2) as txn_id`,
        [safeStr(provider, 20).toUpperCase(), safeStr(eventId, 140)],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async p2pTransfer(input: {
    idemKey: string;
    senderCustomerId: string;
    receiverCustomerId: string;
    amountMinor: bigint;
    memo: string;
  }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_p2p_transfer($1,$2,$3,$4::text,$5) as txn_id`,
        [
          safeStr(input.idemKey, 120),
          safeStr(input.senderCustomerId, 80),
          safeStr(input.receiverCustomerId, 80),
          input.amountMinor.toString(),
          safeStr(input.memo ?? "", 140),
        ],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  async p2pReverse(input: { idemKey: string; adminId: string; originalTxnId: string; reason: string }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_p2p_reverse($1,$2,$3::uuid,$4) as txn_id`,
        [
          safeStr(input.idemKey, 120),
          safeStr(input.adminId, 140),
          safeStr(input.originalTxnId, 80),
          safeStr(input.reason, 200),
        ],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  // ------------------------------------------------------------
  // Rewards policy + pending cashback
  // ------------------------------------------------------------

  /**
   * Fail-closed: if row missing, rewards are disabled.
   */
  async getRewardPolicy(): Promise<RewardPolicyRow> {
    try {
      const { rows } = await this.db.query(
        `select rewards_enabled, cashback_enabled, cashback_return_window_days, cashback_rate_bps, updated_at
         from wallet.reward_policy
         where id = 1`,
      );

      if (!rows[0]) {
        return {
          rewardsEnabled: false,
          cashbackEnabled: false,
          cashbackReturnWindowDays: 0,
          cashbackRateBps: 0,
          updatedAt: new Date(0).toISOString(),
        };
      }

      return toRewardPolicyRow(rows[0]);
    } catch (e) {
      mapPgError(e);
    }
  }

  async updateRewardPolicy(input: {
    adminId: string;
    reason: string;
    rewardsEnabled?: boolean;
    cashbackEnabled?: boolean;
    cashbackReturnWindowDays?: number;
    cashbackRateBps?: number;
  }): Promise<RewardPolicyRow> {
    try {
      const adminId = safeStr(input.adminId, 140);
      if (!adminId) throw new Error("invalid adminId");

      const reason = safeStr(input.reason, 200);
      if (!reason) throw new Error("reason required");

      const updated = await this.withTx(async (c) => {
        // lock row to serialize updates
        const { rows: lockRows } = await c.query(
          `select id from wallet.reward_policy where id=1 for update`,
        );

        if (!lockRows[0]) {
          await c.query(
            `insert into wallet.reward_policy(id,rewards_enabled,cashback_enabled,cashback_return_window_days,cashback_rate_bps,updated_at)
             values (1,false,false,0,0,now())
             on conflict (id) do nothing`,
          );
        }

        const { rows } = await c.query(
          `update wallet.reward_policy
           set rewards_enabled = coalesce($1, rewards_enabled),
               cashback_enabled = coalesce($2, cashback_enabled),
               cashback_return_window_days = coalesce($3, cashback_return_window_days),
               cashback_rate_bps = coalesce($4, cashback_rate_bps),
               updated_at = now()
           where id = 1
           returning rewards_enabled, cashback_enabled, cashback_return_window_days, cashback_rate_bps, updated_at`,
          [
            input.rewardsEnabled ?? null,
            input.cashbackEnabled ?? null,
            input.cashbackReturnWindowDays ?? null,
            input.cashbackRateBps ?? null,
          ],
        );

        // audit into wallet.txns (no money movement)
        await c.query(
          `insert into wallet.txns(type,currency,external_ref,meta_json)
           values ('admin_reward_policy_update','XOF',$1,
             jsonb_build_object(
               'adminId',$2,
               'reason',$3,
               'rewardsEnabled',$4,
               'cashbackEnabled',$5,
               'cashbackReturnWindowDays',$6,
               'cashbackRateBps',$7
             )
           )`,
          [
            "reward_policy",
            adminId,
            reason,
            input.rewardsEnabled ?? null,
            input.cashbackEnabled ?? null,
            input.cashbackReturnWindowDays ?? null,
            input.cashbackRateBps ?? null,
          ],
        );

        return rows[0] as QRow;
      });

      return toRewardPolicyRow(updated);
    } catch (e) {
      mapPgError(e);
    }
  }

  async upsertPendingCashback(input: {
    ownerId: string;
    orderId: string;
    deliveredAtIso: string;
    orderTotalMinor: bigint;
    campaignId: string;
    eligibilityKey: string;
    dueAtIso: string;
    amountMinor: bigint;
  }): Promise<PendingRewardRow> {
    try {
      const ownerId = safeStr(input.ownerId, 80);
      const orderId = safeStr(input.orderId, 120);
      if (!ownerId || !orderId) throw new Error("invalid owner/order");

      const campaignId = safeStr(input.campaignId, 80) || "cashback_default";
      const eligibilityKey = safeStr(input.eligibilityKey, 140) || orderId;

      const { rows } = await this.db.query(
        `insert into wallet.pending_rewards(
           owner_id, order_id, status,
           campaign_id, eligibility_key,
           delivered_at, due_at,
           order_total_minor, amount_minor,
           attempts, last_err, txn_id,
           created_at, updated_at
         )
         values (
           $1,$2,'PENDING',
           $3,$4,
           $5::timestamptz,$6::timestamptz,
           $7::bigint,$8::bigint,
           0,null,null,
           now(),now()
         )
         on conflict (order_id) do update
           set owner_id=excluded.owner_id,
               campaign_id=excluded.campaign_id,
               eligibility_key=excluded.eligibility_key,
               delivered_at=excluded.delivered_at,
               due_at=excluded.due_at,
               order_total_minor=excluded.order_total_minor,
               amount_minor=excluded.amount_minor,
               updated_at=now()
         returning *`,
        [
          ownerId,
          orderId,
          campaignId,
          eligibilityKey,
          safeStr(input.deliveredAtIso, 40),
          safeStr(input.dueAtIso, 40),
          input.orderTotalMinor.toString(),
          input.amountMinor.toString(),
        ],
      );

      return toPendingRewardRow(rows[0]);
    } catch (e) {
      mapPgError(e);
    }
  }

  async voidPendingCashback(input: { orderId: string; ownerId: string; reason: string }): Promise<PendingRewardRow | null> {
    try {
      const orderId = safeStr(input.orderId, 120);
      const ownerId = safeStr(input.ownerId, 80);
      const reason = safeStr(input.reason, 280) || "VOIDED";
      if (!orderId || !ownerId) throw new Error("invalid order/owner");

      const { rows } = await this.db.query(
        `update wallet.pending_rewards
         set status='VOIDED',
             last_err=left($3,280),
             updated_at=now()
         where order_id=$1
           and owner_id=$2
           and status in ('PENDING','PROCESSING')
         returning *`,
        [orderId, ownerId, reason],
      );

      return rows[0] ? toPendingRewardRow(rows[0]) : null;
    } catch (e) {
      mapPgError(e);
    }
  }

  /**
   * Concurrency-safe claim using FOR UPDATE SKIP LOCKED.
   * Marks rows PROCESSING + increments attempts inside the same transaction.
   */
  async claimDueCashback(limit: number): Promise<PendingRewardRow[]> {
    const lim = Math.max(1, Math.min(500, Math.trunc(limit || 50)));
    try {
      return await this.withTx(async (c) => {
        const { rows } = await c.query(
          `with picked as (
             select id
             from wallet.pending_rewards
             where status='PENDING'
               and due_at <= now()
             order by due_at asc
             for update skip locked
             limit $1
           )
           update wallet.pending_rewards p
           set status='PROCESSING',
               attempts=p.attempts + 1,
               updated_at=now()
           from picked
           where p.id = picked.id
           returning p.*`,
          [lim],
        );
        return rows.map(toPendingRewardRow);
      });
    } catch (e) {
      mapPgError(e);
    }
  }

  async markPendingRetry(input: { id: string; err: string; delaySeconds: number }): Promise<void> {
    try {
      const id = safeStr(input.id, 80);
      const err = safeStr(input.err, 280) || "retry";
      const delay = Math.max(30, Math.min(86_400, Math.trunc(input.delaySeconds || 300)));
      if (!id) throw new Error("invalid id");

      await this.db.query(
        `update wallet.pending_rewards
         set status='PENDING',
             last_err=left($2,280),
             due_at = now() + ($3::int || ' seconds')::interval,
             updated_at=now()
         where id=$1
           and status='PROCESSING'`,
        [id, err, delay],
      );
    } catch (e) {
      mapPgError(e);
    }
  }

  async markPendingVoided(input: { id: string; reason: string }): Promise<void> {
    try {
      const id = safeStr(input.id, 80);
      const reason = safeStr(input.reason, 280) || "VOIDED";
      if (!id) throw new Error("invalid id");

      await this.db.query(
        `update wallet.pending_rewards
         set status='VOIDED',
             last_err=left($2,280),
             updated_at=now()
         where id=$1`,
        [id, reason],
      );
    } catch (e) {
      mapPgError(e);
    }
  }

  async markPendingGranted(input: { id: string; txnId: string }): Promise<void> {
    try {
      const id = safeStr(input.id, 80);
      const txnId = safeStr(input.txnId, 120);
      if (!id || !txnId) throw new Error("invalid id/txnId");

      await this.db.query(
        `update wallet.pending_rewards
         set status='GRANTED',
             txn_id=$2,
             last_err=null,
             updated_at=now()
         where id=$1`,
        [id, txnId],
      );
    } catch (e) {
      mapPgError(e);
    }
  }

  /**
   * Posts a reward grant into wallet ledger.
   * This expects an SQL function app.post_wallet_reward_grant(...) to exist,
   * similar to your other app.post_wallet_* functions.
   */
  async postRewardGrant(input: {
    idemKey: string;
    customerId: string;
    rewardType: "REFERRAL_REWARD" | "CASHBACK" | "PROMO";
    campaignId: string;
    eligibilityKey: string;
    amountMinor: bigint;
    referenceType: string;
    referenceId: string;
  }): Promise<string> {
    try {
      const { rows } = await this.db.query(
        `select app.post_wallet_reward_grant(
           $1,$2,'XOF',$3::text,$4,$5,$6,$7,$8
         ) as txn_id`,
        [
          safeStr(input.idemKey, 120),
          safeStr(input.customerId, 80),
          input.amountMinor.toString(),
          safeStr(input.rewardType, 40),
          safeStr(input.campaignId, 80),
          safeStr(input.eligibilityKey, 140),
          safeStr(input.referenceType, 40),
          safeStr(input.referenceId, 140),
        ],
      );
      return String(rows[0]?.txn_id);
    } catch (e) {
      mapPgError(e);
    }
  }

  // ------------------------------------------------------------
  // Admin account controls
  // ------------------------------------------------------------
  async setAccountFlags(input: {
    ownerId: string;
    freeze?: boolean;
    earnBlocked?: boolean;
    withdrawBlocked?: boolean;
    suspicious?: boolean;
    adminId: string;
    reason: string;
  }): Promise<WalletAccountRow> {
    try {
      const ownerId = safeStr(input.ownerId, 80);
      const adminId = safeStr(input.adminId, 140);
      const reason = safeStr(input.reason, 200);
      if (!ownerId) throw new Error("invalid ownerId");
      if (!adminId) throw new Error("invalid adminId");
      if (!reason) throw new Error("reason required");

      const updated = await this.withTx(async (c) => {
        const { rows: accRows } = await c.query(
          `update wallet.wallet_accounts
           set status = case when $2::boolean then 'FROZEN' else status end,
               earn_blocked = coalesce($3, earn_blocked),
               withdraw_blocked = coalesce($4, withdraw_blocked),
               suspicious = coalesce($5, suspicious),
               updated_at = now()
           where owner_id=$1 and currency='XOF'
           returning *`,
          [
            ownerId,
            input.freeze ?? false,
            input.earnBlocked ?? null,
            input.withdrawBlocked ?? null,
            input.suspicious ?? null,
          ],
        );
        if (!accRows[0]) throw { code: "02000", message: "wallet account not found" };

        await c.query(
          `insert into wallet.txns(type,currency,external_ref,meta_json)
           values ('admin_account_flags','XOF',$1,
             jsonb_build_object(
               'adminId',$2,
               'ownerId',$3,
               'freeze',$4,
               'earnBlocked',$5,
               'withdrawBlocked',$6,
               'suspicious',$7,
               'reason',$8
             )
           )`,
          [
            accRows[0].id,
            adminId,
            ownerId,
            input.freeze ?? null,
            input.earnBlocked ?? null,
            input.withdrawBlocked ?? null,
            input.suspicious ?? null,
            reason,
          ],
        );

        return accRows[0] as QRow;
      });

      return toAccountRow(updated);
    } catch (e) {
      mapPgError(e);
    }
  }
}