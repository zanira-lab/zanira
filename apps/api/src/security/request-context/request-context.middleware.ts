// apps/api/src/security/request-context/request-context.middleware.ts
import { Injectable, NestMiddleware } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { Request, Response, NextFunction } from "express";
import { RequestContextService } from "./request-context.service";
import type { AuthedRequest } from "../http/authed-request";
import { reqIp, reqUa } from "../http/ip";

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(private readonly ctx: RequestContextService) {}

  use(req: Request, _res: Response, next: NextFunction) {
    // ✅ Cast through unknown to avoid TS2352 in strict mode
    const r = req as unknown as AuthedRequest;

    // Express: req.get(...)
    const incoming = req.get("x-request-id");
    const requestId = (incoming && incoming.trim()) || randomUUID();

    r.id = requestId;

    const ip = reqIp(r);
    const ua = reqUa(r);

    this.ctx.run({ requestId, ip, ua, auth: r.auth }, () => next());
  }
}
