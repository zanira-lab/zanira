// apps/web/app/(customer)/bnpl/return/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";

export default function BnplReturnPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<string>("checking");

  useEffect(() => {
    const providerEventId = sp.get("providerEventId") || sp.get("provider_event_id") || "";
    if (!providerEventId) {
      setStatus("missing providerEventId");
      return;
    }

    (async () => {
      const r = await fetch(`/api/customer/bnpl/payments/return?providerEventId=${encodeURIComponent(providerEventId)}`, {
        credentials: "include",
      });
      const j = await r.json();
      setStatus(j.status ?? "unknown");
    })().catch(() => setStatus("error"));
  }, [sp]);

  return (
    <div className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-semibold">Payment status</h1>
      <div className="mt-2 text-sm opacity-80">Status: {status}</div>

      <div className="mt-4 flex gap-2">
        <button
          onClick={() => router.push("/bnpl")}
          className="rounded-xl bg-white/10 px-4 py-2 text-sm hover:bg-white/15"
        >
          Go to BNPL dashboard
        </button>
        <button
          onClick={() => window.location.reload()}
          className="rounded-xl border border-white/10 bg-transparent px-4 py-2 text-sm hover:bg-white/5"
        >
          Refresh
        </button>
      </div>

      <div className="mt-6 text-xs opacity-60">
        Note: final confirmation happens via webhook/provider verification on the server.
      </div>
    </div>
  );
}