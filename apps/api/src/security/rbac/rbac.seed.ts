// apps/api/src/security/rbac/rbac.seed.ts
import "dotenv/config";
import { Pool } from "pg";
import { PERM } from "./permissions";
import { ROLE, ROLE_DEFAULT_PERMS, type RoleName } from "./roles";

function mustEnv(name: string) {
  const v = process.env[name];
  if (!v || !v.trim()) throw new Error(`Missing env: ${name}`);
  return v.trim();
}

// ✅ Use migrator URL, never app URL
const pool = new Pool({ connectionString: mustEnv("DATABASE_URL_IAM_MIGRATOR") });

async function upsertPermission(code: string) {
  await pool.query(
    `insert into app.iam_permission(code) values ($1)
     on conflict (code) do nothing`,
    [code],
  );
}

async function upsertRole(name: string) {
  const r = await pool.query<{ id: string }>(
    `insert into app.iam_role(name) values ($1)
     on conflict (name) do update set name=excluded.name
     returning id`,
    [name],
  );
  return r.rows[0]!.id;
}

async function ensureRolePerm(roleId: string, permCode: string) {
  const p = await pool.query<{ id: string }>(
    `select id from app.iam_permission where code=$1 limit 1`,
    [permCode],
  );
  if (!p.rows[0]) throw new Error(`Missing permission in DB: ${permCode}`);

  await pool.query(
    `insert into app.iam_role_permission(role_id, permission_id)
     values ($1, $2)
     on conflict do nothing`,
    [roleId, p.rows[0].id],
  );
}

async function main() {
  // 1) permissions
  for (const code of Object.values(PERM)) await upsertPermission(code);

  // 2) roles + defaults
  for (const roleName of Object.values(ROLE) as RoleName[]) {
    const roleId = await upsertRole(roleName);
    const perms = ROLE_DEFAULT_PERMS[roleName] ?? [];
    for (const perm of perms) await ensureRolePerm(roleId, perm);
  }

  console.log("RBAC seed complete");
}

main()
  .then(() => pool.end())
  .catch((e) => {
    console.error(e);
    pool.end().finally(() => process.exit(1));
  });
