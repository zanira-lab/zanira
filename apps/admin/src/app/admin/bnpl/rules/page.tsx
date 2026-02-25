"use client";

import React, { useMemo, useState } from "react";

type Currency = "USD";
type PlanType = "PAY_IN_4" | "PAY_IN_6" | "PAY_IN_12";
type Segment = "NEW" | "RETURNING" | "VIP";
type Country = "US" | "CA" | "FR" | "CD";

type FeePolicy = {
  aprBps: number; // e.g. 1999 => 19.99% APR
  originationBps: number; // charged once on principal
  lateFeeCents: number; // flat late fee
  graceDays: number; // days until late fee / escalation
  maxRetries: number; // payment retries
  autopayRequired: boolean;
};

type LimitsPolicy = {
  minScore: number; // minimum risk score to qualify
  baseLimitCents: number; // starting limit
  maxLimitCents: number; // cap
  vipBoostBps: number; // VIP increases limit
  newUserCapCents: number; // cap for NEW segment
  returningCapCents: number; // cap for RETURNING
  perCountryCaps: Record<Country, number>;
};

type ScoringPolicy = {
  // weights sum ~ 100, purely illustrative
  wIncome: number;
  wHistory: number;
  wUtilization: number;
  wFraudSignals: number;
  wKyc: number;
  thresholds: {
    approveMin: number;
    reviewMin: number;
    declineMax: number;
  };
};

type Ruleset = {
  id: string;
  name: string;
  enabled: boolean;
  countries: Country[];
  segments: Segment[];
  planTypes: PlanType[];
  fees: FeePolicy;
  limits: LimitsPolicy;
  scoring: ScoringPolicy;
  updatedAt: string;
  updatedBy: string;
  changeWindowNote: string;
};

function pill(kind: "green" | "yellow" | "red" | "blue" | "gray") {
  switch (kind) {
    case "green":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "yellow":
      return "bg-amber-50 text-amber-900 border-amber-200";
    case "red":
      return "bg-rose-50 text-rose-800 border-rose-200";
    case "blue":
      return "bg-sky-50 text-sky-800 border-sky-200";
    case "gray":
      return "bg-zinc-50 text-zinc-700 border-zinc-200";
  }
}

function fmtCurrency(cents: number, currency: Currency) {
  return (cents / 100).toLocaleString(undefined, { style: "currency", currency });
}
function fmtPct(bps: number) {
  return `${(bps / 100).toFixed(2)}%`;
}

function Section({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
      <div className="p-5 border-b border-zinc-200 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-zinc-900">{title}</h2>
          {subtitle ? <p className="mt-1 text-sm text-zinc-600">{subtitle}</p> : null}
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <div className="text-xs font-extrabold text-zinc-700">{label}</div>
      <div className="mt-1">{children}</div>
      {hint ? <div className="mt-1 text-[11px] text-zinc-500">{hint}</div> : null}
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-extrabold hover:bg-zinc-50"
      aria-pressed={checked}
    >
      <span
        className={`inline-flex h-5 w-9 items-center rounded-full border ${
          checked ? "bg-emerald-100 border-emerald-200 justify-end" : "bg-zinc-100 border-zinc-200 justify-start"
        } px-0.5`}
      >
        <span className="h-4 w-4 rounded-full bg-white border border-zinc-200" />
      </span>
      <span>{label}</span>
    </button>
  );
}

