// apps/api/prisma/seed-iam.ts
//
// Production-ready, high-security IAM seed (idempotent)
//
// ✅ Seeds: roles, permissions, role-permission mapping
// ✅ Optionally grants SUPER_ADMIN to an existing user (by email)
// ✅ Append-only audit log entry
// ✅ Defensive checks (required tables, required env, strict normalization)
// ✅ Uses parameterized SQL only
//
// Run:
//   pnpm --filter api exec ts-node prisma/seed-iam.ts
// or add script in apps/api/package.json:
//   "seed:iam": "ts-node prisma/seed-iam.ts"

import "dotenv/config";
import crypto from "crypto";
import { Pool, type PoolClient } from "pg";
import { PERM } from "../security/rbac/permissions";

// ------------------------
// Env + helpers
// ------------------------

function mustEnv(name: string): string {
  const v = (process.env[name] ?? "").trim();
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

function optionalEnv(name: string): string | null {
  const v = (process.env[name] ?? "").trim();
  return v ? v : null;
}

function normEmail(s: string) {
  return s.trim().toLowerCase();
}

function envNum(name: string, def: number) {
  const raw = (process.env[name] ?? "").trim();
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : def;
}

function nowIso() {
  return new Date().toISOString();
}

type RoleName =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "FINANCE_ADMIN"
  | "VENDOR"
  | "CUSTOMER"
  | "SUPPORT"
  | "RISK_REVIEW";

type SeedRole = {
  name: RoleName;
  // permissions as PERM values (strings)
  perms: string[];
};

function uniq<T>(arr: T[]) {
  return Array.from(new Set(arr));
}

async function tableExists(client: PoolClient, schema: string, table: string): Promise<boolean> {
  const r = await client.query<{ ok: boolean }>(
    `select exists(
       select 1
       from information_schema.tables
       where table_schema = $1
         and table_name = $2
     ) as ok`,
    [schema, table],
  );
  return Boolean(r.rows[0]?.ok);
}

async function mustHaveTables(client: PoolClient) {
  // You showed these exist in app schema:
  // iam_user, iam_role, iam_permission, iam_role_permission, iam_user_role, iam_audit_log
  const required = [
    ["app", "iam_user"],
    ["app", "iam_role"],
    ["app", "iam_permission"],
    ["app", "iam_role_permission"],
    ["app", "iam_user_role"],
    ["app", "iam_audit_log"],
  ] as const;

  const missing: string[] = [];
  for (const [schema, table] of required) {
    const ok = await tableExists(client, schema, table);
    if (!ok) missing.push(`${schema}.${table}`);
  }
  if (missing.length) {
    throw new Error(
      `IAM seed cannot run: missing required tables: ${missing.join(", ")}. Run SQL migrations first.`,
    );
  }
}

function buildSeedPlan(): SeedRole[] {
  // Keep roles minimal + principle of least privilege.
  // Adjust mappings as you add features.
  //
  // NOTE: We reference PERM.* if it exists; fallback to safe strings if you later rename.
  // If some PERM values don't exist in your code yet, remove them from the plan.
  const P = PERM as Record<string, string>;

  const must = (...codes: (string | undefined)[]) => codes.filter((c): c is string => !!c);

  // Common permission buckets (examples; align with your PERM file)
  const walletReadSelf = P.WALLET_READ_SELF;
  const walletSpendSelf = P.WALLET_SPEND_SELF;
  const walletTopupSelf = P.WALLET_TOPUP_SELF;

  const ledgerRead = P.LEDGER_READ ?? "LEDGER_READ";
  const ledgerWrite = P.LEDGER_WRITE ?? "LEDGER_WRITE";

  const vendorKycRead = P.VENDOR_KYC_READ ?? "VENDOR_KYC_READ";
  const vendorKycDecide = P.VENDOR_KYC_DECIDE ?? "VENDOR_KYC_DECIDE";

  const adminManage = P.ADMIN_MANAGE ?? "ADMIN_MANAGE";
  const roleManage = P.IAM_ROLE_MANAGE ?? "IAM_ROLE_MANAGE";
  const permManage = P.IAM_PERMISSION_MANAGE ?? "IAM_PERMISSION_MANAGE";

  const financeOps = P.FINANCE_OPS ?? "FINANCE_OPS";
  const refunds = P.REFUND_MANAGE ?? "REFUND_MANAGE";

  // Seed plan
  const roles: SeedRole[] = [
    {
      name: "SUPER_ADMIN",
      perms: must(
        // IAM & org
        adminManage,
        roleManage,
        permManage,
        // Finance
        financeOps,
        refunds,
        // Vendor KYC
        vendorKycRead,
        vendorKycDecide,
        // Ledger
        ledgerRead,
        ledgerWrite,
        // Wallet
        walletReadSelf,
        walletTopupSelf,
        walletSpendSelf,
      ),
    },
    {
      name: "ADMIN",
      perms: must(
        adminManage,
        vendorKycRead,
        // (Admin can review but not decide)
      ),
    },
    {
      name: "FINANCE_ADMIN",
      perms: must(financeOps, refunds, ledgerRead, ledgerWrite),
    },
    {
      name: "RISK_REVIEW",
      perms: must(vendorKycRead, vendorKycDecide),
    },
    {
      name: "SUPPORT",
      perms: must(
        vendorKycRead,
        // add read-only customer support perms here
      ),
    },
    {
      name: "VENDOR",
      perms: must(
        // vendor self actions go here
      ),
    },
    {
      name: "CUSTOMER",
      perms: must(walletReadSelf, walletTopupSelf, walletSpendSelf),
    },
  ];

  // Remove empty perms and dedupe
  return roles.map((r) => ({ ...r, perms: uniq(r.perms) }));
}

// ------------------------
// SQL helpers (idempotent)
// ------------------------

async function upsertPermission(client: PoolClient, code: string): Promise<string> {
  // Permission ID is UUID, stable by code (unique constraint on code)
  const id = crypto.randomUUID();
  const r = await client.query<{ id: string }>(
    `insert into app.iam_permission(id, code)
     values ($1, $2)
     on conflict (code) do update set code = excluded.code
     returning id`,
    [id, code],
  );
  return r.rows[0]!.id;
}

async function upsertRole(client: PoolClient, name: RoleName): Promise<string> {
  const id = crypto.randomUUID();
  const r = await client.query<{ id: string }>(
    `insert into app.iam_role(id, name)
     values ($1, $2)
     on conflict (name) do update set name = excluded.name
     returning id`,
    [id, name],
  );
  return r.rows[0]!.id;
}

async function ensureRolePermission(
  client: PoolClient,
  roleId: string,
  permId: string,
): Promise<void> {
  await client.query(
    `insert into app.iam_role_permission(role_id, permission_id)
     values ($1, $2)
     on conflict do nothing`,
    [roleId, permId],
  );
}

async function findUserIdByEmail(client: PoolClient, email: string): Promise<string | null> {
  const r = await client.query<{ id: string }>(
    `select id
       from app.iam_user
      where lower(email) = $1
      limit 1`,
    [email],
  );
  return r.rows[0]?.id ?? null;
}

async function ensureUserRole(client: PoolClient, userId: string, roleId: string): Promise<void> {
  await client.query(
    `insert into app.iam_user_role(user_id, role_id)
     values ($1, $2)
     on conflict do nothing`,
    [userId, roleId],
  );
}

async function audit(
  client: PoolClient,
  actorId: string | null,
  action: string,
  meta: Record<string, unknown>,
): Promise<void> {
  // Append-only insert; relies on your table constraints (recommended: no update/delete)
  await client.query(
    `insert into app.iam_audit_log(actor_id, action, meta)
     values ($1, $2, $3::jsonb)`,
    [actorId, action, JSON.stringify(meta)],
  );
}

// ------------------------
// Main
// ------------------------

async function main() {
  const url = mustEnv("DATABASE_URL_IAM");

  // Optional: grant SUPER_ADMIN to an existing user by email
  // If not set, we seed roles/perms only.
  const superAdminEmailRaw = optionalEnv("SUPER_ADMIN_EMAIL");
  const superAdminEmail = superAdminEmailRaw ? normEmail(superAdminEmailRaw) : null;

  const pool = new Pool({
    connectionString: url,
    max: envNum("SEED_DB_POOL_MAX", 3),
    statement_timeout: envNum("SEED_DB_STATEMENT_TIMEOUT_MS", 15_000),
    idle_in_transaction_session_timeout: envNum("SEED_DB_IDLE_IN_TX_TIMEOUT_MS", 10_000),
    application_name: "seed-iam",
  });

  const client: PoolClient = await pool.connect();
  const startedAt = nowIso();

  try {
    // Defensive: ensure required tables exist
    await mustHaveTables(client);

    await client.query("begin");

    // 1) Build seed plan
    const plan = buildSeedPlan();

    // 2) Upsert permissions (idempotent)
    const allPermCodes = uniq(plan.flatMap((r) => r.perms)).sort();
    const permIdByCode = new Map<string, string>();

    for (const code of allPermCodes) {
      // Sanity: no empty/giant codes
      if (!code || code.length < 3 || code.length > 128) {
        throw new Error(`Invalid permission code in seed plan: "${code}"`);
      }
      const id = await upsertPermission(client, code);
      permIdByCode.set(code, id);
    }

    // 3) Upsert roles + attach permissions
    const roleIdByName = new Map<RoleName, string>();

    for (const role of plan) {
      const roleId = await upsertRole(client, role.name);
      roleIdByName.set(role.name, roleId);

      for (const code of role.perms) {
        const permId = permIdByCode.get(code);
        if (!permId) throw new Error(`Seed internal error: perm id missing for code=${code}`);
        await ensureRolePermission(client, roleId, permId);
      }
    }

    // 4) Optionally grant SUPER_ADMIN to existing user
    let granted = false;
    let superUserId: string | null = null;

    if (superAdminEmail) {
      superUserId = await findUserIdByEmail(client, superAdminEmail);
      if (!superUserId) {
        // Security: don’t create users in seed silently; fail loudly.
        throw new Error(
          `SUPER_ADMIN_EMAIL user not found in app.iam_user for email=${superAdminEmail}. Create that user first, then rerun seed.`,
        );
      }

      const superRoleId = roleIdByName.get("SUPER_ADMIN");
      if (!superRoleId) throw new Error("Seed plan missing SUPER_ADMIN role");

      await ensureUserRole(client, superUserId, superRoleId);
      granted = true;
    }

    // 5) Audit seed action (actor can be super user if present)
    await audit(client, superUserId, "seed.iam.roles_permissions", {
      startedAt,
      finishedAt: nowIso(),
      roles: plan.map((r) => ({ name: r.name, permCount: r.perms.length })),
      permCount: allPermCodes.length,
      grantedSuperAdmin: granted,
      superAdminEmail: superAdminEmail ?? undefined,
    });

    await client.query("commit");

    // eslint-disable-next-line no-console
    console.log("✅ IAM seed complete", {
      roles: plan.length,
      permissions: allPermCodes.length,
      grantedSuperAdmin: granted,
      superAdminEmail: superAdminEmail ?? null,
    });
  } catch (e) {
    await client.query("rollback").catch(() => {});
    // eslint-disable-next-line no-console
    console.error("❌ seed-iam failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end().catch(() => {});
  }
}

main();
