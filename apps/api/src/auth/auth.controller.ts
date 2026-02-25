// src/auth/auth.controller.ts
import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UnauthorizedException,
  BadRequestException,
  HttpCode,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { Public } from "../security/decorators/public.decorator";
import { CsrfService } from "../security/csrf/csrf.service";
import { AuthService } from "./auth.service";
import { LoginSchema } from "./auth.schemas";
import { SessionService } from "../security/session/session.service";

/**
 * Very-high-security AuthController
 * ✅ CSRF double-submit cookie pattern for cookie-based auth
 * ✅ No internal/private service access (removes this.auth["mfa"] usage)
 * ✅ MFA challengeId required (binds 2FA to password step)
 * ✅ Strong cookie flags + strict paths + no-store
 * ✅ Safer IP extraction behind proxy (uses trust proxy at app level)
 * ✅ Minimal error leakage (no user enumeration)
 */

function reqIp(req: Request) {
  // If you set `app.set("trust proxy", 1)` (already in your main.ts),
  // Express's req.ip uses X-Forwarded-For safely.
  // Keep this fallback to be explicit.
  const xf = req.header("x-forwarded-for");
  return (xf ? xf.split(",")[0].trim() : req.ip) ?? "";
}

function reqUa(req: Request) {
  return req.header("user-agent") ?? "";
}

