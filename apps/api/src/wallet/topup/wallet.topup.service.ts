import { Injectable } from "@nestjs/common";
import { Inject } from "@nestjs/common";
import type { Pool } from "pg";

import { DB_WALLET } from "../../db/db.tokens";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

@Injectable()
export class WalletTopupService {
  constructor(@Inject(DB_WALLET) private readonly db: Pool) {}

  async createIntent(input: {
    customerId: string;
    idemKey: string;
    amountMinor: string;
    provider: string;
    clientRef: string;
  }): Promise<string> {
    const customerId = safeStr(input.customerId, 80);
    const idemKey = safeStr(input.idemKey, 200);
    const amountMinor = safeStr(input.amountMinor, 40);
    const provider = safeStr(input.provider, 40) || "TEST";
    const clientRef = safeStr(input.clientRef, 140);

    const q = `
      select app.post_wallet_topup_intent($1,$2,$3,$4,$5) as id
    `;
    const r = await this.db.query(q, [idemKey, customerId, amountMinor, provider, clientRef]);
    return String(r.rows?.[0]?.id ?? "");
  }
}