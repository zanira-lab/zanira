"use client";

import type { VendorMe } from "@/lib/tier/types";
import { Crown, Lock } from "lucide-react";
import Link from "next/link";

export function TierBanner({ me }: { me: VendorMe }) {
  const premium = me.tier === "premium";
  return (
    <div className={["rounded-2xl border p-5", premium ? "bg-amber-50 border-amber-200" : "bg-slate-50"].join(" ")}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-slate-900">Your tier: {premium ? "Premium" : "Standard"}</div>
          <div className="mt-1 text-sm text-slate-700">
            {premium
              ? "You have access to advanced tools, promotions, and faster payouts."
              : "Upgrade to unlock bulk tools, advanced analytics, promotions, and faster payouts."}
          </div>
        </div>
        <div className="rounded-full border bg-white px-3 py-2 text-xs font-semibold text-slate-700">
          {premium ? <span className="inline-flex items-center gap-1"><Crown className="h-4 w-4" /> Premium</span>
                  : <span className="inline-flex items-center gap-1"><Lock className="h-4 w-4" /> Standard</span>}
        </div>
      </div>

      {!premium && (
        <div className="mt-4">
          <Link
            href="/vendor/tier"
            className="inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Request Premium
          </Link>
        </div>
      )}
    </div>
  );
}
