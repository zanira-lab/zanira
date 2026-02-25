// apps/api/src/bnpl/bnpl.ledger-forwarder.service.ts
import { Injectable, Logger } from "@nestjs/common";
import { BnplRepo } from "./bnpl.repo";
import { LedgerRepo } from "../ledger/ledger.repo";

type OutboxRow = {
  providerEventId: string;
  type: string;
  loanId: string;
  customerId: string;
  provider: string;
  metaJson: any;
};

function clampInt(n: unknown, min: number, max: number) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x)) return min;
  return Math.max(min, Math.min(max, x));
}
function upper3(v: unknown) {
  const s = String(v ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : "USD";
}
function safeKey(v: unknown) {
  const s = String(v ?? "").trim();
  return s.length > 240 ? s.slice(0, 240) : s;
}

@Injectable()
export class BnplLedgerForwarderService {
  private readonly log = new Logger("BnplLedgerForwarder");

  constructor(
    private readonly bnplRepo: BnplRepo,
    private readonly ledgerRepo: LedgerRepo,
  ) {}

  /**
   * Consume N outbox events:
   * - locks BNPL events (FOR UPDATE SKIP LOCKED)
   * - validates payload
   * - writes ledger credits idempotently
   * - marks BNPL event processed only after ledger success
   */
  async forwardBatch(args: { limit: number }) {
    const limit = Math.max(1, Math.min(args.limit, 200));

    // System audit context inside BNPL DB (for set_config triggers)
    const audit = {
      actorType: "system",
      actorId: "bnpl_ledger_forwarder",
      requestId: `forward:${Date.now()}`,
      ip: "",
      ua: "bnpl-ledger-forwarder",
    };

    // Pull events in BNPL tx, but ledger writes are separate tx in ledger DB.
    // We lock BNPL rows first, then for each row, write ledger, then mark processed.
    return this.bnplRepo.withAuditTx(audit, async (c) => {
      const events = await this.lockUnprocessedLedgerEvents(c, limit);
      const results: Array<{ eventId: string; ok: boolean; idempotent?: boolean; error?: string }> = [];

      for (const e of events) {
        try {
          const payload = this.validateLedgerRequest(e);

          // 1) Write ledger (idempotent gate inside ledger DB)
          const lr = await this.ledgerRepo.creditIdempotent(payload);

          // 2) Mark BNPL event processed (BNPL DB)
          await this.bnplRepo.markEventProcessed(c, e.providerEventId);

          results.push({ eventId: e.providerEventId, ok: true, idempotent: lr.idempotent });
        } catch (err) {
          results.push({
            eventId: e.providerEventId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
          // Do NOT mark processed: it will retry later.
        }
      }

      return { ok: true, count: results.length, results };
    });
  }

  private async lockUnprocessedLedgerEvents(c: import("pg").PoolClient, limit: number): Promise<OutboxRow[]> {
    const q = `
      select
        provider_event_id as "providerEventId",
        type,
        loan_id as "loanId",
        customer_id as "customerId",
        provider,
        meta_json as "metaJson"
      from bnpl.event
      where type = 'ledger.credit.requested'
        and processed_at is null
      order by created_at asc
      for update skip locked
      limit $1
    `;
    const r = await c.query<OutboxRow>(q, [limit]);
    return r.rows;
  }

  /**
   * Strict validation + normalization so no poisoned outbox can mint money.
   * Only accepts the fields we expect from settlement.
   */
  private validateLedgerRequest(e: OutboxRow) {
    const m = e.metaJson ?? {};

    const currency = upper3(m.currency);
    const vendorCents = clampInt(m.vendorCents, 0, 9_000_000_000_000);
    const platformCents = clampInt(m.platformCents, 0, 9_000_000_000_000);
    const allocatedCents = clampInt(m.allocatedCents, 0, 9_000_000_000_000);

    // Guard: total credited must equal allocated (or be <= allocated if you allow reserve)
    const total = vendorCents + platformCents;
    if (allocatedCents <= 0 || total <= 0) {
      throw new Error("invalid ledger request totals");
    }
    if (total > allocatedCents) {
      throw new Error("ledger request exceeds allocated amount");
    }

    // VendorId must come from BNPL loan snapshot when possible.
    // We accept vendorId embedded in meta if your settlement included it; otherwise platform-only.
    const vendorId = typeof m.vendorId === "string" && m.vendorId.length > 10 ? m.vendorId : null;

    const paymentId = typeof m.paymentId === "string" ? m.paymentId : "";
    if (!paymentId) throw new Error("missing paymentId");

    // Build two credits using separate external keys derived from the outbox event id
    // This allows vendor/platform credits to be tracked independently and idempotently.
    // You can also keep single externalKey and write two entries under it.
    const baseKey = safeKey(e.providerEventId);

    // Return a "combined" credit by default for adapter simplicity:
    // If both vendor and platform credits exist, we pass total and put split in meta.
    return {
      externalKey: baseKey,
      currency,
      amountCents: total,
      vendorId: vendorId ? vendorId : null,
      platformAccount: platformCents > 0 ? "platform_revenue" : null,
      source: "bnpl" as const,
      loanId: e.loanId,
      paymentId,
      meta: {
        split: { vendorCents, platformCents },
        allocatedCents,
        provider: e.provider,
        customerId: e.customerId,
      },
    };
  }
}
