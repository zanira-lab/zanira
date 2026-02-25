import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";

import { WalletRewardsService } from "./wallet.rewards.service";

/**
 * Cashback auto-grant job.
 *
 * This avoids requiring @nestjs/schedule (keeps compilation stable).
 * Enable via env:
 *   WALLET_CASHBACK_JOB_ENABLED=1
 *   WALLET_CASHBACK_JOB_INTERVAL_MS=60000
 */
@Injectable()
export class WalletRewardsJob implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("WalletRewardsJob");
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly rewards: WalletRewardsService) {}

  onModuleInit() {
    const enabled = String(process.env.WALLET_CASHBACK_JOB_ENABLED ?? "0") === "1";
    if (!enabled) {
      this.log.log("Cashback job disabled (WALLET_CASHBACK_JOB_ENABLED!=1)");
      return;
    }

    const interval = Math.max(
      10_000,
      Math.min(10 * 60_000, Number(process.env.WALLET_CASHBACK_JOB_INTERVAL_MS ?? 60_000)),
    );

    this.timer = setInterval(() => void this.tick(), interval);
    // do not keep the process alive solely for this timer
    (this.timer as any)?.unref?.();
    this.log.log(`Cashback job enabled intervalMs=${interval}`);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const res = await this.rewards.processDueCashback(
        { actorType: "system", actorId: "wallet_rewards_job" },
        50,
      );
      if (res.processed > 0) {
        this.log.log(`cashback processed=${res.processed} granted=${res.granted} voided=${res.voided}`);
      }
    } catch (e: any) {
      this.log.error(`cashback job error: ${e?.message ?? e}`);
    } finally {
      this.running = false;
    }
  }
}
