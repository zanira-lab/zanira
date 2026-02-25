// apps/api/src/customer/guards/customer-only.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import type { Request } from "express";

/**
 * ✅ Requires SessionGuard to have already authenticated the request.
 * ✅ Ensures this route is only accessible to customer users.
 *
 * IMPORTANT:
 * - Your SessionGuard likely sets req.user = { id, userType, ... }.
 * - This guard hard-fails if userType is missing or not "customer".
 */
@Injectable()
export class CustomerOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    const u = (req as any).user;

    const userType = String(u?.userType ?? u?.type ?? "").toLowerCase();
    if (!userType) throw new ForbiddenException("missing user type");

    if (userType !== "customer") {
      throw new ForbiddenException("customer only");
    }

    // Optional: enforce presence of user id
    const id = String(u?.id ?? u?.customerId ?? u?.customer_id ?? "").trim();
    if (!id) throw new ForbiddenException("missing customer identity");

    return true;
  }
}
