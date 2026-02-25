// apps/api/src/wallet/debts/debts.service.ts
import { Injectable } from "@nestjs/common";
import type {
  AdminCloseDebtInput,
  AdminWriteoffDebtInput,
  CollectDebtsOnCreditInput,
  DebtReconciliationRow,
  DebtRow,
  ListDebtReconciliationQuery,
  ListDebtsQuery,
} from "./debts.types";
import { DebtsRepo } from "./debts.repo";

export interface AuditCtx {
  actorType: "customer" | "admin" | "system";
  actorId: string; // required
  actionPrefix?: string | null;
}

/**
 * Primary service name (kept short).
 * We ALSO export WalletDebtsService alias for compatibility with your controllers.
 */
@Injectable()
export class DebtsService {
  constructor(private readonly repo: DebtsRepo) {}

  // -------------------------
  // Customer
  // -------------------------
  async listMyDebts(audit: AuditCtx, q: ListDebtsQuery): Promise<DebtRow[]> {
    if (!audit?.actorId) throw new Error("AUDIT_ACTOR_REQUIRED");
    return this.repo.listForDebtor(audit.actorId, q);
  }

  async listMyDebtReconciliation(
    audit: AuditCtx,
    q: ListDebtReconciliationQuery,
  ): Promise<DebtReconciliationRow[]> {
    if (!audit?.actorId) throw new Error("AUDIT_ACTOR_REQUIRED");
    return this.repo.listReconciliationForDebtor(audit.actorId, q);
  }

  // -------------------------
  // Admin
  // -------------------------
  async adminListDebtsForOwner(
    _audit: AuditCtx,
    ownerId: string,
    q: ListDebtsQuery,
  ): Promise<DebtRow[]> {
    return this.repo.adminListForOwner(ownerId, q);
  }

  async adminWriteoff(audit: AuditCtx, input: AdminWriteoffDebtInput): Promise<DebtRow> {
    if (!audit?.actorId) throw new Error("AUDIT_ACTOR_REQUIRED");
    return this.repo.adminWriteoff(audit.actorId, input);
  }

  async adminClose(audit: AuditCtx, input: AdminCloseDebtInput): Promise<DebtRow> {
    if (!audit?.actorId) throw new Error("AUDIT_ACTOR_REQUIRED");
    return this.repo.adminClose(audit.actorId, input);
  }

  // -------------------------
  // Wallet internal integration
  // -------------------------
  async collectDebtsOnCredit(input: CollectDebtsOnCreditInput): Promise<{ collectedMinor: string }> {
    // This is safe to expose to wallet core service only, not HTTP controllers.
    return this.repo.collectDebtsOnCredit(input);
  }
}

// Compatibility export (fixes your TS error: “no exported member WalletDebtsService”)
export { DebtsService as WalletDebtsService };