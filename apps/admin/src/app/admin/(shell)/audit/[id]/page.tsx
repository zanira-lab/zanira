"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";

type AuditEvent = {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorType: "admin" | "vendor" | "customer" | "system";
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  ua: string | null;
  prevHash: string | null;
  hash: string;
  meta: any;
};

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok) throw new Error(data?.error || data?.message || `HTTP_${res.status}`);
  if (data?.ok === false) throw new Error(data?.error || "REQUEST_FAILED");
  return data as T;
}

function JsonBlock({ value }: { value: any }) {
  const text = useMemo(() => {
    try {
      return JSON.stringify(value ?? null, null, 2);
    } catch {
      return String(value);
    }
  }, [value]);

  return (
    <pre className="whitespace-pre-wrap break-words rounded-xl border bg-white p-3 text-xs text-slate-800">
      {text}
    </pre>
  );
}

export default function AuditEventPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [row, setRow] = useState<AuditEvent | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setErr(null);
      setRow(null);
      try {
        // simplest: search by targetId isn't ideal; use q on id, or better add API endpoint later.
        const data = await apiJson<{ ok: boolean; rows: AuditEvent[] }>(`/api/admin/audit/search`, {
          method: "POST",
          body: JSON.stringify({ limit: 1, q: id, cursor: null }),
        });
        const found = (data.rows ?? []).find((x) => x.id === id) ?? null;
        if (!found) throw new Error("NOT_FOUND");
        if (mounted) setRow(found);
      } catch (e: any) {
        if (mounted) setErr(e?.message ?? "LOAD_FAILED");
      }
    })();
    return () => {
      mounted = false;
    };
  }, [id]);

  return (
    <div className="mx-auto w-full max-w-4xl p-4 md:p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="text-xl font-semibold text-slate-900">Audit event</div>
          <div className="text-sm text-slate-600 break-words">{id}</div>
        </div>
        <Link
          href="/admin/audit"
          className="rounded-xl border px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
        >
          Back
        </Link>
      </div>

      {err ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{err}</div>
      ) : !row ? (
        <div className="rounded-2xl border bg-white p-4 text-sm text-slate-600">Loading…</div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-white p-4">
            <div className="text-sm font-semibold text-slate-900">{row.action}</div>
            <div className="mt-1 text-sm text-slate-700">
              <span className="font-medium">Actor:</span> {row.actorType} • {row.actorId ?? "-"}
            </div>
            <div className="text-sm text-slate-700">
              <span className="font-medium">Target:</span> {row.targetType ?? "-"} • {row.targetId ?? "-"}
            </div>
            <div className="mt-2 text-xs text-slate-600 break-words">
              <div>
                <span className="font-semibold">prevHash:</span> {row.prevHash ?? "-"}
              </div>
              <div>
                <span className="font-semibold">hash:</span> {row.hash}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border bg-white p-4">
            <div className="mb-2 text-xs font-semibold text-slate-700">Meta</div>
            <JsonBlock value={row.meta} />
          </div>
        </div>
      )}
    </div>
  );
}
