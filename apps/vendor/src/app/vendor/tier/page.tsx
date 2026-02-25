"use client";

import { useMemo, useState } from "react";
import { mockMeStandard } from "@/lib/tier/mock";

export default function VendorTierPage() {
  const me = mockMeStandard;
  const [note, setNote] = useState("");

  const eligible = useMemo(() => {
    // Example eligibility logic (replace with backend evaluation)
    const ratingOk = me.rating >= 4.5;
    const ordersOk = me.orders30d >= 200;
    const kycOk = me.kycReady;
    return { ratingOk, ordersOk, kycOk, ok: ratingOk && ordersOk && kycOk };
  }, [me]);

  async function requestUpgrade() {
    if (!note.trim()) {
      alert("Add a short note for the admin (why you qualify).");
      return;
    }
    alert("Submitted (mock). Hook to POST /vendor/tier/request.");
    setNote("");
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border bg-white p-5">
        <div className="text-lg font-bold text-slate-900">Tier & Benefits</div>
        <div className="mt-1 text-sm text-slate-600">
          Compare tiers and request an upgrade.
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TierCard
          title="Standard"
          active={me.tier === "standard"}
          bullets={[
            "Manual product upload",
            "Basic analytics",
            "Standard support",
            "Normal ranking",
          ]}
        />
        <TierCard
          title="Premium"
          active={me.tier === "premium"}
          bullets={[
            "Bulk upload + product tools",
            "Advanced analytics",
            "Promotions & ads tools",
            "Faster payouts + priority support",
          ]}
        />
      </div>

      {me.tier === "standard" && (
        <div className="rounded-2xl border bg-white p-5">
          <div className="text-sm font-bold text-slate-900">Eligibility check</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Req ok={eligible.kycOk} label="KYC complete" />
            <Req ok={eligible.ratingOk} label="Rating ≥ 4.5" />
            <Req ok={eligible.ordersOk} label="Orders (30d) ≥ 200" />
          </div>

          <div className="mt-4 rounded-xl border bg-slate-50 p-4">
            <div className="text-xs font-semibold text-slate-700">Request upgrade</div>
            <textarea
              className="mt-2 w-full rounded-lg border bg-white p-3 text-sm"
              placeholder="Write a note to the admin (performance, quality controls, business verification)…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              onClick={requestUpgrade}
              className="mt-3 inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Submit request
            </button>
            {!eligible.ok && (
              <div className="mt-3 text-xs text-amber-800">
                You can still submit, but approval is easier if you meet all requirements.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TierCard({ title, bullets, active }: { title: string; bullets: string[]; active: boolean }) {
  return (
    <div className={["rounded-2xl border p-5", active ? "bg-amber-50 border-amber-200" : "bg-white"].join(" ")}>
      <div className="text-sm font-bold text-slate-900">{title}</div>
      <ul className="mt-3 list-disc pl-5 text-sm text-slate-700">
        {bullets.map(b => <li key={b}>{b}</li>)}
      </ul>
      {active && <div className="mt-3 text-xs font-semibold text-slate-700">Current tier</div>}
    </div>
  );
}

function Req({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className={["rounded-xl border p-4 text-sm", ok ? "bg-white" : "bg-slate-50"].join(" ")}>
      <div className="text-xs font-semibold text-slate-600">{label}</div>
      <div className={["mt-1 font-bold", ok ? "text-green-700" : "text-slate-700"].join(" ")}>
        {ok ? "OK" : "Missing"}
      </div>
    </div>
  );
}
