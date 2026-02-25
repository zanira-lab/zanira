// apps/web/app/(customer)/bnpl/page.tsx
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type LoanRow = {
  id: string;
  orderId: string;
  vendorId: string | null;
  currency: string;
  principalCents: number;
  status: string;
  createdAt: string;
  autopayEnabled: boolean;
};

export default function CustomerBnplDashboardPage() {
  const [items, setItems] = useState<LoanRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch("/api/customer/bnpl/loans?limit=20&offset=0", {
        method: "GET",
        credentials: "include",
      });
      const j = await r.json();
      setItems(j.items ?? []);
      setTotal(j.total ?? 0);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="mx-auto max-w-5xl p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">BNPL Dashboard</h1>
        <div className="text-sm opacity-80">{loading ? "Loading..." : `${total} loans`}</div>
      </div>

      <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-3">
        <div className="grid grid-cols-12 gap-2 px-2 py-2 text-xs font-medium opacity-80">
          <div className="col-span-3">Loan</div>
          <div className="col-span-3">Order</div>
          <div className="col-span-2">Principal</div>
          <div className="col-span-2">Status</div>
          <div className="col-span-2">Autopay</div>
        </div>

        <div className="divide-y divide-white/10">
          {items.map((x) => (
            <Link
              key={x.id}
              href={`/bnpl/${x.id}`}
              className="grid grid-cols-12 gap-2 px-2 py-3 text-sm hover:bg-white/5"
            >
              <div className="col-span-3 font-mono text-xs opacity-80">{x.id.slice(0, 8)}…</div>
              <div className="col-span-3">{x.orderId}</div>
              <div className="col-span-2">
                {(x.principalCents / 100).toLocaleString()} {x.currency}
              </div>
              <div className="col-span-2">{x.status}</div>
              <div className="col-span-2">{x.autopayEnabled ? "On" : "Off"}</div>
            </Link>
          ))}
          {!loading && items.length === 0 && (
            <div className="p-6 text-sm opacity-80">No BNPL loans yet.</div>
          )}
        </div>
      </div>
    </div>
  );
}