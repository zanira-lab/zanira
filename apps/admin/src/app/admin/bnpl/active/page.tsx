"use client";

import React, { useMemo, useState } from "react";

type Currency = "USD";
type PlanType = "PAY_IN_4" | "PAY_IN_6" | "PAY_IN_12";
type PlanStatus = "ACTIVE" | "PAST_DUE" | "PAUSED" | "CLOSED";
type Severity = "LOW" | "MEDIUM" | "HIGH";

type Installment = {
  n: number;
  dueAt: string;
  amountCents: number;
  status: "DUE" | "PAID" | "FAILED";
};

type ActivePlan = {
  id: string;
  createdAt: string;
  customerName: string;
  customerId: string;
  country: string;
  planType: PlanType;
  scoreAtApproval: number;
  principalCents: number;
  feesCents: number;
  paidCents: number;
  remainingCents: number;
  nextDueAt: string;
  nextDueCents: number;
  dpd: number;
  status: PlanStatus;
  risk: Severity;
  installments: Installment[];
  notes: string;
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

function statusTone(s: PlanStatus) {
  if (s === "ACTIVE") return pill("green");
  if (s === "PAST_DUE") return pill("red");
  if (s === "PAUSED") return pill("yellow");
  return pill("gray");
}

function riskTone(r: Severity) {
  if (r === "HIGH") return pill("red");
  if (r === "MEDIUM") return pill("yellow");
  return pill("gray");
}

function scoreTone(score: number) {
  if (score >= 750) return pill("green");
  if (score >= 450) return pill("yellow");
  return pill("red");
}

function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-30">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside className="absolute right-0 top-0 h-full w-full sm:w-[620px] bg-white border-l border-zinc-200">
        <div className="p-4 border-b border-zinc-200 flex items-center justify-between gap-3">
          <p className="text-sm font-extrabold">{title}</p>
          <button
            onClick={onClose}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
          >
            Close
          </button>
        </div>
        <div className="p-4 overflow-auto h-[calc(100%-56px)]">{children}</div>
      </aside>
    </div>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3">
      <p className="text-[11px] font-extrabold text-zinc-600">{label}</p>
      <div className="mt-1 text-sm font-bold text-zinc-900">{value}</div>
    </div>
  );
}

