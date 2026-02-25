"use client";

import { useMemo, useState } from "react";

function fmtCurrency(cents: number, currency: string) {
  return (cents / 100).toLocaleString(undefined, { style: "currency", currency });
}

export default function WalletWithdrawPage() {
  // Mock: from your balance API later
  const withdrawableAvailableCents = 118_500;
  const currency: "USD" = "USD";

  const [method, setMethod] = useState<"bank" | "mobile_money">("mobile_money");
  const [destination, setDestination] = useState("");
  const [amount, setAmount] = useState<number>(25);

  const amountCents = useMemo(() => Math.max(0, Math.round(amount * 100)), [amount]);

  const canSubmit =
    destination.trim().length >= 6 &&
    amountCents > 0 &&
    amountCents <= withdrawableAvailableCents;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-white/10 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 py-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">Withdraw</h1>
              <p className="text-sm text-zinc-400">
                Withdrawals create a HOLD until approved or rejected.
              </p>
            </div>
            <a
              href="/account/wallet"
              className="rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold hover:bg-white/15"
            >
              Back
            </a>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-6 space-y-4">
        <section className="rounded-2xl border border-white/10 bg-white/5 p-6">
          <div className="flex items-center justify-between">
            <p className="text-sm text-zinc-400">Withdrawable available</p>
            <p className="text-sm font-semibold">
              {fmtCurrency(withdrawableAvailableCents, currency)}
            </p>
          </div>

          <div className="mt-5 space-y-3">
            <div>
              <p className="text-xs text-zinc-400">Withdraw method</p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  onClick={() => setMethod("mobile_money")}
                  className={`rounded-xl px-4 py-3 text-sm font-semibold ring-1 ${
                    method === "mobile_money"
                      ? "bg-white/15 ring-white/20"
                      : "bg-white/10 ring-white/10 hover:bg-white/15"
                  }`}
                >
                  Mobile Money
                </button>
                <button
                  onClick={() => setMethod("bank")}
                  className={`rounded-xl px-4 py-3 text-sm font-semibold ring-1 ${
                    method === "bank"
                      ? "bg-white/15 ring-white/20"
                      : "bg-white/10 ring-white/10 hover:bg-white/15"
                  }`}
                >
                  Bank
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs text-zinc-400">
                {method === "mobile_money" ? "Phone number" : "Bank account / IBAN"}
              </label>
              <input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder={method === "mobile_money" ? "+1 555 000 1111" : "IBAN / Account number"}
                className="mt-2 w-full rounded-xl bg-white/5 px-4 py-3 text-sm ring-1 ring-white/10 placeholder:text-zinc-500 focus:outline-none focus:ring-white/20"
              />
            </div>

            <div>
              <label className="text-xs text-zinc-400">Amount</label>
              <input
                type="number"
                min={1}
                step={1}
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="mt-2 w-full rounded-xl bg-white/5 px-4 py-3 text-sm ring-1 ring-white/10 placeholder:text-zinc-500 focus:outline-none focus:ring-white/20"
              />

              <p className="mt-2 text-xs text-zinc-500">
                You request:{" "}
                <span className="text-zinc-200 font-semibold">{fmtCurrency(amountCents, currency)}</span>
              </p>

              {amountCents > withdrawableAvailableCents ? (
                <p className="mt-2 text-xs text-rose-300">
                  Amount exceeds your withdrawable available balance.
                </p>
              ) : null}
            </div>

            <div className="rounded-xl bg-amber-500/10 p-4 ring-1 ring-amber-500/20 text-xs text-amber-200">
              When you submit, your wallet will place a HOLD entry for this amount. Once approved, it becomes a DEBIT.
              If rejected, the HOLD is released.
            </div>

            <button
              disabled={!canSubmit}
              className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 disabled:hover:bg-emerald-500"
            >
              Request withdrawal (OTP)
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
