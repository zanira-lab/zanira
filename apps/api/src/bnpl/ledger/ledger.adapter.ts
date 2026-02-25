// apps/api/src/bnpl/ledger/ledger.adapter.ts
import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import crypto from "crypto";

/**
 * ✅ DI token used by BNPL jobs/services to post to Ledger
 * Register a provider in bnpl.module.ts like:
 * { provide: BNPL_LEDGER_ADAPTER, useClass: LedgerHttpAdapter }
 */
export const BNPL_LEDGER_ADAPTER = Symbol("BNPL_LEDGER_ADAPTER");

// ------------------------------------
// Types
// ------------------------------------

export type LedgerEntry = {
  account: string; // e.g. "bnpl:receivable", "cash:provider"
  direction: "debit" | "credit";
  amountCents: number;
};

export type LedgerPostTxnInput = {
  externalKey: string; // idempotency key (MUST be stable)
  at?: string; // ISO date
  currency: string; // 3 letters
  memo: string;
  entries: LedgerEntry[];
  meta?: Record<string, any> | null;
};

export type LedgerPostTxnResult =
  | { ok: true; ledgerTxnId: string }
  | { ok: false; code: "duplicate" | "bad_request" | "unauthorized" | "failed"; message: string };

export interface LedgerAdapter {
  postTxn(input: LedgerPostTxnInput): Promise<LedgerPostTxnResult>;
}

// ------------------------------------
// Helpers (safe + bounded)
// ------------------------------------

function safeStr(v: unknown, max: number) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) : s;
}

function upper3(v: unknown) {
  const s = safeStr(v, 3).toUpperCase();
  if (s.length !== 3) throw new InternalServerErrorException("Invalid currency");
  return s;
}

function jsonStable(obj: any) {
  // small stable JSON serialization to avoid signature mismatch due to key order
  // (good enough for our payload sizes)
  const seen = new WeakSet();
  const sorter = (x: any): any => {
    if (x === null || typeof x !== "object") return x;
    if (seen.has(x)) return "[Circular]";
    seen.add(x);
    if (Array.isArray(x)) return x.map(sorter);
    const out: any = {};
    for (const k of Object.keys(x).sort()) out[k] = sorter(x[k]);
    return out;
  };
  return JSON.stringify(sorter(obj));
}

function hmacSha256(secret: string, data: string) {
  return crypto.createHmac("sha256", secret).update(data).digest("hex");
}

// ------------------------------------
// Production Adapter: HTTP signed request
// ------------------------------------

/**
 * High-security Ledger adapter:
 * - Uses internal URL (no public exposure)
 * - Uses signed HMAC headers + timestamp to prevent replay
 * - Uses strict timeouts
 * - Never logs secrets or full payload
 *
 * Expected Ledger endpoint (you’ll implement next):
 * POST {LEDGER_INTERNAL_URL}/internal/txns
 * Body: LedgerPostTxnInput
 * Response: { ok: true, ledgerTxnId } OR { ok:false, code, message }
 */
@Injectable()
export class LedgerHttpAdapter implements LedgerAdapter {
  private readonly log = new Logger("LedgerHttpAdapter");

  private readonly url: string;
  private readonly secret: string;
  private readonly timeoutMs: number;
  private readonly clockSkewSec: number;

  constructor(private readonly cfg: ConfigService) {
    this.url = safeStr(this.cfg.get<string>("LEDGER_INTERNAL_URL"), 500);
    this.secret = safeStr(this.cfg.get<string>("LEDGER_INTERNAL_HMAC_SECRET"), 500);
    this.timeoutMs = Number(this.cfg.get<string>("LEDGER_INTERNAL_TIMEOUT_MS") ?? "2500");
    this.clockSkewSec = Number(this.cfg.get<string>("LEDGER_INTERNAL_CLOCK_SKEW_SEC") ?? "120");

    if (!this.url) {
      // don’t throw here if you want local dev without ledger
      this.log.warn("LEDGER_INTERNAL_URL is not set (ledger posting will fail).");
    }
    if (!this.secret) {
      this.log.warn("LEDGER_INTERNAL_HMAC_SECRET is not set (ledger posting will fail).");
    }
  }

