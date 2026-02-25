import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import os from "os";

import { VENDOR_PAYOUT_QUEUE, JOB_OUTBOX_TICK } from "./vendor-payout.jobs";
import { VendorPayoutService } from "./vendor-payout.service";

@Processor(VENDOR_PAYOUT_QUEUE)
@Injectable()
export class VendorPayoutOutboxWorker extends WorkerHost {
  private readonly log = new Logger("VendorPayoutOutboxWorker");
  private readonly workerId = `${os.hostname()}:${process.pid}`;

  constructor(private readonly svc: VendorPayoutService) {
    super();
  }

  async process(job: Job): Promise<any> {
    if (job.name !== JOB_OUTBOX_TICK) return;
    const r = await this.svc.processOutboxBatch(this.workerId, 25);
    if (r.picked) this.log.log(`outbox picked=${r.picked} ok=${r.ok} fail=${r.fail}`);
    return r;
  }
}