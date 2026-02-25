// apps/api/src/wallet/wallet.db.module.ts
import { Module, Logger } from "@nestjs/common";
import { Pool } from "pg";
import { DB_WALLET } from "../db/db.tokens";

@Module({
  providers: [
    {
      provide: DB_WALLET,
      useFactory: async () => {
        const log = new Logger("DB_WALLET");

        // Prefer WALLET_DB_URL. Fallback to DATABASE_URL only if you intentionally share.
        const cs = process.env.WALLET_DB_URL || process.env.DATABASE_URL;
        if (!cs) {
          throw new Error(
            "Missing WALLET_DB_URL (or DATABASE_URL fallback) for wallet database",
          );
        }

        const ssl =
          process.env.PGSSL === "true" || process.env.NODE_ENV === "production"
            ? { rejectUnauthorized: false }
            : undefined;

        const pool = new Pool({
          connectionString: cs,
          ssl,
          max: Number(process.env.WALLET_DB_POOL_MAX ?? 10),
          idleTimeoutMillis: Number(process.env.WALLET_DB_IDLE_MS ?? 30_000),
          connectionTimeoutMillis: Number(
            process.env.WALLET_DB_CONN_TIMEOUT_MS ?? 5_000,
          ),
        });

        await pool.query(`SET TIME ZONE 'UTC'`);
        await pool.query("select 1");

        log.log("Wallet DB pool ready");
        return pool;
      },
    },
  ],
  exports: [DB_WALLET],
})
export class WalletDbModule {}