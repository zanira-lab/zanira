import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";

import { VendorPayoutVendoropsRepo } from "./vendor-payout.repo.vendorops";
import { VendorPayoutLedgerRepo } from "./vendor-payout.repo.ledger";
import { VendorPayoutProviderRegistry } from "./vendor-payout.providers.registry";

function safeStr(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max) : s;
}
function clampInt(v: unknown, min: number, max: number) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}
function toBigIntSafe(v: unknown): bigint {
  try {
    if (typeof v === "bigint") return v;
    if (typeof v === "number") return BigInt(Math.trunc(v));
    const s = String(v ?? "0").trim();
    if (!s) return 0n;
    return BigInt(s);
  } catch {
    return 0n;
  }
}
function lower(v: unknown) {
  return String(v ?? "").trim().toLowerCase();
}

type VendorStatus = "pending" | "active" | "suspended" | "frozen" | "archived" | "rejected";
type Cadence = "weekly" | "monthly";
type GlobalMode = "auto" | "manual" | "paused";

// Vendor config returned to UI (sanitized)
type MyPayoutConfig = {
  vendorId: string;
  vendorStatus: VendorStatus;
  balance: { availableMinor: string; pendingMinor: string; currency: "XOF" };
  policy: {
    globalMode: GlobalMode;
    cadence: Cadence;
    weekday: number | null;
    monthday: number | null;
    runHourUtc: number;
    minPayoutMinor: string;
    maxPayoutMinor: string;
  };
  profile: {
    payoutEnabled: boolean;
    payoutMode: "auto" | "manual";
    minPayoutMinor: string;
  };
  methods: Array<{
    id: string;
    type: string;
    label: string;
    masked: string;
    status: "active" | "disabled";
    isDefault: boolean;
  }>;
};

