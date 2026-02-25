import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";

function must(config: ConfigService, key: string): string {
  const v = (config.get<string>(key) ?? "").trim();
  if (!v) throw new Error(`Missing ${key}`);
  return v;
}

@Injectable()
export class CsrfService {
  readonly cookieName: string;
  readonly headerName: string;
  private readonly secret: string;

  constructor(private readonly config: ConfigService) {
    this.secret = must(config, "CSRF_SECRET"); // ✅ required in env
    this.cookieName = (config.get<string>("CSRF_COOKIE_NAME") ?? "zanira.csrf").trim();
    this.headerName = (config.get<string>("CSRF_HEADER_NAME") ?? "x-csrf-token").trim().toLowerCase();
  }

  issue(): string {
    const nonce = randomBytes(24).toString("base64url");
    const sig = createHmac("sha256", this.secret).update(nonce).digest("base64url");
    return `${nonce}.${sig}`;
  }

  validate(cookieToken?: string | null, headerToken?: string | null): boolean {
    if (!cookieToken || !headerToken) return false;
    if (cookieToken !== headerToken) return false;

    const [nonce, sig] = cookieToken.split(".");
    if (!nonce || !sig) return false;

    const expected = createHmac("sha256", this.secret).update(nonce).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}
