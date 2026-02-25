"use client";

import { useMemo, useState } from "react";

type WalletStatus = "ACTIVE" | "FROZEN";

type BalanceDTO = {
  totalBalanceCents: number;
  heldCents: number;
  availableCents: number;
  withdrawableAvailableCents: number;
  status: WalletStatus;
  currency: "USD";
  walletId: string;
};

type SourceType =
  | "TOPUP"
  | "P2P_IN"
  | "REFERRAL_REWARD"
  | "CASHBACK"
  | "PROMO";

type EntryType = "CREDIT" | "DEBIT" | "HOLD" | "RELEASE" | "REVERSAL";

type LedgerRow = {
  id: string;
  createdAt: string;
  type: EntryType;
  amountCents: number;
  currency: "USD";
  sourceType: SourceType;
  withdrawable: boolean;
  referenceType:
    | "TOPUP_INTENT"
    | "TOPUP_WEBHOOK"
    | "ORDER"
    | "TRANSFER"
    | "WITHDRAWAL"
    | "REWARD_GRANT";
  referenceId: string;
  title: string;
  subtitle: string;
  status?: "pending" | "completed" | "failed";
};

type ReferralStats = {
  inviteCode: string;
  inviteLink: string;
  totalInvites: number;
  legitInvites: number;
  pendingInvites: number;
  earnedCents: number;
  currency: "USD";
  withdrawable: boolean;
};

function fmtCurrency(cents: number, currency: string) {
  return (cents / 100).toLocaleString(undefined, { style: "currency", currency });
}

function fmtMoneyWithSign(amountCents: number, currency: string) {
  const abs = Math.abs(amountCents) / 100;
  const sign = amountCents < 0 ? "-" : "+";
  return `${sign}${abs.toLocaleString(undefined, { style: "currency", currency })}`;
}

function shortRef(id: string) {
  if (id.length <= 14) return id;
  return `${id.slice(0, 6)}…${id.slice(-6)}`;
}

function sourceLabel(s: SourceType) {
  switch (s) {
    case "TOPUP":
      return "Top-up";
    case "P2P_IN":
      return "P2P In";
    case "REFERRAL_REWARD":
      return "Referral Reward";
    case "CASHBACK":
      return "Cashback";
    case "PROMO":
      return "Promo";
  }
}

function entryLabel(t: EntryType) {
  switch (t) {
    case "CREDIT":
      return "Credit";
    case "DEBIT":
      return "Debit";
    case "HOLD":
      return "Hold";
    case "RELEASE":
      return "Release";
    case "REVERSAL":
      return "Reversal";
  }
}

function pill(kind: "green" | "yellow" | "red" | "blue" | "gray") {
  // Amazon-ish: subtle background + border + readable text
  switch (kind) {
    case "green":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "yellow":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "red":
      return "bg-rose-50 text-rose-800 border-rose-200";
    case "blue":
      return "bg-sky-50 text-sky-800 border-sky-200";
    case "gray":
      return "bg-zinc-50 text-zinc-700 border-zinc-200";
  }
}

function statusPill(status?: LedgerRow["status"]) {
  if (!status) return null;
  if (status === "completed") return pill("green");
  if (status === "pending") return pill("yellow");
  return pill("red");
}

function poolPill(withdrawable: boolean) {
  return withdrawable ? pill("blue") : pill("yellow");
}

function typePill(t: EntryType) {
  if (t === "CREDIT") return pill("green");
  if (t === "DEBIT") return pill("red");
  if (t === "HOLD") return pill("yellow");
  if (t === "RELEASE") return pill("gray");
  return pill("blue");
}

