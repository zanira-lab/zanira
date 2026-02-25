import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import crypto from "crypto";
import { DB_LEDGER } from "../../db/db.tokens";

@Injectable()
export class VendorPayoutLedgerRepo {
  constructor(@Inject(DB_LEDGER) private readonly db: Pool) {}

  async ensureAccount(vendorId: string) {
    await this.db.query(
      `
      INSERT INTO settlement.vendor_accounts (vendor_id, currency)
      VALUES ($1, 'XOF')
      ON CONFLICT (vendor_id) DO NOTHING
      `,
      [vendorId],
    );
  }

  async balance(vendorId: string) {
    await this.ensureAccount(vendorId);
    const r = await this.db.query(
      `SELECT * FROM settlement.v_vendor_balance WHERE vendor_id=$1 LIMIT 1`,
      [vendorId],
    );
    return r.rows[0] ?? { vendor_id: vendorId, pending: "0", held: "0", available: "0", paid_out: "0", currency: "XOF" };
  }

  async nextReleaseAt(vendorId: string) {
    const r = await this.db.query(`SELECT next_release_at FROM settlement.v_vendor_next_release WHERE vendor_id=$1 LIMIT 1`, [vendorId]);
    return (r.rows[0]?.next_release_at as string | null) ?? null;
  }

  async postEntry(input: {
    vendorId: string;
    direction: "credit" | "debit";
    bucket: "pending" | "held" | "available" | "paid_out";
    amount: bigint;
    entryType: string;
    refType?: string | null;
    refId?: string | null;
    releaseAt?: string | null;
    idemKey: string;
    meta?: any;
  }) {
    await this.ensureAccount(input.vendorId);
    const id = crypto.randomUUID();

    await this.db.query(
      `
      INSERT INTO settlement.vendor_ledger_entries
        (id, vendor_id, currency, direction, bucket, amount, entry_type, ref_type, ref_id, release_at, idem_key, meta)
      VALUES
        ($1,$2,'XOF',$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
      ON CONFLICT (vendor_id, idem_key) DO NOTHING
      `,
      [
        id,
        input.vendorId,
        input.direction,
        input.bucket,
        input.amount.toString(),
        input.entryType,
        input.refType ?? null,
        input.refId ?? null,
        input.releaseAt ?? null,
        input.idemKey,
        JSON.stringify(input.meta ?? {}),
      ],
    );

    return { id };
  }

  /**
   * Release pending -> available (idempotent per entry)
   * We do this by creating compensating entries:
   * - debit pending
   * - credit available
   */

  async createRunIfNotExists(cadence: "weekly" | "monthly", windowKey: string) {
    const id = crypto.randomUUID();
    const r = await this.db.query<{ id: string }>(
      `
      INSERT INTO settlement.vendor_payout_runs (id, currency, cadence, window_key, status)
      VALUES ($1,'XOF',$2,$3,'created')
      ON CONFLICT (currency, window_key) DO UPDATE SET window_key=EXCLUDED.window_key
      RETURNING id
      `,
      [id, cadence, windowKey],
    );
    return r.rows[0]!.id;
  }

  async createPayout(input: {
    runId: string;
    vendorId: string;
    amount: bigint;
    provider: string;
    methodType: string;
    destinationHint: string;
    providerToken: string | null;
    idemKey: string;
  }) {
    await this.ensureAccount(input.vendorId);
    const id = crypto.randomUUID();

    const r = await this.db.query(
      `
      INSERT INTO settlement.vendor_payouts
        (id, run_id, vendor_id, currency, amount, provider, method_type, destination_hint, provider_token, status, idem_key)
      VALUES
        ($1,$2,$3,'XOF',$4,$5,$6,$7,$8,'queued',$9)
      ON CONFLICT (vendor_id, idem_key) DO UPDATE SET idem_key=EXCLUDED.idem_key
      RETURNING *
      `,
      [
        id,
        input.runId,
        input.vendorId,
        input.amount.toString(),
        input.provider,
        input.methodType,
        input.destinationHint,
        input.providerToken,
        input.idemKey,
      ],
    );

    return r.rows[0] as any;
  }

  /**
   * Reserve payout funds:
   * - debit available
   * - credit held (meta: payout_reserve)
   */
  async reserveForPayout(vendorId: string, payoutId: string, amount: bigint) {
    const base = `payout_reserve:${payoutId}`;

    await this.postEntry({
      vendorId,
      direction: "debit",
      bucket: "available",
      amount,
      entryType: "payout_reserve",
      refType: "payout",
      refId: payoutId,
      idemKey: `${base}:available_debit`,
      meta: { payoutId },
    });

    await this.postEntry({
      vendorId,
      direction: "credit",
      bucket: "held",
      amount,
      entryType: "payout_reserve",
      refType: "payout",
      refId: payoutId,
      idemKey: `${base}:held_credit`,
      meta: { payoutId },
    });
  }

  async enqueueOutbox(payoutId: string, payload: any) {
    const id = crypto.randomUUID();
    await this.db.query(
      `
      INSERT INTO settlement.payout_outbox (id, payout_id, status, payload)
      VALUES ($1,$2,'pending',$3::jsonb)
      ON CONFLICT (payout_id) DO NOTHING
      `,
      [id, payoutId, JSON.stringify(payload ?? {})],
    );
    return { id };
  }