  async postTxn(input: LedgerPostTxnInput): Promise<LedgerPostTxnResult> {
    if (!this.url || !this.secret) {
      return { ok: false, code: "failed", message: "Ledger adapter not configured" };
    }

    // Validate minimal invariants locally (fast fail)
    const externalKey = safeStr(input.externalKey, 200);
    const memo = safeStr(input.memo, 500);
    const currency = upper3(input.currency);

    if (!externalKey) return { ok: false, code: "bad_request", message: "externalKey required" };
    if (!memo) return { ok: false, code: "bad_request", message: "memo required" };
    if (!Array.isArray(input.entries) || input.entries.length < 2) {
      return { ok: false, code: "bad_request", message: "entries must have >= 2 lines" };
    }

    // Basic entry validation (bounded + no negatives)
    for (const e of input.entries) {
      const acct = safeStr(e?.account, 120);
      const dir = e?.direction;
      const amt = Number(e?.amountCents);
      if (!acct) return { ok: false, code: "bad_request", message: "entry.account required" };
      if (dir !== "debit" && dir !== "credit") {
        return { ok: false, code: "bad_request", message: "entry.direction invalid" };
      }
      if (!Number.isFinite(amt) || amt <= 0 || amt > 9e15) {
        return { ok: false, code: "bad_request", message: "entry.amountCents invalid" };
      }
    }

    // Timestamp + nonce to prevent replay
    const ts = Math.floor(Date.now() / 1000);
    const nonce = crypto.randomBytes(16).toString("hex");

    // Build canonical payload for signature
    const body: LedgerPostTxnInput = {
      externalKey,
      at: input.at ?? new Date().toISOString(),
      currency,
      memo,
      entries: input.entries.map((e) => ({
        account: safeStr(e.account, 120),
        direction: e.direction,
        amountCents: Math.trunc(Number(e.amountCents)),
      })),
      meta: input.meta ?? null,
    };

    const bodyStr = jsonStable(body);
    const toSign = `ts=${ts}\nnonce=${nonce}\nmethod=POST\npath=/internal/txns\nbody=${bodyStr}`;
    const sig = hmacSha256(this.secret, toSign);

    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), Math.max(250, Math.min(this.timeoutMs, 15_000)));

    try {
      const res = await fetch(`${this.url.replace(/\/+$/, "")}/internal/txns`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-ledger-ts": String(ts),
          "x-ledger-nonce": nonce,
          "x-ledger-sig": sig,
        },
        body: bodyStr,
        signal: ac.signal,
      });

      // Handle auth failures explicitly
      if (res.status === 401 || res.status === 403) {
        return { ok: false, code: "unauthorized", message: `Ledger unauthorized (${res.status})` };
      }

      const text = await res.text();

      // Defensive JSON parse
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        // try to map to a known failure (don’t leak payload)
        const msg = safeStr(parsed?.message ?? text ?? `Ledger error ${res.status}`, 600);
        // common idempotency response mapping
        if (res.status === 409) return { ok: false, code: "duplicate", message: msg };
        if (res.status === 400) return { ok: false, code: "bad_request", message: msg };
        return { ok: false, code: "failed", message: msg };
      }

      const ok = !!parsed?.ok;
      if (!ok) {
        const code = safeStr(parsed?.code, 50) as any;
        const message = safeStr(parsed?.message, 600) || "Ledger returned ok=false";
        return { ok: false, code: code || "failed", message };
      }

      const ledgerTxnId = safeStr(parsed?.ledgerTxnId, 120);
      if (!ledgerTxnId) {
        return { ok: false, code: "failed", message: "Ledger missing ledgerTxnId" };
      }

      return { ok: true, ledgerTxnId };
    } catch (e: any) {
      const msg = safeStr(e?.message ?? e ?? "ledger request failed", 500);
      this.log.warn(`postTxn failed: ${msg}`);
      return { ok: false, code: "failed", message: msg };
    } finally {
      clearTimeout(t);
    }
  }
}

// ------------------------------------
// Convenience injection type
// ------------------------------------
export type InjectLedgerAdapter = LedgerAdapter;
export const InjectLedgerAdapter = () => Inject(BNPL_LEDGER_ADAPTER);

