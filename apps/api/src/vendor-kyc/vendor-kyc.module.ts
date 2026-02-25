// apps/api/src/vendor-kyc/vendor-kyc.module.ts
import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";

import { VendorKycController } from "./vendor-kyc.controller";
import { VendorKycService } from "./vendor-kyc.service";
import { VendorKycRepo } from "./vendor-kyc.repo";
import { VendorKycJobs, VENDOR_KYC_QUEUE } from "./vendor-kyc.jobs";
import { VendorKycValidationWorker } from "./vendor-kyc.validation.worker";
import { VendorKycStorage } from "./vendor-kyc.storage";

import { VendorStatusModule } from "../vendor/vendor-status/vendor-status.module";

function parseRedisUrl(redisUrl: string) {
  // Supports: redis://[:password@]host:port[/db]
  // Also supports: rediss://... (TLS) by setting tls = {}
  const u = new URL(redisUrl);

  const isTls = u.protocol === "rediss:";
  const host = u.hostname || "127.0.0.1";
  const port = u.port ? Number(u.port) : 6379;

  // URL.password is already decoded
  const password = u.password ? u.password : undefined;

  // /0 => db 0
  const db = u.pathname && u.pathname !== "/" ? Number(u.pathname.slice(1)) : undefined;

  return {
    host,
    port,
    password,
    db: Number.isFinite(db as number) ? db : undefined,
    tls: isTls ? {} : undefined,
  };
}

@Module({
  imports: [
    ConfigModule, // assumes you already have ConfigModule.forRoot() in AppModule; this just enables injection here
    VendorStatusModule,

    
    // ✅ Global BullMQ connection (required for Worker)
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => {
        const redisUrl = cfg.get<string>("REDIS_URL") ?? "redis://127.0.0.1:6379";
        const conn = parseRedisUrl(redisUrl);

        return {
          connection: {
            host: conn.host,
            port: conn.port,
            password: conn.password,
            db: conn.db,
            tls: conn.tls,
          },

          // Optional: keep defaults sane (tune later)
          // prefix: "zanira", // queue key prefix in redis
        };
      },
    }),

    // ✅ The queue itself
    BullModule.registerQueue({
      name: VENDOR_KYC_QUEUE,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    }),
  ],
  controllers: [VendorKycController],
  providers: [
    VendorKycService,
    VendorKycRepo,
    VendorKycJobs,
    VendorKycValidationWorker,
    VendorKycStorage,
  ],
  exports: [VendorKycService],
})
export class VendorKycModule {}
