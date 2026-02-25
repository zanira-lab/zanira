// apps/api/src/security/account-gates/account-gates.guard.ts
import { CanActivate, ExecutionContext, Injectable, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthedRequest } from "../http/authed-request";
import { SEC_ACCOUNT_GATE } from "./account-gates.decorator";
import { GATE_POLICY, type GateName } from "./account-gates.policy";
import { IamRepo } from "../../auth/iam.repo";
import { VendorKycRepo } from "../../vendor-kyc/vendor-kyc.repo";

@Injectable()
export class AccountGatesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly iam: IamRepo,
    private readonly vendorKyc: VendorKycRepo,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const gate = this.reflector.getAllAndOverride<GateName>(SEC_ACCOUNT_GATE, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!gate) return true;

    const policy = GATE_POLICY[gate];
    if (!policy) throw new ForbiddenException("GATE_POLICY_MISSING");

    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.auth) throw new UnauthorizedException("NO_AUTH");

    const { userId, userType } = req.auth;

    if (!policy.allowedUserTypes.includes(userType)) throw new ForbiddenException("FORBIDDEN");

    // Load minimal user flags from IAM (single DB call)
    const u = await this.iam.findUserById(userId);
    if (!u) throw new UnauthorizedException("INVALID_SESSION");

    if (policy.requireActiveStatus && u.status !== "active") {
      throw new ForbiddenException("ACCOUNT_NOT_ACTIVE");
    }

    if (policy.emailVerified && !u.emailVerified) throw new ForbiddenException("EMAIL_NOT_VERIFIED");
    if (policy.phoneVerified && (!u.phoneVerified || !u.phoneE164)) throw new ForbiddenException("PHONE_NOT_VERIFIED");
    if (policy.mfaEnabled && !u.mfaEnabled) throw new ForbiddenException("MFA_REQUIRED");

    // vendor-specific
    if (policy.vendorKycApproved) {
      if (userType !== "vendor") throw new ForbiddenException("FORBIDDEN");
      const k = await this.vendorKyc.getLatestForUser(userId);
      if (!k || k.status !== "approved") throw new ForbiddenException("KYC_NOT_APPROVED");
    }

    return true;
  }
}
