// apps/api/src/db/db.module.ts
import { Global, Inject, Logger, Module, OnModuleDestroy } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import type { Pool } from "pg";
import { createPgPool } from "./db.pool";
import { DB_BNPL, DB_COMMERCE, DB_IAM, DB_LEDGER, DB_VENDOROPS } from "./db.tokens";

type DbToken =
  | typeof DB_IAM
  | typeof DB_COMMERCE
  | typeof DB_LEDGER
  | typeof DB_VENDOROPS
  | typeof DB_BNPL;

type PoolOpts = {
  applicationName: string;
  statementTimeoutMs: number;
  idleInTxTimeoutMs: number;
  queryTimeoutMs: number;
  max: number;
};

function isProd(env?: string) {
  return (env ?? "development").toLowerCase() === "production";
}

function mustNonEmpty(v: string | undefined, name: string): string {
  const s = (v ?? "").trim();
  if (!s) throw new Error(`Missing ${name}`);
  return s;
}

/**
 * High-security DB module:
 * - Fail-fast if any DB URL is missing
 * - Connection hardening via createPgPool options (timeouts, pool size, app name)
 * - Optional runtime safety check: verify current_user is NOT postgres/superuser
 * - Graceful shutdown: pool.end() on module destroy
 *
 * NOTE: Ensure DATABASE_URL_* points to least-privilege roles (iam_app, ledger_app, commerce_app, vendorops_app, bnpl_app).
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: DB_IAM,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<Pool> => {
        const url = mustNonEmpty(config.get<string>("DATABASE_URL_IAM"), "DATABASE_URL_IAM");
        const pool = createPgPool(url, buildOpts(config, "zanira-api-iam", 10, 15_000, 10_000, 15_000));
        await assertSafeRole(pool, config, "DB_IAM");
        return pool;
      },
    },
    {
      provide: DB_COMMERCE,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<Pool> => {
        const url = mustNonEmpty(config.get<string>("DATABASE_URL_COMMERCE"), "DATABASE_URL_COMMERCE");
        const pool = createPgPool(url, buildOpts(config, "zanira-api-commerce", 10, 15_000, 10_000, 15_000));
        await assertSafeRole(pool, config, "DB_COMMERCE");
        return pool;
      },
    },
    {
      provide: DB_LEDGER,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<Pool> => {
        const url = mustNonEmpty(config.get<string>("DATABASE_URL_LEDGER"), "DATABASE_URL_LEDGER");
        // Ledger can be hot, but keep the pool bounded
        const pool = createPgPool(url, buildOpts(config, "zanira-api-ledger", 20, 10_000, 8_000, 10_000));
        await assertSafeRole(pool, config, "DB_LEDGER");
        return pool;
      },
    },
    {
      provide: DB_VENDOROPS,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<Pool> => {
        const url = mustNonEmpty(config.get<string>("DATABASE_URL_VENDOROPS"), "DATABASE_URL_VENDOROPS");
        const pool = createPgPool(url, buildOpts(config, "zanira-api-vendorops", 10, 15_000, 10_000, 15_000));
        await assertSafeRole(pool, config, "DB_VENDOROPS");
        return pool;
      },
    },

    // ----------------------------
    // BNPL DB (NEW)
    // ----------------------------
    {
      provide: DB_BNPL,
      inject: [ConfigService],
      useFactory: async (config: ConfigService): Promise<Pool> => {
        const url = mustNonEmpty(config.get<string>("DATABASE_URL_BNPL"), "DATABASE_URL_BNPL");
        // BNPL is moderate load; keep pool bounded; timeouts similar to commerce/vendorops
        const pool = createPgPool(url, buildOpts(config, "zanira-api-bnpl", 10, 15_000, 10_000, 15_000));

        await assertSafeRole(pool, config, "DB_BNPL");
        return pool;
      },
    },
  ],
  exports: [DB_IAM, DB_COMMERCE, DB_LEDGER, DB_VENDOROPS, DB_BNPL],
})
export class DbModule implements OnModuleDestroy {
  private readonly log = new Logger("DbModule");

  constructor(
    @Inject(DB_IAM) private readonly iam: Pool,
    @Inject(DB_COMMERCE) private readonly commerce: Pool,
    @Inject(DB_LEDGER) private readonly ledger: Pool,
    @Inject(DB_VENDOROPS) private readonly vendorops: Pool,
    @Inject(DB_BNPL) private readonly bnpl: Pool,
  ) {}

  async onModuleDestroy() {
    // Graceful shutdown: release all DB connections
    await Promise.allSettled([
      this.safeEnd(this.iam, "DB_IAM"),
      this.safeEnd(this.commerce, "DB_COMMERCE"),
      this.safeEnd(this.ledger, "DB_LEDGER"),
      this.safeEnd(this.vendorops, "DB_VENDOROPS"),
      this.safeEnd(this.bnpl, "DB_BNPL"),
    ]);
  }

  private async safeEnd(pool: Pool, name: string) {
    try {
      await pool.end();
      this.log.log(`${name} pool closed`);
    } catch (e) {
      this.log.warn(`${name} pool close failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

/**
 * Build pool options with overridable env knobs (still safe defaults).
 * These envs are optional; they allow you to tune per environment without code changes.
 */
