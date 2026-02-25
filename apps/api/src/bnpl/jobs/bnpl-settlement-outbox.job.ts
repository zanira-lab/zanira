// apps/api/src/bnpl/jobs/bnpl-settlement-outbox.job.ts
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import os from "os";

import { BnplRepo, type AuditCtx } from "../bnpl.repo";
import { BnplSettlementService } from "../bnpl.settlement.service";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function backoffSeconds(attempts: number) {
  // exp backoff with cap (5s..10m)
  const a = Math.max(0, Math.min(20, Math.trunc(attempts)));
  const sec = Math.min(600, Math.max(5, Math.floor(Math.pow(2, Math.min(a, 10)))));
  return sec;
}

@Injectable()
export class BnplSettlementOutboxJob {
  private readonly log = new Logger("BnplSettlementOutboxJob");
  private readonly lockedBy = `job:bnpl_settlement_outbox:${os.hostname()}:${process.pid}`;

  constructor(
    private readonly repo: BnplRepo,
    private readonly settlement: BnplSettlementService,
  ) {}

  @Cron(CronExpression.EVERY_30_SECONDS)
  async tick() {
    const got = await this.repo.tryAcquireJobLock("bnpl_settlement_outbox", this.lockedBy, 25_000);
    if (!got) return;

    const workerId = this.lockedBy;
    try {
      const batch = await this.repo.pickOutboxBatch({
        handler: "settlement",
        workerId,
        limit: 50,
        lockMs: 60_000,
        now: new Date(),
      });

      if (batch.length === 0) return;

      for (const ev of batch) {
        const audit: AuditCtx = {
          actorType: "system",
          actorId: "bnpl_settlement_outbox",
          requestId: `settlement:${safeStr(ev.id, 64)}`,
          ip: null as any,
          ua: null as any,
        };

        try {
          await this.settlement.handleSettlementOutboxEvent(audit, ev);

          await this.repo.markOutboxDone(ev.id, {
            audit,
            handler: "settlement",
            workerId,
            resultMeta: { ok: true },
          });
        } catch (e) {
          const msg = safeStr(e, 2000) || "settlement handler error";

          const nextAttempts = (ev.attempts ?? 0) + 1;
          const sec = backoffSeconds(nextAttempts);
          const nextAt = new Date(Date.now() + sec * 1000);

          await this.repo.markOutboxRetry(ev.id, {
            audit,
            handler: "settlement",
            workerId,
            attempts: nextAttempts,
            lastError: msg,
            availableAt: nextAt,
            resultMeta: { retryInSec: sec },
          });

          this.log.warn(`retry id=${ev.id} type=${ev.type} attempts=${nextAttempts} in=${sec}s`);
        }
      }

      this.log.log(`processed=${batch.length}`);
    } catch (e) {
      this.log.error(`tick failed: ${String(e)}`);
    } finally {
      await this.repo.releaseJobLock("bnpl_settlement_outbox", this.lockedBy);
    }
  }
}
