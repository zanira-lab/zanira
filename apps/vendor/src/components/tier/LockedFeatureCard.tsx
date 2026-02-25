"use client";

import Link from "next/link";
import { Lock } from "lucide-react";

export function LockedFeatureCard({
  title,
  desc,
  bullets,
}: {
  title: string;
  desc: string;
  bullets: string[];
}) {
  return (
    <div className="rounded-2xl border bg-white p-5">
      <div className="flex items-center justify-between">
        <div className="text-sm font-bold text-slate-900">{title}</div>
        <span className="inline-flex items-center gap-1 rounded-full border bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700">
          <Lock className="h-3.5 w-3.5" /> Premium
        </span>
      </div>
      <div className="mt-2 text-sm text-slate-600">{desc}</div>
      <ul className="mt-3 list-disc pl-5 text-sm text-slate-700">
        {bullets.map(b => <li key={b}>{b}</li>)}
      </ul>
      <Link href="/vendor/tier" className="mt-4 inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">
        Upgrade to unlock
      </Link>
    </div>
  );
}
