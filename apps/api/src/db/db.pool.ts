// apps/api/src/db/db.pool.ts
import { Pool, type PoolConfig } from "pg";

function isProd(env?: string) {
  return (env ?? "development").toLowerCase() === "production";
}

function toPosInt(v: unknown, def: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}

function toBool(v: unknown, def = false) {
  if (v == null) return def;
  const s = String(v).trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

/**
 * For "very high security":
 * - Enforce server-side timeouts (statement/lock/idle-in-tx)
 * - Enforce safe search_path (avoid function hijacking)
 * - Keep pool bounded + fail fast
 * - Optional TLS enforcement in prod
 * - Optional "least privilege" tripwire (blocks postgres/superuser)
 *
 * NOTE:
 * - Postgres GUCs set via `options: -c key=value` apply per connection.
 * - Do NOT put secrets in `options`.
 */
export function createPgPool(
  connectionString: string,
  opts: {
    applicationName: string;
    statementTimeoutMs: number;
    idleInTxTimeoutMs: number;
    queryTimeoutMs: number; // used client-side via pool.query timeout wrapper if you add one elsewhere
    max: number;

    // optional hardening knobs
    lockTimeoutMs?: number;
    searchPath?: string; // default: "app,pg_catalog"
    requireTlsInProd?: boolean;
    sslRejectUnauthorized?: boolean;
    connectTimeoutMs?: number;
    idleTimeoutMs?: number;
  },
): Pool {
  const env = process.env.NODE_ENV ?? "development";
  const prod = isProd(env);

  const max = toPosInt(opts.max, 10);
  const connectTimeoutMs = toPosInt(opts.connectTimeoutMs ?? process.env.DB_CONNECT_TIMEOUT_MS, 5_000);
  const idleTimeoutMs = toPosInt(opts.idleTimeoutMs ?? process.env.DB_IDLE_TIMEOUT_MS, 10_000);

  // ---- Server-side timeouts (most important) ----
  const statementTimeoutMs = toPosInt(opts.statementTimeoutMs, 15_000);
  const idleInTxTimeoutMs = toPosInt(opts.idleInTxTimeoutMs, 10_000);
  const lockTimeoutMs = toPosInt(opts.lockTimeoutMs ?? process.env.DB_LOCK_TIMEOUT_MS, 3_000);

  // Safe function resolution / extension hijack defense
  const searchPath = (opts.searchPath ?? process.env.DB_SEARCH_PATH ?? "app,pg_catalog").trim();

  // ---- TLS policy ----
  const requireTlsInProd =
    opts.requireTlsInProd ?? toBool(process.env.DB_REQUIRE_TLS_IN_PROD, true);

  const sslEnabled =
    toBool(process.env.DB_SSL, false) || (prod && requireTlsInProd);

  if (prod && requireTlsInProd && !sslEnabled) {
    throw new Error("DB TLS is required in production (set DB_SSL=true or DB_REQUIRE_TLS_IN_PROD=false)");
  }

  const sslRejectUnauthorized =
    opts.sslRejectUnauthorized ?? toBool(process.env.DB_SSL_REJECT_UNAUTHORIZED, true);

  // Build "-c" options (Postgres GUCs)
  // IMPORTANT: quote search_path safely (no spaces by default); you control it.
  const gucOptions = [
    `-c application_name=${escapeOpt(opts.applicationName)}`,
    `-c statement_timeout=${statementTimeoutMs}`,
    `-c idle_in_transaction_session_timeout=${idleInTxTimeoutMs}`,
    `-c lock_timeout=${lockTimeoutMs}`,
    `-c search_path=${escapeOpt(searchPath)}`,
  ].join(" ");

  const cfg: PoolConfig = {
    connectionString,

    // pool bounding (DoS resistance + predictable)
    max,
    min: 0,

    connectionTimeoutMillis: connectTimeoutMs,
    idleTimeoutMillis: idleTimeoutMs,

    allowExitOnIdle: false,
    keepAlive: true,

    // Fail fast under outage so requests don't queue forever
    // (pg doesn't have ioredis-style offline queue; this is mostly about timeouts)
    // NOTE: retries should happen at your app layer, not the DB client.

    // Per-connection server settings
    options: gucOptions,

    ssl: sslEnabled
      ? {
          rejectUnauthorized: sslRejectUnauthorized,
          // If you use a custom CA, pass it via env:
          // DB_SSL_CA (PEM), DB_SSL_CERT, DB_SSL_KEY
          ca: process.env.DB_SSL_CA,
          cert: process.env.DB_SSL_CERT,
          key: process.env.DB_SSL_KEY,
        }
      : undefined,
  };

  const pool = new Pool(cfg);

  // ---- Hardened error handler: never print connection strings / secrets ----
  pool.on("error", (err) => {
    // Pool errors are serious. Log minimal info.
    const msg = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error(`[DB] pool error: ${msg}`);
  });

  // Optional runtime tripwire: block postgres/superuser at startup if enabled.
  // You can also do this in DbModule (you already do); keeping it here as a portable option.
  const enforceLeastPriv = toBool(process.env.DB_ENFORCE_LEAST_PRIV, prod);
  if (enforceLeastPriv) {
    // Fire-and-forget warmup check; if it fails, crash process.
    void assertNotSuperuser(pool).catch((e) => {
      // eslint-disable-next-line no-console
      console.error(`[DB] SECURITY: ${e instanceof Error ? e.message : String(e)}`);
      // Fail fast: do not run app with dangerous DB role.
      process.exit(1);
    });
  }

  return pool;
}

function escapeOpt(v: string) {
  // Prevent breaking `options` string. Conservative.
  // Disallow newlines and quotes; keep it simple.
  const s = (v ?? "").trim();
  if (!s) return "app";
  if (/[\r\n"]/g.test(s)) throw new Error("DB_OPTIONS_INVALID");
  return s;
}

async function assertNotSuperuser(pool: Pool) {
  const r = await pool.query<{ current_user: string; usesuper: boolean }>(
    `select current_user, usesuper from pg_user where usename = current_user`,
  );
  const user = r.rows[0]?.current_user ?? "";
  const isSuper = !!r.rows[0]?.usesuper;

  if (!user) throw new Error("could not read current_user");
  if (user.toLowerCase() === "postgres") throw new Error("connected as postgres");
  if (isSuper) throw new Error(`connected as superuser: ${user}`);
}
