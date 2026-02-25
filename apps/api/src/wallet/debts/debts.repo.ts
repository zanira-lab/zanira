// apps/api/src/wallet/debts/debts.repo.ts
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";

import { DB_WALLET } from "../../db/db.tokens";
import type {
  AdminCloseDebtInput,
  AdminWriteoffDebtInput,
  CollectDebtsOnCreditInput,
  DebtReconciliationRow,
  DebtRow,
  ListDebtReconciliationQuery,
  ListDebtsQuery,
} from "./debts.types";

function toIso(d: any): string {
  if (!d) return d;
  const dt = d instanceof Date ? d : new Date(d);
  return dt.toISOString();
}

function mapDebtRow(r: any): DebtRow {
  return {
    id: String(r.id),
    debtorOwnerId: String(r.debtor_owner_id),
    creditorOwnerId: String(r.creditor_owner_id),
    currency: String(r.currency),
    originalTxnId: String(r.original_txn_id),
    principalMinor: String(r.principal_minor),
    outstandingMinor: String(r.outstanding_minor),
    status: r.status,
    openedByAdminId: r.opened_by_admin_id === null ? null : String(r.opened_by_admin_id),
    reason: r.reason === null ? null : String(r.reason),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function mapDebtReconRow(r: any): DebtReconciliationRow {
  const base = mapDebtRow({
    id: r.debt_id ?? r.id,
    debtor_owner_id: r.debtor_owner_id,
    creditor_owner_id: r.creditor_owner_id,
    currency: r.currency,
    original_txn_id: r.original_txn_id,
    principal_minor: r.principal_minor,
    outstanding_minor: r.outstanding_minor,
    status: r.status,
    opened_by_admin_id: r.opened_by_admin_id,
    reason: r.reason,
    created_at: r.created_at,
    updated_at: r.updated_at,
  });

  return {
    ...base,
    ledgerPaidMinorBestEffort: String(r.ledger_paid_minor_best_effort ?? "0"),
    lastDebtLedgerAt: r.last_debt_ledger_at ? toIso(r.last_debt_ledger_at) : null,
    issue: r.issue === null ? null : String(r.issue),
  };
}

@Injectable()
export class DebtsRepo {
  private readonly log = new Logger("DebtsRepo");

  constructor(@Inject(DB_WALLET) private readonly db: Pool) {}

  async withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.db.connect();
    try {
      await c.query("BEGIN");
      // Stronger safety on long waits / deadlocks:
      await c.query("SET LOCAL lock_timeout = '3s'");
      await c.query("SET LOCAL statement_timeout = '10s'");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      try {
        await c.query("ROLLBACK");
      } catch {}
      throw e;
    } finally {
      c.release();
    }
  }

  async listForDebtor(debtorOwnerId: string, q: ListDebtsQuery): Promise<DebtRow[]> {
    const limit = q.limit;
    const params: any[] = [debtorOwnerId, limit];
    let i = 2;

    let where = `WHERE debtor_owner_id = $1`;
    if (q.currency) {
      i++;
      params.push(q.currency);
      where += ` AND currency = $${i}`;
    }
    if (q.status) {
      i++;
      params.push(q.status);
      where += ` AND status = $${i}`;
    }
    if (q.before) {
      i++;
      params.push(q.before);
      where += ` AND created_at < $${i}::timestamptz`;
    }

    const sql = `
      SELECT *
      FROM wallet.debts
      ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT $2
    `;

    const res = await this.db.query(sql, params);
    return res.rows.map(mapDebtRow);
  }

  async listReconciliationForDebtor(
    debtorOwnerId: string,
    q: ListDebtReconciliationQuery,
  ): Promise<DebtReconciliationRow[]> {
    const limit = q.limit;
    const params: any[] = [debtorOwnerId, limit];
    let i = 2;

    let where = `WHERE debtor_owner_id = $1`;
    if (q.currency) {
      i++;
      params.push(q.currency);
      where += ` AND currency = $${i}`;
    }
    if (q.issueOnly) {
      where += ` AND issue IS NOT NULL`;
    }
    if (q.before) {
      i++;
      params.push(q.before);
      where += ` AND created_at < $${i}::timestamptz`;
    }

    const sql = `
      SELECT *
      FROM wallet.v_debt_reconciliation
      ${where}
      ORDER BY created_at DESC, debt_id DESC
      LIMIT $2
    `;

    const res = await this.db.query(sql, params);
    return res.rows.map(mapDebtReconRow);
  }

  async adminListForOwner(debtorOwnerId: string, q: ListDebtsQuery): Promise<DebtRow[]> {
    // same logic as listForDebtor but explicit admin entry point for clarity
    return this.listForDebtor(debtorOwnerId, q);
  }

  async adminWriteoff(adminId: string, input: AdminWriteoffDebtInput): Promise<DebtRow> {
    return this.withTx(async (c) => {
      // Lock row to prevent races with repayment function updating same debt
      const lock = await c.query(
        `SELECT * FROM wallet.debts WHERE id = $1 FOR UPDATE`,
        [input.debtId],
      );
      if (lock.rowCount === 0) throw new Error("DEBT_NOT_FOUND");

      const d = lock.rows[0];

      // Only allow writeoff if still outstanding
      const outstanding = BigInt(d.outstanding_minor);
      if (outstanding <= 0n) {
        // keep idempotent-ish: still mark WRITEOFF only if not PAID already
        if (String(d.status) === "PAID") return mapDebtRow(d);
      }

      const upd = await c.query(
        `
          UPDATE wallet.debts
          SET
            status = 'WRITEOFF'::wallet.debt_status,
            outstanding_minor = 0,
            reason = $2,
            opened_by_admin_id = COALESCE(opened_by_admin_id, $3),
            updated_at = now()
          WHERE id = $1
          RETURNING *
        `,
        [input.debtId, input.reason, adminId],
      );

      // Optional: record admin audit in wallet.admin_audit if you have a function
      // (You showed wallet.admin_audit_write exists)
      try {
        await c.query(
          `SELECT wallet.admin_audit_write($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
          [
            adminId,
            "DEBT_WRITEOFF",
            input.debtId,
            d.debtor_owner_id,
            null,
            null,
            null,
            { reason: input.reason, prevStatus: d.status, prevOutstandingMinor: String(d.outstanding_minor) },
          ],
        );
      } catch (e) {
        // Don't fail money path because of audit record failure, but log it
        this.log.warn(`admin_audit_write failed: ${(e as any)?.message ?? e}`);
      }

      return mapDebtRow(upd.rows[0]);
    });
  }

  async adminClose(adminId: string, input: AdminCloseDebtInput): Promise<DebtRow> {
    return this.withTx(async (c) => {
      const lock = await c.query(
        `SELECT * FROM wallet.debts WHERE id = $1 FOR UPDATE`,
        [input.debtId],
      );
      if (lock.rowCount === 0) throw new Error("DEBT_NOT_FOUND");

      const d = lock.rows[0];
      const outstanding = BigInt(d.outstanding_minor);

      // "Close" means: force PAID if already 0 (or mark PAID and zero it out),
      // without doing ledger movement (admin override).
      const upd = await c.query(
        `
          UPDATE wallet.debts
          SET
            outstanding_minor = 0,
            status = 'PAID'::wallet.debt_status,
            reason = COALESCE($2, reason),
            opened_by_admin_id = COALESCE(opened_by_admin_id, $3),
            updated_at = now()
          WHERE id = $1
          RETURNING *
        `,
        [input.debtId, input.reason ?? null, adminId],
      );

      try {
        await c.query(
          `SELECT wallet.admin_audit_write($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
          [
            adminId,
            "DEBT_CLOSE",
            input.debtId,
            d.debtor_owner_id,
            null,
            null,
            null,
            { reason: input.reason ?? null, prevStatus: d.status, prevOutstandingMinor: String(outstanding) },
          ],
        );
      } catch (e) {
        this.log.warn(`admin_audit_write failed: ${(e as any)?.message ?? e}`);
      }

      return mapDebtRow(upd.rows[0]);
    });
  }

  async collectDebtsOnCredit(input: CollectDebtsOnCreditInput): Promise<{ collectedMinor: string }> {
    // calls wallet.collect_debts_on_credit(...) which returns bigint (amount collected)
    const res = await this.db.query(
      `
        SELECT wallet.collect_debts_on_credit($1,$2,$3,$4,$5) AS collected_minor
      `,
      [
        input.debtorOwnerId,
        input.currency,
        input.txnId,
        input.creditAmountMinor,
        input.allowNonwithdrawable ?? true,
      ],
    );

    const collected = res.rows?.[0]?.collected_minor ?? 0;
    return { collectedMinor: String(collected) };
  }
}