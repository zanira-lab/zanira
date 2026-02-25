"use client";

import { LockedFeatureCard } from "@/components/tier/LockedFeatureCard";
import { hasFeature } from "@/lib/tier/gates";
import { mockMeStandard } from "@/lib/tier/mock";

export default function VendorProductsPage() {
  const me = mockMeStandard;
  const bulkOk = hasFeature(me, "bulkUpload");

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border bg-white p-5">
        <div className="text-lg font-bold text-slate-900">Products</div>
        <div className="mt-1 text-sm text-slate-600">Manage listings, inventory, and pricing.</div>
      </div>

      {!bulkOk ? (
        <LockedFeatureCard
          title="Bulk Upload (CSV)"
          desc="Upload many products at once. Available in Premium."
          bullets={["CSV templates", "Batch edits", "Variant tools", "Faster catalog building"]}
        />
      ) : (
        <div className="rounded-2xl border bg-white p-5">
          <div className="text-sm font-bold text-slate-900">Bulk Upload</div>
          <div className="mt-2 text-sm text-slate-700">Hook: CSV upload, validation, and batch import jobs.</div>
        </div>
      )}

      <div className="rounded-2xl border bg-white p-5">
        <div className="text-sm font-bold text-slate-900">Product list</div>
        <div className="mt-2 text-sm text-slate-700">
          Hook: table with search/filter, edit, stock, variants, SEO fields.
        </div>
      </div>
    </div>
  );
}
