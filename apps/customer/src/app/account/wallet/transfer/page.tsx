"use client";

import { useMemo, useState } from "react";

function fmtCurrency(cents: number, currency: string) {
  return (cents / 100).toLocaleString(undefined, { style: "currency", currency });
}

export default function WalletTransferPage() {
  // Mock: from your balance API later
  const withdrawableAvailableCents = 118_500;
  const currency: "USD" = "USD";

  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState<number>(10);
  const [note, setNote] = useState("");

  const amountCents = useMemo(() => Math.max(0, Math.round(amount * 100)), [amount]);

  const canSubmit =
    recipient.trim().length >= 3 &&
    amountCents > 0 &&
    amountCents <= withdrawableAvailableCents;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-white/10 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 py-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">Transfer (P2P)</h1>
              <p className="text-sm text-zinc-400">
                Transfers use withdrawable funds only.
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
              <label className="text-xs text-zinc-400">Recipient (username or phone)</label>
              <input
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="e.g. john_doe or +1 555 000 1111"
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
                You will send:{" "}
                <span className="text-zinc-200 font-semibold">{fmtCurrency(amountCents, currency)}</span>
              </p>
              {amountCents > withdrawableAvailableCents ? (
                <p className="mt-2 text-xs text-rose-300">
                  Amount exceeds your withdrawable available balance.
                </p>
              ) : null}
            </div>

            <div>
              <label className="text-xs text-zinc-400">Note (optional)</label>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. rent, refund, gift…"
                className="mt-2 w-full rounded-xl bg-white/5 px-4 py-3 text-sm ring-1 ring-white/10 placeholder:text-zinc-500 focus:outline-none focus:ring-white/20"
              />
            </div>

            <div className="rounded-xl bg-zinc-950/60 p-4 ring-1 ring-white/10 text-xs text-zinc-400">
              Next step (backend): create a ledger DEBIT (sender withdrawable) and CREDIT (recipient withdrawable),
              with idempotency key + anti-fraud checks.
            </div>

            <button
              disabled={!canSubmit}
              className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50 disabled:hover:bg-emerald-500"
            >
              Continue (OTP)
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
