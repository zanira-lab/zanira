// apps/api/src/vendor/guards/vendor-only.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";

/**
 * VendorOnlyGuard (production-ready)
 *
 * ✅ Requires authenticated request (req.auth must exist)
 * ✅ Requires userType === "vendor"
 * ✅ Fails closed
 *
 * Note:
 * - We do NOT require vendorId in the session.
 * - Vendor identity is derived from vendorops DB via owner_user_id = req.auth.userId.
 */
@Injectable()
export class VendorOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();

    const auth = (req as any).auth;
    if (!auth || !auth.userId) {
      throw new UnauthorizedException("Authentication required");
    }

    const userType = String(auth.userType ?? "").toLowerCase();
    if (userType !== "vendor") {
      throw new ForbiddenException("Vendor access only");
    }

    return true;
  }
}