"use client";

import { useMemo, useState } from "react";

/**
 * Admin Dashboard › Wallet (Amazon-light)
 * Path: apps/admin/src/app/admin/dashboard/wallet/page.tsx
 *
 * UI-first with mock data.
 * Later we wire endpoints:
 * - GET  /api/admin/wallet/stats
 * - GET  /api/admin/wallet/withdrawals?status=pending
 * - POST /api/admin/wallet/withdrawals/:id/approve
 * - POST /api/admin/wallet/withdrawals/:id/reject
 * - GET  /api/admin/wallet/ledger?query=&type=&pool=&from=&to=
 * - GET  /api/admin/wallet/users?query=
 */

type Currency = "USD";
type WalletStatus = "ACTIVE" | "FROZEN";
type KycLevel = "NONE" | "BASIC" | "FULL";
type WithdrawalStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
type EntryType = "CREDIT" | "DEBIT" | "HOLD" | "RELEASE" | "REVERSAL";
type PoolType = "WITHDRAWABLE" | "CHECKOUT_ONLY";

type AdminWalletStats = {
  totalWallets: number;
  totalBalanceCents: number;
  totalHeldCents: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsCents: number;
  volumeTodayCents: number;
  currency: Currency;
};

type WithdrawalRow = {
  id: string;
  createdAt: string;
  userId: string;
  userName: string;
  userEmail: string;
  walletId: string;
  status: WithdrawalStatus;
  amountCents: number;
  currency: Currency;
  method: "BANK" | "MOBILE_MONEY";
  destinationMasked: string;
  holdEntryId: string;
  riskScore: number; // 0-100
  flags: Array<"NEW_ACCOUNT" | "VELOCITY" | "CHARGEBACK_RISK" | "MANUAL_REVIEW">;
  kycLevel: KycLevel;
};

type LedgerRow = {
  id: string;
  createdAt: string;
  userId: string;
  walletId: string;
  type: EntryType;
  pool: PoolType;
  amountCents: number;
  currency: Currency;
  source: "TOPUP" | "P2P" | "ORDER" | "WITHDRAWAL" | "REFERRAL" | "PROMO";
  referenceType: string;
  referenceId: string;
  note?: string;
};

type UserRow = {
  userId: string;
  userName: string;
  email: string;
  walletId: string;
  status: WalletStatus;
  kycLevel: KycLevel;
  totalBalanceCents: number;
  heldCents: number;
  withdrawableCents: number;
  checkoutOnlyCents: number;
  lastActivityAt: string;
};

function fmtCurrency(cents: number, currency: Currency) {
  return (cents / 100).toLocaleString(undefined, { style: "currency", currency });
}

function short(id: string) {
  if (id.length <= 14) return id;
  return `${id.slice(0, 6)}…${id.slice(-6)}`;
}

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

function StatusPill({ status }: { status: WithdrawalStatus }) {
  const cls =
    status === "PENDING"
      ? pill("yellow")
      : status === "APPROVED"
      ? pill("green")
      : status === "REJECTED"
      ? pill("red")
      : pill("gray");

  return (
    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${cls}`}>
      {status}
    </span>
  );
}

function KycPill({ level }: { level: KycLevel }) {
  const cls = level === "FULL" ? pill("green") : level === "BASIC" ? pill("blue") : pill("gray");
  return (
    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${cls}`}>
      KYC: {level}
    </span>
  );
}

