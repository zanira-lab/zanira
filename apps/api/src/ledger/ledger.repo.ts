// apps/api/src/ledger/ledger.repo.ts
import { BadRequestException, Injectable } from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_LEDGER } from "../db/db.tokens";
import type { LedgerCredit } from "./ledger.types";

function upper3(v: unknown) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) throw new BadRequestException("invalid currency");
  return s;
}
function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) throw new BadRequestException("invalid number");
  return Math.max(min, Math.min(max, x));
}
function safeKey(v: unknown) {
  const s = String(v ?? "").trim();
  if (!s || s.length < 8 || s.length > 240) throw new BadRequestException("invalid externalKey");
  return s;
}

@Injectable()
export class LedgerRepo {
  constructor(@Inject(DB_LEDGER) private readonly db: Pool) {}

  async withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const out = await fn(client);
      await client.query("COMMIT");
      return out;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  /**
   * Idempotent credit:
   * - First insert into ledger.external_event (PK external_key). If conflict -> already processed.
   * - Then write ledger transactions/entries.
   *
   * IMPORTANT: Adapt `writeLedgerEntries` to your actual ledger tables.
   */
  async creditIdempotent(input: LedgerCredit): Promise<{ ok: true; idempotent: boolean }> {
    const externalKey = safeKey(input.externalKey);
    const currency = upper3(input.currency);
    const amountCents = clampInt(input.amountCents, 1, 9_000_000_000_000);

    // vendor/platform routing MUST be explicit (at least one)
    const vendorId = input.vendorId ?? null;
    const platformAccount = input.platformAccount ?? null;
    if (!vendorId && !platformAccount) throw new BadRequestException("missing credit destination");

    return this.withTx(async (c) => {
      // idempotency gate
      const gate = await c.query<{ external_key: string }>(
        `insert into public.external_event (external_key) values ($1)
         on conflict (external_key) do nothing
         returning external_key`,
        [externalKey],
      );

      if (gate.rowCount === 0) {
        return { ok: true as const, idempotent: true };
      }

      // === ADAPTER POINT ===
      // You MUST map this into your ledger tables.
      // If you already have ledger.transaction / ledger.entry, adapt this function only.
      await this.writeLedgerEntries(c, {
        externalKey,
        currency,
        amountCents,
        vendorId,
        platformAccount,
        source: input.source,
        loanId: input.loanId,
        paymentId: input.paymentId,
        meta: input.meta ?? {},
      });

      return { ok: true as const, idempotent: false };
    });
  }

  /**
   * Adapter stub: implement against your ledger schema.
   * This is intentionally strict and minimal.
   */
  private async writeLedgerEntries(
    c: PoolClient,
    args: {
      externalKey: string;
      currency: string;
      amountCents: number;
      vendorId: string | null;
      platformAccount: string | null;
      source: string;
      loanId: string;
      paymentId: string;
      meta: Record<string, unknown>;
    },
  ) {
    // If you already have a ledger schema, replace these inserts with your real ones.
    // Minimal generic tables approach (optional):
    // - ledger.txn: 1 row per business event
    // - ledger.entry: debit/credit lines

    // If these tables do not exist, create them OR tell me your ledger table names and I’ll adapt.
    await c.query(
      `
      insert into ledger.txn (external_key, source, currency, amount_cents, loan_id, payment_id, meta_json)
      values ($1,$2,$3,$4,$5,$6,$7::jsonb)
      `,
      [
        args.externalKey,
        args.source,
        args.currency,
        args.amountCents,
        args.loanId,
        args.paymentId,
        JSON.stringify(args.meta),
      ],
    );

    // Credit vendor and/or platform (split should be represented in meta; amountCents here is one credit)
    // In real double-entry, you’d also create a balancing debit from "bnpl_clearing".
    if (args.vendorId) {
      await c.query(
        `
        insert into ledger.entry (external_key, account_type, account_id, direction, currency, amount_cents)
        values ($1,'vendor',$2,'credit',$3,$4)
        `,
        [args.externalKey, args.vendorId, args.currency, args.amountCents],
      );
    }

    if (args.platformAccount) {
      await c.query(
        `
        insert into ledger.entry (external_key, account_type, account_id, direction, currency, amount_cents)
        values ($1,'platform',$2,'credit',$3,$4)
        `,
        [args.externalKey, args.platformAccount, args.currency, args.amountCents],
      );
    }

    // balancing debit (optional / recommended)
    await c.query(
      `
      insert into ledger.entry (external_key, account_type, account_id, direction, currency, amount_cents)
      values ($1,'system','bnpl_clearing','debit',$2,$3)
      `,
      [args.externalKey, args.currency, args.amountCents],
    );
  }
}
