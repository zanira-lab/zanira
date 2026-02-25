import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Observable } from "rxjs";
import { catchError, tap } from "rxjs/operators";
import { AuditService } from "./audit.service";

function nowMs() {
  return Date.now();
}

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}

function getIp(req: Request) {
  // If you’re behind a proxy, set app.set('trust proxy', 1) in main.ts
  return safeStr((req.headers["x-forwarded-for"] as string) ?? req.ip, 128);
}

function getUa(req: Request) {
  return safeStr(req.headers["user-agent"], 512);
}

function getRoute(req: Request) {
  // Avoid logging full URL with query strings that might include sensitive data.
  return safeStr(req.baseUrl + (req.route?.path ?? req.path ?? ""), 256);
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    const http = ctx.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const start = nowMs();

    // If your auth layer attaches user, use it; otherwise remain null/system
    const user: any = (req as any).user ?? null;

    const actorId = user?.id ? String(user.id) : null;
    const actorType = user?.userType ? String(user.userType) : "system";

    const ip = getIp(req);
    const ua = getUa(req);

    const method = safeStr(req.method, 16);
    const route = getRoute(req);

    return next.handle().pipe(
      tap(() => {
        const ms = nowMs() - start;
        const status = res.statusCode;

        // Best-effort audit. Never block request on audit failure.
        this.audit
          .write({
            actorId,
            actorType: actorType as any,
            action: "http.request",
            targetType: "route",
            targetId: route ?? null,
            ip,
            ua,
            meta: {
              method,
              route,
              status,
              ms,
            },
          })
          .catch(() => undefined);
      }),
      catchError((err) => {
        const ms = nowMs() - start;
        const status = (err as any)?.status ?? 500;

        this.audit
          .write({
            actorId,
            actorType: actorType as any,
            action: "http.request.error",
            targetType: "route",
            targetId: route ?? null,
            ip,
            ua,
            meta: {
              method,
              route,
              status,
              ms,
              // Never log stack/body. Keep only class name/message code if present.
              error: {
                name: safeStr((err as any)?.name, 80),
                message: safeStr((err as any)?.message, 160),
              },
            },
          })
          .catch(() => undefined);

        throw err;
      }),
    );
  }
}
