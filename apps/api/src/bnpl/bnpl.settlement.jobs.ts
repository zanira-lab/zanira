// apps/api/src/bnpl/bnpl.settlement.jobs.ts
import { Injectable, Logger } from "@nestjs/common";
import { BnplSettlementService } from "./bnpl.settlement.service";

/**
 * Settlement Job:
 * - Runs batch allocation and emits ledger outbox events.
 * - Safe to run concurrently (row locks + payment FOR UPDATE).
 */
@Injectable()
export class BnplSettlementJobs {
  private readonly log = new Logger("BnplSettlementJobs");

  constructor(private readonly settlement: BnplSettlementService) {}

  async runOnce(args?: { limit?: number }) {
    const limit = Math.max(1, Math.min(args?.limit ?? 50, 200));

    // "system" audit ctx
    const audit = {
      actorType: "system",
      actorId: "bnpl_settlement_job",
      requestId: `job:${Date.now()}`,
      ip: "",
      ua: "bnpl-settlement",
    };

    const res = await this.settlement.settleBatch({ limit }, audit);
    this.log.log(`settlement batch done: ${res.count}`);
    return res;
  }
}
