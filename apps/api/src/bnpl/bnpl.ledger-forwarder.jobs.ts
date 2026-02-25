// apps/api/src/bnpl/bnpl.ledger-forwarder.jobs.ts
import { Injectable, Logger } from "@nestjs/common";
import { BnplLedgerForwarderService } from "./bnpl.ledger-forwarder.service";

@Injectable()
export class BnplLedgerForwarderJobs {
  private readonly log = new Logger("BnplLedgerForwarderJobs");
  constructor(private readonly forwarder: BnplLedgerForwarderService) {}

  async runOnce(args?: { limit?: number }) {
    const limit = Math.max(1, Math.min(args?.limit ?? 50, 200));
    const res = await this.forwarder.forwardBatch({ limit });
    this.log.log(`ledger forwarder batch done: ${res.count}`);
    return res;
  }
}