export default function BnplRulesPage() {
  const currency: Currency = "USD";

  const [ruleset, setRuleset] = useState<Ruleset>({
    id: "ruleset_default",
    name: "Default BNPL ruleset",
    enabled: true,
    countries: ["US", "CA", "FR", "CD"],
    segments: ["NEW", "RETURNING", "VIP"],
    planTypes: ["PAY_IN_4", "PAY_IN_6", "PAY_IN_12"],
    fees: {
      aprBps: 1999,
      originationBps: 150,
      lateFeeCents: 1500,
      graceDays: 3,
      maxRetries: 3,
      autopayRequired: true,
    },
    limits: {
      minScore: 420,
      baseLimitCents: 50_000,
      maxLimitCents: 500_000,
      vipBoostBps: 2500,
      newUserCapCents: 120_000,
      returningCapCents: 300_000,
      perCountryCaps: { US: 500_000, CA: 350_000, FR: 250_000, CD: 150_000 },
    },
    scoring: {
      wIncome: 20,
      wHistory: 35,
      wUtilization: 20,
      wFraudSignals: 15,
      wKyc: 10,
      thresholds: {
        approveMin: 700,
        reviewMin: 500,
        declineMax: 499,
      },
    },
    updatedAt: "Today • 9:12 AM",
    updatedBy: "admin_finance",
    changeWindowNote: "Policy-gated + audited (mock). Use 2-person approval for production.",
  });

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const computed = useMemo(() => {
    const weightsSum =
      ruleset.scoring.wIncome +
      ruleset.scoring.wHistory +
      ruleset.scoring.wUtilization +
      ruleset.scoring.wFraudSignals +
      ruleset.scoring.wKyc;

    const approve = ruleset.scoring.thresholds.approveMin;
    const review = ruleset.scoring.thresholds.reviewMin;
    const declineMax = ruleset.scoring.thresholds.declineMax;

    const thresholdsOk = approve > review && review > declineMax;

    return { weightsSum, thresholdsOk };
  }, [ruleset]);

  function patch(p: Partial<Ruleset>) {
    setRuleset((r) => ({ ...r, ...p }));
    setDirty(true);
  }

  function patchFees(p: Partial<FeePolicy>) {
    setRuleset((r) => ({ ...r, fees: { ...r.fees, ...p } }));
    setDirty(true);
  }

  function patchLimits(p: Partial<LimitsPolicy>) {
    setRuleset((r) => ({ ...r, limits: { ...r.limits, ...p } }));
    setDirty(true);
  }

  function patchCountryCap(country: Country, capCents: number) {
    setRuleset((r) => ({
      ...r,
      limits: { ...r.limits, perCountryCaps: { ...r.limits.perCountryCaps, [country]: capCents } },
    }));
    setDirty(true);
  }

  function patchScoring(p: Partial<ScoringPolicy>) {
    setRuleset((r) => ({ ...r, scoring: { ...r.scoring, ...p } }));
    setDirty(true);
  }

  function patchThresholds(p: Partial<ScoringPolicy["thresholds"]>) {
    setRuleset((r) => ({ ...r, scoring: { ...r.scoring, thresholds: { ...r.scoring.thresholds, ...p } } }));
    setDirty(true);
  }

  async function save() {
    setSaving(true);
    try {
      await new Promise((res) => setTimeout(res, 400));
      patch({ updatedAt: "Just now", updatedBy: "admin_finance" });
      setDirty(false);
      alert("Saved (mock). In production: require policy check + audit + 2-person approval.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="space-y-4">
      {/* Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-extrabold text-zinc-900">BNPL — Rules & scoring config</h1>
            <p className="mt-1 text-sm text-zinc-600">
              Manage limits, fees, grace periods, and scoring parameters. Changes should be policy-gated + audited.
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${ruleset.enabled ? pill("green") : pill("gray")}`}>
                {ruleset.enabled ? "Enabled" : "Disabled"}
              </span>
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>
                Updated: {ruleset.updatedAt} • {ruleset.updatedBy}
              </span>
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${dirty ? pill("yellow") : pill("gray")}`}>
                {dirty ? "Unsaved changes" : "Up to date"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href="/admin/bnpl"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Overview
            </a>
            <a
              href="/admin/bnpl/applications"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Applications
            </a>
            <button
              onClick={() => alert("Preview impact (mock): show approval-rate + loss projections")}
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Preview impact
            </button>
            <button
              disabled={!dirty || saving}
              onClick={save}
              className={`rounded-lg px-4 py-2 text-sm font-extrabold ${
                !dirty || saving ? "bg-zinc-200 text-zinc-600 cursor-not-allowed" : "bg-amber-400 text-zinc-900 hover:bg-amber-300"
              }`}
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </div>

      {/* Scope */}
      <Section
        title="Scope"
        subtitle="Which countries, segments, and plan types this ruleset applies to."
        right={<Toggle checked={ruleset.enabled} onChange={(v) => patch({ enabled: v })} label="Enabled" />}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label="Countries">
            <div className="flex flex-wrap gap-2">
              {(["US", "CA", "FR", "CD"] as const).map((c) => {
                const active = ruleset.countries.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      const next = active ? ruleset.countries.filter((x) => x !== c) : [...ruleset.countries, c];
                      patch({ countries: next });
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-extrabold ${active ? pill("blue") : "bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-50"}`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label="Segments">
            <div className="flex flex-wrap gap-2">
              {(["NEW", "RETURNING", "VIP"] as const).map((s) => {
                const active = ruleset.segments.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      const next = active ? ruleset.segments.filter((x) => x !== s) : [...ruleset.segments, s];
                      patch({ segments: next });
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-extrabold ${active ? pill("blue") : "bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-50"}`}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label="Plan types">
            <div className="flex flex-wrap gap-2">
              {(["PAY_IN_4", "PAY_IN_6", "PAY_IN_12"] as const).map((p) => {
                const active = ruleset.planTypes.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      const next = active ? ruleset.planTypes.filter((x) => x !== p) : [...ruleset.planTypes, p];
                      patch({ planTypes: next });
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-extrabold ${active ? pill("blue") : "bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-50"}`}
                  >
                    {p.replaceAll("_", " ")}
                  </button>
                );
              })}
            </div>
          </Field>
        </div>

        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700">
          <span className="font-extrabold">Note:</span> {ruleset.changeWindowNote}
        </div>
      </Section>

      {/* Fees */}
      <Section
        title="Fees & grace"
        subtitle="APR, origination, late fee, grace period, and retry controls."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="APR (bps)" hint={`Displayed as: ${fmtPct(ruleset.fees.aprBps)}`}>
            <input
              type="number"
              value={ruleset.fees.aprBps}
              onChange={(e) => patchFees({ aprBps: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Origination (bps)" hint={`Displayed as: ${fmtPct(ruleset.fees.originationBps)} (one-time)`}>
            <input
              type="number"
              value={ruleset.fees.originationBps}
              onChange={(e) => patchFees({ originationBps: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Late fee (cents)" hint={`Displayed as: ${fmtCurrency(ruleset.fees.lateFeeCents, currency)}`}>
            <input
              type="number"
              value={ruleset.fees.lateFeeCents}
              onChange={(e) => patchFees({ lateFeeCents: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Grace days" hint="How many days past due before late fee/escalation eligibility.">
            <input
              type="number"
              value={ruleset.fees.graceDays}
              onChange={(e) => patchFees({ graceDays: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Max payment retries" hint="Automatic retry attempts for failed collections.">
            <input
              type="number"
              value={ruleset.fees.maxRetries}
              onChange={(e) => patchFees({ maxRetries: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Autopay required" hint="If enabled, BNPL requires saved payment method with autopay.">
            <div className="flex items-center gap-2">
              <Toggle
                checked={ruleset.fees.autopayRequired}
                onChange={(v) => patchFees({ autopayRequired: v })}
                label={ruleset.fees.autopayRequired ? "Required" : "Optional"}
              />
            </div>
          </Field>
        </div>
      </Section>

      {/* Limits */}
      <Section
        title="Limits"
        subtitle="Qualification, base/max limits, and segment/country caps."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Minimum score to qualify">
            <input
              type="number"
              value={ruleset.limits.minScore}
              onChange={(e) => patchLimits({ minScore: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Base limit (cents)" hint={fmtCurrency(ruleset.limits.baseLimitCents, currency)}>
            <input
              type="number"
              value={ruleset.limits.baseLimitCents}
              onChange={(e) => patchLimits({ baseLimitCents: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Max limit (cents)" hint={fmtCurrency(ruleset.limits.maxLimitCents, currency)}>
            <input
              type="number"
              value={ruleset.limits.maxLimitCents}
              onChange={(e) => patchLimits({ maxLimitCents: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="VIP boost (bps)" hint="Increases eligible limit for VIPs.">
            <input
              type="number"
              value={ruleset.limits.vipBoostBps}
              onChange={(e) => patchLimits({ vipBoostBps: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="New user cap (cents)" hint={fmtCurrency(ruleset.limits.newUserCapCents, currency)}>
            <input
              type="number"
              value={ruleset.limits.newUserCapCents}
              onChange={(e) => patchLimits({ newUserCapCents: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          <Field label="Returning cap (cents)" hint={fmtCurrency(ruleset.limits.returningCapCents, currency)}>
            <input
              type="number"
              value={ruleset.limits.returningCapCents}
              onChange={(e) => patchLimits({ returningCapCents: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>
        </div>

        <div className="mt-4 rounded-xl border border-zinc-200 bg-white overflow-hidden">
          <div className="p-4 border-b border-zinc-200 flex items-center justify-between">
            <p className="text-sm font-extrabold">Per-country caps</p>
            <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>
              {Object.keys(ruleset.limits.perCountryCaps).length} countries
            </span>
          </div>

          <div className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(["US", "CA", "FR", "CD"] as const).map((c) => (
              <Field key={c} label={`${c} cap (cents)`} hint={fmtCurrency(ruleset.limits.perCountryCaps[c], currency)}>
                <input
                  type="number"
                  value={ruleset.limits.perCountryCaps[c]}
                  onChange={(e) => patchCountryCap(c, Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                />
              </Field>
            ))}
          </div>
        </div>
      </Section>

      {/* Scoring */}
      <Section
        title="Scoring"
        subtitle="Weights and thresholds that route decisions: approve / manual review / decline."
        right={
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${
              computed.weightsSum === 100 ? pill("green") : pill("yellow")
            }`}
          >
            Weights sum: {computed.weightsSum}
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Income weight">
            <input
              type="number"
              value={ruleset.scoring.wIncome}
              onChange={(e) => patchScoring({ wIncome: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>
          <Field label="History weight">
            <input
              type="number"
              value={ruleset.scoring.wHistory}
              onChange={(e) => patchScoring({ wHistory: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>
          <Field label="Utilization weight">
            <input
              type="number"
              value={ruleset.scoring.wUtilization}
              onChange={(e) => patchScoring({ wUtilization: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>
          <Field label="Fraud signals weight">
            <input
              type="number"
              value={ruleset.scoring.wFraudSignals}
              onChange={(e) => patchScoring({ wFraudSignals: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>
          <Field label="KYC weight">
            <input
              type="number"
              value={ruleset.scoring.wKyc}
              onChange={(e) => patchScoring({ wKyc: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </Field>
        </div>

        <div className="mt-4 rounded-xl border border-zinc-200 bg-white overflow-hidden">
          <div className="p-4 border-b border-zinc-200 flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-extrabold">Decision thresholds</p>
              <p className="text-xs text-zinc-600">Approve if score ≥ approveMin; review if ≥ reviewMin; else decline.</p>
            </div>
            <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${computed.thresholdsOk ? pill("green") : pill("red")}`}>
              {computed.thresholdsOk ? "OK" : "Invalid thresholds"}
            </span>
          </div>

          <div className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Approve min">
              <input
                type="number"
                value={ruleset.scoring.thresholds.approveMin}
                onChange={(e) => patchThresholds({ approveMin: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="Review min">
              <input
                type="number"
                value={ruleset.scoring.thresholds.reviewMin}
                onChange={(e) => patchThresholds({ reviewMin: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="Decline max">
              <input
                type="number"
                value={ruleset.scoring.thresholds.declineMax}
                onChange={(e) => patchThresholds({ declineMax: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700">
          <span className="font-extrabold">Safety reminder:</span> In production, rule updates should require:
          <ul className="mt-2 list-disc pl-5">
            <li>RBAC permission (Finance Admin / Risk Admin)</li>
            <li>2-person approval for high-impact parameters</li>
            <li>append-only audit log with request-id, IP, actor, diff</li>
            <li>rollout controls (percentage rollout / country rollout)</li>
          </ul>
        </div>
      </Section>
    </main>
  );
}
