import { Body, Controller, Post } from "@nestjs/common";
import { AdminRegisterService } from "./admin-register.service";

// TODO: protect with SUPER_ADMIN guard/permission
@Controller("admin/auth")
export class AdminRegisterController {
  constructor(private readonly reg: AdminRegisterService) {}

  @Post("create-admin")
  async create(@Body() body: any) {
    const firstName = String(body.firstName ?? "").trim();
    const lastName = String(body.lastName ?? "").trim();
    const domain = String(body.domain ?? "zanira.com").trim();
    const tempPassword = String(body.tempPassword ?? "").trim();
    const phoneE164 = body.phoneE164 ? String(body.phoneE164) : undefined;

    if (!firstName || !lastName || tempPassword.length < 12) return { ok: false, error: "BAD_INPUT" };

    const out = await this.reg.createAdmin(firstName, lastName, domain, tempPassword, phoneE164);
    return { ok: true, email: out.email };
  }
}
