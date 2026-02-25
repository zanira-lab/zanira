// apps/api/src/auth/admin-invite/admin-invite.repo.ts
import { Inject, Injectable } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { DB_IAM } from "../../db/db.tokens";

type InviteRow = {
  id: string;
  email: string;
  status: "pending" | "approved" | "rejected";
};

@Injectable()
export class AdminInviteRepo {
  constructor(@Inject(DB_IAM) public readonly db: Pool) {}

  async getApprovedInviteByEmail(email: string): Promise<InviteRow | null> {
    const r = await this.db.query(
      `select id, business_email as email, status
       from app.iam_admin_request
       where lower(business_email) = lower($1)
       limit 1`,
      [email],
    );
    const row = r.rows[0] as InviteRow | undefined;
    if (!row) return null;
    return row;
  }

  async setAdminTotp(args: { userId: string; totpSecretEnc: string }) {
    await this.db.query(
      `update app.iam_user
         set mfa_enabled = true,
             mfa_method = 'totp',
             totp_secret_enc = $2,
             updated_at = now()
       where id = $1 and user_type = 'admin'`,
      [args.userId, args.totpSecretEnc],
    );
  }

  async findAdminTotpSecretEnc(userId: string): Promise<string | null> {
    const r = await this.db.query(
      `select totp_secret_enc
         from app.iam_user
        where id = $1 and user_type = 'admin'
        limit 1`,
      [userId],
    );
    const row = r.rows[0] as { totp_secret_enc: string | null } | undefined;
    return row?.totp_secret_enc ?? null;
  }

  async audit(actorId: string, action: string, meta: any, client?: PoolClient) {
    const c = client ?? this.db;
    await (c as any).query(
      `insert into app.iam_audit_log(actor_id, action, meta)
       values ($1, $2, $3::jsonb)`,
      [actorId, action, JSON.stringify(meta ?? {})],
    );
  }
}