// ---------------- time/window helpers ----------------
function utcNow() {
  return new Date();
}
function weekKey(d: Date) {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  const yyyy = date.getUTCFullYear();
  return `${yyyy}-W${String(weekNo).padStart(2, "0")}`;
}
function monthKey(d: Date) {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`;
}

@Injectable()
export class VendorPayoutService {
  private readonly log = new Logger("VendorPayoutService");

  constructor(
    private readonly vo: VendorPayoutVendoropsRepo,
    private readonly ledger: VendorPayoutLedgerRepo,
    private readonly registry: VendorPayoutProviderRegistry,
  ) {}

  // ============================================================
  // VENDOR APIs (called by vendor controller)
  // ============================================================

    private async requireVendorByOwner(ownerUserId: string) {
    const v = await this.vo.vendorIdByOwner(ownerUserId);
    if (!v) throw new NotFoundException("VENDOR_NOT_FOUND");

    const status = lower(v.vendor_status) as VendorStatus;

    // fail-closed: decide what statuses are allowed to configure payouts
    if (status === "rejected") throw new ForbiddenException("VENDOR_REJECTED");
    if (status === "archived") throw new ForbiddenException("VENDOR_ARCHIVED");
    if (status === "frozen") throw new ForbiddenException("VENDOR_FROZEN");

    return { vendorId: String(v.vendor_id), status };
  }

  async getMyPayoutConfig(ownerUserId: string): Promise<MyPayoutConfig> {
    const { vendorId, status } = await this.requireVendorByOwner(ownerUserId);

    const [policy, profile, methods, bal] = await Promise.all([
      this.vo.getPolicy(),
      this.vo.getVendorPayoutProfile(vendorId),
      this.vo.listVendorPayoutMethods(vendorId),
      this.ledger.balance(vendorId),
    ]);

    // defaults (fail-closed)
    const globalMode = (lower(policy?.global_mode ?? "manual") as GlobalMode) || "manual";
    const cadence = (lower(policy?.cadence ?? "weekly") as Cadence) || "weekly";

    const runHourUtc = clampInt(policy?.run_hour_utc ?? 3, 0, 23);
    const weekday = policy?.weekday != null ? clampInt(policy.weekday, 1, 7) : null;
    const monthday = policy?.monthday != null ? clampInt(policy.monthday, 1, 28) : null;

    const minPolicy = toBigIntSafe(policy?.min_payout_amount ?? 0);
    const maxPolicy = toBigIntSafe(policy?.max_payout_amount ?? "9000000000");

    const payoutEnabled = !!profile?.payout_enabled;
    const payoutMode = (lower(profile?.payout_mode ?? "manual") as "auto" | "manual") || "manual";
    const minVendor = toBigIntSafe(profile?.min_payout_amount ?? 0);

    return {
      vendorId,
      vendorStatus: status,
      balance: {
        availableMinor: String(toBigIntSafe((bal as any)?.available ?? 0n)),
        pendingMinor: String(toBigIntSafe((bal as any)?.pending ?? 0n)),
        currency: "XOF",
      },
      policy: {
        globalMode,
        cadence,
        weekday,
        monthday,
        runHourUtc,
        minPayoutMinor: String(minPolicy),
        maxPayoutMinor: String(maxPolicy),
      },
      profile: {
        payoutEnabled,
        payoutMode,
        minPayoutMinor: String(minVendor),
      },
      methods: (methods ?? []).map((m: any) => ({
        id: String(m.id),
        type: String(m.method_type),
        label: String(m.label ?? ""),
        masked: String(m.masked ?? ""),
        status: (lower(m.status) === "disabled" ? "disabled" : "active") as "active" | "disabled",
        isDefault: !!m.is_default,
      })),
    };
  }

  async updateMyProfile(ownerUserId: string, input: any) {
    const { vendorId, status } = await this.requireVendorByOwner(ownerUserId);

    // Very strict: only allow these fields
    const payoutEnabled =
      input?.payoutEnabled === true ? true :
      input?.payoutEnabled === false ? false :
      null;

    const payoutModeRaw = safeStr(input?.payoutMode, 16);
    const payoutMode =
      payoutModeRaw && (payoutModeRaw === "auto" || payoutModeRaw === "manual")
        ? payoutModeRaw
        : null;

    const minPayoutMinorRaw = safeStr(input?.minPayoutMinor, 32);
    const minPayoutMinor = minPayoutMinorRaw ? toBigIntSafe(minPayoutMinorRaw) : null;
    if (minPayoutMinor != null && minPayoutMinor < 0n) throw new BadRequestException("MIN_PAYOUT_INVALID");

    // policy constraint enforcement (vendor cannot exceed global max, etc.)
    const policy = await this.vo.getPolicy();
    const maxPolicy = toBigIntSafe(policy?.max_payout_amount ?? "9000000000");
    if (minPayoutMinor != null && minPayoutMinor > maxPolicy) {
      throw new BadRequestException("MIN_PAYOUT_EXCEEDS_GLOBAL_MAX");
    }

    // fail-closed: auto mode requires active vendor
    if (payoutMode === "auto" && status !== "active") {
      throw new ForbiddenException("AUTO_PAYOUT_REQUIRES_ACTIVE_VENDOR");
    }

    const row = await this.vo.upsertVendorPayoutProfile(vendorId, {
      payoutEnabled,
      payoutMode,
      minPayoutAmount: minPayoutMinor != null ? minPayoutMinor.toString() : null,
    });

    return { ok: true, profile: row };
  }

  async createMyMethod(ownerUserId: string, input: any) {
    const { vendorId, status } = await this.requireVendorByOwner(ownerUserId);
    if (status !== "active") throw new ForbiddenException("VENDOR_NOT_ACTIVE");

    const methodType = safeStr(input?.type, 32);
    if (!methodType) throw new BadRequestException("METHOD_TYPE_REQUIRED");

    const label = safeStr(input?.label, 64) ?? "";
    const isDefault = input?.isDefault === true;

    // Provider/destination fields are sensitive; store providerToken encrypted in DB (repo handles)
    const provider = safeStr(input?.provider, 32) ?? "stub";
    const providerToken = safeStr(input?.providerToken, 512); // could be bank token/mobile money token
    const masked = safeStr(input?.masked, 64) ?? "";

    if (!masked) throw new BadRequestException("METHOD_MASKED_REQUIRED");
    if (!providerToken) throw new BadRequestException("METHOD_PROVIDER_TOKEN_REQUIRED");

    // Validate provider exists
    this.registry.get(provider); // throws if unknown

    const created = await this.vo.createVendorPayoutMethod(vendorId, {
      methodType,
      label,
      provider,
      providerToken,
      masked,
      isDefault,
    });

    // return sanitized
    return {
      ok: true,
      method: {
        id: String(created.id),
        type: String(created.method_type),
        label: String(created.label ?? ""),
        masked: String(created.masked ?? ""),
        status: String(created.status),
        isDefault: !!created.is_default,
      },
    };
  }

  async patchMyMethod(ownerUserId: string, methodId: string, input: any) {
    const { vendorId } = await this.requireVendorByOwner(ownerUserId);

    const id = safeStr(methodId, 80);
    if (!id) throw new BadRequestException("METHOD_ID_REQUIRED");

    // only these fields editable
    const label = input?.label != null ? (safeStr(input.label, 64) ?? "") : null;

    const statusRaw = safeStr(input?.status, 16);
    const status =
      statusRaw && (statusRaw === "active" || statusRaw === "disabled") ? statusRaw : null;

    const isDefault = input?.isDefault === true ? true : input?.isDefault === false ? false : null;

    const row = await this.vo.patchVendorPayoutMethod(vendorId, id, {
      label,
      status,
      isDefault,
    });

    if (!row) throw new NotFoundException("METHOD_NOT_FOUND");

    return {
      ok: true,
      method: {
        id: String(row.id),
        type: String(row.method_type),
        label: String(row.label ?? ""),
        masked: String(row.masked ?? ""),
        status: String(row.status),
        isDefault: !!row.is_default,
      },
    };
  }

  // ============================================================
  // ADMIN APIs (called by admin controller)
  // ============================================================

  async adminPatchPolicy(input: any) {
    // Very strict allowlist. Everything else ignored.
    const globalModeRaw = safeStr(input?.globalMode, 16);
    const globalMode =
      globalModeRaw && (globalModeRaw === "auto" || globalModeRaw === "manual" || globalModeRaw === "paused")
        ? (globalModeRaw as GlobalMode)
        : null;

    const cadenceRaw = safeStr(input?.cadence, 16);
    const cadence =
      cadenceRaw && (cadenceRaw === "weekly" || cadenceRaw === "monthly") ? (cadenceRaw as Cadence) : null;

    const weekday = input?.weekday != null ? clampInt(input.weekday, 1, 7) : null;
    const monthday = input?.monthday != null ? clampInt(input.monthday, 1, 28) : null;
    const runHourUtc = input?.runHourUtc != null ? clampInt(input.runHourUtc, 0, 23) : null;

    const minPayoutMinor = input?.minPayoutMinor != null ? toBigIntSafe(input.minPayoutMinor) : null;
    const maxPayoutMinor = input?.maxPayoutMinor != null ? toBigIntSafe(input.maxPayoutMinor) : null;
    if (minPayoutMinor != null && minPayoutMinor < 0n) throw new BadRequestException("MIN_PAYOUT_INVALID");
    if (maxPayoutMinor != null && maxPayoutMinor < 0n) throw new BadRequestException("MAX_PAYOUT_INVALID");
    if (minPayoutMinor != null && maxPayoutMinor != null && minPayoutMinor > maxPayoutMinor) {
      throw new BadRequestException("MIN_GT_MAX");
    }

    const maxPerRun = input?.maxPayoutsPerRun != null ? clampInt(input.maxPayoutsPerRun, 1, 5000) : null;

    // monthly requires monthday; weekly requires weekday
    if (cadence === "weekly" && weekday == null) throw new BadRequestException("WEEKDAY_REQUIRED");
    if (cadence === "monthly" && monthday == null) throw new BadRequestException("MONTHDAY_REQUIRED");

    const row = await this.vo.patchPolicy({
      globalMode,
      cadence,
      weekday,
      monthday,
      runHourUtc,
      minPayoutMinor: minPayoutMinor != null ? minPayoutMinor.toString() : null,
      maxPayoutMinor: maxPayoutMinor != null ? maxPayoutMinor.toString() : null,
      maxPayoutsPerRun: maxPerRun,
    });

    return { ok: true, policy: row };
  }

  async adminOverrideVendor(vendorId: string, adminUserId: string, input: any) {
    const vId = safeStr(vendorId, 80);
    if (!vId) throw new BadRequestException("VENDOR_ID_REQUIRED");

    const actor = safeStr(adminUserId, 80) ?? "admin";

    const payoutModeRaw = safeStr(input?.payoutMode, 16);
    const payoutMode =
      payoutModeRaw && (payoutModeRaw === "auto" || payoutModeRaw === "manual") ? payoutModeRaw : null;

    const payoutEnabled =
      input?.payoutEnabled === true ? true :
      input?.payoutEnabled === false ? false :
      null;

    const minPayoutMinorRaw = input?.minPayoutMinor != null ? toBigIntSafe(input.minPayoutMinor) : null;
    if (minPayoutMinorRaw != null && minPayoutMinorRaw < 0n) throw new BadRequestException("MIN_PAYOUT_INVALID");

    const row = await this.vo.adminOverrideVendorProfile(vId, {
      payoutMode,
      payoutEnabled,
      minPayoutAmount: minPayoutMinorRaw != null ? minPayoutMinorRaw.toString() : null,
      updatedBy: actor,
    });

    if (!row) throw new NotFoundException("VENDOR_NOT_FOUND");

    return { ok: true, vendorId: vId, profile: row };
  }

  // ============================================================
  // PAYOUT ENGINE (used by workers)
  // ============================================================

  async releaseMatured(limit = 500) {
    const processed = await this.ledger.releaseMaturedPending(limit);
    return { processed };
  }

  private isDue(policy: any, now: Date):
    | { due: false; reason: string }
    | { due: true; cadence: Cadence; windowKey: string } {
    const globalMode = lower(policy?.global_mode ?? "auto");
    if (globalMode === "paused") return { due: false, reason: "GLOBAL_PAUSED" };
    if (globalMode === "manual") return { due: false, reason: "GLOBAL_MANUAL" };

    const cadence = (lower(policy?.cadence ?? "weekly") as Cadence) || "weekly";
    const runHour = clampInt(policy?.run_hour_utc ?? 3, 0, 23);

    if (now.getUTCHours() !== runHour) return { due: false, reason: "NOT_RUN_HOUR" };

    if (cadence === "weekly") {
      const weekday = clampInt(policy?.weekday ?? 5, 1, 7);
      const today = now.getUTCDay() === 0 ? 7 : now.getUTCDay();
      if (today !== weekday) return { due: false, reason: "NOT_WEEKDAY" };
      return { due: true, cadence: "weekly", windowKey: weekKey(now) };
    }

    const monthday = clampInt(policy?.monthday ?? 1, 1, 28);
    if (now.getUTCDate() !== monthday) return { due: false, reason: "NOT_MONTHDAY" };
    return { due: true, cadence: "monthly", windowKey: monthKey(now) };
  }

  async runScheduledPayoutIfDue() {
    const policy = await this.vo.getPolicy();
    if (!policy) return { skipped: true, reason: "POLICY_MISSING" };

    const now = utcNow();
    const due = this.isDue(policy, now);
    if (!due.due) return { skipped: true, reason: due.reason };

    const runId = await this.ledger.createRunIfNotExists(due.cadence, due.windowKey);

    const maxCount = clampInt(policy?.max_payouts_per_run ?? 2000, 1, 5000);
    const vendors = await this.vo.listEligibleVendorsForAutoPayout(policy, maxCount);

    let queued = 0;

    const minGlobal = toBigIntSafe(policy?.min_payout_amount ?? 0);
    const maxGlobal = toBigIntSafe(policy?.max_payout_amount ?? "9000000000");

    for (const v of vendors) {
      const vendorId = String(v.vendor_id ?? "");
      if (!vendorId) continue;

      const profileMode = lower(v.payout_mode ?? "manual");
      const profileEnabled = !!v.payout_enabled;
      if (!profileEnabled || profileMode !== "auto") continue;

      const vendorStatus = lower(v.vendor_status ?? "pending");
      if (vendorStatus !== "active") continue;

      const bal = await this.ledger.balance(vendorId);
      const available = toBigIntSafe((bal as any)?.available ?? 0);

      const minVendor = toBigIntSafe(v.min_payout_amount ?? 0);
      const min = minVendor > minGlobal ? minVendor : minGlobal;

      if (available < min || available <= 0n) continue;

      const amount = available > maxGlobal ? maxGlobal : available;
      const idemKey = `auto:${due.windowKey}:${vendorId}`;

      const payout = await this.ledger.createPayout({
        runId,
        vendorId,
        amount,
        provider: String(v.provider ?? "stub"),
        methodType: String(v.method_type ?? "bank"),
        destinationHint: String(v.masked ?? ""),
        providerToken: v.provider_token ? String(v.provider_token) : null,
        idemKey,
      });

      await this.ledger.reserveForPayout(vendorId, String(payout.id), amount);

      await this.ledger.enqueueOutbox(String(payout.id), {
        payoutId: String(payout.id),
        vendorId,
        amountMinor: amount.toString(),
        currency: "XOF",
        provider: payout.provider,
        methodType: payout.method_type,
        providerToken: payout.provider_token ?? null,
      });

      queued++;
    }

    return { skipped: false, cadence: due.cadence, windowKey: due.windowKey, queued, runId };
  }

  async processOutboxBatch(workerId: string, limit: number) {
    const batch = await this.ledger.pickOutboxBatch(clampInt(limit, 1, 200), safeStr(workerId, 80) ?? "worker");

    let ok = 0;
    let fail = 0;

    for (const msg of batch) {
      const outboxId = String(msg.id);
      const payoutId = String(msg.payout_id);
      const attempts = clampInt(msg.attempts ?? 0, 0, 100);

      try {
        const payout = await this.ledger.getPayout(payoutId);
        if (!payout) {
          await this.ledger.markOutboxDone(outboxId);
          continue;
        }

        if (String(payout.status) === "confirmed") {
          await this.ledger.markOutboxDone(outboxId);
          continue;
        }

        const providerName = String(payout.provider ?? "stub");
        const provider = this.registry.get(providerName);

        const amount = toBigIntSafe(payout.amount);

        const res = await provider.send({
          payoutId,
          vendorId: String(payout.vendor_id),
          amountMinor: amount,
          currency: "XOF",
          provider: providerName,
          methodType: String(payout.method_type),
          providerToken: payout.provider_token ?? null,
        });

        if (res.ok) {
          await this.ledger.setPayoutStatus(payoutId, {
            status: "confirmed",
            provider_ref: res.providerRef ?? null,
            failure_code: null,
            failure_message: null,
          });

          await this.ledger.finalizePayoutSuccess(String(payout.vendor_id), payoutId, amount);
          await this.ledger.markOutboxDone(outboxId);
          ok++;
        } else {
          await this.ledger.setPayoutStatus(payoutId, {
            status: "failed",
            failure_code: res.code ?? "FAILED",
            failure_message: String(res.message ?? "provider_failed").slice(0, 300),
          });

          await this.ledger.reversePayoutFailure(String(payout.vendor_id), payoutId, amount);
          await this.ledger.markOutboxDone(outboxId);
          fail++;
        }
      } catch (e) {
        await this.ledger.markOutboxRetry(outboxId, attempts, e instanceof Error ? e.message : String(e));
        fail++;
      }
    }

    return { picked: batch.length, ok, fail };
  }
}