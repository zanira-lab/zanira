// apps/api/src/auth/iam.repo.ts
import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "pg";
import { DB_IAM } from "../db/db.tokens";

export type UserType = "admin" | "vendor" | "customer";
export type AccountStatus = "active" | "suspended" | "frozen" | "pending_kyc";
export type MfaMethod = "totp" | "sms";

export type IamUserPublic = {
  id: string;
  email: string;
  userType: UserType;
  status: AccountStatus;
  tokenVersion: number;
  emailVerified: boolean;
  phoneVerified: boolean;
  mfaEnabled: boolean;
  mfaMethod: MfaMethod | null;
  phoneE164: string | null;
  createdAt: string;
  updatedAt: string;
};

export type IamUserAuth = IamUserPublic & {
  passwordHash: string;
  totpSecretEnc: string | null;
};

function normalizeEmail(email: string) {
  return String(email ?? "").trim().toLowerCase();
}
function assertEmailLike(email: string) {
  if (!email || email.length > 254 || !email.includes("@")) throw new Error("INVALID_EMAIL");
}

@Injectable()
export class IamRepo {
  constructor(@Inject(DB_IAM) private readonly db: Pool) {}

  async findUserByEmail(email: string): Promise<IamUserPublic | null> {
    const e = normalizeEmail(email);
    assertEmailLike(e);
    const r = await this.db.query<IamUserPublic>(
      `select
        id,
        email,
        user_type as "userType",
        status,
        token_version as "tokenVersion",
        email_verified as "emailVerified",
        phone_verified as "phoneVerified",
        mfa_enabled as "mfaEnabled",
        mfa_method as "mfaMethod",
        phone_e164 as "phoneE164",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from app.iam_user
      where email=$1
      limit 1`,
      [e],
    );
    return r.rows[0] ?? null;
  }

  async findUserForAuthByEmail(email: string): Promise<IamUserAuth | null> {
    const e = normalizeEmail(email);
    assertEmailLike(e);
    const r = await this.db.query<IamUserAuth>(
      `select
        id,
        email,
        user_type as "userType",
        status,
        token_version as "tokenVersion",
        password_hash as "passwordHash",
        totp_secret_enc as "totpSecretEnc",
        email_verified as "emailVerified",
        phone_verified as "phoneVerified",
        mfa_enabled as "mfaEnabled",
        mfa_method as "mfaMethod",
        phone_e164 as "phoneE164",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from app.iam_user
      where email=$1
      limit 1`,
      [e],
    );
    return r.rows[0] ?? null;
  }

  async findUserForAuthById(userId: string): Promise<IamUserAuth | null> {
    const r = await this.db.query<IamUserAuth>(
      `select
        id,
        email,
        user_type as "userType",
        status,
        token_version as "tokenVersion",
        password_hash as "passwordHash",
        totp_secret_enc as "totpSecretEnc",
        email_verified as "emailVerified",
        phone_verified as "phoneVerified",
        mfa_enabled as "mfaEnabled",
        mfa_method as "mfaMethod",
        phone_e164 as "phoneE164",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from app.iam_user
      where id=$1
      limit 1`,
      [userId],
    );
    return r.rows[0] ?? null;
  }


    async getUserForMfaEnrollById(userId: string): Promise<{
    id: string;
    email: string;
    userType: UserType;
    status: AccountStatus;
    emailVerified: boolean;
    phoneVerified: boolean;
    phoneE164: string | null;
    mfaEnabled: boolean;
    mfaMethod: MfaMethod | null;
    totpSecretEnc: string | null;
  } | null> {
    const r = await this.db.query(
      `
      select
        id,
        email,
        user_type       as "userType",
        status,
        email_verified  as "emailVerified",
        phone_verified  as "phoneVerified",
        phone_e164      as "phoneE164",
        mfa_enabled     as "mfaEnabled",
        mfa_method      as "mfaMethod",
        totp_secret_enc as "totpSecretEnc"
      from app.iam_user
      where id = $1
      limit 1
      `,
      [userId],
    );

    return (r.rows[0] as any) ?? null;
  }


  /**
   * Public view by userId (no secrets).
   * Used by SessionGuard / AccountGates / StepUp start checks.
   */
  async findUserById(userId: string): Promise<IamUserPublic | null> {
    const id = String(userId ?? "").trim();
    if (!id) return null;

    const r = await this.db.query<IamUserPublic>(
      `select
        id,
        email,
        user_type as "userType",
        status,
        token_version as "tokenVersion",
        email_verified as "emailVerified",
        phone_verified as "phoneVerified",
        mfa_enabled as "mfaEnabled",
        mfa_method as "mfaMethod",
        phone_e164 as "phoneE164",
        created_at as "createdAt",
        updated_at as "updatedAt"
      from app.iam_user
      where id=$1
      limit 1`,
      [id],
    );

    return r.rows[0] ?? null;
  }

  /**
   * Minimal auth-only view by userId (for TOTP verification).
   * Used by StepUpService.verify() TOTP path.
   */
  async findUserAuthById(userId: string): Promise<Pick<IamUserAuth, "id" | "totpSecretEnc" | "mfaEnabled"> | null> {
    const id = String(userId ?? "").trim();
    if (!id) return null;

    const r = await this.db.query<Pick<IamUserAuth, "id" | "totpSecretEnc" | "mfaEnabled">>(
      `select
        id,
        totp_secret_enc as "totpSecretEnc",
        mfa_enabled as "mfaEnabled"
      from app.iam_user
      where id=$1
      limit 1`,
      [id],
    );

    return r.rows[0] ?? null;
  }




  async createUser(args: {
    email: string;
    userType: UserType;
    status: "active" | "pending_kyc";
    passwordHash: string;
    phoneE164?: string | null;
  }) {
    const e = normalizeEmail(args.email);
    assertEmailLike(e);
    const r = await this.db.query<{ id: string }>(
      `insert into app.iam_user (email,user_type,status,password_hash,phone_e164)
       values ($1,$2,$3,$4,$5)
       returning id`,
      [e, args.userType, args.status, args.passwordHash, args.phoneE164 ?? null],
    );
    return { id: r.rows[0]!.id };
  }

  async setEmailVerified(userId: string) {
    await this.db.query(
      `update app.iam_user
       set email_verified=true, email_verified_at=now(), updated_at=now()
       where id=$1`,
      [userId],
    );
  }

  async setPhoneVerified(userId: string, phoneE164: string) {
    const p = String(phoneE164 ?? "").trim();
    if (!/^\+[1-9]\d{7,14}$/.test(p)) throw new Error("PHONE_INVALID");
    await this.db.query(
      `update app.iam_user
       set phone_verified=true, phone_verified_at=now(), phone_e164=$2, updated_at=now()
       where id=$1`,
      [userId, p],
    );
  }

  async setMfa(userId: string, method: MfaMethod, totpSecretEnc?: string | null) {
    await this.db.query(
      `update app.iam_user
       set mfa_enabled=true, mfa_method=$2, totp_secret_enc=$3, updated_at=now()
       where id=$1`,
      [userId, method, totpSecretEnc ?? null],
    );
  }

  async audit(action: string, actorId: string | null, meta: unknown) {
    await this.db.query(
      `insert into app.iam_audit_log(actor_id, action, meta) values ($1,$2,$3::jsonb)`,
      [actorId, action, JSON.stringify(meta ?? {})],
    );
  }
}