  async pickOutboxBatch(limit: number, workerId: string) {
    const r = await this.db.query(
      `
      WITH cte AS (
        SELECT id
        FROM settlement.payout_outbox
        WHERE status='pending' AND next_attempt_at <= now()
        ORDER BY next_attempt_at ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE settlement.payout_outbox o
      SET status='processing', locked_at=now(), locked_by=$2, updated_at=now()
      FROM cte
      WHERE o.id = cte.id
      RETURNING o.*
      `,
      [limit, workerId],
    );
    return r.rows as any[];
  }

  async markOutboxDone(id: string) {
    await this.db.query(
      `UPDATE settlement.payout_outbox SET status='done', updated_at=now() WHERE id=$1`,
      [id],
    );
  }

  async markOutboxRetry(id: string, attempts: number, err: string) {
    // Exponential backoff: 10s, 30s, 2m, 5m, 15m...
    const delaySec = Math.min(900, [10, 30, 120, 300, 900][Math.min(attempts, 4)]);
    await this.db.query(
      `
      UPDATE settlement.payout_outbox
      SET
        status = CASE WHEN $2 >= 8 THEN 'dead' ELSE 'pending' END,
        attempts = attempts + 1,
        next_attempt_at = now() + ($3::text || ' seconds')::interval,
        last_error = $4,
        locked_at = NULL,
        locked_by = NULL,
        updated_at = now()
      WHERE id=$1
      `,
      [id, attempts, String(delaySec), err.slice(0, 500)],
    );
  }

  async getPayout(payoutId: string) {
    const r = await this.db.query(`SELECT * FROM settlement.vendor_payouts WHERE id=$1 LIMIT 1`, [payoutId]);
    return r.rows[0] ?? null;
  }

  async setPayoutStatus(payoutId: string, patch: any) {
    const cols = Object.keys(patch);
    if (!cols.length) return null;
    const vals = cols.map((k) => patch[k]);
    const setSql = cols.map((c, i) => `${c}=$${i + 2}`).join(", ");

    const r = await this.db.query(
      `UPDATE settlement.vendor_payouts SET ${setSql}, updated_at=now() WHERE id=$1 RETURNING *`,
      [payoutId, ...vals],
    );
    return r.rows[0] ?? null;
  }

  /**
   * Finalize payout success:
   * - debit held (reserved)
   * - credit paid_out
   */
  async finalizePayoutSuccess(vendorId: string, payoutId: string, amount: bigint) {
    const base = `payout_finalize:${payoutId}`;

    await this.postEntry({
      vendorId,
      direction: "debit",
      bucket: "held",
      amount,
      entryType: "payout_finalize",
      refType: "payout",
      refId: payoutId,
      idemKey: `${base}:held_debit`,
      meta: { payoutId },
    });

    await this.postEntry({
      vendorId,
      direction: "credit",
      bucket: "paid_out",
      amount,
      entryType: "payout_finalize",
      refType: "payout",
      refId: payoutId,
      idemKey: `${base}:paidout_credit`,
      meta: { payoutId },
    });
  }

  /**
   * Reverse payout failure:
   * - debit held (reserved)
   * - credit available back
   */
  async reversePayoutFailure(vendorId: string, payoutId: string, amount: bigint) {
    const base = `payout_reverse:${payoutId}`;

    await this.postEntry({
      vendorId,
      direction: "debit",
      bucket: "held",
      amount,
      entryType: "payout_reverse",
      refType: "payout",
      refId: payoutId,
      idemKey: `${base}:held_debit`,
      meta: { payoutId },
    });

    await this.postEntry({
      vendorId,
      direction: "credit",
      bucket: "available",
      amount,
      entryType: "payout_reverse",
      refType: "payout",
      refId: payoutId,
      idemKey: `${base}:available_credit`,
      meta: { payoutId },
    });
  }


  async releaseMaturedPending(limit: number) {
    const r = await this.db.query<{
      id: string;
      vendor_id: string;
      amount: string;
      idem_key: string;
      ref_type: string | null;
      ref_id: string | null;
    }>(
      `
      SELECT id, vendor_id, amount::text, idem_key, ref_type, ref_id
      FROM settlement.vendor_ledger_entries
      WHERE bucket='pending' AND direction='credit'
        AND release_at IS NOT NULL
        AND release_at <= now()
      ORDER BY release_at ASC
      LIMIT $1
      `,
      [limit],
    );

    for (const row of r.rows) {
      const amount = BigInt(row.amount);

      // release idempotency uses original entry id
      const base = `release:${row.id}`;

      await this.postEntry({
        vendorId: row.vendor_id,
        direction: "debit",
        bucket: "pending",
        amount,
        entryType: "release",
        refType: row.ref_type,
        refId: row.ref_id,
        idemKey: `${base}:debit`,
        meta: { srcEntryId: row.id },
      });

      await this.postEntry({
        vendorId: row.vendor_id,
        direction: "credit",
        bucket: "available",
        amount,
        entryType: "release",
        refType: row.ref_type,
        refId: row.ref_id,
        idemKey: `${base}:credit`,
        meta: { srcEntryId: row.id },
      });
    }

    return { processed: r.rows.length };
  }
}