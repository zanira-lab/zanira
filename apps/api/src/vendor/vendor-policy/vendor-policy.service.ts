import { BadRequestException, Injectable } from "@nestjs/common";
import { VendorPolicyRepo } from "./vendor-policy.repo";
import { POLICY_DEFAULTS, type PolicyKey } from "./vendor-policy.keys";

function clampInt(n: any, min: number, max: number, def: number) {
  const x = Number(n);
  if (!Number.isFinite(x)) return def;
  return Math.max(min, Math.min(max, Math.floor(x)));
}

@Injectable()
export class VendorPolicyService {
  constructor(private readonly repo: VendorPolicyRepo) {}

  async getNumber(key: PolicyKey, opts?: { min?: number; max?: number }) {
    const row = await this.repo.get(key);
    const def = POLICY_DEFAULTS[key];
    const min = opts?.min ?? 0;
    const max = opts?.max ?? 10_000;
    return clampInt(row?.value, min, max, def);
  }

  async getAny(key: PolicyKey) {
    const row = await this.repo.get(key);
    return row?.value ?? POLICY_DEFAULTS[key];
  }

  // Admin writes must validate keys and value shapes (fail-closed)
  async set(key: PolicyKey, value: unknown, updatedBy: string | null) {
    // enforce numeric keys
    const numericKeys: PolicyKey[] = [
      "risk.freeze.min",
      "risk.suspend.min",
      "signal.fraud.freeze.severity",
      "signal.policy.suspend.severity",
      "appeals.open.limit",
      "appeals.cooldown.hours",
      "score.weight.open_signals",
      "score.weight.severe_signals",
      "score.weight.fraud",
    ];

    if (numericKeys.includes(key)) {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new BadRequestException("POLICY_VALUE_INVALID");
    }

    return this.repo.upsert({ key, value, updatedBy });
  }

  list(prefix?: string | null) {
    return this.repo.list(prefix ?? null);
  }
}