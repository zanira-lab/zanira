// apps/api/src/auth/admin-invite/admin-invite.controller.ts
import { BadRequestException, Body, Controller, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AdminInviteService } from "./admin-invite.service";
import { AdminInviteCompleteSchema, AdminInviteStartSchema } from "./admin-invite.schemas";
import { SessionGuard } from "../../security/guards/session.guard";

type AuthedRequest = Request & {
  auth?: { userId: string; userType: "admin" | "vendor" | "customer" };
};

@Controller("auth/admin-invite")
export class AdminInviteController {
  constructor(private readonly svc: AdminInviteService) {}

  /**
   * POST /auth/admin-invite/start
   * Body: { email }
   * Returns token + totpSecret (only if invite is approved).
   */
  @Post("start")
  async start(@Body() body: any) {
    const parsed = AdminInviteStartSchema.safeParse(body ?? {});
    if (!parsed.success) return { ok: false, error: "BAD_BODY" };

    const out = await this.svc.start({ email: parsed.data.email });
    return { ok: true, data: out };
  }

  /**
   * POST /auth/admin-invite/complete
   * Requires admin session (your platform choice).
   * Body: { token, password, totpCode }
   */
  @Post("complete")
  @UseGuards(SessionGuard)
  async complete(@Req() req: AuthedRequest, @Body() body: any) {
    if (!req.auth) throw new BadRequestException("NO_AUTH");
    if (req.auth.userType !== "admin") throw new BadRequestException("ONLY_ADMIN");

    const parsed = AdminInviteCompleteSchema.safeParse(body ?? {});
    if (!parsed.success) return { ok: false, error: "BAD_BODY" };

    const out = await this.svc.complete({
      token: parsed.data.token,
      password: parsed.data.password,
      totpCode: parsed.data.totpCode,
      userId: req.auth.userId,
    });

    return { ok: true, data: out };
  }
}
