"use client";

import React, { useMemo, useState } from "react";

type Currency = "USD";
type Severity = "LOW" | "MEDIUM" | "HIGH";
type DpdBucket = "1-7" | "8-30" | "31-60" | "60+";
type ActionType =
  | "REMINDER_SMS"
  | "REMINDER_EMAIL"
  | "CALL_ATTEMPT"
  | "PROMISE_TO_PAY"
  | "PAYMENT_RECEIVED"
  | "FEE_WAIVED"
  | "PLAN_RESTRUCTURE"
  | "ESCALATE"
  | "WRITE_OFF"
  | "NOTE";

type CaseStatus = "OPEN" | "IN_PROGRESS" | "PROMISED" | "PAID" | "ESCALATED" | "CLOSED";

type OverdueCase = {
  id: string;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerId: string;
  country: string;
  planId: string;
  score: number;
  dpd: number; // days past due
  bucket: DpdBucket;
  outstandingCents: number;
  overdueCents: number;
  nextDueAt: string;
  status: CaseStatus;
  priority: Severity;
  lastActionAt: string;
  lastAction: string;
  tags: string[];
};

type ActionLog = {
  id: string;
  caseId: string;
  at: string;
  actor: string; // admin username/id
  type: ActionType;
  note?: string;
  amountCents?: number;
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

function severityTone(s: Severity) {
  if (s === "HIGH") return pill("red");
  if (s === "MEDIUM") return pill("yellow");
  return pill("gray");
}

function statusTone(s: CaseStatus) {
  if (s === "PAID" || s === "CLOSED") return pill("green");
  if (s === "ESCALATED") return pill("red");
  if (s === "PROMISED") return pill("blue");
  if (s === "IN_PROGRESS") return pill("yellow");
  return pill("gray");
}

function scoreTone(score: number) {
  if (score >= 750) return pill("green");
  if (score >= 450) return pill("yellow");
  return pill("red");
}

function dpdTone(dpd: number) {
  if (dpd >= 60) return pill("red");
  if (dpd >= 31) return pill("yellow");
  return pill("gray");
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
      <aside className="absolute right-0 top-0 h-full w-full sm:w-[600px] bg-white border-l border-zinc-200">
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

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3">
      <p className="text-[11px] font-extrabold text-zinc-600">{label}</p>
      <div className="mt-1 text-sm font-bold text-zinc-900">{value}</div>
    </div>
  );
}

function actionLabel(t: ActionType) {
  switch (t) {
    case "REMINDER_SMS":
      return "Reminder (SMS)";
    case "REMINDER_EMAIL":
      return "Reminder (Email)";
    case "CALL_ATTEMPT":
      return "Call attempt";
    case "PROMISE_TO_PAY":
      return "Promise to pay";
    case "PAYMENT_RECEIVED":
      return "Payment received";
    case "FEE_WAIVED":
      return "Fee waived";
    case "PLAN_RESTRUCTURE":
      return "Plan restructure";
    case "ESCALATE":
      return "Escalated";
    case "WRITE_OFF":
      return "Write-off";
    case "NOTE":
      return "Note";
  }
}

function recommendNextStep(c: OverdueCase): { type: ActionType; note: string } {
  if (c.status === "PAID" || c.status === "CLOSED") return { type: "NOTE", note: "Case is closed." };
  if (c.dpd >= 60) return { type: "ESCALATE", note: "Escalate to manual collections / legal workflow." };
  if (c.dpd >= 31) return { type: "CALL_ATTEMPT", note: "Attempt phone call; require payment plan or partial pay today." };
  if (c.dpd >= 8) return { type: "REMINDER_SMS", note: "Send SMS reminder with payment link; notify of late fee policy." };
  return { type: "REMINDER_EMAIL", note: "Send email reminder + in-app notification." };
}

