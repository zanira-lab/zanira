import { Injectable } from "@nestjs/common";
import { VendorPolicyService } from "../vendor-policy/vendor-policy.service";
import { VendorStatusService } from "../vendor-status/vendor-status.service";
import { VendorRiskRepo } from "./vendor-risk.repo";

function tierFromScore(score: number): "low" | "medium" | "high" | "critical" {
  if (score >= 90) return "critical";
  if (score >= 75) return "high";
  if (score >= 50) return "medium";
  return "low";
}

@Injectable()
export class VendorRiskService {
  private readonly modelVersion = "v1";

  constructor(
    private readonly repo: VendorRiskRepo,
    private readonly policy: VendorPolicyService,
    private readonly vendorStatus: VendorStatusService,
  ) {}

  /**
   * Compute risk score from open signals using policy weights.
   * Fail-closed: scoring never *reduces* enforcement; enforcement decisions are made separately.
   */
  async computeForVendor(vendorId: string) {
    const signals = await this.repo.listOpenSignalsForVendor(vendorId);

    const openCount = signals.length;
    const severeCount = signals.filter((s) => Number(s.severity ?? 0) >= 80).length;
    const lastSignalAt = signals[0]?.created_at ? String(signals[0].created_at) : null;

    const wOpen = await this.policy.getNumber("score.weight.open_signals", { min: 0, max: 100 });
    const wSevere = await this.policy.getNumber("score.weight.severe_signals", { min: 0, max: 200 });
    const wFraud = await this.policy.getNumber("score.weight.fraud", { min: 0, max: 200 });

    const hasFraud = signals.some((s) => String(s.signal_type ?? "") === "fraud" && Number(s.severity ?? 0) >= 60);

    let score =
      openCount * wOpen +
      severeCount * wSevere +
      (hasFraud ? wFraud : 0);

    // clamp 0..100
    score = Math.max(0, Math.min(100, Math.floor(score)));

    const tier = tierFromScore(score);

    const breakdown = {
      openCount,
      severeCount,
      hasFraud,
      weights: { wOpen, wSevere, wFraud },
      signalsTop: signals.slice(0, 5).map((s) => ({
        id: s.id,
        type: s.signal_type,
        severity: s.severity,
        code: s.code,
      })),
    };

    await this.repo.upsertRiskScore({
      vendorId,
      score,
      tier,
      signalsOpen: openCount,
      signalsSevere: severeCount,
      lastSignalAt,
      modelVersion: this.modelVersion,
      breakdown,
    });

    return { vendorId, score, tier, openCount, severeCount };
  }

  /**
   * Apply policy thresholds based on the computed score and/or high-severity signals.
   * Fail-closed: only escalates (active -> suspended/frozen).
   */
  async enforceFromScore(vendorId: string) {
    const rs = await this.repo.getRiskScore(vendorId);
    if (!rs) return { ok: false, reason: "NO_SCORE" };

    const freezeMin = await this.policy.getNumber("risk.freeze.min", { min: 1, max: 100 });
    const suspendMin = await this.policy.getNumber("risk.suspend.min", { min: 1, max: 100 });

    const score = Number(rs.score ?? 0);

    if (score >= freezeMin) {
      await this.vendorStatus.changeStatus({
        vendorId,
        toStatus: "frozen",
        actorType: "system",
        actorId: "risk-engine",
        reasonCode: "risk_threshold_freeze",
        reason: `Auto freeze: score=${score} >= ${freezeMin}`,
      });
      return { ok: true, action: "frozen", score };
    }

    if (score >= suspendMin) {
      await this.vendorStatus.changeStatus({
        vendorId,
        toStatus: "suspended",
        actorType: "system",
        actorId: "risk-engine",
        reasonCode: "risk_threshold_suspend",
        reason: `Auto suspend: score=${score} >= ${suspendMin}`,
      });
      return { ok: true, action: "suspended", score };
    }

    return { ok: true, action: "none", score };
  }
}