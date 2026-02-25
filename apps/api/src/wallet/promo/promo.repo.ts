import { Injectable, Inject } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_WALLET } from "../../db/db.tokens";
import type { PromoCode, PromoCodeStatus } from "./promo.types";

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function toIsoOrNull(v: unknown): string | null {
  const s = safeStr(v, 64);
  if (!s) return null;
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString();
}

function clampInt(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined) return null;
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}

function safeJson(v: unknown): any {
  if (v === undefined || v === null) return null;
  // pg will jsonb stringify objects/arrays fine
  return v;
}

@Injectable()
export class WalletPromoRepo {
  constructor(@Inject(DB_WALLET) private readonly db: Pool) {}

  async getPromoByCode(code: string, client?: PoolClient): Promise<PromoCode | null> {
    const c = client ?? this.db;
    const q = await c.query(
      `select
         id,
         code,
         currency,
         amount_minor::text as "amountMinor",
         status,
         starts_at as "startsAt",
         expires_at as "expiresAt",
         max_total_uses as "maxTotalUses",
         max_uses_per_user as "maxUsesPerUser",
         min_order_total_minor::text as "minOrderTotalMinor",
         requires_first_order as "requiresFirstOrder",
         eligible_user_ids as "eligibleUserIds",
         conditions_json as "conditionsJson",
         void_reason as "voidReason",
         created_at as "createdAt",
         updated_at as "updatedAt"
       from wallet.promo_codes
       where code = upper($1)`,
      [code],
    );

    return q.rowCount ? (q.rows[0] as any) : null;
  }

  async adminCreateOrUpdatePromo(
    input: {
      code: string;
      amountMinor: string; // bigint as string
      startsAt?: string | null;
      expiresAt?: string | null;
      maxTotalUses?: number | null;
      maxUsesPerUser?: number | null;
      minOrderTotalMinor?: string | null; // bigint as string
      requiresFirstOrder?: boolean | null;
      eligibleUserIds?: string[] | null;
      conditionsJson?: any;
      adminId: string;
    },
    client?: PoolClient,
  ): Promise<string> {
    const c = client ?? this.db;

    const code = safeStr(input.code, 32).toUpperCase();
    if (!code) throw new Error("invalid code");

    // money fields: keep as string but validate numeric-ish
    const amountMinor = safeStr(input.amountMinor, 32);
    if (!amountMinor || !/^-?\d+$/.test(amountMinor)) throw new Error("invalid amountMinor");

    const startsAt = toIsoOrNull(input.startsAt);
    const expiresAt = toIsoOrNull(input.expiresAt);

    // optional ints
    const maxTotalUses = clampInt(input.maxTotalUses, 0, 2_000_000_000);
    const maxUsesPerUser = clampInt(input.maxUsesPerUser, 0, 2_000_000_000);

    const minOrderTotalMinorRaw = input.minOrderTotalMinor ?? null;
    const minOrderTotalMinor =
      minOrderTotalMinorRaw === null
        ? null
        : (() => {
            const s = safeStr(minOrderTotalMinorRaw, 32);
            if (!s) return null;
            if (!/^-?\d+$/.test(s)) throw new Error("invalid minOrderTotalMinor");
            return s;
          })();

    // boolean: allow null/undefined to mean false (consistent with SQL coalesce)
    const requiresFirstOrder = Boolean(input.requiresFirstOrder ?? false);

    // arrays: accept null, or sanitize to upper-bounded list
    const eligibleUserIds =
      input.eligibleUserIds && Array.isArray(input.eligibleUserIds)
        ? input.eligibleUserIds
            .map((x) => safeStr(x, 140))
            .filter(Boolean)
            .slice(0, 5_000)
        : null;

    // json: accept null
    const conditionsJson = safeJson(input.conditionsJson);

    const adminId = safeStr(input.adminId, 140);
    if (!adminId) throw new Error("invalid adminId");

    const q = await c.query(
      `insert into wallet.promo_codes(
         code,currency,amount_minor,status,
         starts_at,expires_at,
         max_total_uses,max_uses_per_user,
         min_order_total_minor,requires_first_order,
         eligible_user_ids,conditions_json,
         created_by,updated_by
       )
       values (
         $1,'XOF',$2::bigint,'ACTIVE',
         $3::timestamptz,$4::timestamptz,
         $5::int,$6::int,
         $7::bigint,$8::boolean,
         $9::text[],$10::jsonb,
         $11,$11
       )
       on conflict (code) do update
         set amount_minor=excluded.amount_minor,
             starts_at=excluded.starts_at,
             expires_at=excluded.expires_at,
             max_total_uses=excluded.max_total_uses,
             max_uses_per_user=excluded.max_uses_per_user,
             min_order_total_minor=excluded.min_order_total_minor,
             requires_first_order=excluded.requires_first_order,
             eligible_user_ids=excluded.eligible_user_ids,
             conditions_json=excluded.conditions_json,
             updated_by=excluded.updated_by,
             updated_at=now()
       returning id`,
      [
        code,
        amountMinor,
        startsAt,
        expiresAt,
        maxTotalUses,
        maxUsesPerUser,
        minOrderTotalMinor,
        requiresFirstOrder,
        eligibleUserIds,
        conditionsJson,
        adminId,
      ],
    );

    return q.rows[0].id as string;
  }

  async adminVoidPromo(
    code: string,
    adminId: string,
    reason: string,
    client?: PoolClient,
  ): Promise<number> {
    const c = client ?? this.db;

    const q = await c.query(
      `update wallet.promo_codes
       set status='VOIDED',
           void_reason=left($3,200),
           updated_by=$2,
           updated_at=now()
       where code=upper($1) and status <> 'VOIDED'`,
      [code, safeStr(adminId, 140), safeStr(reason, 200)],
    );

    // pg rowCount can be null
    return q.rowCount ?? 0;
  }

  async adminListPromos(
    limit: number,
    offset: number,
    status?: PromoCodeStatus | null,
  ): Promise<PromoCode[]> {
    const lim = Math.max(1, Math.min(limit, 200));
    const off = Math.max(0, offset);

    const params: any[] = [lim, off];
    let where = "";

    if (status) {
      where = "where status = $3";
      params.push(status);
    }

    const q = await this.db.query(
      `select
         id, code, currency, amount_minor::text as "amountMinor", status,
         starts_at as "startsAt", expires_at as "expiresAt",
         max_total_uses as "maxTotalUses", max_uses_per_user as "maxUsesPerUser",
         min_order_total_minor::text as "minOrderTotalMinor",
         requires_first_order as "requiresFirstOrder",
         eligible_user_ids as "eligibleUserIds",
         conditions_json as "conditionsJson",
         void_reason as "voidReason",
         created_at as "createdAt", updated_at as "updatedAt"
       from wallet.promo_codes
       ${where}
       order by created_at desc
       limit $1 offset $2`,
      params,
    );

    return q.rows as any;
  }
}