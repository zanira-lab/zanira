import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

/**
 * High-safety internal auth guard.
 *
 * Use for system-to-system events (e.g. orders service -> wallet rewards).
 *
 * Requires header: x-internal-token: <token>
 * Token source: process.env.INTERNAL_WEBHOOK_TOKEN
 */
@Injectable()
export class InternalAuthGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const token = String(req?.headers?.["x-internal-token"] ?? "").trim();
    const expected = String(process.env.INTERNAL_WEBHOOK_TOKEN ?? "").trim();

    if (!expected) {
      // Fail-closed if not configured.
      throw new UnauthorizedException("internal token not configured");
    }
    if (!token || token.length < 16) {
      throw new UnauthorizedException("missing internal token");
    }

    // Constant-time-ish compare (good enough for header tokens)
    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    if (a.length !== b.length) throw new UnauthorizedException("invalid internal token");
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    if (diff !== 0) throw new UnauthorizedException("invalid internal token");

    return true;
  }
}