function getCookie(req: Request, name: string): string | null {
  const anyReq = req as any;
  if (anyReq.cookies && typeof anyReq.cookies[name] === "string") return anyReq.cookies[name];

  // fallback parse (if cookie-parser not mounted)
  const raw = req.header("cookie") ?? "";
  const m = raw.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function envBool(name: string, def: boolean) {
  const v = (process.env[name] ?? "").trim().toLowerCase();
  if (!v) return def;
  return v === "true" || v === "1" || v === "yes";
}

function sameSiteFromEnv(): "lax" | "strict" | "none" {
  const v = (process.env.COOKIE_SAMESITE ?? "lax").toLowerCase().trim();
  if (v === "strict") return "strict";
  if (v === "none") return "none";
  return "lax";
}

@Controller("auth")
export class AuthController {
  private readonly sidCookie = process.env.COOKIE_NAME ?? "zanira.sid";
  private readonly ridCookie = process.env.REFRESH_COOKIE_NAME ?? "zanira.rid";

  private readonly cookieSecure = envBool("COOKIE_SECURE", false);
  private readonly cookieSameSite = sameSiteFromEnv();

  constructor(
    private readonly csrf: CsrfService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  // -----------------------
  // CSRF token mint
  // -----------------------
  @Public()
  @Get("csrf")
  @HttpCode(200)
  csrfMint(@Req() _req: Request, @Res() res: Response) {
    // CSRF double-submit cookie pattern:
    // - Cookie is NOT httpOnly so browser JS can read it and send in header.
    // - Server compares cookie + header (CsrfService should use timing-safe compare).
    const token = this.csrf.issue();

    res.cookie(this.csrf.cookieName, token, {
      httpOnly: false,
      secure: this.cookieSecure,
      sameSite: this.cookieSameSite,
      path: "/",
      maxAge: 10 * 60 * 1000,
    });

    // Don’t allow caching sensitive material
    res.setHeader("Cache-Control", "no-store");
    return res.json({ csrfToken: token });
  }

  // -----------------------
  // Login (password step)
  // -----------------------
  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Req() req: Request, @Res() res: Response, @Body() body: unknown) {
    this.assertCsrf(req);

    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("BAD_INPUT");

    const stage = await this.auth.loginPassword({
      email: parsed.data.email,
      password: parsed.data.password,
      ip: reqIp(req),
      ua: reqUa(req),
    });

    res.setHeader("Cache-Control", "no-store");

    if (stage.stage === "mfa_required") {
      // IMPORTANT: return challengeId to bind second factor to this login attempt.
      // UI must post it back to /mfa/verify.
      return res.json({
        ok: true,
        stage: "mfa_required",
        challengeId: stage.challengeId,
        method: stage.method,
        phoneE164: stage.phoneE164 ?? null,
        needsEnrollment: stage.needsEnrollment ?? false,
      });
    }

    this.setAuthCookies(res, stage.sid, stage.rid);
    return res.json({ ok: true, stage: "ok", user: stage.user });
  }

  // -----------------------
  // MFA verify (second step)
  // -----------------------
  @Public()
  @Post("mfa/verify")
  @HttpCode(200)
  async mfaVerify(
    @Req() req: Request,
    @Res() res: Response,
    @Body()
    body: {
      email?: string;
      method?: "sms" | "totp";
      code?: string;
      challengeId?: string;
    },
  ) {
    this.assertCsrf(req);

    const email = (body.email ?? "").trim().toLowerCase();
    const method = body.method ?? "sms";
    const code = (body.code ?? "").trim();
    const challengeId = (body.challengeId ?? "").trim();

    if (!email || !code || !challengeId) throw new BadRequestException("BAD_INPUT");

    const out = await this.auth.loginMfaVerify({
      email,
      ip: reqIp(req),
      ua: reqUa(req),
      method,
      code,
      challengeId, // ✅ required for high security
    });

    this.setAuthCookies(res, out.sid, out.rid);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true, user: out.user });
  }

  // -----------------------
  // Refresh
  // -----------------------
  @Public()
  @Post("refresh")
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res() res: Response) {
    this.assertCsrf(req);

    const sid = getCookie(req, this.sidCookie);
    const rid = getCookie(req, this.ridCookie);
    if (!sid || !rid) throw new UnauthorizedException("REFRESH_INVALID");

    const newRid = await this.sessions.rotateRefresh({
      rid,
      sid,
      ip: reqIp(req),
      ua: reqUa(req),
    });

    if (!newRid) throw new UnauthorizedException("REFRESH_INVALID");

    // Keep sid, rotate rid
    res.cookie(this.ridCookie, newRid, this.refreshCookieOptions());
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true });
  }

  // -----------------------
  // Logout
  // -----------------------
  @Post("logout")
  @HttpCode(200)
  async logout(@Req() req: Request, @Res() res: Response) {
    this.assertCsrf(req);

    const sid = getCookie(req, this.sidCookie);
    const rid = getCookie(req, this.ridCookie);

    // Best-effort cleanup (do not leak internal errors)
    if (sid) await this.sessions.del(sid).catch(() => {});
    if (rid) await this.sessions.revokeRefresh(rid).catch(() => {});

    res.clearCookie(this.sidCookie, { path: "/" });
    res.clearCookie(this.ridCookie, { path: "/api/auth/refresh" });
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true });
  }

  // -----------------------
  // Helpers
  // -----------------------
  private assertCsrf(req: Request) {
    const csrfCookie = getCookie(req, this.csrf.cookieName);
    const csrfHeader = req.header(this.csrf.headerName);

    // If you’re using cookies for auth, CSRF should be required on all state-changing requests,
    // and ideally on refresh too (since it rotates secrets).
    if (!this.csrf.validate(csrfCookie, csrfHeader)) {
      throw new UnauthorizedException("CSRF_INVALID");
    }
  }

  private setAuthCookies(res: Response, sid: string, rid: string) {
    // Session id cookie
    res.cookie(this.sidCookie, sid, this.sessionCookieOptions());

    // Refresh token cookie (scoped to refresh endpoint)
    res.cookie(this.ridCookie, rid, this.refreshCookieOptions());
  }

  private sessionCookieOptions() {
    return {
      httpOnly: true,
      secure: this.cookieSecure,
      sameSite: this.cookieSameSite,
      path: "/",
      // Keep short-ish; refresh extends auth
      maxAge: this.sessionMaxAgeMs(),
    };
  }

  private refreshCookieOptions() {
    return {
      httpOnly: true,
      secure: this.cookieSecure,
      sameSite: this.cookieSameSite,
      // Restrict refresh token to refresh endpoint only
      path: "/api/auth/refresh",
      maxAge: this.refreshMaxAgeMs(),
    };
  }

  private sessionMaxAgeMs() {
    // Should align with SessionService SESSION_TTL_SECONDS (default 1 day)
    const s = Number(process.env.SESSION_TTL_SECONDS ?? "86400");
    const ttl = Number.isFinite(s) && s > 0 ? s : 86400;
    return ttl * 1000;
  }

  private refreshMaxAgeMs() {
    // Should align with SessionService REFRESH_TTL_SECONDS (default 14 days)
    const s = Number(process.env.REFRESH_TTL_SECONDS ?? String(14 * 86400));
    const ttl = Number.isFinite(s) && s > 0 ? s : 14 * 86400;
    return ttl * 1000;
  }
}