export default function BnplOverdueCollectionsPage() {
  const currency: Currency = "USD";

  // Mock cases (wire to API later)
  const [cases, setCases] = useState<OverdueCase[]>([
    {
      id: "case_1009",
      createdAt: "Yesterday • 6:12 PM",
      updatedAt: "Today • 9:02 AM",
      customerName: "Sarah L.",
      customerId: "u_41",
      country: "US",
      planId: "plan_771",
      score: 392,
      dpd: 12,
      bucket: "8-30",
      outstandingCents: 180_000,
      overdueCents: 45_000,
      nextDueAt: "Tomorrow • 10:00 AM",
      status: "IN_PROGRESS",
      priority: "HIGH",
      lastActionAt: "Today • 8:40 AM",
      lastAction: "Reminder (SMS)",
      tags: ["new-user", "kyc-in-review"],
    },
    {
      id: "case_1008",
      createdAt: "3 days ago",
      updatedAt: "Today • 7:50 AM",
      customerName: "John M.",
      customerId: "u_78",
      country: "CA",
      planId: "plan_769",
      score: 812,
      dpd: 3,
      bucket: "1-7",
      outstandingCents: 95_000,
      overdueCents: 18_000,
      nextDueAt: "In 2 days",
      status: "OPEN",
      priority: "MEDIUM",
      lastActionAt: "Today • 7:49 AM",
      lastAction: "Reminder (Email)",
      tags: ["returning"],
    },
    {
      id: "case_1007",
      createdAt: "2 weeks ago",
      updatedAt: "Today • 8:05 AM",
      customerName: "Amir S.",
      customerId: "u_22",
      country: "FR",
      planId: "plan_742",
      score: 458,
      dpd: 67,
      bucket: "60+",
      outstandingCents: 410_000,
      overdueCents: 210_000,
      nextDueAt: "—",
      status: "ESCALATED",
      priority: "HIGH",
      lastActionAt: "Yesterday • 4:10 PM",
      lastAction: "Escalated",
      tags: ["repeat-delinquent"],
    },
  ]);

  // Mock logs (append-only model in backend)
  const [logs, setLogs] = useState<ActionLog[]>([
    { id: "log_1", caseId: "case_1009", at: "Today • 8:40 AM", actor: "admin_finance", type: "REMINDER_SMS", note: "Sent payment link." },
    { id: "log_2", caseId: "case_1009", at: "Today • 8:55 AM", actor: "admin_finance", type: "CALL_ATTEMPT", note: "No answer; left voicemail." },
    { id: "log_3", caseId: "case_1007", at: "Yesterday • 4:10 PM", actor: "admin_manager", type: "ESCALATE", note: "Escalated to manual collections." },
    { id: "log_4", caseId: "case_1008", at: "Today • 7:49 AM", actor: "system", type: "REMINDER_EMAIL", note: "Auto email reminder." },
  ]);

  const [search, setSearch] = useState("");
  const [bucket, setBucket] = useState<DpdBucket | "ALL">("ALL");
  const [status, setStatus] = useState<CaseStatus | "ALL">("ALL");
  const [priority, setPriority] = useState<Severity | "ALL">("ALL");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = useMemo(() => cases.find((c) => c.id === selectedId) ?? null, [cases, selectedId]);

  const stats = useMemo(() => {
    const outstanding = cases.reduce((a, c) => a + c.outstandingCents, 0);
    const overdue = cases.reduce((a, c) => a + c.overdueCents, 0);
    const open = cases.filter((c) => c.status === "OPEN" || c.status === "IN_PROGRESS" || c.status === "PROMISED").length;
    const escalated = cases.filter((c) => c.status === "ESCALATED").length;
    return { outstanding, overdue, open, escalated };
  }, [cases]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases
      .filter((c) => (bucket === "ALL" ? true : c.bucket === bucket))
      .filter((c) => (status === "ALL" ? true : c.status === status))
      .filter((c) => (priority === "ALL" ? true : c.priority === priority))
      .filter((c) => {
        if (!q) return true;
        return `${c.id} ${c.customerName} ${c.customerId} ${c.planId} ${c.country} ${c.status} ${c.bucket} ${c.priority}`
          .toLowerCase()
          .includes(q);
      });
  }, [cases, search, bucket, status, priority]);

  const selectedLogs = useMemo(() => {
    if (!selected) return [];
    return logs.filter((l) => l.caseId === selected.id);
  }, [logs, selected]);

  function openCase(id: string) {
    setSelectedId(id);
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  function appendLog(entry: Omit<ActionLog, "id">) {
    const id = `log_${Math.random().toString(16).slice(2)}`;
    setLogs((prev) => [{ id, ...entry }, ...prev]); // newest first
  }

  function updateSelectedCase(patch: Partial<OverdueCase>) {
    if (!selected) return;
    setCases((prev) => prev.map((c) => (c.id === selected.id ? { ...c, ...patch, updatedAt: "Just now" } : c)));
  }

  function markPromised() {
    if (!selected) return;
    updateSelectedCase({ status: "PROMISED", lastActionAt: "Just now", lastAction: "Promise to pay" });
    appendLog({ caseId: selected.id, at: "Just now", actor: "admin_finance", type: "PROMISE_TO_PAY", note: "Customer promised to pay within 48h." });
    alert("Marked as promised (mock). Should create audit + schedule reminder.");
  }

  function recordPayment(amountCents: number) {
    if (!selected) return;
    const newOverdue = Math.max(0, selected.overdueCents - amountCents);
    const newOutstanding = Math.max(0, selected.outstandingCents - amountCents);

    const paidOff = newOverdue === 0;
    updateSelectedCase({
      overdueCents: newOverdue,
      outstandingCents: newOutstanding,
      status: paidOff ? "PAID" : selected.status,
      lastActionAt: "Just now",
      lastAction: "Payment received",
      priority: paidOff ? "LOW" : selected.priority,
    });
    appendLog({ caseId: selected.id, at: "Just now", actor: "admin_finance", type: "PAYMENT_RECEIVED", amountCents, note: "Payment recorded." });
    alert("Payment recorded (mock). In production: verify ledger entry + reconcile provider.");
  }

  function escalate() {
    if (!selected) return;
    updateSelectedCase({ status: "ESCALATED", priority: "HIGH", lastActionAt: "Just now", lastAction: "Escalated" });
    appendLog({ caseId: selected.id, at: "Just now", actor: "admin_manager", type: "ESCALATE", note: "Escalated to manual collections workflow." });
    alert("Escalated (mock). In production: lock actions + notify collections team.");
  }

  function addNote(note: string) {
    if (!selected) return;
    appendLog({ caseId: selected.id, at: "Just now", actor: "admin_finance", type: "NOTE", note });
    updateSelectedCase({ lastActionAt: "Just now", lastAction: "Note" });
  }

  return (
    <main className="space-y-4">
      <div className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-extrabold text-zinc-900">BNPL — Overdue & collections</h1>
            <p className="mt-1 text-sm text-zinc-600">
              Dunning steps, escalations, and actions log (append-only). Click a row to open the right-side drawer.
            </p>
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
              onClick={() => alert("Export CSV (mock)")}
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-extrabold text-zinc-900 hover:bg-amber-300"
            >
              Export CSV
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Outstanding (total)" value={fmtCurrency(stats.outstanding, currency)} hint="Across listed cases" />
        <Stat label="Overdue (total)" value={fmtCurrency(stats.overdue, currency)} hint="Sum of overdue amounts" />
        <Stat label="Open cases" value={`${stats.open}`} hint="Open / In-progress / Promised" />
        <Stat label="Escalated" value={`${stats.escalated}`} hint="In manual collections workflow" />
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-zinc-200 bg-white p-4">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search case, customer, plan, country…"
            className="w-full lg:w-[420px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:items-center lg:gap-2">
            <label className="text-xs font-bold text-zinc-700">
              DPD bucket
              <select
                value={bucket}
                onChange={(e) => setBucket(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">All</option>
                <option value="1-7">1–7</option>
                <option value="8-30">8–30</option>
                <option value="31-60">31–60</option>
                <option value="60+">60+</option>
              </select>
            </label>

            <label className="text-xs font-bold text-zinc-700">
              Status
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="ALL">All</option>
                <option value="OPEN">OPEN</option>
                <option value="IN_PROGRESS">IN PROGRESS</option>
                <option value="PROMISED">PROMISED</option>
                <option value="PAID">PAID</option>
                <option value="ESCALATED">ESCALATED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
            </label>

            <label className="text-xs font-bold text-zinc-700">
              Priority
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as any)}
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
              setBucket("ALL");
              setStatus("ALL");
              setPriority("ALL");
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
          >
            Reset
          </button>
          <button
            onClick={() => {
              setBucket("60+");
              setPriority("HIGH");
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
          >
            High priority 60+
          </button>
          <button
            onClick={() => {
              setStatus("PROMISED");
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
          >
            Promised
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-extrabold">Overdue cases</p>
            <p className="text-xs text-zinc-600">Click a row to log actions and escalate.</p>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>{filtered.length} results</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[1200px] w-full text-sm">
            <thead className="bg-zinc-50 border-b border-zinc-200">
              <tr className="text-left text-zinc-700">
                <th className="px-3 py-2 font-extrabold">Case</th>
                <th className="px-3 py-2 font-extrabold">Customer</th>
                <th className="px-3 py-2 font-extrabold">Plan</th>
                <th className="px-3 py-2 font-extrabold">Score</th>
                <th className="px-3 py-2 font-extrabold">DPD</th>
                <th className="px-3 py-2 font-extrabold">Overdue</th>
                <th className="px-3 py-2 font-extrabold">Outstanding</th>
                <th className="px-3 py-2 font-extrabold">Status</th>
                <th className="px-3 py-2 font-extrabold">Priority</th>
                <th className="px-3 py-2 font-extrabold">Last action</th>
                <th className="px-3 py-2 font-extrabold">Tags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-3 py-6 text-zinc-600">
                    No cases match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr
                    key={c.id}
                    className="hover:bg-zinc-50 cursor-pointer"
                    onClick={() => openCase(c.id)}
                    role="button"
                    tabIndex={0}
                  >
                    <td className="px-3 py-3">
                      <div className="font-extrabold text-zinc-900">{c.id}</div>
                      <div className="text-xs text-zinc-600">{c.updatedAt}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-bold">{c.customerName}</div>
                      <div className="text-xs text-zinc-600">
                        {c.customerId} • {c.country}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-bold">{c.planId}</div>
                      <div className="text-xs text-zinc-600">Next due: {c.nextDueAt}</div>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${scoreTone(c.score)}`}>
                        {c.score}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${dpdTone(c.dpd)}`}>
                        {c.dpd}d
                      </span>
                      <div className="mt-1 text-xs text-zinc-600">{c.bucket}</div>
                    </td>
                    <td className="px-3 py-3 font-extrabold">{fmtCurrency(c.overdueCents, currency)}</td>
                    <td className="px-3 py-3 font-extrabold">{fmtCurrency(c.outstandingCents, currency)}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${statusTone(c.status)}`}>
                        {c.status.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${severityTone(c.priority)}`}>
                        {c.priority}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-bold">{c.lastAction}</div>
                      <div className="text-xs text-zinc-600">{c.lastActionAt}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {c.tags.length === 0 ? (
                          <span className="text-xs text-zinc-400">—</span>
                        ) : (
                          c.tags.map((t) => (
                            <span key={t} className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${pill("gray")}`}>
                              {t}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Drawer */}
      <Drawer open={drawerOpen && !!selected} onClose={closeDrawer} title={selected ? `Case ${selected.id}` : "Case"}>
        {!selected ? null : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field label="Customer" value={`${selected.customerName} (${selected.customerId})`} />
              <Field label="Plan" value={selected.planId} />
              <Field label="Country" value={selected.country} />
              <Field
                label="Score"
                value={
                  <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${scoreTone(selected.score)}`}>
                    {selected.score}
                  </span>
                }
              />
              <Field
                label="DPD"
                value={
                  <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${dpdTone(selected.dpd)}`}>
                    {selected.dpd} days ({selected.bucket})
                  </span>
                }
              />
              <Field label="Overdue / Outstanding" value={`${fmtCurrency(selected.overdueCents, currency)} / ${fmtCurrency(selected.outstandingCents, currency)}`} />
            </div>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Recommended next step</p>
              {(() => {
                const rec = recommendNextStep(selected);
                return (
                  <div className="mt-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("blue")}`}>
                        {actionLabel(rec.type)}
                      </span>
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${severityTone(selected.priority)}`}>
                        {selected.priority} priority
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-zinc-900">{rec.note}</p>
                  </div>
                );
              })()}
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Actions (mock)</p>
              <p className="mt-1 text-xs text-zinc-600">In production: every action is append-only with actor + request-id.</p>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => {
                    updateSelectedCase({ lastActionAt: "Just now", lastAction: "Reminder (SMS)", status: "IN_PROGRESS" });
                    appendLog({ caseId: selected.id, at: "Just now", actor: "admin_finance", type: "REMINDER_SMS", note: "Manual SMS reminder." });
                    alert("SMS reminder logged (mock).");
                  }}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                >
                  Send SMS reminder
                </button>

                <button
                  onClick={() => {
                    updateSelectedCase({ lastActionAt: "Just now", lastAction: "Reminder (Email)", status: "IN_PROGRESS" });
                    appendLog({ caseId: selected.id, at: "Just now", actor: "admin_finance", type: "REMINDER_EMAIL", note: "Manual email reminder." });
                    alert("Email reminder logged (mock).");
                  }}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                >
                  Send email reminder
                </button>

                <button
                  onClick={() => {
                    updateSelectedCase({ lastActionAt: "Just now", lastAction: "Call attempt", status: "IN_PROGRESS" });
                    appendLog({ caseId: selected.id, at: "Just now", actor: "admin_finance", type: "CALL_ATTEMPT", note: "Attempted phone call." });
                    alert("Call attempt logged (mock).");
                  }}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                >
                  Log call attempt
                </button>

                <button
                  onClick={markPromised}
                  className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-sky-700"
                >
                  Mark promised
                </button>

                <button
                  onClick={() => {
                    const amount = Math.min(selected.overdueCents, 25_000);
                    recordPayment(amount);
                  }}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  Record payment
                </button>

                <button
                  onClick={escalate}
                  className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-rose-700"
                >
                  Escalate
                </button>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-bold text-zinc-700">
                  Status
                  <select
                    value={selected.status}
                    onChange={(e) => updateSelectedCase({ status: e.target.value as CaseStatus })}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="OPEN">OPEN</option>
                    <option value="IN_PROGRESS">IN PROGRESS</option>
                    <option value="PROMISED">PROMISED</option>
                    <option value="PAID">PAID</option>
                    <option value="ESCALATED">ESCALATED</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                </label>

                <label className="text-xs font-bold text-zinc-700">
                  Priority
                  <select
                    value={selected.priority}
                    onChange={(e) => updateSelectedCase({ priority: e.target.value as Severity })}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </select>
                </label>
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Add note</p>
              <p className="mt-1 text-xs text-zinc-600">Notes are append-only logs. No edits.</p>
              <NoteBox
                onSave={(text) => {
                  if (!text.trim()) return;
                  addNote(text.trim());
                  alert("Note added (mock).");
                }}
              />
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Actions log (append-only)</p>
              <p className="mt-1 text-xs text-zinc-600">Newest first.</p>

              <div className="mt-3 space-y-2">
                {selectedLogs.length === 0 ? (
                  <p className="text-sm text-zinc-600">No actions logged yet.</p>
                ) : (
                  selectedLogs.map((l) => (
                    <div key={l.id} className="rounded-lg border border-zinc-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>
                          {actionLabel(l.type)}
                        </span>
                        <span className="text-xs text-zinc-600">{l.at}</span>
                      </div>
                      <p className="mt-2 text-xs text-zinc-600">
                        Actor: <span className="font-bold text-zinc-800">{l.actor}</span>
                        {typeof l.amountCents === "number" ? (
                          <>
                            {" "}
                            • Amount: <span className="font-bold text-zinc-800">{fmtCurrency(l.amountCents, currency)}</span>
                          </>
                        ) : null}
                      </p>
                      {l.note ? <p className="mt-2 text-sm font-bold text-zinc-900">{l.note}</p> : null}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </Drawer>
    </main>
  );
}

function NoteBox({ onSave }: { onSave: (text: string) => void }) {
  const [val, setVal] = useState("");
  return (
    <div>
      <textarea
        value={val}
        onChange={(e) => setVal(e.target.value)}
        rows={4}
        placeholder="Write a note…"
        className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
      />
      <div className="mt-2 flex justify-end gap-2">
        <button
          onClick={() => setVal("")}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-extrabold hover:bg-zinc-50"
        >
          Clear
        </button>
        <button
          onClick={() => {
            const text = val;
            setVal("");
            onSave(text);
          }}
          className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-extrabold text-zinc-900 hover:bg-amber-300"
        >
          Save note
        </button>
      </div>
    </div>
  );
}
