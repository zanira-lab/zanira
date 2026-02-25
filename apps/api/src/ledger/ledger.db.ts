// apps/api/src/ledger/ledger.db.ts
import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_LEDGER } from "../db/db.tokens";

type PgErr = { code?: string; message?: string; detail?: string };

function maskPgError(e: PgErr) {
  return { code: e?.code ?? "DB_ERR", message: "Ledger database error" };
}

function assertIdem(idem: string) {
  const v = (idem ?? "").trim();
  if (v.length < 16 || v.length > 128) throw new Error("Invalid idem");
  if (!/^[a-zA-Z0-9._:-]+$/.test(v)) throw new Error("Invalid idem");
  return v;
}

function assertId(s: string, name: string) {
  const v = (s ?? "").trim();
  if (v.length < 1 || v.length > 64) throw new Error(`Invalid ${name}`);
  if (!/^[a-zA-Z0-9._:-]+$/.test(v)) throw new Error(`Invalid ${name}`);
  return v;
}

function assertCurrency(s: string) {
  const v = (s ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(v)) throw new Error("Invalid currency");
  return v;
}

function assertMinorAmount(x: bigint, name: string) {
  if (x <= 0n) throw new Error(`Invalid ${name}`);
  if (x > 9_000_000_000_000n) throw new Error(`Invalid ${name}`);
  return x;
}

@Injectable()
export class LedgerDb {
  private readonly log = new Logger("LedgerDb");

  constructor(@Inject(DB_LEDGER) private readonly pool: Pool) {}

  async ping(): Promise<void> {
    try {
      await this.pool.query("select 1 as ok");
    } catch (e: any) {
      this.log.error({ err: maskPgError(e) }, "ping failed");
      throw new ServiceUnavailableException("Ledger DB unavailable");
    }
  }

  private async withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL statement_timeout = 10000");
      await c.query("SET LOCAL lock_timeout = 3000");
      await c.query("SET LOCAL idle_in_transaction_session_timeout = 8000");

      const out = await fn(c);

      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }

  async walletTopup(input: {
    idem: string;
    customerId: string;
    currency: string;
    amountMinor: bigint;
    externalRef: string | null;
  }): Promise<string> {
    const idem = assertIdem(input.idem);
    const customerId = assertId(input.customerId, "customerId");
    const currency = assertCurrency(input.currency);
    const amountMinor = assertMinorAmount(input.amountMinor, "amountMinor");
    const externalRef = (input.externalRef ?? "").trim().slice(0, 256) || null;

    try {
      const txnId = await this.withTx(async (c) => {
        const res = await c.query(
          `select app.post_wallet_topup($1,$2,$3,$4,$5) as txn_id`,
          [idem, customerId, currency, amountMinor.toString(), externalRef],
        );

        const row = res.rows?.[0] as any;
        return row?.txn_id as string | undefined;
      });

      if (!txnId) throw new Error("Ledger returned empty txn_id");
      return txnId;
    } catch (e: any) {
      this.log.error({ err: maskPgError(e) }, "walletTopup failed");
      if (String(e?.code ?? "").startsWith("08")) {
        throw new ServiceUnavailableException("Ledger DB unavailable");
      }
      throw e;
    }
  }

  async walletSpend(input: {
    idem: string;
    customerId: string;
    vendorId: string;
    currency: string;
    totalMinor: bigint;
    vendorMinor: bigint;
    feeMinor: bigint;
    orderId: string;
  }): Promise<string> {
    const idem = assertIdem(input.idem);
    const customerId = assertId(input.customerId, "customerId");
    const vendorId = assertId(input.vendorId, "vendorId");
    const currency = assertCurrency(input.currency);

    const totalMinor = assertMinorAmount(input.totalMinor, "totalMinor");
    const vendorMinor = assertMinorAmount(input.vendorMinor, "vendorMinor");

    const feeMinor = input.feeMinor ?? 0n;
    if (feeMinor < 0n || feeMinor > totalMinor) throw new Error("Invalid feeMinor");
    if (vendorMinor + feeMinor !== totalMinor) throw new Error("Split mismatch");

    const orderId = assertId(input.orderId, "orderId");

    try {
      const txnId = await this.withTx(async (c) => {
        const res = await c.query(
          `select app.post_wallet_spend($1,$2,$3,$4,$5,$6,$7,$8) as txn_id`,
          [
            idem,
            customerId,
            vendorId,
            currency,
            totalMinor.toString(),
            vendorMinor.toString(),
            feeMinor.toString(),
            orderId,
          ],
        );

        const row = res.rows?.[0] as any;
        return row?.txn_id as string | undefined;
      });

      if (!txnId) throw new Error("Ledger returned empty txn_id");
      return txnId;
    } catch (e: any) {
      this.log.error({ err: maskPgError(e) }, "walletSpend failed");
      if (String(e?.code ?? "").startsWith("08")) {
        throw new ServiceUnavailableException("Ledger DB unavailable");
      }
      throw e;
    }
  }
}
