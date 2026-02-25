import { Injectable, Logger } from "@nestjs/common";
import { WalletReferralsService } from "./referrals.service";

@Injectable()
export class WalletReferralsJob {
  private readonly log = new Logger("WalletReferralsJob");
  constructor(private readonly svc: WalletReferralsService) {}

  async runOnce() {
    const res = await this.svc.processDue(100);
    this.log.log(`referrals job: ${JSON.stringify(res)}`);
    return res;
  }
}
