// apps/api/src/main.ts
//
// VERY HIGH SECURITY bootstrap (Zanira API)
// - Express typed app => supports app.set('trust proxy', 1)
// - Helmet
// - Body size limits (tight)
// - Raw body capture for webhook signature verification (req.rawBody)
// - Safe CORS (env-driven)
// - Global prefix
// - Fail-fast on startup errors

import "reflect-metadata";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import bodyParser from "body-parser";

import { AppModule } from "./app.module";

function isProd(env?: string) {
  return (env ?? "development").toLowerCase() === "production";
}

function parseCsv(s?: string) {
  return String(s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

async function bootstrap() {
  try {
    // ✅ Force Express typing so app.set exists
    const app = await NestFactory.create<NestExpressApplication>(AppModule, {
      logger: ["log", "warn", "error"],
    });

    const env = process.env.NODE_ENV ?? "development";
    const prod = isProd(env);

    // Trust proxy (required for correct IP/rate-limit behavior behind reverse proxies)
    // Set TRUST_PROXY=true when behind nginx/cloudflare/load-balancer
    if (process.env.TRUST_PROXY === "true") {
      app.set("trust proxy", 1);
    }

    // Security headers (API only)
    app.use(
      helmet({
        contentSecurityPolicy: false, // API returns JSON; CSP not needed
        crossOriginEmbedderPolicy: false,
      }),
    );

    // -----------------------------
    // ✅ Raw body capture (webhooks)
    // IMPORTANT:
    // - Must be registered BEFORE routes/controllers are hit.
    // - Using body-parser with verify to attach rawBody for signature checks.
    // -----------------------------
    const bodyLimit = process.env.BODY_LIMIT ?? "2mb";

    app.use(
      bodyParser.json({
        limit: bodyLimit,
        verify: (req: any, _res, buf) => {
          req.rawBody = buf; // Buffer
        },
      }),
    );

    app.use(
      bodyParser.urlencoded({
        extended: true,
        limit: bodyLimit,
        verify: (req: any, _res, buf) => {
          req.rawBody = buf; // Buffer
        },
      }),
    );

    // -----------------------------
    // CORS (lock down in prod)
    // -----------------------------
    // CORS_ORIGIN="https://app.zanira.com,https://admin.zanira.com"
    const corsOrigins = parseCsv(process.env.CORS_ORIGIN);

    if (corsOrigins.length) {
      app.enableCors({
        origin: corsOrigins,
        credentials: true,
      });
    } else if (!prod) {
      // dev convenience
      app.enableCors({ origin: true, credentials: true });
    } else {
      // prod with no CORS_ORIGIN -> deny cross-origin by default
      // (same-origin requests still work)
    }

    // Global prefix
    const prefix = (process.env.GLOBAL_PREFIX ?? "api").replace(/^\/+|\/+$/g, "");
    app.setGlobalPrefix(prefix);

    const host = process.env.HOST ?? "0.0.0.0";
    const port = Number(process.env.PORT ?? 4000);
    if (!Number.isFinite(port) || port <= 0 || port > 65535) {
      throw new Error(`Invalid PORT: ${process.env.PORT}`);
    }

    await app.listen(port, host);

    console.log(`✅ Zanira API listening: http://localhost:${port}/${prefix}`);
  } catch (err) {
    // fail-fast, production safe
    const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
    // eslint-disable-next-line no-console
    console.error("❌ Fatal bootstrap error:", msg);
    process.exit(1);
  }
}

void bootstrap();