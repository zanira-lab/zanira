"use client";

import React, { useMemo, useState } from "react";

type Decision = "PENDING" | "APPROVED" | "DECLINED";
type Segment = "NEW" | "RETURNING" | "VIP";
type PlanType = "PAY_IN_4" | "PAY_IN_6" | "PAY_IN_12";
type Country = "US" | "CA" | "FR" | "CD";
type Currency = "USD";

type Row = {
  id: string;
  createdAt: string;
  customerName: string;
  customerId: string;
  segment: Segment;
  country: Country;
  planType: PlanType;
  score: number; // 0–999
  requestedLimitCents: number;
  approvedLimitCents: number | null;
  decision: Decision;
  kycStatus: "NOT_STARTED" | "IN_REVIEW" | "VERIFIED" | "FAILED";
  kycHref: string;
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

function decisionTone(d: Decision) {
  if (d === "APPROVED") return pill("green");
  if (d === "DECLINED") return pill("red");
  return pill("yellow");
}

function kycTone(s: Row["kycStatus"]) {
  if (s === "VERIFIED") return pill("green");
  if (s === "FAILED") return pill("red");
  if (s === "IN_REVIEW") return pill("yellow");
  return pill("gray");
}

function scoreTone(score: number) {
  if (score >= 750) return pill("green");
  if (score >= 450) return pill("yellow");
  return pill("red");
}

function TopBar({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-zinc-900">{title}</h1>
          {subtitle ? <p className="mt-1 text-sm text-zinc-600">{subtitle}</p> : null}
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
    </div>
  );
}

function FilterPill({
  label,
  active,
  onClick,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs font-extrabold ${
        active ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-50"
      }`}
    >
      {label}
    </button>
  );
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
      <aside className="absolute right-0 top-0 h-full w-full sm:w-[560px] bg-white border-l border-zinc-200">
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

export default function BnplApplicationsPage() {
  const currency: Currency = "USD";

  // Mock data (wire to API later)
  const [rows, setRows] = useState<Row[]>([
    {
      id: "app_9012",
      createdAt: "Today • 10:12 AM",
      customerName: "Sarah L.",
      customerId: "u_41",
      segment: "NEW",
      country: "US",
      planType: "PAY_IN_4",
      score: 392,
      requestedLimitCents: 120_000,
      approvedLimitCents: null,
      decision: "PENDING",
      kycStatus: "IN_REVIEW",
      kycHref: "/admin/bnpl/applications/kyc/app_9012",
      notes: "",
    },
    {
      id: "app_9011",
      createdAt: "Today • 9:43 AM",
      customerName: "John M.",
      customerId: "u_78",
      segment: "RETURNING",
      country: "CA",
      planType: "PAY_IN_6",
      score: 812,
      requestedLimitCents: 250_000,
      approvedLimitCents: 200_000,
      decision: "APPROVED",
      kycStatus: "VERIFIED",
      kycHref: "/admin/bnpl/applications/kyc/app_9011",
      notes: "Approved with reduced limit due to utilization trend.",
    },
    {
      id: "app_9010",
      createdAt: "Yesterday • 6:15 PM",
      customerName: "Amir S.",
      customerId: "u_22",
      segment: "RETURNING",
      country: "FR",
      planType: "PAY_IN_12",
      score: 458,
      requestedLimitCents: 500_000,
      approvedLimitCents: null,
      decision: "PENDING",
      kycStatus: "NOT_STARTED",
      kycHref: "/admin/bnpl/applications/kyc/app_9010",
      notes: "",
    },
  ]);

  const [search, setSearch] = useState("");
  const [savedView, setSavedView] = useState<"Default" | "High risk" | "VIP only" | "Pending only">("Default");

  const [country, setCountry] = useState<Country | "ALL">("ALL");
  const [planType, setPlanType] = useState<PlanType | "ALL">("ALL");
  const [segment, setSegment] = useState<Segment | "ALL">("ALL");
  const [decision, setDecision] = useState<Decision | "ALL">("ALL");

  const [minScore, setMinScore] = useState<number>(0);
  const [maxScore, setMaxScore] = useState<number>(999);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = useMemo(() => rows.find((r) => r.id === selectedId) ?? null, [rows, selectedId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => (country === "ALL" ? true : r.country === country))
      .filter((r) => (planType === "ALL" ? true : r.planType === planType))
      .filter((r) => (segment === "ALL" ? true : r.segment === segment))
      .filter((r) => (decision === "ALL" ? true : r.decision === decision))
      .filter((r) => r.score >= minScore && r.score <= maxScore)
      .filter((r) => {
        if (!q) return true;
        return `${r.id} ${r.customerName} ${r.customerId} ${r.decision} ${r.country} ${r.segment}`.toLowerCase().includes(q);
      });
  }, [rows, search, country, planType, segment, decision, minScore, maxScore]);

  function openRow(id: string) {
    setSelectedId(id);
    setDrawerOpen(true);
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  function applyView(v: typeof savedView) {
    setSavedView(v);

    // reset first
    setCountry("ALL");
    setPlanType("ALL");
    setSegment("ALL");
    setDecision("ALL");
    setMinScore(0);
    setMaxScore(999);

    if (v === "High risk") {
      setMinScore(0);
      setMaxScore(449);
    }
    if (v === "VIP only") {
      setSegment("VIP");
    }
    if (v === "Pending only") {
      setDecision("PENDING");
    }
  }

  function updateSelected(patch: Partial<Row>) {
    if (!selected) return;
    setRows((prev) => prev.map((r) => (r.id === selected.id ? { ...r, ...patch } : r)));
  }

  function approveSelected() {
    if (!selected) return;
    const limit = selected.approvedLimitCents ?? selected.requestedLimitCents;
    updateSelected({ decision: "APPROVED", approvedLimitCents: limit });
    alert("Approved (mock). In production this should create an audit log.");
  }

  function declineSelected() {
    if (!selected) return;
    updateSelected({ decision: "DECLINED" });
    alert("Declined (mock). In production this should create an audit log.");
  }

  function recommendLimitCents(r: Row) {
    // Simple deterministic recommendation based on score (mock)
    if (r.score >= 800) return Math.min(r.requestedLimitCents, 300_000);
    if (r.score >= 650) return Math.min(r.requestedLimitCents, 200_000);
    if (r.score >= 500) return Math.min(r.requestedLimitCents, 150_000);
    return Math.min(r.requestedLimitCents, 75_000);
  }

  return (
    <main className="space-y-4">
      <TopBar
        title="BNPL — Applications"
        subtitle="Review queue, approve/decline, and open KYC links. Click a row to open the right-side drawer."
        right={
          <div className="flex flex-wrap gap-2">
            <a
              href="/admin/bnpl"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Overview
            </a>
            <a
              href="/admin/bnpl/rules"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Rules
            </a>
            <button
              onClick={() => alert("Create manual application (mock)")}
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-extrabold text-zinc-900 hover:bg-amber-300"
            >
              Create
            </button>
          </div>
        }
      />

      {/* Filter bar + saved views */}
      <div className="rounded-xl border border-zinc-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2 items-center">
            <span className="text-xs font-extrabold text-zinc-600">Saved views:</span>
            {(["Default", "High risk", "Pending only", "VIP only"] as const).map((v) => (
              <FilterPill key={v} label={v} active={savedView === v} onClick={() => applyView(v)} />
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search application, customer, decision…"
              className="w-full sm:w-[380px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
            />
            <button
              onClick={() => {
                setSearch("");
                applyView("Default");
              }}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-extrabold hover:bg-zinc-50"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="text-xs font-bold text-zinc-700">
            Country
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value as any)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">All</option>
              <option value="US">US</option>
              <option value="CA">CA</option>
              <option value="FR">FR</option>
              <option value="CD">CD</option>
            </select>
          </label>

          <label className="text-xs font-bold text-zinc-700">
            Plan type
            <select
              value={planType}
              onChange={(e) => setPlanType(e.target.value as any)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">All</option>
              <option value="PAY_IN_4">Pay in 4</option>
              <option value="PAY_IN_6">Pay in 6</option>
              <option value="PAY_IN_12">Pay in 12</option>
            </select>
          </label>

          <label className="text-xs font-bold text-zinc-700">
            Segment
            <select
              value={segment}
              onChange={(e) => setSegment(e.target.value as any)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">All</option>
              <option value="NEW">New</option>
              <option value="RETURNING">Returning</option>
              <option value="VIP">VIP</option>
            </select>
          </label>

          <label className="text-xs font-bold text-zinc-700">
            Decision
            <select
              value={decision}
              onChange={(e) => setDecision(e.target.value as any)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="ALL">All</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="DECLINED">Declined</option>
            </select>
          </label>

          <label className="text-xs font-bold text-zinc-700">
            Min score
            <input
              type="number"
              value={minScore}
              onChange={(e) => setMinScore(Math.max(0, Math.min(999, Number(e.target.value))))}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>

          <label className="text-xs font-bold text-zinc-700">
            Max score
            <input
              type="number"
              value={maxScore}
              onChange={(e) => setMaxScore(Math.max(0, Math.min(999, Number(e.target.value))))}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
        <div className="p-4 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-extrabold">Applications</p>
            <p className="text-xs text-zinc-600">Tip: open a row to approve/decline and adjust limits in the drawer.</p>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs font-extrabold ${pill("gray")}`}>{filtered.length} results</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[1200px] w-full text-sm">
            <thead className="bg-zinc-50 border-b border-zinc-200">
              <tr className="text-left text-zinc-700">
                <th className="px-3 py-2 font-extrabold">Application</th>
                <th className="px-3 py-2 font-extrabold">Customer</th>
                <th className="px-3 py-2 font-extrabold">Plan</th>
                <th className="px-3 py-2 font-extrabold">Score</th>
                <th className="px-3 py-2 font-extrabold">KYC</th>
                <th className="px-3 py-2 font-extrabold">Requested</th>
                <th className="px-3 py-2 font-extrabold">Recommended</th>
                <th className="px-3 py-2 font-extrabold">Decision</th>
                <th className="px-3 py-2 font-extrabold">Approved</th>
                <th className="px-3 py-2 font-extrabold">Notes</th>
                <th className="px-3 py-2 font-extrabold">Links</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-zinc-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-3 py-6 text-zinc-600">
                    No applications match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const rec = recommendLimitCents(r);
                  return (
                    <tr
                      key={r.id}
                      className="hover:bg-zinc-50 cursor-pointer"
                      onClick={() => openRow(r.id)}
                      role="button"
                      tabIndex={0}
                    >
                      <td className="px-3 py-3">
                        <div className="font-extrabold text-zinc-900">{r.id}</div>
                        <div className="text-xs text-zinc-600">{r.createdAt}</div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="font-bold">{r.customerName}</div>
                        <div className="text-xs text-zinc-600">
                          {r.customerId} • {r.country} • {r.segment}
                        </div>
                      </td>

                      <td className="px-3 py-3">{r.planType.replaceAll("_", " ")}</td>

                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${scoreTone(r.score)}`}>
                          {r.score}
                        </span>
                      </td>

                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${kycTone(r.kycStatus)}`}>
                          {r.kycStatus.replaceAll("_", " ")}
                        </span>
                      </td>

                      <td className="px-3 py-3 font-extrabold">{fmtCurrency(r.requestedLimitCents, currency)}</td>

                      <td className="px-3 py-3 font-extrabold">{fmtCurrency(rec, currency)}</td>

                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${decisionTone(r.decision)}`}>
                          {r.decision}
                        </span>
                      </td>

                      <td className="px-3 py-3">
                        {r.approvedLimitCents == null ? (
                          <span className="text-xs text-zinc-500">—</span>
                        ) : (
                          <span className="font-extrabold">{fmtCurrency(r.approvedLimitCents, currency)}</span>
                        )}
                      </td>

                      <td className="px-3 py-3 max-w-[260px] truncate text-zinc-700">{r.notes || <span className="text-zinc-400">—</span>}</td>

                      <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-wrap gap-2">
                          <a
                            href={r.kycHref}
                            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                          >
                            KYC
                          </a>
                          <button
                            onClick={() => {
                              setSelectedId(r.id);
                              setDrawerOpen(true);
                            }}
                            className="rounded-lg bg-amber-400 px-3 py-2 text-xs font-extrabold text-zinc-900 hover:bg-amber-300"
                          >
                            Review
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Drawer */}
      <Drawer
        open={drawerOpen && !!selected}
        onClose={closeDrawer}
        title={selected ? `Application ${selected.id}` : "Application"}
      >
        {!selected ? null : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Field label="Customer" value={`${selected.customerName} (${selected.customerId})`} />
              <Field label="Country / Segment" value={`${selected.country} • ${selected.segment}`} />
              <Field label="Plan type" value={selected.planType.replaceAll("_", " ")} />
              <Field
                label="Score"
                value={
                  <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${scoreTone(selected.score)}`}>
                    {selected.score}
                  </span>
                }
              />
              <Field
                label="KYC status"
                value={
                  <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${kycTone(selected.kycStatus)}`}>
                    {selected.kycStatus.replaceAll("_", " ")}
                  </span>
                }
              />
              <Field label="Requested limit" value={fmtCurrency(selected.requestedLimitCents, currency)} />
            </div>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Decision</p>
              <p className="mt-1 text-xs text-zinc-600">
                Approve/decline and adjust approved limit. (Currently mocked; wire to audited API writes.)
              </p>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-bold text-zinc-700">
                  Decision
                  <select
                    value={selected.decision}
                    onChange={(e) => updateSelected({ decision: e.target.value as Decision })}
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="PENDING">Pending</option>
                    <option value="APPROVED">Approved</option>
                    <option value="DECLINED">Declined</option>
                  </select>
                </label>

                <label className="text-xs font-bold text-zinc-700">
                  Approved limit
                  <input
                    type="number"
                    value={selected.approvedLimitCents ?? ""}
                    onChange={(e) => updateSelected({ approvedLimitCents: e.target.value === "" ? null : Number(e.target.value) })}
                    placeholder="Cents (e.g. 200000)"
                    className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  />
                  <span className="mt-1 block text-[11px] text-zinc-500">
                    Display: {selected.approvedLimitCents == null ? "—" : fmtCurrency(selected.approvedLimitCents, currency)}
                  </span>
                </label>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => {
                    const rec = recommendLimitCents(selected);
                    updateSelected({ approvedLimitCents: rec });
                    alert("Applied recommended limit (mock).");
                  }}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                >
                  Apply recommended
                </button>
                <button
                  onClick={approveSelected}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  Approve
                </button>
                <button
                  onClick={declineSelected}
                  className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-rose-700"
                >
                  Decline
                </button>
                <a
                  href={selected.kycHref}
                  className="rounded-lg bg-amber-400 px-3 py-2 text-xs font-extrabold text-zinc-900 hover:bg-amber-300"
                >
                  Open KYC
                </a>
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Notes</p>
              <p className="mt-1 text-xs text-zinc-600">Notes are usually stored with audit context (who/when).</p>
              <textarea
                value={selected.notes}
                onChange={(e) => updateSelected({ notes: e.target.value })}
                rows={5}
                placeholder="Add review notes…"
                className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-300"
              />
              <div className="mt-2 flex justify-end">
                <button
                  onClick={() => alert("Saved notes (mock).")}
                  className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
                >
                  Save notes
                </button>
              </div>
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-4">
              <p className="text-sm font-extrabold text-zinc-900">Audit (placeholder)</p>
              <p className="mt-1 text-xs text-zinc-600">
                Every approve/decline/limit change should be written as an audit event.
              </p>
              <div className="mt-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700">
                No audit entries loaded (mock)
              </div>
            </section>
          </div>
        )}
      </Drawer>
    </main>
  );
}
