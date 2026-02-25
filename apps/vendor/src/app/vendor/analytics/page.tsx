"use client";

import { LockedFeatureCard } from "@/components/tier/LockedFeatureCard";
import { hasFeature } from "@/lib/tier/gates";
import { mockMeStandard } from "@/lib/tier/mock";

export default function VendorAnalyticsPage() {
  const me = mockMeStandard;
  const advancedOk = hasFeature(me, "advancedAnalytics");

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border bg-white p-5">
        <div className="text-lg font-bold text-slate-900">Analytics</div>
        <div className="mt-1 text-sm text-slate-600">Track performance and grow revenue.</div>
      </div>

      {!advancedOk ? (
        <LockedFeatureCard
          title="Advanced Analytics"
          desc="Conversion, traffic, search term insights, and campaign ROI. Available in Premium."
          bullets={["Traffic sources", "Conversion funnel", "Search term insights", "Campaign ROI"]}
        />
      ) : (
        <div className="rounded-2xl border bg-white p-5">
          <div className="text-sm font-bold text-slate-900">Advanced Analytics</div>
          <div className="mt-2 text-sm text-slate-700">Hook: charts, cohorts, traffic, search insights.</div>
        </div>
      )}

      <div className="rounded-2xl border bg-white p-5">
        <div className="text-sm font-bold text-slate-900">Basic Analytics</div>
        <div className="mt-2 text-sm text-slate-700">Hook: sales over time, top products, refunds, cancellations.</div>
      </div>
    </div>
  );
}
