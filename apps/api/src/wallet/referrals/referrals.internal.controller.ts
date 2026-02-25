import { Body, Controller, Headers, HttpCode, Post, UnauthorizedException } from "@nestjs/common";
import { z } from "zod";
import { WalletReferralsService } from "./referrals.service";

const SignupBody = z.object({
  referredId: z.string().min(1).max(140),
  referrerId: z.string().min(1).max(140),
  signedUpAtIso: z.string().min(10).max(60),
});

const InvalidatedBody = z.object({
  referredId: z.string().min(1).max(140),
  reason: z.string().min(1).max(200),
});

function normalizeHeaders(h: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h ?? {})) out[String(k).toLowerCase()] = String(v);
  return out;
}

function requireInternal(headers: Record<string, string>) {
  const token = headers["x-internal-token"] || "";
  if (token.length < 16) throw new UnauthorizedException();
}

@Controller("/internal/wallet/referrals")
export class WalletReferralsInternalController {
  constructor(private readonly svc: WalletReferralsService) {}

  @Post("/signup")
  @HttpCode(200)
  async onSignup(@Headers() headers: any, @Body() body: any) {
    requireInternal(normalizeHeaders(headers));
    const parsed = SignupBody.parse(body);
    return this.svc.onSignup(parsed);
  }

  @Post("/order-invalidated")
  @HttpCode(200)
  async onInvalidated(@Headers() headers: any, @Body() body: any) {
    requireInternal(normalizeHeaders(headers));
    const parsed = InvalidatedBody.parse(body);
    return this.svc.onOrderInvalidated(parsed);
  }
}
