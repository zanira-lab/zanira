// apps/web/app/(customer)/bnpl/[loanId]/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";

type Installment = {
  id: string;
  loanId: string;
  installmentNo: number;
  dueDate: string;
  status: string;
  amountCents: number;
  paidCents: number;
};

type Loan = {
  id: string;
  orderId: string;
  vendorId: string | null;
  currency: string;
  principalCents: number;
  status: string;
  createdAt: string;
  autopayEnabled?: boolean;
};

export default function CustomerBnplLoanDetailPage() {
  const { loanId } = useParams<{ loanId: string }>();
  const router = useRouter();
  const [loan, setLoan] = useState<Loan | null>(null);
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const nextPayable = useMemo(() => {
    return installments.find((i) => i.status !== "paid" && i.paidCents < i.amountCents) ?? null;
  }, [installments]);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`/api/customer/bnpl/loans/${loanId}`, { credentials: "include" });
      const j = await r.json();
      setLoan(j.loan ?? null);
      setInstallments(j.installments ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loanId]);

  async function toggleAutopay(enabled: boolean) {
    if (!loan) return;
    setBusy(true);
    try {
      await fetch(`/api/customer/bnpl/autopay`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loanId: loan.id, enabled }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function payNow() {
    if (!loan) return;
    setBusy(true);
    try {
      const providerEventId = `cust_${loan.id}_${Date.now()}_ok`; // client idempotency key
      const r = await fetch(`/api/customer/bnpl/payments/init`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          loanId: loan.id,
          installmentId: nextPayable?.id ?? null,
          providerEventId,
          returnUrl: `${window.location.origin}/bnpl/return`,
        }),
      });
      const j = await r.json();
      if (!j.checkoutUrl) throw new Error("Missing checkoutUrl");
      window.location.href = j.checkoutUrl;
    } catch (e) {
      console.error(e);
      alert("Payment init failed");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="p-6 text-sm opacity-80">Loading…</div>;
  if (!loan) return <div className="p-6 text-sm opacity-80">Loan not found.</div>;

  return (
    <div className="mx-auto max-w-5xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Loan</h1>
          <div className="mt-1 text-xs font-mono opacity-70">{loan.id}</div>
          <div className="mt-2 text-sm opacity-80">
            Order: <span className="font-medium">{loan.orderId}</span> · Status:{" "}
            <span className="font-medium">{loan.status}</span>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            disabled={busy || !nextPayable}
            onClick={payNow}
            className="rounded-xl bg-white/10 px-4 py-2 text-sm hover:bg-white/15 disabled:opacity-50"
          >
            Pay now
          </button>
          <button
            disabled={busy}
            onClick={() => toggleAutopay(!loan.autopayEnabled)}
            className="rounded-xl border border-white/10 bg-transparent px-4 py-2 text-sm hover:bg-white/5 disabled:opacity-50"
          >
            Autopay: {loan.autopayEnabled ? "On" : "Off"}
          </button>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-3">
        <div className="grid grid-cols-12 gap-2 px-2 py-2 text-xs font-medium opacity-80">
          <div className="col-span-2">#</div>
          <div className="col-span-3">Due</div>
          <div className="col-span-3">Amount</div>
          <div className="col-span-2">Paid</div>
          <div className="col-span-2">Status</div>
        </div>

        <div className="divide-y divide-white/10">
          {installments.map((i) => (
            <div key={i.id} className="grid grid-cols-12 gap-2 px-2 py-3 text-sm">
              <div className="col-span-2">{i.installmentNo}</div>
              <div className="col-span-3">{i.dueDate}</div>
              <div className="col-span-3">{(i.amountCents / 100).toLocaleString()}</div>
              <div className="col-span-2">{(i.paidCents / 100).toLocaleString()}</div>
              <div className="col-span-2">{i.status}</div>
            </div>
          ))}
        </div>
      </div>

      <button onClick={() => router.push("/bnpl")} className="mt-4 text-sm opacity-80 hover:opacity-100">
        ← Back
      </button>
    </div>
  );
}