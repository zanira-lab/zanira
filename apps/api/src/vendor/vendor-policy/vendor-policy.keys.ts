export const POLICY_KEYS = {
  // risk thresholds
  risk_freeze_min: "risk.freeze.min",           // number (0..100)
  risk_suspend_min: "risk.suspend.min",         // number (0..100)

  // signal thresholds
  fraud_freeze_severity: "signal.fraud.freeze.severity",         // number (1..100)
  policy_suspend_severity: "signal.policy.suspend.severity",     // number (1..100)

  // rate limits
  appeals_open_limit: "appeals.open.limit",     // number
  appeals_cooldown_hours: "appeals.cooldown.hours", // number

  // scoring weights (v1)
  score_weight_open_signals: "score.weight.open_signals", // number
  score_weight_severe_signals: "score.weight.severe_signals", // number
  score_weight_fraud: "score.weight.fraud", // number
} as const;

export type PolicyKey = (typeof POLICY_KEYS)[keyof typeof POLICY_KEYS];

export const POLICY_DEFAULTS: Record<PolicyKey, any> = {
  "risk.freeze.min": 85,
  "risk.suspend.min": 65,

  "signal.fraud.freeze.severity": 80,
  "signal.policy.suspend.severity": 60,

  "appeals.open.limit": 1,
  "appeals.cooldown.hours": 72,

  "score.weight.open_signals": 2,
  "score.weight.severe_signals": 8,
  "score.weight.fraud": 25,
};