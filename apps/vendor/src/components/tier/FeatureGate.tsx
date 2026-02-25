"use client";

import Link from "next/link";
import type { VendorMe } from "@/lib/tier/types";

export function FeatureGate({
  me,
  allowed,
  title,
  desc,
  children,
}: {
  me: VendorMe;
  allowed: boolean;
  title: string;
  desc: string;
  children: React.ReactNode;
}) {
  if (allowed) return <>{children}</>;

  return (
    <div className="rounded-2xl border bg-white p-5">
      <div className="text-sm font-bold text-slate-900">{title}</div>
      <div className="mt-2 text-sm text-slate-600">{desc}</div>
      <div className="mt-4 rounded-xl border bg-amber-50 p-4 text-sm text-amber-900">
        This feature is available in <b>Premium</b>. Upgrade to unlock.
      </div>
      <Link
        href="/vendor/tier"
        className="mt-4 inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
      >
        Upgrade
      </Link>
    </div>
  );
}