function RiskPill({ score }: { score: number }) {
  const cls = score >= 75 ? pill("red") : score >= 45 ? pill("yellow") : pill("green");
  return (
    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${cls}`}>
      Risk {score}/100
    </span>
  );
}

function typePill(t: EntryType) {
  if (t === "CREDIT") return pill("green");
  if (t === "DEBIT") return pill("red");
  if (t === "HOLD") return pill("yellow");
  if (t === "RELEASE") return pill("gray");
  return pill("blue");
}

function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 sm:inset-0 sm:flex sm:items-center sm:justify-center p-3">
        <div className="w-full sm:max-w-3xl rounded-xl border border-zinc-200 bg-white shadow-2xl">
          <div className="p-4 sm:p-5 border-b border-zinc-200 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-zinc-900">{title}</h3>
              <p className="text-xs sm:text-sm text-zinc-600">
                Approve = HOLD → DEBIT. Reject = HOLD → RELEASE. (Wire to API next.)
              </p>
            </div>
            <button
              onClick={onClose}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-bold text-zinc-800 hover:bg-zinc-50"
            >
              Close
            </button>
          </div>
          <div className="p-4 sm:p-5">{children}</div>
        </div>
      </div>
    </div>
  );
}

function StatCard({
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

export default function AdminDashboardWalletPage() {
  // ----------------------------
  // Mock data (wire later)
  // ----------------------------
  const stats: AdminWalletStats = {
    totalWallets: 12844,
    totalBalanceCents: 22_840_550_00,
    totalHeldCents: 1_424_000_00,
    pendingWithdrawalsCount: 52,
    pendingWithdrawalsCents: 684_200_00,
    volumeTodayCents: 2_120_300_00,
    currency: "USD",
  };

  const withdrawals: WithdrawalRow[] = [
    {
      id: "wd_33f1Ff2Kk8Mm0",
      createdAt: "Today • 11:05 AM",
      userId: "u_12",
      userName: "Paterne K.",
      userEmail: "paterne@example.com",
      walletId: "ZNR-WLT-9F3A",
      status: "PENDING",
      amountCents: 25_000,
      currency: "USD",
      method: "MOBILE_MONEY",
      destinationMasked: "+1 *** *** 1111",
      holdEntryId: "le_hold_7788",
      riskScore: 32,
      flags: [],
      kycLevel: "BASIC",
    },
    {
      id: "wd_aa19Pp1Xx9Qq2",
      createdAt: "Today • 9:41 AM",
      userId: "u_78",
      userName: "John M.",
      userEmail: "john@example.com",
      walletId: "ZNR-WLT-2A1B",
      status: "PENDING",
      amountCents: 120_000,
      currency: "USD",
      method: "BANK",
      destinationMasked: "IBAN **** 3344",
      holdEntryId: "le_hold_9911",
      riskScore: 81,
      flags: ["VELOCITY", "MANUAL_REVIEW"],
      kycLevel: "NONE",
    },
    {
      id: "wd_ok_1199",
      createdAt: "Yesterday • 3:19 PM",
      userId: "u_41",
      userName: "Sarah L.",
      userEmail: "sarah@example.com",
      walletId: "ZNR-WLT-7K2Q",
      status: "APPROVED",
      amountCents: 40_000,
      currency: "USD",
      method: "MOBILE_MONEY",
      destinationMasked: "+44 *** *** 8832",
      holdEntryId: "le_hold_2200",
      riskScore: 18,
      flags: [],
      kycLevel: "FULL",
    },
  ];

  const ledger: LedgerRow[] = [
    {
      id: "le_1",
      createdAt: "Today • 10:42 AM",
      userId: "u_12",
      walletId: "ZNR-WLT-9F3A",
      type: "CREDIT",
      pool: "WITHDRAWABLE",
      amountCents: 100_000,
      currency: "USD",
      source: "TOPUP",
      referenceType: "TOPUP_WEBHOOK",
      referenceId: "stripe_evt_9a1Zx99QpV0tL2",
      note: "Provider confirmation",
    },
    {
      id: "le_2",
      createdAt: "Today • 11:05 AM",
      userId: "u_12",
      walletId: "ZNR-WLT-9F3A",
      type: "HOLD",
      pool: "WITHDRAWABLE",
      amountCents: -25_000,
      currency: "USD",
      source: "WITHDRAWAL",
      referenceType: "WITHDRAWAL",
      referenceId: "wd_33f1Ff2Kk8Mm0",
      note: "Withdrawal requested",
    },
  ];

  const users: UserRow[] = [
    {
      userId: "u_12",
      userName: "Paterne K.",
      email: "paterne@example.com",
      walletId: "ZNR-WLT-9F3A",
      status: "ACTIVE",
      kycLevel: "BASIC",
      totalBalanceCents: 245_990,
      heldCents: 36_000,
      withdrawableCents: 118_500,
      checkoutOnlyCents: 91_490,
      lastActivityAt: "Today • 11:05 AM",
    },
    {
      userId: "u_78",
      userName: "John M.",
      email: "john@example.com",
      walletId: "ZNR-WLT-2A1B",
      status: "FROZEN",
      kycLevel: "NONE",
      totalBalanceCents: 500_000,
      heldCents: 120_000,
      withdrawableCents: 0,
      checkoutOnlyCents: 380_000,
      lastActivityAt: "Today • 9:41 AM",
    },
  ];

  // ----------------------------
  // UI state
  // ----------------------------
  const [tab, setTab] = useState<"withdrawals" | "ledger" | "users">("withdrawals");

  const [query, setQuery] = useState("");
  const [withdrawStatus, setWithdrawStatus] = useState<"all" | WithdrawalStatus>("PENDING");
  const [riskFilter, setRiskFilter] = useState<"all" | "low" | "med" | "high">("all");
  const [sort, setSort] = useState<"newest" | "amount_desc" | "risk_desc">("newest");

  const [selectedWithdrawal, setSelectedWithdrawal] = useState<WithdrawalRow | null>(null);
  const [decisionOpen, setDecisionOpen] = useState(false);

  const [decision, setDecision] = useState<"approve" | "reject">("approve");
  const [adminNote, setAdminNote] = useState("");
  const [rejectReason, setRejectReason] = useState<
    "KYC_REQUIRED" | "RISK_REVIEW" | "INVALID_DESTINATION" | "INSUFFICIENT_FUNDS" | "OTHER"
  >("KYC_REQUIRED");

  const withdrawalsFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();

    let list = withdrawals.filter((w) => {
      const hay = [w.id, w.userId, w.userName, w.userEmail, w.walletId, w.destinationMasked, w.method]
        .join(" ")
        .toLowerCase();
      return !q || hay.includes(q);
    });

    if (withdrawStatus !== "all") list = list.filter((w) => w.status === withdrawStatus);

    if (riskFilter !== "all") {
      list = list.filter((w) => {
        if (riskFilter === "high") return w.riskScore >= 75;
        if (riskFilter === "med") return w.riskScore >= 45 && w.riskScore < 75;
        return w.riskScore < 45;
      });
    }

    if (sort === "amount_desc") return [...list].sort((a, b) => b.amountCents - a.amountCents);
    if (sort === "risk_desc") return [...list].sort((a, b) => b.riskScore - a.riskScore);
    return list;
  }, [withdrawals, query, withdrawStatus, riskFilter, sort]);

  const ledgerFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ledger.filter((r) => {
      const hay = [r.id, r.userId, r.walletId, r.type, r.pool, r.source, r.referenceType, r.referenceId, r.note ?? ""]
        .join(" ")
        .toLowerCase();
      return !q || hay.includes(q);
    });
  }, [ledger, query]);

  const usersFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      const hay = [u.userId, u.userName, u.email, u.walletId, u.status, u.kycLevel].join(" ").toLowerCase();
      return !q || hay.includes(q);
    });
  }, [users, query]);

  function openDecision(w: WithdrawalRow, d: "approve" | "reject") {
    setSelectedWithdrawal(w);
    setDecision(d);
    setAdminNote("");
    setRejectReason("KYC_REQUIRED");
    setDecisionOpen(true);
  }

  async function submitDecision() {
    // TODO: wire to backend
    alert(
      decision === "approve"
        ? `APPROVE ${selectedWithdrawal?.id} (mock)\nNote: ${adminNote || "-"}`
        : `REJECT ${selectedWithdrawal?.id} (mock)\nReason: ${rejectReason}\nNote: ${adminNote || "-"}`
    );
    setDecisionOpen(false);
  }

  return (
    <main className="min-h-screen bg-zinc-100 text-zinc-900">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-600">
              <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1">Admin</span>
              <span className="text-zinc-400">›</span>
              <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1">Dashboard</span>
              <span className="text-zinc-400">›</span>
              <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1">Wallet</span>
            </div>

            <h1 className="mt-2 text-xl font-extrabold">Wallet Operations</h1>
            <p className="mt-1 text-sm text-zinc-600">
              Approve withdrawals, monitor holds, audit ledger, and manage user wallet risk.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50">
              Export CSV
            </button>
            <button className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-extrabold text-zinc-900 hover:bg-amber-300">
              Manual Adjustment
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6 space-y-6">
        {/* Stats */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <StatCard label="Total wallets" value={stats.totalWallets.toLocaleString()} />
          <StatCard label="Total balance" value={fmtCurrency(stats.totalBalanceCents, stats.currency)} />
          <StatCard label="Total held" value={fmtCurrency(stats.totalHeldCents, stats.currency)} hint="Holds across all users" />
          <StatCard label="Pending withdrawals" value={stats.pendingWithdrawalsCount.toLocaleString()} />
          <StatCard label="Pending amount" value={fmtCurrency(stats.pendingWithdrawalsCents, stats.currency)} />
          <StatCard label="Today volume" value={fmtCurrency(stats.volumeTodayCents, stats.currency)} />
        </section>

        {/* Tabs + Search + Filters */}
        <section className="rounded-xl border border-zinc-200 bg-white p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-2">
              {[
                { id: "withdrawals", label: "Withdrawals Queue" },
                { id: "ledger", label: "Transactions / Ledger" },
                { id: "users", label: "Users" },
              ].map((t) => {
                const active = tab === (t.id as any);
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id as any)}
                    className={`rounded-full border px-4 py-2 text-sm font-extrabold ${
                      active ? "border-zinc-400 bg-zinc-100" : "border-zinc-200 bg-white hover:bg-zinc-50"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search user, wallet, withdrawal id, reference..."
                className="w-full sm:w-[420px] rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
              />

              {tab === "withdrawals" ? (
                <>
                  <select
                    value={withdrawStatus}
                    onChange={(e) => setWithdrawStatus(e.target.value as any)}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold"
                  >
                    <option value="PENDING">Pending</option>
                    <option value="all">All</option>
                    <option value="APPROVED">Approved</option>
                    <option value="REJECTED">Rejected</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>

                  <select
                    value={riskFilter}
                    onChange={(e) => setRiskFilter(e.target.value as any)}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold"
                  >
                    <option value="all">Risk: All</option>
                    <option value="low">Risk: Low</option>
                    <option value="med">Risk: Medium</option>
                    <option value="high">Risk: High</option>
                  </select>

                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value as any)}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold"
                  >
                    <option value="newest">Sort: Newest</option>
                    <option value="amount_desc">Sort: Amount</option>
                    <option value="risk_desc">Sort: Risk</option>
                  </select>
                </>
              ) : null}
            </div>
          </div>
        </section>

        {/* Withdrawals */}
        {tab === "withdrawals" ? (
          <section className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
            <div className="p-5 border-b border-zinc-200">
              <h2 className="text-lg font-extrabold">Withdrawal approvals</h2>
              <p className="mt-1 text-sm text-zinc-600">
                Approve converts HOLD → DEBIT. Reject releases HOLD → RELEASE. Every decision must be audited.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-[980px] w-full text-sm">
                <thead className="bg-zinc-50 border-b border-zinc-200">
                  <tr className="text-left text-zinc-700">
                    <th className="px-4 py-3 font-extrabold">Request</th>
                    <th className="px-4 py-3 font-extrabold">User</th>
                    <th className="px-4 py-3 font-extrabold">Amount</th>
                    <th className="px-4 py-3 font-extrabold">Method</th>
                    <th className="px-4 py-3 font-extrabold">Risk</th>
                    <th className="px-4 py-3 font-extrabold">Status</th>
                    <th className="px-4 py-3 font-extrabold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {withdrawalsFiltered.length === 0 ? (
                    <tr>
                      <td className="px-4 py-6 text-zinc-600" colSpan={7}>
                        No withdrawals match your filters.
                      </td>
                    </tr>
                  ) : (
                    withdrawalsFiltered.map((w) => (
                      <tr key={w.id} className="hover:bg-zinc-50">
                        <td className="px-4 py-4">
                          <div className="font-extrabold text-zinc-900">{short(w.id)}</div>
                          <div className="text-xs text-zinc-600">{w.createdAt}</div>
                          <div className="mt-1 text-xs text-zinc-600">
                            Hold: <span className="font-mono">{short(w.holdEntryId)}</span>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-bold">{w.userName}</div>
                          <div className="text-xs text-zinc-600">{w.userEmail}</div>
                          <div className="mt-1 flex flex-wrap gap-2">
                            <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${pill("gray")}`}>
                              Wallet {short(w.walletId)}
                            </span>
                            <KycPill level={w.kycLevel} />
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-extrabold">{fmtCurrency(w.amountCents, w.currency)}</div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-bold">{w.method === "BANK" ? "Bank" : "Mobile Money"}</div>
                          <div className="text-xs text-zinc-600">{w.destinationMasked}</div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap gap-2">
                            <RiskPill score={w.riskScore} />
                            {w.flags.map((f) => (
                              <span key={f} className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${pill("yellow")}`}>
                                {f}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <StatusPill status={w.status} />
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => openDecision(w, "approve")}
                              disabled={w.status !== "PENDING"}
                              className={`rounded-lg px-3 py-2 text-xs font-extrabold ${
                                w.status !== "PENDING"
                                  ? "bg-zinc-100 text-zinc-400 border border-zinc-200"
                                  : "bg-emerald-600 text-white hover:bg-emerald-700"
                              }`}
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => openDecision(w, "reject")}
                              disabled={w.status !== "PENDING"}
                              className={`rounded-lg px-3 py-2 text-xs font-extrabold ${
                                w.status !== "PENDING"
                                  ? "bg-zinc-100 text-zinc-400 border border-zinc-200"
                                  : "bg-rose-600 text-white hover:bg-rose-700"
                              }`}
                            >
                              Reject
                            </button>
                            <button
                              onClick={() => alert(`Open wallet detail view for ${w.userId} (next step)`)}
                              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50"
                            >
                              View user
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {/* Ledger */}
        {tab === "ledger" ? (
          <section className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
            <div className="p-5 border-b border-zinc-200">
              <h2 className="text-lg font-extrabold">Ledger entries</h2>
              <p className="mt-1 text-sm text-zinc-600">Immutable audit trail for wallet operations.</p>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-[980px] w-full text-sm">
                <thead className="bg-zinc-50 border-b border-zinc-200">
                  <tr className="text-left text-zinc-700">
                    <th className="px-4 py-3 font-extrabold">Entry</th>
                    <th className="px-4 py-3 font-extrabold">User / Wallet</th>
                    <th className="px-4 py-3 font-extrabold">Type</th>
                    <th className="px-4 py-3 font-extrabold">Pool</th>
                    <th className="px-4 py-3 font-extrabold">Amount</th>
                    <th className="px-4 py-3 font-extrabold">Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {ledgerFiltered.length === 0 ? (
                    <tr>
                      <td className="px-4 py-6 text-zinc-600" colSpan={6}>
                        No ledger entries match your search.
                      </td>
                    </tr>
                  ) : (
                    ledgerFiltered.map((r) => (
                      <tr key={r.id} className="hover:bg-zinc-50">
                        <td className="px-4 py-4">
                          <div className="font-extrabold">{short(r.id)}</div>
                          <div className="text-xs text-zinc-600">{r.createdAt}</div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-bold">{r.userId}</div>
                          <div className="text-xs text-zinc-600">Wallet {short(r.walletId)}</div>
                        </td>
                        <td className="px-4 py-4">
                          <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${typePill(r.type)}`}>
                            {r.type}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
                            r.pool === "WITHDRAWABLE" ? pill("blue") : pill("yellow")
                          }`}>
                            {r.pool === "WITHDRAWABLE" ? "Withdrawable" : "Checkout-only"}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-extrabold">{fmtCurrency(r.amountCents, r.currency)}</div>
                          <div className="text-xs text-zinc-600">{r.source}</div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="text-xs text-zinc-600">{r.referenceType}</div>
                          <div className="font-mono text-sm">{short(r.referenceId)}</div>
                          {r.note ? <div className="mt-1 text-xs text-zinc-600">{r.note}</div> : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {/* Users */}
        {tab === "users" ? (
          <section className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
            <div className="p-5 border-b border-zinc-200">
              <h2 className="text-lg font-extrabold">Users & wallets</h2>
              <p className="mt-1 text-sm text-zinc-600">
                View balances, holds, KYC status, and manage freeze/unfreeze (wire next).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-[980px] w-full text-sm">
                <thead className="bg-zinc-50 border-b border-zinc-200">
                  <tr className="text-left text-zinc-700">
                    <th className="px-4 py-3 font-extrabold">User</th>
                    <th className="px-4 py-3 font-extrabold">Wallet</th>
                    <th className="px-4 py-3 font-extrabold">Status</th>
                    <th className="px-4 py-3 font-extrabold">Balances</th>
                    <th className="px-4 py-3 font-extrabold">Last activity</th>
                    <th className="px-4 py-3 font-extrabold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {usersFiltered.length === 0 ? (
                    <tr>
                      <td className="px-4 py-6 text-zinc-600" colSpan={6}>
                        No users match your search.
                      </td>
                    </tr>
                  ) : (
                    usersFiltered.map((u) => (
                      <tr key={u.userId} className="hover:bg-zinc-50">
                        <td className="px-4 py-4">
                          <div className="font-extrabold">{u.userName}</div>
                          <div className="text-xs text-zinc-600">{u.email}</div>
                          <div className="mt-1">
                            <KycPill level={u.kycLevel} />
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-mono">{short(u.walletId)}</div>
                          <div className="text-xs text-zinc-600">{u.userId}</div>
                        </td>
                        <td className="px-4 py-4">
                          <span
                            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
                              u.status === "ACTIVE" ? pill("green") : pill("red")
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-extrabold">{fmtCurrency(u.totalBalanceCents, "USD")}</div>
                          <div className="mt-1 flex flex-wrap gap-2">
                            <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${pill("gray")}`}>
                              Held {fmtCurrency(u.heldCents, "USD")}
                            </span>
                            <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${pill("blue")}`}>
                              W {fmtCurrency(u.withdrawableCents, "USD")}
                            </span>
                            <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${pill("yellow")}`}>
                              C {fmtCurrency(u.checkoutOnlyCents, "USD")}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-zinc-700">{u.lastActivityAt}</td>
                        <td className="px-4 py-4">
                          <div className="flex items-center justify-end gap-2">
                            <button className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50">
                              View wallet
                            </button>
                            <button className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-extrabold hover:bg-zinc-50">
                              Freeze/Unfreeze
                            </button>
                            <button className="rounded-lg bg-amber-400 px-3 py-2 text-xs font-extrabold text-zinc-900 hover:bg-amber-300">
                              Adjust
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>

      <Modal
        open={decisionOpen}
        title={selectedWithdrawal ? `Withdrawal decision: ${short(selectedWithdrawal.id)}` : "Withdrawal decision"}
        onClose={() => setDecisionOpen(false)}
      >
        {selectedWithdrawal ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs text-zinc-600">User</p>
                  <p className="text-sm font-extrabold">{selectedWithdrawal.userName}</p>
                  <p className="text-xs text-zinc-600">{selectedWithdrawal.userEmail}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <KycPill level={selectedWithdrawal.kycLevel} />
                  <RiskPill score={selectedWithdrawal.riskScore} />
                  <StatusPill status={selectedWithdrawal.status} />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-zinc-200 bg-white p-3">
                  <p className="text-xs text-zinc-600">Amount</p>
                  <p className="mt-1 text-sm font-extrabold">
                    {fmtCurrency(selectedWithdrawal.amountCents, selectedWithdrawal.currency)}
                  </p>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-white p-3">
                  <p className="text-xs text-zinc-600">Method</p>
                  <p className="mt-1 text-sm font-extrabold">{selectedWithdrawal.method}</p>
                  <p className="text-xs text-zinc-600">{selectedWithdrawal.destinationMasked}</p>
                </div>
                <div className="rounded-lg border border-zinc-200 bg-white p-3">
                  <p className="text-xs text-zinc-600">Hold entry</p>
                  <p className="mt-1 text-sm font-mono">{short(selectedWithdrawal.holdEntryId)}</p>
                </div>
              </div>

              {selectedWithdrawal.flags.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {selectedWithdrawal.flags.map((f) => (
                    <span
                      key={f}
                      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${pill("yellow")}`}
                    >
                      {f}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-zinc-200 bg-white p-4">
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setDecision("approve")}
                  className={`rounded-full border px-4 py-2 text-sm font-extrabold ${
                    decision === "approve" ? "border-zinc-400 bg-zinc-100" : "border-zinc-200 bg-white hover:bg-zinc-50"
                  }`}
                >
                  Approve
                </button>
                <button
                  onClick={() => setDecision("reject")}
                  className={`rounded-full border px-4 py-2 text-sm font-extrabold ${
                    decision === "reject" ? "border-zinc-400 bg-zinc-100" : "border-zinc-200 bg-white hover:bg-zinc-50"
                  }`}
                >
                  Reject
                </button>
              </div>

              {decision === "reject" ? (
                <div className="mt-4">
                  <label className="text-xs font-bold text-zinc-700">Reject reason</label>
                  <select
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value as any)}
                    className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="KYC_REQUIRED">KYC_REQUIRED</option>
                    <option value="RISK_REVIEW">RISK_REVIEW</option>
                    <option value="INVALID_DESTINATION">INVALID_DESTINATION</option>
                    <option value="INSUFFICIENT_FUNDS">INSUFFICIENT_FUNDS</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                  <p className="mt-1 text-xs text-zinc-500">
                    Reject releases HOLD → RELEASE and logs an audit decision.
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-xs text-zinc-600">
                  Approve converts HOLD → DEBIT and should enqueue payout execution.
                </p>
              )}

              <div className="mt-4">
                <label className="text-xs font-bold text-zinc-700">Admin note (optional)</label>
                <textarea
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  rows={3}
                  className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
                  placeholder="Write a reason, references, or internal note..."
                />
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <button
                  onClick={() => setDecisionOpen(false)}
                  className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-extrabold hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  onClick={submitDecision}
                  className={`rounded-lg px-4 py-2 text-sm font-extrabold ${
                    decision === "approve" ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-rose-600 text-white hover:bg-rose-700"
                  }`}
                >
                  Confirm {decision === "approve" ? "Approve" : "Reject"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-zinc-600">No withdrawal selected.</p>
        )}
      </Modal>
    </main>
  );
}
