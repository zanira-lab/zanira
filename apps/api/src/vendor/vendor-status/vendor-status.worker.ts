import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { VendorStatusRepo } from "./vendor-status.repo";
import { VendorStatusService } from "./vendor-status.service";
import { VENDOR_STATUS_QUEUE, VENDOR_STATUS_JOB_EVAL_SIGNALS } from "./vendor-status.jobs";

@Processor(VENDOR_STATUS_QUEUE)
@Injectable()
export class VendorStatusWorker extends WorkerHost {
  private readonly log = new Logger("VendorStatusWorker");

  constructor(
    private readonly repo: VendorStatusRepo,
    private readonly svc: VendorStatusService,
  ) {
    super();
  }

  async process(job: Job): Promise<any> {
    if (job.name !== VENDOR_STATUS_JOB_EVAL_SIGNALS) return;

    const signals = await this.repo.listOpenSignals(200);

    let handled = 0;
    for (const s of signals) {
      try {
        await this.svc.handleSignal(s);
        handled++;
      } catch (e) {
        this.log.warn(`signal ${s?.id} handling failed: ${e instanceof Error ? e.message : String(e)}`);
        // fail-closed: leave signal open for manual review
      }
    }

    return { ok: true, handled };
  }
}