export default function BnplActivePlansPage() {
  const currency: Currency = "USD";

  const [plans, setPlans] = useState<ActivePlan[]>([
    {
      id: "plan_771",
      createdAt: "2 days ago",
      customerName: "Sarah L.",
      customerId: "u_41",
      country: "US",
      planType: "PAY_IN_4",
      scoreAtApproval: 612,
      principalCents: 120_000,
      feesCents: 4_200,
      paidCents: 30_000,
      remainingCents: 94_200,
      nextDueAt: "Tomorrow • 10:00 AM",
      nextDueCents: 30_000,
      dpd: 0,
      status: "ACTIVE",
      risk: "MEDIUM",
      installments: [
        { n: 1, dueAt: "Paid • Jan 10", amountCents: 30_000, status: "PAID" },
        { n: 2, dueAt: "Due • Feb 10", amountCents: 30_000, status: "DUE" },
        { n: 3, dueAt: "Mar 10", amountCents: 30_000, status: "DUE" },
        { n: 4, dueAt: "Apr 10", amountCents: 30_000, status: "DUE" },
      ],
      notes: "",
    },
    {
      id: "plan_769",
      createdAt: "1 week ago",
      customerName: "John M.",
      customerId: "u_78",
      country: "CA",
      planType: "PAY_IN_6",
      scoreAtApproval: 820,
      principalCents: 250_000,
      feesCents: 8_000,
      paidCents: 83_333,
      remainingCents: 174_667,
      nextDueAt: "Today • 6:00 PM",
      nextDueCents: 41_666,
      dpd: 2,
      status: "PAST_DUE",
      risk: "HIGH",
      installments: [
        { n: 1, dueAt: "Paid • Jan 01", amountCents: 41_666, status: "PAID" },
        { n: 2, dueAt: "Paid • Feb 01", amountCents: 41_666, status: "PAID" },
        { n: 3, dueAt: "Failed • Mar 01", amountCents: 41_666, status: "FAILED" },
        { n: 4, dueAt: "Apr 01", amountCents: 41_666, status: "DUE" },
        { n: 5, dueAt: "May 01", amountCents: 41_666, status: "DUE" },
        { n: 6, dueAt: "Jun 01", amountCents: 41_670, status: "DUE" },
      ],
      notes: "Card retry failed. Needs collections contact.",
    },
  ]);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<PlanStatus | "ALL">("ALL");
  const [type, setType] = useState<PlanType | "ALL">("ALL");
  const [risk, setRisk] = useState<Severity | "ALL">("ALL");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = useMemo(() => plans.find((p) => p.id === selectedId) ?? null, [plans, selectedId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans
      .filter((p) => (status === "ALL" ? true : p.status === status))
      .filter((p) => (type === "ALL" ? true : p.planType === type))
      .filter((p) => (risk === "ALL" ? true : p.risk === risk))
      .filter((p) => {
        if (!q) return true;
        return `${p.id} ${p.customerName} ${p.customerId} ${p.country} ${p.planType} ${p.status} ${p.risk}`.toLowerCase().includes(q);
      });
  }, [plans, search, status, type, risk]);

  const totals = useMemo(() => {
    const remaining = plans.reduce((a, p) => a + p.remainingCents, 0);
    const pastDue = plans.filter((p) => p.status === "PAST_DUE").reduce((a, p) => a + p.nextDueCents, 0);
    const activeCount = plans.filter((p) => p.status === "ACTIVE" || p.status === "PAST_DUE" || p.status === "PAUSED").length;
    return { remaining, pastDue, activeCount };
  }, [plans]);

  function openPlan(id: string) {
    setSelectedId(id);
    setDrawerOpen(true);
  }
  function closeDrawer() {
    setDrawerOpen(false);
  }

  function updateSelected(patch: Partial<ActivePlan>) {
    if (!selected) return;
    setPlans((prev) => prev.map((p) => (p.id === selected.id ? { ...p, ...patch } : p)));
  }

  return (
    <main className="space-y-4">
      {/* Header */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-extrabold text-zinc-900">BNPL — Active plans</h1>
            <p className="mt-1 text-sm text-zinc-600">
              Payment schedule + remaining balance. Open a plan to view installments and update notes/status.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>
                Active count: {totals.activeCount}
              </span>
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>
                Remaining: {fmtCurrency(totals.remaining, currency)}
              </span>
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("yellow")}`}>
                Past due (next installment): {fmtCurrency(totals.pastDue, currency)}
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
              href="/admin/bnpl/overdue"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Overdue
            </a>
            <a
              href="/admin/bnpl/rules"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Rules
            </a>
            <button
              onClick={() => alert("Export CSV (mock)")}
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-extrabold text-zinc-900 hover:bg-amber-300"
            >
              Export CSV
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-zinc-200 bg-white p-4">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search plan, customer, status…"
            className="w-full lg:w-[420px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
          />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:items-center lg:gap-2">
            <label className="text-xs font-bold text-zinc-700">
              Status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">All</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="PAST_DUE">PAST DUE</option>
                <option value="PAUSED">PAUSED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
            </label>

            <label className="text-xs font-bold text-zinc-700">
              Plan type
              <select
                value={type}
                onChange={(e) => setType(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">All</option>
                <option value="PAY_IN_4">Pay in 4</option>
                <option value="PAY_IN_6">Pay in 6</option>
                <option value="PAY_IN_12">Pay in 12</option>
              </select>
            </label>

            <label className="text-xs font-bold text-zinc-700">
              Risk
              <select
                value={risk}
                onChange={(e) => setRisk(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">All</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </label>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={() => {
              setSearch("");
              setStatus("ALL");
              setType("ALL");
              setRisk("ALL");
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
          >
            Reset
          </button>
          <button
            onClick={() => {
              setStatus("PAST_DUE");
              setRisk("HIGH");
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
          >
            Past due + high risk
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-extrabold">Plans</p>
            <p className="text-xs text-zinc-600">Click a row to view installments and edit notes/status.</p>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>{filtered.length} results</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[1200px] w-full text-sm">
            <thead className="bg-zinc-50 border-b border-zinc-200">
              <tr className="text-left text-zinc-700">
                <th className="px-3 py-2 font-extrabold">Plan</th>
                <th className="px-3 py-2 font-extrabold">Customer</th>
                <th className="px-3 py-2 font-extrabold">Type</th>
                <th className="px-3 py-2 font-extrabold">Score</th>
                <th className="px-3 py-2 font-extrabold">Status</th>
                <th className="px-3 py-2 font-extrabold">Risk</th>
                <th className="px-3 py-2 font-extrabold">Principal</th>
                <th className="px-3 py-2 font-extrabold">Fees</th>
                <th className="px-3 py-2 font-extrabold">Paid</th>
                <th className="px-3 py-2 font-extrabold">Remaining</th>
                <th className="px-3 py-2 font-extrabold">Next due</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-zinc-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-3 py-6 text-zinc-600">
                    No plans match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr
                    key={p.id}
                    className="hover:bg-zinc-50 cursor-pointer"
                    onClick={() => openPlan(p.id)}
                    role="button"
                    tabIndex={0}
                  >
                    <td className="px-3 py-3">
                      <div className="font-extrabold text-zinc-900">{p.id}</div>
                      <div className="text-xs text-zinc-600">{p.createdAt}</div>
                    </td>

                    <td className="px-3 py-3">
                      <div className="font-bold">{p.customerName}</div>
                      <div className="text-xs text-zinc-600">
                        {p.customerId} • {p.country}
                      </div>
                    </td>

                    <td className="px-3 py-3">{p.planType.replaceAll("_", " ")}</td>

                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${scoreTone(p.scoreAtApproval)}`}>
                        {p.scoreAtApproval}
                      </span>
                    </td>

                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${statusTone(p.status)}`}>
                        {p.status.replaceAll("_", " ")}
                      </span>
                      {p.dpd > 0 ? <div className="mt-1 text-xs text-rose-700 font-bold">{p.dpd} DPD</div> : null}
                    </td>

                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${riskTone(p.risk)}`}>
                        {p.risk}
                      </span>
                    </td>

                    <td className="px-3 py-3 font-extrabold">{fmtCurrency(p.principalCents, currency)}</td>
                    <td className="px-3 py-3 font-extrabold">{fmtCurrency(p.feesCents, currency)}</td>
                    <td className="px-3 py-3 font-extrabold">{fmtCurrency(p.paidCents, currency)}</td>
                    <td className="px-3 py-3 font-extrabold">{fmtCurrency(p.remainingCents, currency)}</td>

                    <td className="px-3 py-3">
                      <div className="font-bold">{p.nextDueAt}</div>
                      <div className="text-xs text-zinc-600">{fmtCurrency(p.nextDueCents, currency)}</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Drawer */}
      <Drawer open={drawerOpen && !!selected} onClose={closeDrawer} title={selected ? `Plan ${selected.id}` : "Plan"}>
        {!selected ? null : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field label="Customer" value={`${selected.customerName} (${selected.customerId})`} />
              <Field label="Country" value={selected.country} />
              <Field label="Type" value={selected.planType.replaceAll("_", " ")} />
              <Field
                label="Score at approval"
                value={
                  <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${scoreTone(selected.scoreAtApproval)}`}>
                    {selected.scoreAtApproval}
                  </span>
                }
              />
              <Field label="Principal" value={fmtCurrency(selected.principalCents, currency)} />
              <Field label="Fees" value={fmtCurrency(selected.feesCents, currency)} />
              <Field label="Paid" value={fmtCurrency(selected.paidCents, currency)} />
              <Field label="Remaining" value={fmtCurrency(selected.remainingCents, currency)} />
              <Field label="Next due" value={`${selected.nextDueAt} • ${fmtCurrency(selected.nextDueCents, currency)}`} />
              <Field
                label="Status / Risk"
                value={
                  <div className="flex flex-wrap gap-2">
                    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${statusTone(selected.status)}`}>
                      {selected.status.replaceAll("_", " ")}
                    </span>
                    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${riskTone(selected.risk)}`}>
                      {selected.risk}
                    </span>
                  </div>
                }
              />
            </div>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Installments</p>
              <p className="mt-1 text-xs text-zinc-600">Schedule and payment results.</p>

              <div className="mt-3 space-y-2">
                {selected.installments.map((i) => (
                  <div key={i.n} className="rounded-lg border border-zinc-200 px-3 py-2 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-extrabold text-zinc-900">#{i.n}</div>
                      <div className="text-xs text-zinc-600">{i.dueAt}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-extrabold">{fmtCurrency(i.amountCents, currency)}</div>
                      <span
                        className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${
                          i.status === "PAID" ? pill("green") : i.status === "FAILED" ? pill("red") : pill("gray")
                        }`}
                      >
                        {i.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Admin controls (mock)</p>
              <p className="mt-1 text-xs text-zinc-600">In production: edits require RBAC + policy gate + audit log.</p>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-bold text-zinc-700">
                  Status
                  <select
                    value={selected.status}
                    onChange={(e) => updateSelected({ status: e.target.value as PlanStatus })}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="PAST_DUE">PAST DUE</option>
                    <option value="PAUSED">PAUSED</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                </label>

                <label className="text-xs font-bold text-zinc-700">
                  Risk
                  <select
                    value={selected.risk}
                    onChange={(e) => updateSelected({ risk: e.target.value as any })}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </select>
                </label>
              </div>

              <div className="mt-3">
                <label className="text-xs font-bold text-zinc-700">
                  Notes
                  <textarea
                    value={selected.notes}
                    onChange={(e) => updateSelected({ notes: e.target.value })}
                    rows={4}
                    placeholder="Internal notes…"
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
                  />
                </label>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => alert("Recalculate schedule (mock)")}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                >
                  Recalculate schedule
                </button>
                <button
                  onClick={() => alert("Trigger payment retry (mock)")}
                  className="rounded-lg bg-amber-400 px-3 py-2 text-xs font-extrabold text-zinc-900 hover:bg-amber-300"
                >
                  Retry payment
                </button>
                <a
                  href="/admin/bnpl/overdue"
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                >
                  Open collections
                </a>
              </div>
            </section>
          </div>
        )}
      </Drawer>
    </main>
  );
}
