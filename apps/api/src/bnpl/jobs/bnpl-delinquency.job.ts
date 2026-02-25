// apps/api/src/bnpl/jobs/bnpl-delinquency.job.ts
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import os from "os";

import { BnplRepo } from "../bnpl.repo";

@Injectable()
export class BnplDelinquencyJob {
  private readonly log = new Logger("BnplDelinquencyJob");

  // must match repo lock signature (name, lockedBy, ttlMs)
  private readonly lockedBy = `job:bnpl_delinquency:${os.hostname()}:${process.pid}`;

  constructor(private readonly repo: BnplRepo) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick() {
    // ttlMs = 55s — shorter than cron interval → avoids stale locks
    const got = await this.repo.tryAcquireJobLock(
      "bnpl_delinquency",
      this.lockedBy,
      55_000,
    );

    if (!got) return;

    try {
      // Keep small batches to avoid long locks; this runs every minute
      const out = await this.repo.delinquencySweep({
        limit: 200,
        handler: "delinquency",
      });

      if (out.processed > 0) {
        this.log.log(`processed=${out.processed}`);
      }
    } catch (e) {
      this.log.error(`delinquency sweep failed: ${String(e)}`);
    } finally {
      await this.repo.releaseJobLock("bnpl_delinquency", this.lockedBy);
    }
  }
}
