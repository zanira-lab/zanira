"use client";

import { useMemo, useState } from "react";

function fmtCurrency(cents: number, currency: string) {
  return (cents / 100).toLocaleString(undefined, { style: "currency", currency });
}

const PRESETS = [10, 25, 50, 100, 200, 500];

export default function WalletTopupPage() {
  const [amount, setAmount] = useState<number>(50);
  const [currency] = useState<"USD">("USD");
  const [method, setMethod] = useState<"card" | "mobile_money" | "paypal">("card");

  const amountCents = useMemo(() => Math.max(0, Math.round(amount * 100)), [amount]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-white/10 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 py-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">Add Money</h1>
              <p className="text-sm text-zinc-400">
                Top-ups finalize only after provider confirmation.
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
          <h2 className="text-sm font-semibold text-zinc-200">Amount</h2>

          <div className="mt-3 flex flex-wrap gap-2">
            {PRESETS.map((v) => (
              <button
                key={v}
                onClick={() => setAmount(v)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold ring-1 ${
                  amount === v
                    ? "bg-emerald-500 text-zinc-950 ring-emerald-400/40"
                    : "bg-white/10 ring-white/10 hover:bg-white/15"
                }`}
              >
                ${v}
              </button>
            ))}
          </div>

          <div className="mt-4">
            <label className="text-xs text-zinc-400">Custom</label>
            <input
              type="number"
              min={1}
              step={1}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              className="mt-2 w-full rounded-xl bg-white/5 px-4 py-3 text-sm ring-1 ring-white/10 placeholder:text-zinc-500 focus:outline-none focus:ring-white/20"
              placeholder="Enter amount"
            />
            <p className="mt-2 text-xs text-zinc-500">
              You will add: <span className="text-zinc-200 font-semibold">{fmtCurrency(amountCents, currency)}</span>
            </p>
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-white/5 p-6">
          <h2 className="text-sm font-semibold text-zinc-200">Payment method</h2>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              { id: "card", label: "Card" },
              { id: "mobile_money", label: "Mobile Money" },
              { id: "paypal", label: "PayPal" },
            ].map((m) => (
              <button
                key={m.id}
                onClick={() => setMethod(m.id as any)}
                className={`rounded-xl px-4 py-3 text-sm font-semibold ring-1 ${
                  method === m.id
                    ? "bg-white/15 ring-white/20"
                    : "bg-white/10 ring-white/10 hover:bg-white/15"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="mt-4 rounded-xl bg-zinc-950/60 p-4 ring-1 ring-white/10 text-xs text-zinc-400">
            Next step (backend): <span className="text-zinc-200 font-semibold">create top-up intent</span> →
            redirect to provider → finalize on webhook.
          </div>

          <button className="mt-4 w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-emerald-400">
            Continue
          </button>
        </section>
      </div>
    </main>
  );
}
