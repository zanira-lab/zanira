"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

type AuditActorType = "admin" | "vendor" | "customer" | "system";
type AuditEvent = {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorType: AuditActorType;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  ua: string | null;
  prevHash: string | null;
  hash: string;
  meta: any;
};

type SearchResponse = { ok: boolean; rows: AuditEvent[]; nextCursor: string | null };

function fmtTs(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/x-ndjson;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });

  // If your API returns {ok:false,error:"Unauthorized"} with 200/401, handle both.
  const data = (await res.json().catch(() => null)) as any;

  if (!res.ok) {
    const msg = data?.error || data?.message || `HTTP_${res.status}`;
    throw new Error(msg);
  }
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

function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <button
        className="absolute inset-0 bg-black/40"
        aria-label="Close"
        onClick={onClose}
      />
      <div className="absolute right-0 top-0 h-full w-full max-w-2xl overflow-auto bg-white shadow-2xl">
        <div className="sticky top-0 flex items-center justify-between border-b bg-white px-5 py-4">
          <div className="text-sm font-semibold text-slate-900">{title}</div>
          <button
            onClick={onClose}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export default function AdminAuditPage() {
  // Filters
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [actionPrefix, setActionPrefix] = useState("");
  const [actorType, setActorType] = useState<"" | AuditActorType>("");
  const [actorId, setActorId] = useState("");
  const [targetType, setTargetType] = useState("");
  const [targetId, setTargetId] = useState("");
  const [limit, setLimit] = useState(50);

  // Results
  const [rows, setRows] = useState<AuditEvent[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Drawer
  const [selected, setSelected] = useState<AuditEvent | null>(null);

  // Alerts quick view
  const [alerts, setAlerts] = useState<AuditEvent[]>([]);
  const [alertsErr, setAlertsErr] = useState<string | null>(null);

  // Chain verify
  const [verifyState, setVerifyState] = useState<{ ok: boolean; checked: number; brokenAtId?: string } | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Debounce
  const debounceRef = useRef<number | null>(null);

  async function loadAlerts() {
    try {
      setAlertsErr(null);
      const data = await apiJson<{ ok: boolean; rows: AuditEvent[] }>(`/api/admin/security-alerts/recent?limit=10`);
      setAlerts(data.rows ?? []);
    } catch (e: any) {
      setAlertsErr(e?.message ?? "ALERTS_FAILED");
    }
  }

  async function search(cursor?: string | null, mode: "replace" | "append" = "replace") {
    setLoading(true);
    setErr(null);
    try {
      const body = {
        limit,
        cursor: cursor ?? null,
        q: q.trim() || null,
        action: action.trim() || null,
        actionPrefix: actionPrefix.trim() || null,
        actorType: actorType || null,
        actorId: actorId.trim() || null,
        targetType: targetType.trim() || null,
        targetId: targetId.trim() || null,
      };

      const data = await apiJson<SearchResponse>(`/api/admin/audit/search`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      setNextCursor(data.nextCursor ?? null);
      setRows((prev) => (mode === "append" ? [...prev, ...(data.rows ?? [])] : (data.rows ?? [])));
    } catch (e: any) {
      setErr(e?.message ?? "SEARCH_FAILED");
    } finally {
      setLoading(false);
    }
  }

  async function exportNdjson() {
    setErr(null);
    try {
      const u = new URL("/api/admin/audit/export/ndjson", window.location.origin);
      u.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 5000)));
      if (q.trim()) u.searchParams.set("q", q.trim());
      const res = await fetch(u.toString(), { credentials: "include", cache: "no-store" });
      const data = await res.json().catch(() => null);

      if (!res.ok || data?.ok === false) {
        throw new Error(data?.error || data?.message || `HTTP_${res.status}`);
      }

      const lines = (data.rows ?? []).map((r: any) => JSON.stringify(r));
      downloadText(`audit_export_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.ndjson`, lines.join("\n"));
    } catch (e: any) {
      setErr(e?.message ?? "EXPORT_FAILED");
    }
  }

  async function verifyChain() {
    setVerifying(true);
    setVerifyState(null);
    setErr(null);
    try {
      const data = await apiJson<{ ok: boolean; checked: number; brokenAtId?: string }>(`/api/admin/audit/verify-chain?limit=500`, {
        method: "GET",
      });
      setVerifyState(data);
    } catch (e: any) {
      setErr(e?.message ?? "VERIFY_FAILED");
    } finally {
      setVerifying(false);
    }
  }

  function resetPagingAndSearch() {
    setCursorStack([]);
    setNextCursor(null);
    search(null, "replace");
  }

  // Initial load
  useEffect(() => {
    resetPagingAndSearch();
    loadAlerts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced filter changes
  useEffect(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      resetPagingAndSearch();
    }, 350);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, action, actionPrefix, actorType, actorId, targetType, targetId, limit]);

  const canPrev = cursorStack.length > 0;

  return (
    <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
      {/* Header */}
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="text-xl font-semibold text-slate-900">Audit</div>
          <div className="text-sm text-slate-600">
            Search immutable audit logs, view details, export, and verify tamper-evident chain.
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={verifyChain}
            disabled={verifying}
            className="rounded-xl border px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            {verifying ? "Verifying…" : "Verify chain"}
          </button>
          <button
            onClick={exportNdjson}
            className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Export NDJSON
          </button>
        </div>
      </div>

      {/* Alerts */}
      <div className="mb-5 rounded-2xl border bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm font-semibold text-slate-900">Security alerts (recent)</div>
          <button
            onClick={loadAlerts}
            className="rounded-xl border px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
        </div>
        {alertsErr ? (
          <div className="mt-2 text-sm text-red-600">{alertsErr}</div>
        ) : alerts.length === 0 ? (
          <div className="mt-2 text-sm text-slate-600">No alerts found.</div>
        ) : (
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {alerts.map((a) => (
              <button
                key={a.id}
                onClick={() => setSelected(a)}
                className="rounded-xl border p-3 text-left hover:bg-slate-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-blue-700">{a.action}</div>
                  <div className="text-[11px] text-slate-500">{fmtTs(a.createdAt)}</div>
                </div>
                <div className="mt-1 text-xs text-slate-700">
                  target: <span className="font-medium">{a.targetType ?? "-"}</span> /{" "}
                  <span className="font-medium">{a.targetId ?? "-"}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Verify result */}
      {verifyState && (
        <div className="mb-5 rounded-2xl border bg-white p-4">
          <div className="text-sm font-semibold text-slate-900">Chain verification</div>
          <div className="mt-1 text-sm text-slate-700">
            Status:{" "}
            <span className={verifyState.ok ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
              {verifyState.ok ? "OK" : "BROKEN"}
            </span>{" "}
            — checked {verifyState.checked} records
            {verifyState.brokenAtId ? (
              <>
                {" "}
                (broken at{" "}
                <Link className="font-semibold text-blue-700 hover:underline" href={`/admin/audit/${verifyState.brokenAtId}`}>
                  {verifyState.brokenAtId}
                </Link>
                )
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="rounded-2xl border bg-white p-4">
        <div className="mb-3 text-sm font-semibold text-slate-900">Filters</div>
        <div className="grid gap-3 md:grid-cols-6">
          <div className="md:col-span-2">
            <label className="text-xs font-medium text-slate-700">Meta contains (q)</label>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder='ex: "auth"'
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>

          <div className="md:col-span-2">
            <label className="text-xs font-medium text-slate-700">Action (exact)</label>
            <input
              value={action}
              onChange={(e) => setAction(e.target.value)}
              placeholder='ex: "auth.login.success"'
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>

          <div className="md:col-span-2">
            <label className="text-xs font-medium text-slate-700">Action prefix</label>
            <input
              value={actionPrefix}
              onChange={(e) => setActionPrefix(e.target.value)}
              placeholder='ex: "security.alert."'
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-slate-700">Actor type</label>
            <select
              value={actorType}
              onChange={(e) => setActorType(e.target.value as any)}
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            >
              <option value="">Any</option>
              <option value="admin">admin</option>
              <option value="vendor">vendor</option>
              <option value="customer">customer</option>
              <option value="system">system</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="text-xs font-medium text-slate-700">Actor ID</label>
            <input
              value={actorId}
              onChange={(e) => setActorId(e.target.value)}
              placeholder="uuid"
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>

          <div className="md:col-span-1">
            <label className="text-xs font-medium text-slate-700">Limit</label>
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            >
              {[25, 50, 100, 200].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="text-xs font-medium text-slate-700">Target type</label>
            <input
              value={targetType}
              onChange={(e) => setTargetType(e.target.value)}
              placeholder='ex: "user" / "email" / "order"'
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>

          <div className="md:col-span-3">
            <label className="text-xs font-medium text-slate-700">Target ID</label>
            <input
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="id"
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>
        </div>

        {err && <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      </div>

      {/* Results */}
      <div className="mt-5 rounded-2xl border bg-white">
        <div className="flex items-center justify-between gap-3 border-b p-4">
          <div className="text-sm font-semibold text-slate-900">Timeline</div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (!canPrev) return;
                const prev = cursorStack[cursorStack.length - 1]!;
                setCursorStack((s) => s.slice(0, -1));
                search(prev, "replace");
              }}
              disabled={!canPrev || loading}
              className="rounded-xl border px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              Prev
            </button>
            <button
              onClick={() => {
                if (!nextCursor) return;
                // Save current cursor head to stack so we can go back
                setCursorStack((s) => [...s, nextCursor!]);
                search(nextCursor, "replace");
              }}
              disabled={!nextCursor || loading}
              className="rounded-xl border px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              Next
            </button>
          </div>
        </div>

        <div className="overflow-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-700">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">IP</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-600">
                    Loading…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-600">
                    No events found.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="px-4 py-3 text-xs text-slate-600">{fmtTs(r.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{r.action}</div>
                      <div className="text-xs text-slate-600">{r.id}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-sm text-slate-900">{r.actorType}</div>
                      <div className="text-xs text-slate-600">{r.actorId ?? "-"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-sm text-slate-900">{r.targetType ?? "-"}</div>
                      <div className="text-xs text-slate-600">{r.targetId ?? "-"}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{r.ip ?? "-"}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setSelected(r)}
                          className="rounded-lg border px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          View
                        </button>
                        <Link
                          href={`/admin/audit/${r.id}`}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          Open
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {loading && rows.length > 0 ? (
          <div className="border-t p-3 text-center text-sm text-slate-600">Loading…</div>
        ) : null}
      </div>

      {/* Drawer */}
      <Drawer
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Audit Event • ${selected.action}` : "Audit Event"}
      >
        {selected ? (
          <div className="space-y-4">
            <div className="rounded-2xl border bg-slate-50 p-4">
              <div className="grid gap-2 md:grid-cols-2">
                <div>
                  <div className="text-xs font-semibold text-slate-600">Time</div>
                  <div className="text-sm font-medium text-slate-900">{fmtTs(selected.createdAt)}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-600">Actor</div>
                  <div className="text-sm font-medium text-slate-900">
                    {selected.actorType} • {selected.actorId ?? "-"}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-600">Target</div>
                  <div className="text-sm font-medium text-slate-900">
                    {selected.targetType ?? "-"} • {selected.targetId ?? "-"}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-600">IP / UA</div>
                  <div className="text-xs text-slate-800 break-words">
                    {selected.ip ?? "-"}
                    <div className="text-[11px] text-slate-600">{selected.ua ?? "-"}</div>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs font-semibold text-slate-700">Tamper-evident chain</div>
              <div className="rounded-xl border bg-white p-3 text-xs text-slate-800">
                <div className="break-words">
                  <span className="font-semibold">prevHash:</span> {selected.prevHash ?? "-"}
                </div>
                <div className="mt-1 break-words">
                  <span className="font-semibold">hash:</span> {selected.hash}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs font-semibold text-slate-700">Meta</div>
              <JsonBlock value={selected.meta} />
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
