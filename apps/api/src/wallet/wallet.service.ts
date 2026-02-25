// apps/api/src/wallet/wallet.service.ts
import {
  BadRequestException,
  Injectable,
  Logger,
} from "@nestjs/common";

import { WalletRepo } from "./wallet.repo";
import type { AuditCtx } from "./wallet.types";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

@Injectable()
export class WalletService {
  private readonly log = new Logger("WalletService");
  constructor(private readonly repo: WalletRepo) {}

  // ------------------------------------------------------------
  // Customer reads
  // ------------------------------------------------------------
  account(_audit: AuditCtx, customerId: string) {
    return this.repo.getAccount(customerId);
  }

  ledger(_audit: AuditCtx, customerId: string, q: { limit?: number; before?: string }) {
    return this.repo.listLedger(customerId, q.limit ?? 50, q.before);
  }

  withdrawals(_audit: AuditCtx, customerId: string, limit = 50) {
    return this.repo.listWithdrawals(customerId, limit);
  }

  // ------------------------------------------------------------
  // Customer actions
  // ------------------------------------------------------------
  async topupDirect(audit: AuditCtx, input: { idemKey: string; customerId: string; amountMinor: bigint; externalRef: string }) {
    // For production you likely only use provider events. Keep direct topup for tests/admin only.
    this.log.warn(`Direct topup used by ${audit.actorType}:${audit.actorId} idem=${input.idemKey}`);
    return this.repo.postTopupDirect({
      idemKey: input.idemKey,
      customerId: input.customerId,
      amountMinor: input.amountMinor,
      externalRef: safeStr(input.externalRef, 200),
    });
  }

  p2pTransfer(_audit: AuditCtx, input: { idemKey: string; senderId: string; receiverId: string; amountMinor: bigint; memo: string }) {
    return this.repo.p2pTransfer({
      idemKey: input.idemKey,
      senderCustomerId: input.senderId,
      receiverCustomerId: input.receiverId,
      amountMinor: input.amountMinor,
      memo: safeStr(input.memo, 140),
    });
  }

  withdrawRequest(_audit: AuditCtx, input: { idemKey: string; customerId: string; amountMinor: bigint }) {
    return this.repo.withdrawRequest(input);
  }

  // ------------------------------------------------------------
  // Admin actions
  // ------------------------------------------------------------
  withdrawApprove(audit: AuditCtx, input: { customerId: string; withdrawalId: string; payoutRef: string }) {
    if (audit.actorType !== "admin") throw new BadRequestException("admin required");
    return this.repo.withdrawApprove({
      adminId: audit.actorId ?? "",
      customerId: input.customerId,
      withdrawalId: input.withdrawalId,
      payoutRef: safeStr(input.payoutRef, 200),
    });
  }

  withdrawReject(audit: AuditCtx, input: { customerId: string; withdrawalId: string; reason: string }) {
    if (audit.actorType !== "admin") throw new BadRequestException("admin required");
    return this.repo.withdrawReject({
      adminId: audit.actorId ?? "",
      customerId: input.customerId,
      withdrawalId: input.withdrawalId,
      reason: safeStr(input.reason, 200),
    });
  }

  p2pReverse(audit: AuditCtx, input: { idemKey: string; originalTxnId: string; reason: string }) {
    if (audit.actorType !== "admin") throw new BadRequestException("admin required");
    return this.repo.p2pReverse({
      idemKey: input.idemKey,
      adminId: audit.actorId ?? "",
      originalTxnId: input.originalTxnId,
      reason: safeStr(input.reason, 200),
    });
  }

  setAccountFlags(audit: AuditCtx, input: { ownerId: string; freeze?: boolean; earnBlocked?: boolean; withdrawBlocked?: boolean; suspicious?: boolean; reason: string }) {
    if (audit.actorType !== "admin") throw new BadRequestException("admin required");
    return this.repo.setAccountFlags({
      ownerId: input.ownerId,
      freeze: input.freeze,
      earnBlocked: input.earnBlocked,
      withdrawBlocked: input.withdrawBlocked,
      suspicious: input.suspicious,
      adminId: audit.actorId ?? "",
      reason: safeStr(input.reason, 200),
    });
  }

  // ------------------------------------------------------------
  // Provider event processing
  // ------------------------------------------------------------
  async ingestProviderEvent(
    _audit: AuditCtx,
    input: {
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
    },
  ) {
    return this.repo.upsertProviderEvent(input);
  }

  /**
   * Confirm a provider event (runs an idempotent SQL processor).
   * NOTE: this delegates to SQL which enforces:
   * - provider_events row locked FOR UPDATE
   * - stable ledger uniq_key + ON CONFLICT safety
   * - status transition checks
   */
  async confirmProviderEvent(
    _audit: AuditCtx,
    input: { provider: string; eventId: string; eventType?: string },
  ) {
    const t = (input.eventType || "").toLowerCase();
    if (t.includes("topup")) return this.repo.confirmTopupFromEvent(input.provider, input.eventId);
    if (t.includes("withdraw") && t.includes("failed")) return this.repo.withdrawFailFromEvent(input.provider, input.eventId);
    if (t.includes("withdraw") && (t.includes("settled") || t.includes("succeeded"))) {
      return this.repo.withdrawSettleFromEvent(input.provider, input.eventId);
    }

    // For unknown events, we still want an explicit failure so callers don't silently ignore.
    throw new BadRequestException("Unsupported event type for confirm");
  }
}
