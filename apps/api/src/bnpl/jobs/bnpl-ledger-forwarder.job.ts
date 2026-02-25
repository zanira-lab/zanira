// apps/api/src/bnpl/jobs/bnpl-ledger-forwarder.job.ts
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import os from "os";

import { BnplRepo } from "../bnpl.repo";
import type { AuditCtx } from "../bnpl.repo";

// You said "ledger adapter" is next, but the job needs the interface.
// Keep it minimal + secure.
export type LedgerForwardResult =
  | { ok: true; ledgerExternalKey: string; ledgerRef?: string; meta?: Record<string, unknown> }
  | { ok: false; retryable: boolean; error: string; meta?: Record<string, unknown> };

export interface LedgerRepoAdapter {
  /**
   * Must be idempotent by externalKey:
   * - If externalKey already recorded, returns ok=true (no duplicate ledger writes).
   */
  forwardBnplEvent(args: {
    externalKey: string;
    type: string;
    payload: unknown; // already validated upstream
    meta?: Record<string, unknown>;
  }): Promise<LedgerForwardResult>;
}

/**
 * Matches your bnpl.event columns (latest screenshot):
 * id, type, loan_id, payment_id, provider_event_id, payload_json, created_at, processed_at,
 * status, available_at, attempts, locked_until, locked_by, last_error,
 * handler, external_key, result_meta, customer_id, provider, provider_ref, meta_json
 */
export type BnplOutboxEventRow = {
  id: string;
  type: string;
  loanId: string | null;
  paymentId: string | null;

  // provider fields
  providerEventId: string | null;
  provider: string | null;
  providerRef: string | null;

  // idempotency
  externalKey: string | null;

  // payload + metadata
  payloadJson: any; // jsonb
  metaJson: any | null; // jsonb

  // state
  status: "pending" | "processing" | "done" | "failed";
  availableAt: string; // timestamptz
  attempts: number;
  lockedUntil: string | null;
  lockedBy: string | null;
  handler: string | null;
  lastError: string | null;

  createdAt: string;
  processedAt: string | null;
};

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function safeStr(v: unknown, max = 300) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * Exponential backoff with jitter:
 * baseMs * 2^attempt, capped, plus small random jitter.
 */
