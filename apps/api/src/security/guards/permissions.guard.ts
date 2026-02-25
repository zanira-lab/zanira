import { CanActivate, ExecutionContext, Injectable, ForbiddenException, Inject } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { Pool } from "pg";

import { SEC_PUBLIC, SEC_PERMS } from "../security.constants";
import type { PermissionCode } from "../rbac/permissions";
import { DB_IAM } from "../../db/db.tokens";
import { RedisService } from "../redis/redis.service";

type UserType = "admin" | "vendor" | "customer";

type Authed = Request & {
  auth?: {
    userId: string;
    userType: UserType;
    tokenVersion: number;
    roleVersion?: number; // OPTIONAL if you attach it; otherwise fetched lazily
  };
};

type CachedPerms = {
  v: 1;
  userId: string;
  tokenVersion: number;
  roleVersion: number;
  perms: string[];
  cachedAt: number;
};

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB_IAM) private readonly db: Pool,
    private readonly redis: RedisService,
  ) {}

  private cacheTtlSeconds(): number {
    const n = Number(process.env.PERM_CACHE_TTL_SECONDS ?? "60");
    return Number.isFinite(n) && n >= 5 && n <= 600 ? n : 60;
  }

  private cacheKey(userId: string, tokenVersion: number, roleVersion: number) {
    const u = this.redis.hashKeyPart(userId);
    return `perm:v1:${u}:tv:${tokenVersion}:rv:${roleVersion}`;
  }

  private adminOnly(): boolean {
    return (process.env.RBAC_ADMIN_ONLY ?? "true").toLowerCase() !== "false";
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    // Skip public routes
    const isPublic = this.reflector.getAllAndOverride<boolean>(SEC_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<PermissionCode[]>(SEC_PERMS, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = ctx.switchToHttp().getRequest<Authed>();
    const auth = req.auth;
    if (!auth?.userId || !auth?.userType) throw new ForbiddenException("AUTH_REQUIRED");

    if (this.adminOnly() && auth.userType !== "admin") throw new ForbiddenException("FORBIDDEN");

    const tokenVersion = Number.isFinite(auth.tokenVersion) ? auth.tokenVersion : 0;

    // Fetch roleVersion (from req if present; else from DB)
    let roleVersion = Number.isFinite(auth.roleVersion as any) ? Number(auth.roleVersion) : NaN;
    if (!Number.isFinite(roleVersion)) {
      const rv = await this.db.query<{ role_version: number }>(
        `select role_version from app.iam_user where id = $1 limit 1`,
        [auth.userId],
      );
      roleVersion = rv.rows[0]?.role_version ?? 0;
    }

    // Cache check
    const key = this.cacheKey(auth.userId, tokenVersion, roleVersion);
    const cached = await this.redis.getJson<CachedPerms>(key);

    if (cached?.v === 1) {
      const have = new Set(cached.perms);
      const ok = required.every((p) => have.has(p));
      if (!ok) throw new ForbiddenException("MISSING_PERMISSION");
      return true;
    }

    // DB check: fetch ONLY required permissions
    const r = await this.db.query<{ code: string }>(
      `
      select distinct p.code
      from app.iam_user_role ur
      join app.iam_role_permission rp on rp.role_id = ur.role_id
      join app.iam_permission p on p.id = rp.permission_id
      where ur.user_id = $1
        and ur.revoked_at is null
        and p.code = any($2::text[])
      `,
      [auth.userId, required],
    );

    const have = new Set(r.rows.map((x) => x.code));
    const ok = required.every((p) => have.has(p));
    if (!ok) throw new ForbiddenException("MISSING_PERMISSION");

    // Cache minimal perms for this check
    const payload: CachedPerms = {
      v: 1,
      userId: auth.userId,
      tokenVersion,
      roleVersion,
      perms: Array.from(have),
      cachedAt: Date.now(),
    };
    await this.redis.setJson(key, payload, this.cacheTtlSeconds());

    return true;
  }
}
