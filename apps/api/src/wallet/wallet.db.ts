import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_WALLET } from "../db/db.tokens";

type PgErr = { code?: string; message?: string; detail?: string };
function maskPgError(e: PgErr) {
  return { code: e?.code ?? "DB_ERR", message: "Wallet database error" };
}

@Injectable()
export class WalletDb {
  private readonly log = new Logger("WalletDb");

  constructor(@Inject(DB_WALLET) private readonly pool: Pool) {}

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

  async postTopup(input: {
    idem: string;
    customerId: string;
    amountMinor: bigint;
    externalRef: string | null;
  }): Promise<string> {
    try {
      const txnId = await this.withTx(async (c) => {
        const res = await c.query(
          `select app.post_wallet_topup($1,$2,'XOF',$3,$4) as txn_id`,
          [input.idem, input.customerId, input.amountMinor.toString(), input.externalRef],
        );
        return res.rows?.[0]?.txn_id as string | undefined;
      });
      if (!txnId) throw new Error("Wallet DB returned empty txn_id");
      return txnId;
    } catch (e: any) {
      this.log.error({ err: maskPgError(e) }, "postTopup failed");
      if (String(e?.code ?? "").startsWith("08")) {
        throw new ServiceUnavailableException("Wallet DB unavailable");
      }
      throw e;
    }
  }

// Add these methods to your existing WalletDb

async postP2P(input: {
  idem: string;
  senderCustomerId: string;
  receiverCustomerId: string;
  amountMinor: bigint;
  memo: string | null;
}): Promise<string> {
  const txnId = await this.withTx(async (c) => {
    const res = await c.query(
      `select app.post_wallet_p2p_transfer($1,$2,$3,$4,$5) as txn_id`,
      [
        input.idem,
        input.senderCustomerId,
        input.receiverCustomerId,
        input.amountMinor.toString(),
        input.memo,
      ],
    );
    return res.rows?.[0]?.txn_id as string | undefined;
  });
  if (!txnId) throw new Error("Wallet DB returned empty txn_id");
  return txnId;
}

async postWithdrawRequest(input: {
  idem: string;
  customerId: string;
  amountMinor: bigint;
}): Promise<string> {
  const txnId = await this.withTx(async (c) => {
    const res = await c.query(
      `select app.post_wallet_withdraw_request($1,$2,$3) as txn_id`,
      [input.idem, input.customerId, input.amountMinor.toString()],
    );
    return res.rows?.[0]?.txn_id as string | undefined;
  });
  if (!txnId) throw new Error("Wallet DB returned empty txn_id");
  return txnId;
}

  async postSpend(input: {
    idem: string;
    customerId: string;
    vendorId: string;
    totalMinor: bigint;
    vendorMinor: bigint;
    feeMinor: bigint;
    orderId: string;
  }): Promise<string> {
    try {
      const txnId = await this.withTx(async (c) => {
        const res = await c.query(
          `select app.post_wallet_spend($1,$2,$3,'XOF',$4,$5,$6,$7) as txn_id`,
          [
            input.idem,
            input.customerId,
            input.vendorId,
            input.totalMinor.toString(),
            input.vendorMinor.toString(),
            input.feeMinor.toString(),
            input.orderId,
          ],
        );
        return res.rows?.[0]?.txn_id as string | undefined;
      });
      if (!txnId) throw new Error("Wallet DB returned empty txn_id");
      return txnId;
    } catch (e: any) {
      this.log.error({ err: maskPgError(e) }, "postSpend failed");
      if (String(e?.code ?? "").startsWith("08")) {
        throw new ServiceUnavailableException("Wallet DB unavailable");
      }
      throw e;
    }
  }
}