function computeBackoffMs(attempt: number, baseMs: number, capMs: number) {
  const exp = Math.min(30, Math.max(0, attempt));
  const raw = baseMs * Math.pow(2, exp);
  const capped = Math.min(raw, capMs);
  const jitter = Math.floor(Math.random() * Math.min(500, Math.max(50, capped * 0.05)));
  return clamp(capped + jitter, baseMs, capMs);
}

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t: NodeJS.Timeout | null = null;
  const timeout = new Promise<T>((_, rej) => {
    t = setTimeout(() => rej(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (t) clearTimeout(t);
  }
}

@Injectable()
export class BnplLedgerForwarderJob implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("BnplLedgerForwarderJob");

  private timer: NodeJS.Timeout | null = null;
  private stopping = false;

  // Identity for locking/debugging (never sensitive)
  private readonly workerId = `${os.hostname()}:${process.pid}`;

  // Config (safe defaults)
  private readonly enabled: boolean;
  private readonly intervalMs: number;
  private readonly batchSize: number;
  private readonly lockTtlMs: number;

  private readonly maxAttempts: number;
  private readonly retryBaseMs: number;
  private readonly retryCapMs: number;

  private readonly perEventTimeoutMs: number;

  // Handler name written into bnpl.event.handler
  private readonly handler = "ledger_forwarder";

  constructor(
    private readonly cfg: ConfigService,
    private readonly repo: BnplRepo,
    private readonly ledger: LedgerRepoAdapter,
  ) {
    this.enabled = (this.cfg.get<string>("BNPL_LEDGER_FORWARDER_ENABLED") ?? "true") === "true";
    this.intervalMs = clamp(Number(this.cfg.get<string>("BNPL_LEDGER_FORWARDER_INTERVAL_MS") ?? 2000), 500, 60_000);
    this.batchSize = clamp(Number(this.cfg.get<string>("BNPL_LEDGER_FORWARDER_BATCH") ?? 50), 1, 500);
    this.lockTtlMs = clamp(Number(this.cfg.get<string>("BNPL_LEDGER_FORWARDER_LOCK_TTL_MS") ?? 15_000), 3_000, 120_000);

    this.maxAttempts = clamp(Number(this.cfg.get<string>("BNPL_OUTBOX_MAX_ATTEMPTS") ?? 25), 1, 200);
    this.retryBaseMs = clamp(Number(this.cfg.get<string>("BNPL_OUTBOX_RETRY_BASE_MS") ?? 1000), 100, 60_000);
    this.retryCapMs = clamp(Number(this.cfg.get<string>("BNPL_OUTBOX_RETRY_CAP_MS") ?? 10 * 60_000), 5_000, 24 * 60 * 60_000);

    this.perEventTimeoutMs = clamp(Number(this.cfg.get<string>("BNPL_LEDGER_FORWARD_EVENT_TIMEOUT_MS") ?? 4000), 500, 60_000);
  }

  onModuleInit() {
    if (!this.enabled) {
      this.log.warn("Forwarder disabled by BNPL_LEDGER_FORWARDER_ENABLED=false");
      return;
    }
    this.scheduleTick(250);
    this.log.log(`Started (interval=${this.intervalMs}ms batch=${this.batchSize} worker=${this.workerId})`);
  }

  onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private scheduleTick(delayMs?: number) {
    if (this.stopping) return;
    const d = typeof delayMs === "number" ? delayMs : this.intervalMs;
    this.timer = setTimeout(() => void this.tickSafe(), d);
  }

  private async tickSafe() {
    try {
      await this.tick();
    } catch (e) {
      this.log.error(`tick failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.scheduleTick();
    }
  }

  /**
   * One tick:
   * - acquire job lock
   * - pick a batch from bnpl.event (SKIP LOCKED in repo)
   * - forward to ledger with idempotency key
   * - mark done/failed with retry/backoff
   */
  private async tick() {
    if (this.stopping) return;

    // Prevent stampede: only one worker processes the outbox at a time.
    // Repo must implement job_lock row w/ ttl.
    const gotLock = await this.repo.tryAcquireJobLock?.(
      `bnpl:${this.handler}`,
      this.workerId,
      this.lockTtlMs,
    );

    // If your repo doesn't have job lock yet, fail safe: do nothing.
    if (typeof gotLock !== "boolean") {
      this.log.warn("repo.tryAcquireJobLock is missing; not processing outbox (fail-safe).");
      return;
    }
    if (!gotLock) return;

    const started = Date.now();
    let processed = 0;

    try {
      const events = await this.repo.pickOutboxBatch({
        handler: this.handler,
        workerId: this.workerId,
        limit: this.batchSize,
        lockMs: this.lockTtlMs,
        now: new Date(),
      });

      if (!events.length) return;

      for (const e of events) {
        if (this.stopping) break;
        await this.processOne(e);
        processed++;
      }
    } finally {
      // Release lock early if repo supports it; otherwise TTL will expire.
      await this.repo.releaseJobLock?.(`bnpl:${this.handler}`, this.workerId).catch(() => void 0);

      const took = Date.now() - started;
      if (processed > 0) this.log.log(`tick processed=${processed} took=${took}ms`);
    }
  }

  private async processOne(e: BnplOutboxEventRow) {
    // Build a strong idempotency key.
    // Prefer explicit external_key; fallback to deterministic "bnpl:event:{id}"
    const externalKey = safeStr(e.externalKey, 200) || `bnpl:event:${e.id}`;

    // Minimal meta — safe (no payload dump)
    const meta: Record<string, unknown> = {
      source: "bnpl",
      outboxEventId: e.id,
      loanId: e.loanId ?? undefined,
      paymentId: e.paymentId ?? undefined,
      provider: e.provider ?? undefined,
      providerEventId: e.providerEventId ?? undefined,
    };

    // audit ctx for DB trigger-based auditing (plan_audit style)
    // For system jobs, actorType="system"
    const audit: AuditCtx = {
      actorType: "system",
      actorId: `job:${this.handler}:${this.workerId}`,
      requestId: `outbox:${e.id}`,
      ip: "",
      ua: "",
    };

    try {
      const res = await withTimeout(
        this.ledger.forwardBnplEvent({
          externalKey,
          type: e.type,
          payload: e.payloadJson,
          meta,
        }),
        this.perEventTimeoutMs,
        `ledger.forwardBnplEvent(${e.id})`,
      );

      if (res.ok) {
        const resultMeta = {
          ok: true,
          ledgerExternalKey: externalKey,
          ledgerRef: res.ledgerRef ?? null,
          meta: res.meta ?? null,
        };

        await this.repo.markOutboxDone(e.id, {
          audit,
          handler: this.handler,
          workerId: this.workerId,
          resultMeta,
        });

        return;
      }

      // Failure path
      await this.failOrRetry(e, res.error, res.retryable, res.meta ?? null, audit);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Treat unknown exceptions as retryable by default (network/timeouts)
      await this.failOrRetry(e, msg, true, null, audit);
    }
  }

  private async failOrRetry(
    e: BnplOutboxEventRow,
    errorMsg: string,
    retryable: boolean,
    extraMeta: Record<string, unknown> | null,
    audit: AuditCtx,
  ) {
    const attempts = (e.attempts ?? 0) + 1;
    const safeErr = safeStr(errorMsg, 1000);

    const resultMeta = {
      ok: false,
      retryable,
      attempts,
      error: safeErr,
      meta: extraMeta ?? null,
    };

    // If non-retryable OR too many attempts -> mark failed permanently
    if (!retryable || attempts >= this.maxAttempts) {
      await this.repo.markOutboxFailed(e.id, {
        audit,
        handler: this.handler,
        workerId: this.workerId,
        attempts,
        lastError: safeErr,
        resultMeta,
        permanent: true,
      });

      this.log.warn(`event failed permanently id=${e.id} type=${e.type} attempts=${attempts} err=${safeErr}`);
      return;
    }

    // Retry with backoff
    const backoffMs = computeBackoffMs(attempts, this.retryBaseMs, this.retryCapMs);
    const nextAt = new Date(Date.now() + backoffMs);

    await this.repo.markOutboxRetry(e.id, {
      audit,
      handler: this.handler,
      workerId: this.workerId,
      attempts,
      lastError: safeErr,
      availableAt: nextAt,
      resultMeta,
    });

    this.log.warn(`event retry id=${e.id} type=${e.type} attempts=${attempts} nextInMs=${backoffMs}`);
  }
}
