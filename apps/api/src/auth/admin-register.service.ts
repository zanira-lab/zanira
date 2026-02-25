import { Injectable, ForbiddenException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { IamRepo } from "./iam.repo";
import { hashPassword } from "./password.service";

@Injectable()
export class AdminRegisterService {
  constructor(private readonly config: ConfigService, private readonly iam: IamRepo) {}

  private domains(): string[] {
    return (this.config.get<string>("ADMIN_EMAIL_DOMAINS") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  private normalizeName(s: string) {
    return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "");
  }

  async generateBusinessEmail(firstName: string, lastName: string, domain: string): Promise<string> {
    const allowed = this.domains();
    if (!allowed.includes(domain.toLowerCase())) throw new ForbiddenException("DOMAIN_NOT_ALLOWED");

    const base = `${this.normalizeName(firstName)}.${this.normalizeName(lastName)}`.replace(/\.+/g, ".");
    let email = `${base}@${domain}`.toLowerCase();

    // ensure unique
    for (let i = 0; i < 50; i++) {
      const exists = await this.iam.findUserByEmail(email);
      if (!exists) return email;
      email = `${base}${i + 2}@${domain}`.toLowerCase();
    }
    throw new ForbiddenException("EMAIL_GENERATION_FAILED");
  }

  async createAdmin(firstName: string, lastName: string, domain: string, tempPassword: string, phoneE164?: string) {
    const email = await this.generateBusinessEmail(firstName, lastName, domain);
    const passwordHash = await hashPassword(tempPassword);

    const u = await this.iam.createUser({
      email,
      userType: "admin",
      status: "active",
      passwordHash,
      phoneE164: phoneE164 ?? null,
    });

    await this.iam.audit("admin.created", u.id, { email, firstName, lastName });
    return { email };
  }
}
