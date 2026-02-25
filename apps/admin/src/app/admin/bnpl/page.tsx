"use client";

import React, { useMemo, useState } from "react";

type Currency = "USD";
type Severity = "LOW" | "MEDIUM" | "HIGH";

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

function Card({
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
          <h1 className="text-lg sm:text-xl font-extrabold text-zinc-900">{title}</h1>
          {subtitle ? <p className="mt-1 text-sm text-zinc-600">{subtitle}</p> : null}
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <p className="text-xs text-zinc-600">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-zinc-900">{value}</p>
      {hint ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
    </div>
  );
}

type Alert = {
  id: string;
  createdAt: string;
  message: string;
  severity: Severity;
  href: string;
};

export default function BnplOverviewPage() {
  const currency: Currency = "USD";

  const exposure = {
    outstandingPrincipalCents: 4_820_000_00,
    overduePrincipalCents: 410_000_00,
    defaultRatePct: 2.7,
    dueTodayCount: 38,
    delinquentCount: 14,
  };

  const funnel = [
    { step: "Reminded", count: 420 },
    { step: "Promised", count: 180 },
    { step: "Paid", count: 122 },
    { step: "Escalated", count: 41 },
  ];

  const riskBuckets = [
    { label: "0–199", count: 12 },
    { label: "200–399", count: 71 },
    { label: "400–599", count: 211 },
    { label: "600–799", count: 167 },
    { label: "800–999", count: 39 },
  ];

  const alerts: Alert[] = [
    {
      id: "bnpl_alert_21",
      createdAt: "Today • 9:14 AM",
      message: "Overdue spike in segment: New customers (0–30 days)",
      severity: "HIGH",
      href: "/admin/bnpl/overdue",
    },
    {
      id: "bnpl_alert_20",
      createdAt: "Today • 8:22 AM",
      message: "High-risk approvals threshold reached (review scoring bounds)",
      severity: "MEDIUM",
      href: "/admin/bnpl/rules",
    },
  ];

  const [query, setQuery] = useState("");

  const filteredAlerts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return alerts;
    return alerts.filter((a) => `${a.message} ${a.severity}`.toLowerCase().includes(q));
  }, [alerts, query]);

  return (
    <main className="space-y-6">
      <Card
        title="BNPL — Overview"
        subtitle="Exposure, collections, risk distribution, and live overdue alerts."
        right={
          <div className="flex flex-wrap gap-2">
            <a
              href="/admin/bnpl/applications"
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-extrabold text-zinc-900 hover:bg-amber-300"
            >
              Review applications
            </a>
            <a
              href="/admin/bnpl/rules"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Rules
            </a>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Stat
            label="Outstanding principal"
            value={fmtCurrency(exposure.outstandingPrincipalCents, currency)}
            hint="Real-time"
          />
          <Stat
            label="Overdue principal"
            value={fmtCurrency(exposure.overduePrincipalCents, currency)}
            hint={`${exposure.delinquentCount} delinquent`}
          />
          <Stat label="Default rate" value={`${exposure.defaultRatePct.toFixed(1)}%`} hint="Rolling 30d" />
          <Stat label="Due today" value={`${exposure.dueTodayCount}`} hint="Plans with payments due" />
          <Stat label="Delinquent" value={`${exposure.delinquentCount}`} hint="Overdue > 0 days" />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-zinc-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-extrabold">Collections funnel</p>
              <a href="/admin/bnpl/overdue" className="text-xs font-bold text-zinc-600 hover:underline">
                Open overdue →
              </a>
            </div>
            <p className="mt-1 text-xs text-zinc-600">Reminded → Promised → Paid → Escalated</p>
            <div className="mt-3 space-y-2">
              {funnel.map((s) => (
                <div key={s.step} className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2">
                  <span className="text-sm font-bold text-zinc-800">{s.step}</span>
                  <span className={`shrink-0 inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>
                    {s.count}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-zinc-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-extrabold">Risk distribution</p>
              <a href="/admin/bnpl/rules" className="text-xs font-bold text-zinc-600 hover:underline">
                Scoring config →
              </a>
            </div>
            <p className="mt-1 text-xs text-zinc-600">Score buckets distribution</p>
            <div className="mt-3 space-y-2">
              {riskBuckets.map((b) => (
                <div key={b.label} className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2">
                  <span className="text-sm font-bold text-zinc-800">{b.label}</span>
                  <span className={`shrink-0 inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("blue")}`}>
                    {b.count}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-extrabold">Overdue alerts feed</p>
              <p className="text-xs text-zinc-600">Real-time alerts for spikes, high-risk activity, and overdue surges.</p>
            </div>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter alerts…"
              className="w-full sm:w-[320px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
            />
          </div>

          <div className="mt-3 space-y-2">
            {filteredAlerts.length === 0 ? (
              <p className="text-sm text-zinc-600">No alerts match your filter.</p>
            ) : (
              filteredAlerts.map((a) => (
                <a key={a.id} href={a.href} className="block rounded-lg border border-zinc-200 px-3 py-3 hover:bg-zinc-50">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-zinc-900">{a.message}</p>
                      <p className="mt-1 text-xs text-zinc-600">{a.createdAt}</p>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${
                        a.severity === "HIGH" ? pill("red") : a.severity === "MEDIUM" ? pill("yellow") : pill("gray")
                      }`}
                    >
                      {a.severity}
                    </span>
                  </div>
                </a>
              ))
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        <a className="rounded-xl border border-zinc-200 bg-white p-4 hover:bg-zinc-50" href="/admin/bnpl/applications">
          <p className="text-sm font-extrabold">Applications</p>
          <p className="mt-1 text-xs text-zinc-600">Review queue, approve/decline, KYC links.</p>
        </a>
        <a className="rounded-xl border border-zinc-200 bg-white p-4 hover:bg-zinc-50" href="/admin/bnpl/active">
          <p className="text-sm font-extrabold">Active plans</p>
          <p className="mt-1 text-xs text-zinc-600">Payment schedule, remaining balance.</p>
        </a>
        <a className="rounded-xl border border-zinc-200 bg-white p-4 hover:bg-zinc-50" href="/admin/bnpl/overdue">
          <p className="text-sm font-extrabold">Overdue & collections</p>
          <p className="mt-1 text-xs text-zinc-600">Dunning steps, escalations.</p>
        </a>
        <a className="rounded-xl border border-zinc-200 bg-white p-4 hover:bg-zinc-50" href="/admin/bnpl/rules">
          <p className="text-sm font-extrabold">Rules</p>
          <p className="mt-1 text-xs text-zinc-600">Limits, fees, grace periods, scoring config.</p>
        </a>
      </div>
    </main>
  );
}
