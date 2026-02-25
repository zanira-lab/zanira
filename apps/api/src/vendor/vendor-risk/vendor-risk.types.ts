export type RiskTier = "low" | "medium" | "high" | "critical";

export type RiskSnapshot = {
  vendorId: string;
  score: number; // 0..100
  tier: RiskTier;
  signalsOpen: number;
  signalsSevere: number;
  lastSignalAt: string | null;
  computedAt: string;
  modelVersion: string;
  breakdown: any;
};