// apps/api/src/wallet/debts/debts.types.ts

export type DebtStatus = "OPEN" | "PARTIAL" | "PAID" | "WRITEOFF";

/**
 * Row shape from wallet.debts
 * (matches: id, debtor_owner_id, creditor_owner_id, currency, original_txn_id, principal_minor,
 *  outstanding_minor, status, opened_by_admin_id, reason, created_at, updated_at)
 */
export interface DebtRow {
  id: string; // uuid
  debtorOwnerId: string;
  creditorOwnerId: string;
  currency: string;
  originalTxnId: string; // uuid
  principalMinor: string; // bigint -> string when returned by pg
  outstandingMinor: string; // bigint -> string when returned by pg
  status: DebtStatus;
  openedByAdminId: string | null;
  reason: string | null;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

/**
 * Row shape from wallet.v_debt_reconciliation view
 * (your view adds: ledger_paid_minor_best_effort, last_debt_ledger_at, issue)
 */
export interface DebtReconciliationRow extends DebtRow {
  ledgerPaidMinorBestEffort: string; // numeric -> string
  lastDebtLedgerAt: string | null; // ISO or null
  issue: string | null;
}

export interface ListDebtsQuery {
  limit: number;
  before?: string; // ISO timestamp cursor (created_at)
  currency?: string;
  status?: DebtStatus;
}

export interface ListDebtReconciliationQuery {
  limit: number;
  before?: string; // ISO cursor
  currency?: string;
  issueOnly?: boolean;
}

export interface AdminWriteoffDebtInput {
  debtId: string; // uuid
  reason: string; // required
}

export interface AdminCloseDebtInput {
  debtId: string; // uuid
  reason?: string;
}

/**
 * Used when wallet service posts a CREDIT txn and wants to auto-collect debts
 * through the wallet.collect_debts_on_credit(...) SQL function.
 */
export interface CollectDebtsOnCreditInput {
  debtorOwnerId: string;
  currency: string;
  txnId: string; // uuid (wallet.txns.id)
  creditAmountMinor: string; // bigint string
  allowNonwithdrawable?: boolean; // defaults true in SQL
}