function buildOpts(
  config: ConfigService,
  appName: string,
  maxDefault: number,
  stmtDefault: number,
  idleTxDefault: number,
  queryDefault: number,
): PoolOpts {
  const keyPrefix =
    appName.includes("iam") ? "DB_IAM" :
    appName.includes("ledger") ? "DB_LEDGER" :
    appName.includes("commerce") ? "DB_COMMERCE" :
    appName.includes("vendorops") ? "DB_VENDOROPS" :
    "DB_BNPL";

  const max = toPosInt(config.get<string>(`${keyPrefix}_POOL_MAX`), maxDefault);
  const statementTimeoutMs = toPosInt(config.get<string>(`${keyPrefix}_STATEMENT_TIMEOUT_MS`), stmtDefault);
  const idleInTxTimeoutMs = toPosInt(config.get<string>(`${keyPrefix}_IDLE_TX_TIMEOUT_MS`), idleTxDefault);
  const queryTimeoutMs = toPosInt(config.get<string>(`${keyPrefix}_QUERY_TIMEOUT_MS`), queryDefault);

  return {
    applicationName: appName,
    statementTimeoutMs,
    idleInTxTimeoutMs,
    queryTimeoutMs,
    max,
  };
}

function toPosInt(v: string | undefined, def: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}

/**
 * Extra safety check (recommended in prod):
 * - Ensures you never run app queries as "postgres" or superuser.
 * - Optional allowlist: set DB_ALLOWED_USERS="iam_app,ledger_app,commerce_app,vendorops_app,bnpl_app"
 *
 * This does NOT replace Postgres hardening; it's a runtime tripwire.
 */
async function assertSafeRole(pool: Pool, config: ConfigService, label: string) {
  const env = config.get<string>("NODE_ENV") ?? process.env.NODE_ENV ?? "development";
  const prod = isProd(env);

  // In dev, you may temporarily use postgres; in prod, block it.
  const enforce = (config.get<string>("DB_ENFORCE_LEAST_PRIV") ?? (prod ? "true" : "false")) === "true";
  if (!enforce) return;

  const allowedUsersRaw = (config.get<string>("DB_ALLOWED_USERS") ?? "").trim();
  const allowedUsers =
    allowedUsersRaw
      ? allowedUsersRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : null;

  const r = await pool.query<{
    current_user: string;
    usesuper: boolean;
  }>(`select current_user, usesuper from pg_user where usename = current_user`);

  const currentUser = r.rows[0]?.current_user ?? "";
  const isSuper = !!r.rows[0]?.usesuper;

  if (!currentUser) throw new Error(`${label}: could not read current_user`);
  if (currentUser.toLowerCase() === "postgres") throw new Error(`${label}: SECURITY: connected as postgres`);
  if (isSuper) throw new Error(`${label}: SECURITY: connected as superuser (${currentUser})`);

  if (allowedUsers && !allowedUsers.includes(currentUser)) {
    throw new Error(`${label}: SECURITY: user ${currentUser} not in DB_ALLOWED_USERS`);
  }
}
