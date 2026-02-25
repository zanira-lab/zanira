// apps/api/src/security/step-up/step-up.controller.ts
import { Body, Controller, Post, Req, UseGuards, BadRequestException, ForbiddenException } from "@nestjs/common";
import type { Request } from "express";
import { SessionGuard } from "../guards/session.guard";
import type { AuthedRequest } from "../http/authed-request";
import { reqIp, reqUa } from "../http/ip";
import { StepUpService } from "./step-up.service";
import type { StepUpScope } from "./step-up.constants";

function normStr(v: unknown, max = 200) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

@Controller("auth/step-up")
@UseGuards(SessionGuard)
export class StepUpController {
  constructor(private readonly svc: StepUpService) {}

  @Post("start")
  async start(@Req() req: AuthedRequest & Request, @Body() body: any) {
    if (!req.auth) throw new BadRequestException("NO_AUTH");

    // Only admin/vendor can step-up
    if (req.auth.userType !== "admin" && req.auth.userType !== "vendor") {
      throw new ForbiddenException("STEP_UP_FORBIDDEN");
    }

    const scope = normStr(body?.scope, 64) as StepUpScope;

    // Strict allowlist
    if (scope !== "ADMIN_SENSITIVE" && scope !== "VENDOR_SENSITIVE") {
      throw new BadRequestException("BAD_SCOPE");
    }

    return this.svc.start({
      sid: req.auth.sid,
      userId: req.auth.userId,
      userType: req.auth.userType,
      scope,
      ip: reqIp(req),
      ua: reqUa(req),
    });
  }

  @Post("verify")
  async verify(@Req() req: AuthedRequest & Request, @Body() body: any) {
    if (!req.auth) throw new BadRequestException("NO_AUTH");

    const challengeId = normStr(body?.challengeId, 128);
    const code = normStr(body?.code, 64);

    if (!challengeId || !code) throw new BadRequestException("BAD_INPUT");

    return this.svc.verify({
      sid: req.auth.sid,
      userId: req.auth.userId,
      userType: req.auth.userType,
      challengeId,
      code,
      ip: reqIp(req),
      ua: reqUa(req),
    });
  }
}