async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function Modal({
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
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 sm:inset-0 sm:flex sm:items-center sm:justify-center p-3">
        <div className="w-full sm:max-w-2xl rounded-xl border border-zinc-200 bg-white shadow-2xl">
          <div className="p-4 sm:p-5 border-b border-zinc-200 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-semibold text-zinc-900">{title}</h3>
              <p className="text-xs sm:text-sm text-zinc-600">
                Ledger is immutable. Details are for viewing only.
              </p>
            </div>
            <button
              onClick={onClose}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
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

export default function WalletPageAmazonLight() {
  // Mock data (replace later)
  const balance: BalanceDTO = {
    totalBalanceCents: 245_990,
    heldCents: 36_000,
    availableCents: 209_990,
    withdrawableAvailableCents: 118_500,
    status: "ACTIVE",
    currency: "USD",
    walletId: "ZNR-WLT-9F3A",
  };

  const referral: ReferralStats = {
    inviteCode: "ZNR-PATERNE-9F3A",
    inviteLink: "https://zanira.com/invite/ZNR-PATERNE-9F3A",
    totalInvites: 38,
    legitInvites: 21,
    pendingInvites: 7,
    earnedCents: 8_400,
    currency: "USD",
    withdrawable: false,
  };

  const rows: LedgerRow[] = [
    {
      id: "le_1",
      createdAt: "Today • 10:42 AM",
      type: "CREDIT",
      amountCents: +100_000,
      currency: "USD",
      sourceType: "TOPUP",
      withdrawable: true,
      referenceType: "TOPUP_WEBHOOK",
      referenceId: "stripe_evt_9a1Zx99QpV0tL2",
      title: "Top-up confirmed",
      subtitle: "Provider webhook confirmation",
      status: "completed",
    },
    {
      id: "le_2",
      createdAt: "Yesterday • 6:15 PM",
      type: "DEBIT",
      amountCents: -34_990,
      currency: "USD",
      sourceType: "TOPUP",
      withdrawable: true,
      referenceType: "ORDER",
      referenceId: "ZNR-19420",
      title: "Checkout spend",
      subtitle: "Order #ZNR-19420",
      status: "completed",
    },
    {
      id: "le_3",
      createdAt: "Feb 07 • 1:05 PM",
      type: "CREDIT",
      amountCents: +8_000,
      currency: "USD",
      sourceType: "REFERRAL_REWARD",
      withdrawable: false,
      referenceType: "REWARD_GRANT",
      referenceId: "camp_77|inviter_12|invitee_88",
      title: "Referral reward",
      subtitle: "Checkout-only credit (not withdrawable)",
      status: "completed",
    },
    {
      id: "le_4",
      createdAt: "Feb 06 • 9:01 AM",
      type: "DEBIT",
      amountCents: -12_500,
      currency: "USD",
      sourceType: "TOPUP",
      withdrawable: true,
      referenceType: "TRANSFER",
      referenceId: "xfer_2q91Qw8Zp1Lk9",
      title: "P2P transfer out",
      subtitle: "Transfers use withdrawable pool only",
      status: "completed",
    },
    {
      id: "le_5",
      createdAt: "Feb 05 • 4:33 PM",
      type: "HOLD",
      amountCents: -25_000,
      currency: "USD",
      sourceType: "TOPUP",
      withdrawable: true,
      referenceType: "WITHDRAWAL",
      referenceId: "wd_33f1Ff2Kk8Mm0",
      title: "Withdrawal requested",
      subtitle: "Hold placed pending approval",
      status: "pending",
    },
  ];

  const walletFrozen = balance.status === "FROZEN";
  const checkoutOnlyAvailableCents = Math.max(
    0,
    balance.availableCents - balance.withdrawableAvailableCents
  );

  const [ledgerQuery, setLedgerQuery] = useState("");
  const [ledgerFilter, setLedgerFilter] = useState<
    "all" | "withdrawable" | "checkout-only" | EntryType
  >("all");

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selected, setSelected] = useState<LedgerRow | null>(null);

  const filteredRows = useMemo(() => {
    const q = ledgerQuery.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (!q) return true;
        const hay = [
          r.title,
          r.subtitle,
          r.referenceType,
          r.referenceId,
          r.type,
          r.sourceType,
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .filter((r) => {
        if (ledgerFilter === "all") return true;
        if (ledgerFilter === "withdrawable") return r.withdrawable;
        if (ledgerFilter === "checkout-only") return !r.withdrawable;
        return r.type === ledgerFilter;
      });
  }, [rows, ledgerQuery, ledgerFilter]);

  const transferDisabled = walletFrozen || balance.withdrawableAvailableCents <= 0;
  const withdrawDisabled = walletFrozen || balance.withdrawableAvailableCents <= 0;

  const transferReason = walletFrozen
    ? "Wallet is frozen"
    : balance.withdrawableAvailableCents <= 0
    ? "No withdrawable funds available"
    : "Transfers use withdrawable funds only";

  const withdrawReason = walletFrozen
    ? "Wallet is frozen"
    : balance.withdrawableAvailableCents <= 0
    ? "No withdrawable funds available"
    : "Withdrawals use withdrawable funds only";

  return (
    <main className="min-h-screen bg-zinc-100 text-zinc-900">
      {/* Amazon-like top bar */}
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-bold">Account › Wallet</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-zinc-700">
              <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1">
                Wallet ID: <span className="font-semibold">{balance.walletId}</span>
              </span>

              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  balance.status === "ACTIVE"
                    ? pill("green")
                    : pill("red")
                }`}
                title={walletFrozen ? "Transfers/withdrawals are blocked while frozen" : "Wallet active"}
              >
                {balance.status}
              </span>

              <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs">
                Ledger-first • immutable history
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/account/wallet/referrals"
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              Referrals
            </a>

            <button className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50">
              Download CSV
            </button>

            <a
              href="/account/wallet/topup"
              className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-bold text-zinc-900 hover:bg-amber-300"
              title="Top-ups finalize only after provider confirmation"
            >
              Add Money
            </a>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6 space-y-6">
        {/* Balance + Right rail */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Balance card */}
          <div className="rounded-xl border border-zinc-200 bg-white p-6 lg:col-span-2">
            <p className="text-sm text-zinc-600">Total balance</p>
            <p className="mt-2 text-4xl font-extrabold tracking-tight">
              {fmtCurrency(balance.totalBalanceCents, balance.currency)}
            </p>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-zinc-200 bg-white p-4">
                <p className="text-xs text-zinc-600">Held</p>
                <p className="mt-1 text-lg font-bold">
                  {fmtCurrency(balance.heldCents, balance.currency)}
                </p>
                <p className="mt-1 text-xs text-zinc-500">Pending withdrawals create holds.</p>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-4">
                <p className="text-xs text-zinc-600">Available</p>
                <p className="mt-1 text-lg font-bold">
                  {fmtCurrency(balance.availableCents, balance.currency)}
                </p>
                <p className="mt-1 text-xs text-zinc-500">Total minus held.</p>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-4">
                <p className="text-xs text-zinc-600">Withdrawable</p>
                <p className="mt-1 text-lg font-bold">
                  {fmtCurrency(balance.withdrawableAvailableCents, balance.currency)}
                </p>
                <p className="mt-1 text-xs text-zinc-500">Used for P2P + withdrawals.</p>
              </div>
            </div>

            {/* Pools */}
            <div className="mt-5 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold">Pools</p>
                  <p className="text-xs text-zinc-600">
                    Spend both at checkout, but only withdrawable funds can be transferred/withdrawn.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${pill("blue")}`}>
                    Withdrawable: {fmtCurrency(balance.withdrawableAvailableCents, balance.currency)}
                  </span>
                  <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${pill("yellow")}`}>
                    Checkout-only: {fmtCurrency(checkoutOnlyAvailableCents, balance.currency)}
                  </span>
                </div>
              </div>
            </div>

            {/* Actions row */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <a
                href="/account/wallet/transfer"
                title={transferReason}
                className={`rounded-lg border px-4 py-3 text-center text-sm font-bold ${
                  transferDisabled
                    ? "border-zinc-200 bg-zinc-100 text-zinc-400 pointer-events-none"
                    : "border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50"
                }`}
              >
                Transfer (P2P)
              </a>

              <a
                href="/account/wallet/withdraw"
                title={withdrawReason}
                className={`rounded-lg border px-4 py-3 text-center text-sm font-bold ${
                  withdrawDisabled
                    ? "border-zinc-200 bg-zinc-100 text-zinc-400 pointer-events-none"
                    : "border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50"
                }`}
              >
                Withdraw
              </a>

              <a
                href="/account/wallet/topup"
                className="rounded-lg bg-amber-400 px-4 py-3 text-center text-sm font-extrabold text-zinc-900 hover:bg-amber-300"
              >
                Add Money
              </a>
            </div>
          </div>

          {/* Right rail */}
          <div className="rounded-xl border border-zinc-200 bg-white p-6">
            <h2 className="text-sm font-extrabold text-zinc-900">Security & Support</h2>
            <p className="mt-1 text-sm text-zinc-600">Protect your wallet and resolve issues fast.</p>

            <div className="mt-4 space-y-3">
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold">2-Step Verification</p>
                  <span className={`rounded-full border px-2 py-1 text-xs font-semibold ${pill("green")}`}>
                    Enabled
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-600">OTP required for transfers & withdrawals.</p>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-sm font-bold">Important rules</p>
                <ul className="mt-2 space-y-1 text-xs text-zinc-700 list-disc pl-4">
                  <li>Rewards/cashback/promo are checkout-only.</li>
                  <li>Transfers & withdrawals use withdrawable pool only.</li>
                  <li>Withdraw requests create holds until approval.</li>
                </ul>
              </div>

              <button className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-bold hover:bg-zinc-50">
                Manage Security
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-bold hover:bg-zinc-50">
                  Dispute
                </button>
                <button className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-bold hover:bg-zinc-50">
                  Support
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Invite & Earn */}
        <section className="rounded-xl border border-zinc-200 bg-white p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-extrabold">Invite & Earn</h2>
              <p className="text-sm text-zinc-600">
                Share your code. Earn rewards when invited users become legit/qualified.
              </p>
            </div>

            <span
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
                referral.withdrawable ? pill("blue") : pill("yellow")
              }`}
              title={referral.withdrawable ? "Withdrawable rewards" : "Checkout-only (not withdrawable)"}
            >
              {referral.withdrawable ? "Withdrawable rewards" : "Checkout-only rewards"}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 lg:col-span-2 space-y-4">
              <div>
                <p className="text-xs text-zinc-600">Invitation code</p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex-1 rounded-lg border border-zinc-200 bg-white px-4 py-3 font-mono text-sm">
                    {referral.inviteCode}
                  </div>
                  <button
                    className="rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm font-bold hover:bg-zinc-50"
                    onClick={async () => {
                      const ok = await copyToClipboard(referral.inviteCode);
                      alert(ok ? "Code copied ✅" : "Copy failed ❌");
                    }}
                  >
                    Copy code
                  </button>
                </div>
              </div>

              <div>
                <p className="text-xs text-zinc-600">Invitation link</p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex-1 truncate rounded-lg border border-zinc-200 bg-white px-4 py-3 text-sm">
                    {referral.inviteLink}
                  </div>
                  <button
                    className="rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm font-bold hover:bg-zinc-50"
                    onClick={async () => {
                      const ok = await copyToClipboard(referral.inviteLink);
                      alert(ok ? "Link copied ✅" : "Copy failed ❌");
                    }}
                  >
                    Copy link
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-200 bg-white p-4 text-xs text-zinc-700">
                Tip: Share on WhatsApp/Instagram. “Legit invites” count only after qualification rules.
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-sm font-extrabold">Referral stats</p>

              <div className="mt-3 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-zinc-600">Total invites</span>
                  <span className="font-bold">{referral.totalInvites}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-zinc-600">Legit invites</span>
                  <span className="font-bold">{referral.legitInvites}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-zinc-600">Pending</span>
                  <span className="font-bold">{referral.pendingInvites}</span>
                </div>

                <div className="mt-3 border-t border-zinc-200 pt-3">
                  <p className="text-xs text-zinc-600">Earned by inviting</p>
                  <p className="text-lg font-extrabold">
                    {fmtCurrency(referral.earnedCents, referral.currency)}
                  </p>
                </div>
              </div>

              <a
                href="/account/wallet/referrals"
                className="mt-4 block w-full rounded-lg border border-zinc-300 bg-white px-4 py-2 text-center text-sm font-bold hover:bg-zinc-50"
              >
                View invited users
              </a>
            </div>
          </div>
        </section>

        {/* Ledger */}
        <section className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
          <div className="p-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-lg font-extrabold">Ledger activity</h2>
              <p className="text-sm text-zinc-600">
                Every balance change is represented by immutable ledger entries.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <div className="flex flex-wrap gap-2">
                {(["all", "withdrawable", "checkout-only", "CREDIT", "DEBIT", "HOLD"] as const).map((k) => {
                  const active = ledgerFilter === k;
                  const label =
                    k === "all"
                      ? "All"
                      : k === "withdrawable"
                      ? "Withdrawable"
                      : k === "checkout-only"
                      ? "Checkout-only"
                      : entryLabel(k as EntryType);

                  return (
                    <button
                      key={k}
                      onClick={() => setLedgerFilter(k as any)}
                      className={`rounded-full border px-3 py-1 text-xs font-bold ${
                        active
                          ? "border-zinc-400 bg-zinc-100"
                          : "border-zinc-200 bg-white hover:bg-zinc-50"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <input
                value={ledgerQuery}
                onChange={(e) => setLedgerQuery(e.target.value)}
                placeholder="Search ledger..."
                className="w-full sm:w-64 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
              />
            </div>
          </div>

          <div className="border-t border-zinc-200">
            <ul className="divide-y divide-zinc-200">
              {filteredRows.length === 0 ? (
                <li className="p-6 text-sm text-zinc-600">No ledger entries match your filters.</li>
              ) : (
                filteredRows.map((r) => {
                  const amountColor =
                    r.amountCents < 0 ? "text-rose-700" : "text-emerald-700";
                  const statusCls = statusPill(r.status);

                  return (
                    <li key={r.id} className="p-6 hover:bg-zinc-50">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex items-start gap-4">
                          <div
                            className={`mt-0.5 rounded-lg border px-2 py-1 text-[11px] font-extrabold ${typePill(
                              r.type
                            )}`}
                          >
                            {entryLabel(r.type)}
                          </div>

                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-bold">{r.title}</p>

                              <span
                                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${poolPill(
                                  r.withdrawable
                                )}`}
                                title={r.withdrawable ? "Withdrawable" : "Checkout-only"}
                              >
                                {r.withdrawable ? "Withdrawable" : "Checkout-only"}
                              </span>

                              <span
                                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${pill(
                                  "gray"
                                )}`}
                                title={r.referenceId}
                              >
                                {r.referenceType}:{" "}
                                <span className="font-mono">{shortRef(r.referenceId)}</span>
                              </span>

                              {r.status ? (
                                <span
                                  className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${
                                    statusCls ?? pill("gray")
                                  }`}
                                >
                                  {r.status}
                                </span>
                              ) : null}
                            </div>

                            <p className="text-sm text-zinc-700">{r.subtitle}</p>
                            <p className="text-xs text-zinc-500">{r.createdAt}</p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:block sm:text-right">
                          <p className={`text-lg font-extrabold ${amountColor}`}>
                            {fmtMoneyWithSign(r.amountCents, r.currency)}
                          </p>
                          <button
                            className="mt-2 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-bold hover:bg-zinc-50"
                            onClick={() => {
                              setSelected(r);
                              setDetailsOpen(true);
                            }}
                          >
                            View details
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        </section>

        <footer className="pb-10 text-center text-xs text-zinc-500">
          Zanira Wallet • Amazon-light style
        </footer>
      </div>

      <Modal open={detailsOpen} onClose={() => setDetailsOpen(false)} title={selected ? selected.title : "Details"}>
        {selected ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-xs text-zinc-600">Entry type</p>
              <p className="mt-1 font-bold">{entryLabel(selected.type)}</p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-xs text-zinc-600">Amount</p>
              <p className="mt-1 font-bold">{fmtMoneyWithSign(selected.amountCents, selected.currency)}</p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-xs text-zinc-600">Source</p>
              <p className="mt-1 font-bold">{sourceLabel(selected.sourceType)}</p>
              <p className="mt-1 text-xs text-zinc-600">
                {selected.withdrawable ? "Withdrawable" : "Checkout-only"}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-xs text-zinc-600">Status</p>
              <p className="mt-1 font-bold">{selected.status ?? "—"}</p>
            </div>

            <div className="rounded-lg border border-zinc-200 bg-white p-4 sm:col-span-2">
              <p className="text-xs text-zinc-600">Reference</p>
              <p className="mt-1 text-sm text-zinc-900">
                <span className="font-bold">{selected.referenceType}</span>:{" "}
                <span className="font-mono break-all">{selected.referenceId}</span>
              </p>
              <p className="mt-2 text-xs text-zinc-500">Created: {selected.createdAt}</p>
              <p className="mt-2 text-xs text-zinc-700">{selected.subtitle}</p>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-bold hover:bg-zinc-50"
                  onClick={async () => {
                    const ok = await copyToClipboard(selected.referenceId);
                    alert(ok ? "Reference copied ✅" : "Copy failed ❌");
                  }}
                >
                  Copy reference
                </button>
                <button
                  className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-bold hover:bg-zinc-50"
                  onClick={async () => {
                    const ok = await copyToClipboard(selected.id);
                    alert(ok ? "Entry ID copied ✅" : "Copy failed ❌");
                  }}
                >
                  Copy entry id
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-zinc-600">No entry selected.</p>
        )}
      </Modal>
    </main>
  );
}
