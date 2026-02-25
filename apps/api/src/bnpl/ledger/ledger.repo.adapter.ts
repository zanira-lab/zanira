// apps/api/src/bnpl/ledger/ledger.repo.adapter.ts
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_LEDGER } from "../../db/db.tokens";

export type LedgerDirection = "debit" | "credit";

export type LedgerPostEntry = {
  accountCode: string; // resolves to app.ledger_account.code
  direction: LedgerDirection;
  amountCents: number;
  currency: string; // ISO 4217
  memo?: string | null;
};

export type LedgerPostTxn = {
  externalKey: string; // idempotency key (unique)
  occurredAt: Date;
  currency: string;
  memo: string;
  entries: LedgerPostEntry[];
  meta?: Record<string, unknown>;
};

function upper3(v: unknown) {
  const s = String(v ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) throw new BadRequestException("invalid currency");
  return s;
}

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) throw new BadRequestException("invalid integer");
  if (x < min || x > max) throw new BadRequestException("integer out of bounds");
  return x;
}

function safeText(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function safeKey(v: unknown) {
  const s = safeText(v, 240);
  if (s.length < 8) throw new BadRequestException("externalKey too short");
  return s;
}

function sumByDirection(entries: LedgerPostEntry[], dir: LedgerDirection) {
  return entries
    .filter((e) => e.direction === dir)
    .reduce((acc, e) => acc + e.amountCents, 0);
}

@Injectable()
export class LedgerRepoAdapter {
  private readonly log = new Logger("LedgerRepoAdapter");

  // small in-memory cache for accountCode -> accountId
  private readonly accountCache = new Map<string, string>();

  constructor(@Inject(DB_LEDGER) private readonly db: Pool) {}

  async postIdempotent(txn: LedgerPostTxn): Promise<{ posted: boolean; ledgerTxnId?: string }> {
    const externalKey = safeKey(txn.externalKey);
    const currency = upper3(txn.currency);
    const memo = safeText(txn.memo, 300);

    if (!Array.isArray(txn.entries) || txn.entries.length < 2) {
      throw new BadRequestException("ledger txn must have >= 2 entries");
    }

    // validate entries & enforce same currency
    const entries = txn.entries.map((e) => ({
      accountCode: safeText(e.accountCode, 80),
      direction: e.direction,
      amountCents: clampInt(e.amountCents, 1, 9_000_000_000_000),
      currency: upper3(e.currency),
      memo: e.memo ? safeText(e.memo, 200) : null,
    }));

    for (const e of entries) {
      if (!e.accountCode) throw new BadRequestException("missing accountCode");
      if (e.direction !== "debit" && e.direction !== "credit") throw new BadRequestException("invalid direction");
      if (e.currency !== currency) throw new BadRequestException("mixed currencies not allowed");
    }

    // strict double-entry balance
    const debits = sumByDirection(entries, "debit");
    const credits = sumByDirection(entries, "credit");
    if (debits !== credits) throw new BadRequestException("ledger entries not balanced");

    const meta = txn.meta ?? {};
    const metaJson = JSON.stringify(meta);
    if (metaJson.length > 50_000) throw new BadRequestException("meta too large");

    return this.withTx(async (c) => {
      // 1) Idempotency gate
      const gate = await c.query(
        `
        insert into app.ledger_idempotency (key, created_at)
        values ($1, now())
        on conflict (key) do nothing
        returning key
        `,
        [externalKey],
      );

      if (gate.rowCount === 0) {
        return { posted: false };
      }

      // 2) Create txn row (adjust if your columns differ)
      const t = await c.query<{ id: string }>(
        `
        insert into app.ledger_txn (currency, memo, meta_json, created_at)
        values ($1, $2, $3::jsonb, $4)
        returning id
        `,
        [currency, memo, metaJson, txn.occurredAt],
      );

      const ledgerTxnId = t.rows[0]!.id;

      // 3) Resolve accounts once
      const accountIds = await this.resolveAccounts(c, entries.map((e) => e.accountCode));

      // 4) Insert entries
      for (const e of entries) {
        const accountId = accountIds.get(e.accountCode);
        if (!accountId) throw new BadRequestException(`unknown accountCode: ${e.accountCode}`);

        await c.query(
          `
          insert into app.ledger_entry (
            txn_id, account_id, direction, amount_cents, currency, memo, created_at
          )
          values ($1,$2,$3,$4,$5,$6,$7)
          `,
          [ledgerTxnId, accountId, e.direction, e.amountCents, currency, e.memo ?? null, txn.occurredAt],
        );
      }

      return { posted: true, ledgerTxnId };
    });
  }

  private async resolveAccounts(c: PoolClient, codes: string[]) {
    const uniq = Array.from(new Set(codes.filter(Boolean)));
    const out = new Map<string, string>();

    const missing: string[] = [];
    for (const code of uniq) {
      const cached = this.accountCache.get(code);
      if (cached) out.set(code, cached);
      else missing.push(code);
    }

    if (missing.length) {
      const r = await c.query<{ id: string; code: string }>(
        `select id::text as id, code from app.ledger_account where code = any($1::text[])`,
        [missing],
      );
      for (const row of r.rows) {
        this.accountCache.set(row.code, row.id);
        out.set(row.code, row.id);
      }
    }

    // keep cache bounded
    if (this.accountCache.size > 2000) {
      this.accountCache.clear();
    }

    // include already cached
    for (const code of uniq) {
      const id = out.get(code) ?? this.accountCache.get(code);
      if (id) out.set(code, id);
    }

    return out;
  }

  private async withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.db.connect();
    try {
      await c.query("BEGIN");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK");
      this.log.error(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      c.release();
    }
  }
}
