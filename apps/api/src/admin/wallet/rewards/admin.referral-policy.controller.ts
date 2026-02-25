import { Body, Controller, Get, HttpCode, Patch, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { SessionGuard } from "../../../security/guards/session.guard";
import { WalletReferralsRepo } from "../../../wallet/referrals/referrals.repo";

const PatchBody = z.object({
  rewardsEnabled: z.boolean().optional(),
  referralEnabled: z.boolean().optional(),
  mode: z.enum(["SIGNUP", "FIRST_DELIVERED_NO_RETURN"]).optional(),
  signupDelayHours: z.number().int().min(0).max(720).optional(),
  returnWindowDays: z.number().int().min(0).max(365).optional(),
  minOrderTotalMinor: z.number().int().min(0).max(10_000_000_000).optional(),
  referrerRewardMinor: z.number().int().min(0).max(10_000_000_000).optional(),
  referredRewardMinor: z.number().int().min(0).max(10_000_000_000).optional(),
  maxRewardsPerReferrerPerDay: z.number().int().min(0).max(1000).optional(),
  reason: z.string().max(200).optional(),

  // In production: DO NOT accept adminId from body; read from session.
  adminId: z.string().min(1).max(140),
});

@Controller("/admin/wallet/rewards/referral-policy")
export class AdminReferralPolicyController {
  constructor(private readonly repo: WalletReferralsRepo) {}

  @UseGuards(SessionGuard)
  @Get()
  async get() {
    return this.repo.getPolicy();
  }

  @UseGuards(SessionGuard)
  @Patch()
  @HttpCode(200)
  async patch(@Body() body: any) {
    const p = PatchBody.parse(body);
    await this.repo.updatePolicy({
      adminId: p.adminId,
      reason: p.reason ?? null,
      rewardsEnabled: p.rewardsEnabled,
      referralEnabled: p.referralEnabled,
      mode: p.mode as any,
      signupDelayHours: p.signupDelayHours,
      returnWindowDays: p.returnWindowDays,
      minOrderTotalMinor: p.minOrderTotalMinor,
      referrerRewardMinor: p.referrerRewardMinor,
      referredRewardMinor: p.referredRewardMinor,
      maxRewardsPerReferrerPerDay: p.maxRewardsPerReferrerPerDay,
    });
    return { ok: true };
  }
}
