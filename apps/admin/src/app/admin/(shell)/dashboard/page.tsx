"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Zanira Admin Dashboard — Control Tower (Single-file, production-ready UI shell)
 * ✅ Better UI polish (control-tower feel)
 * ✅ Fast rendering (memoized nav/search, polling only when needed)
 * ✅ Sensitive KPIs hidden by default
 * ✅ XOF only badge
 * ✅ Department shown (not role)
 * ✅ Global search (Enter opens RBAC-filtered results)
 * ✅ Alerts + Events + Health (accurate when API enabled)
 * ✅ Corner chat launcher → hidden by default → compose modal
 * ✅ One dropdown receiver (All / Dept / DM)
 * ✅ Emoji + call controls (UI skeleton)
 */

const ENABLE_DASHBOARD_API = false;

type Tone = "ok" | "warn" | "bad" | "neutral";
type Currency = "XOF";

type Perm =
  | "dashboard.view"
  | "orders.view"
  | "orders.international.view"
  | "orders.local.view"
  | "vendors.view"
  | "customers.view"
  | "imports.view"
  | "pricing.view"
  | "payments.view"
  | "wallet.view"
  | "ledger.view"
  | "risk.view"
  | "disputes.view"
  | "internal_tickets.view"
  | "internal_tickets.create"
  | "audit.view"
  | "events.view"
  | "system.health.view"
  | "alerts.view"
  | "chat.view"
  | "chat.post"
  | "chat.call"
  | "subadmins.view"
  | "roles.view"
  | "permissions.view"
  | "bnpl.view"
  | "admin.directory.view"
  | "ops.workqueue.view";

type Me = {
  id: string;
  name: string;
  email: string;
  department: string;
  permissions: Perm[];
};

const ROUTES = {
  dashboard: "/admin/dashboard",
  orders: "/admin/dashboard/orders",
  ordersLocal: "/admin/dashboard/orders/local",
  ordersInternational: "/admin/dashboard/orders/international",
  disputes: "/admin/dashboard/disputes",

  customers: "/admin/dashboard/customers",
  vendors: "/admin/dashboard/vendors",

  imports: "/admin/dashboard/imports",
  importFailures: "/admin/dashboard/imports/failures",
  pricing: "/admin/dashboard/pricing",
  pricingRules: "/admin/dashboard/pricing/rules",

  payments: "/admin/dashboard/payments",
  wallet: "/admin/dashboard/wallet",
  ledger: "/admin/dashboard/ledger",

  risk: "/admin/dashboard/risk",
  internalTickets: "/admin/dashboard/internal-tickets",

  audit: "/admin/dashboard/audit",
  events: "/admin/dashboard/events",

  health: "/admin/dashboard/system/health",
  queues: "/admin/dashboard/system/queues",
  webhooks: "/admin/dashboard/system/webhooks",
  jobs: "/admin/dashboard/system/jobs",

  subadmins: "/admin/dashboard/subadmins",
  roles: "/admin/dashboard/security/roles",
  permissions: "/admin/dashboard/security/permissions",

  bnpl: "/admin/dashboard/bnpl",
};

type Chip = { label: string; count?: number; tone: Tone; href?: string; requires?: Perm };
type SearchHit = { title: string; subtitle?: string; href: string; requires?: Perm; keywords: string[] };
type EventRow = { id: string; ts: string; actor: string; type: string; target?: string; href?: string; tone?: Tone };

type HealthSnapshot = {
  updatedAt: string;
  checks: Array<{ name: string; status: "up" | "degraded" | "down"; detail?: string; href?: string }>;
};

type AlertsSnapshot = {
  updatedAt: string;
  alerts: Array<Chip>;
};

type AdminDirectoryUser = {
  id: string;
  name: string;
  department: string;
  online?: boolean;
};

type ChatRecipient =
  | { kind: "all"; label: "All Admins" }
  | { kind: "dept"; label: "My Department" }
  | { kind: "dm"; userId: string; label: string };

type ChatChannel = "general" | "ops" | "risk" | "imports" | "finance";

type ChatMessage = {
  id: string;
  at: string;
  fromId: string;
  fromName: string;
  fromDept: string;
  recipient: ChatRecipient;
  channel: ChatChannel;
  text: string;
};

type CallState =
  | { status: "idle" }
  | { status: "in_call"; startedAt: number; recipient: ChatRecipient; channel: ChatChannel }
  | { status: "ended"; endedAt: number; reason?: string };

type WorkQueueItem = {
  id: string;
  kind: "dispute" | "import_failure" | "internal_ticket" | "risk_hold" | "payment_incident";
  title: string;
  subtitle?: string;
  tone: Tone;
  href: string;
  createdAt: string;
};

const EMOJIS = ["✅", "⚠️", "🚨", "🔥", "🙏", "👍", "👀", "💬", "🧾", "📦", "🚚", "💳", "🔒", "🎯", "😂", "❤️"];

function cx(...xs: Array<string | false | undefined | null>) {
  return xs.filter(Boolean).join(" ");
}

function pillClasses(tone: Tone) {
  switch (tone) {
    case "ok":
      return "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200";
    case "warn":
      return "bg-amber-50 text-amber-950 ring-1 ring-amber-200";
    case "bad":
      return "bg-rose-50 text-rose-950 ring-1 ring-rose-200";
    default:
      return "bg-slate-50 text-slate-900 ring-1 ring-slate-200";
  }
}

function toneDot(tone: Tone) {
  return tone === "ok"
    ? "bg-emerald-500"
    : tone === "warn"
      ? "bg-amber-500"
      : tone === "bad"
        ? "bg-rose-500"
        : "bg-slate-400";
}

function safeStr(v: unknown, max = 220) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return s.length > max ? s.slice(0, max) + "…" : s;
}

async function apiJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
  const text = await res.text();
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) throw new Error(`Non-JSON from ${url}: ${safeStr(text)}`);
  return JSON.parse(text) as T;
}

function hasPerm(me: Me, p?: Perm) {
  if (!p) return true;
  return me.permissions.includes(p);
}

function filterByPerm<T extends { requires?: Perm }>(me: Me, items: T[]) {
  return items.filter((x) => hasPerm(me, x.requires));
}

function Card(props: {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div className={cx("rounded-3xl border border-slate-200 bg-white shadow-sm", props.className)}>
      {(props.title || props.right) && (
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            {props.title ? <div className="text-sm font-extrabold tracking-tight text-slate-900">{props.title}</div> : null}
            {props.subtitle ? <div className="mt-1 text-xs text-slate-500">{props.subtitle}</div> : null}
          </div>
          <div className="text-xs text-slate-500">{props.right}</div>
        </div>
      )}
      <div className={cx(props.padded === false ? "" : "px-5 py-5")}>{props.children}</div>
    </div>
  );
}

function Button(props: {
  children: React.ReactNode;
  href?: string;
  onClick?: () => void;
  variant?: "solid" | "soft" | "ghost" | "danger";
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  const base =
    "inline-flex items-center justify-center rounded-2xl px-3.5 py-2.5 text-sm font-extrabold transition active:scale-[0.99] select-none";
  const variant =
    props.variant === "ghost"
      ? "bg-transparent hover:bg-slate-50 text-slate-900"
      : props.variant === "soft"
        ? "bg-slate-100 hover:bg-slate-200 text-slate-900"
        : props.variant === "danger"
          ? "bg-rose-600 hover:bg-rose-700 text-white"
          : "bg-slate-900 hover:bg-slate-800 text-white";
  const disabled = props.disabled ? "opacity-50 pointer-events-none" : "";
  const cls = cx(base, variant, disabled, props.className);
  if (props.href)
    return (
      <Link href={props.href} className={cls} title={props.title}>
        {props.children}
      </Link>
    );
  return (
    <button className={cls} onClick={props.onClick} disabled={props.disabled} title={props.title}>
      {props.children}
    </button>
  );
}

function Input(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  className?: string;
}) {
  return (
    <input
      className={cx(
        "h-11 w-full rounded-2xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 shadow-sm outline-none",
        "focus:border-slate-400 focus:ring-4 focus:ring-slate-100",
        props.className,
      )}
      placeholder={props.placeholder}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={props.onKeyDown}
    />
  );
}

function TextArea(props: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>;
}) {
  return (
    <textarea
      className={cx(
        "w-full resize-none rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none",
        "focus:border-slate-400 focus:ring-4 focus:ring-slate-100",
      )}
      placeholder={props.placeholder}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={props.onKeyDown}
      rows={3}
    />
  );
}

function ChipPill(props: Chip) {
  const cls = cx(
    "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-extrabold",
    pillClasses(props.tone),
  );
  const inner = (
    <>
      <span className={cx("h-2 w-2 rounded-full", toneDot(props.tone))} />
      <span>{props.label}</span>
      {typeof props.count === "number" ? (
        <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-black ring-1 ring-black/5">
          {props.count}
        </span>
      ) : null}
    </>
  );
  return props.href ? (
    <Link href={props.href} className={cls}>
      {inner}
    </Link>
  ) : (
    <span className={cls}>{inner}</span>
  );
}

function useDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onDown(e: MouseEvent) {
      const el = ref.current;
      if (!el) return;
      if (e.target instanceof Node && !el.contains(e.target)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, []);

  return { open, setOpen, ref };
}

// ---------- Mocks ----------
function mockMe(): Me {
  return {
    id: "a_ops_01",
    name: "Paterne (Admin)",
    email: "admin@zanira.local",
    department: "Operations",
    permissions: [
      "dashboard.view",
      "orders.view",
      "orders.local.view",
      "orders.international.view",
      "imports.view",
      "pricing.view",
      "payments.view",
      "risk.view",
      "disputes.view",
      "internal_tickets.view",
      "internal_tickets.create",
      "events.view",
      "alerts.view",
      "system.health.view",
      "chat.view",
      "chat.post",
      "chat.call",
      "admin.directory.view",
      "ops.workqueue.view",
    ],
  };
}

function mockDirectory(): AdminDirectoryUser[] {
  return [
    { id: "a_ops_01", name: "Paterne", department: "Operations", online: true },
    { id: "a_ops_02", name: "Nadia", department: "Operations", online: true },
    { id: "a_risk_01", name: "Ibrahim", department: "Risk", online: true },
    { id: "a_risk_02", name: "Salma", department: "Risk", online: false },
    { id: "a_fin_01", name: "Cédric", department: "Finance", online: true },
    { id: "a_imp_01", name: "Mariam", department: "Imports", online: true },
    { id: "a_sup_01", name: "Kader", department: "Support", online: false },
  ];
}

function mockHealth(): HealthSnapshot {
  return {
    updatedAt: new Date().toLocaleString(),
    checks: [
      { name: "API", status: "up", detail: "healthy", href: ROUTES.health },
      { name: "DB: core", status: "up", detail: "ok", href: ROUTES.health },
      { name: "DB: iam", status: "up", detail: "ok", href: ROUTES.health },
      { name: "DB: bnpl", status: "up", detail: "ok", href: ROUTES.health },
      { name: "Queues", status: "degraded", detail: "backlog 7", href: ROUTES.queues },
      { name: "Webhooks", status: "up", detail: "ok", href: ROUTES.webhooks },
    ],
  };
}

function mockAlerts(): AlertsSnapshot {
  return {
    updatedAt: new Date().toLocaleString(),
    alerts: [
      { label: "Disputes pending review", count: 9, tone: "warn", href: ROUTES.disputes, requires: "disputes.view" },
      { label: "Import failures", count: 26, tone: "warn", href: ROUTES.importFailures, requires: "imports.view" },
      { label: "High-risk holds", count: 4, tone: "bad", href: ROUTES.risk, requires: "risk.view" },
      { label: "Payment incidents", count: 2, tone: "warn", href: ROUTES.payments, requires: "payments.view" },
    ],
  };
}

function mockEvents(): EventRow[] {
  return [
    { id: "e1", ts: "2m", actor: "ops_admin", type: "dispute.opened", target: "d_91DD", href: ROUTES.disputes, tone: "warn" },
    { id: "e2", ts: "7m", actor: "system", type: "import.failed", target: "o_7F02", href: ROUTES.importFailures, tone: "warn" },
    { id: "e3", ts: "12m", actor: "risk_admin", type: "risk.hold.applied", target: "o_8A19", href: ROUTES.risk, tone: "bad" },
  ];
}

function mockWorkQueue(): WorkQueueItem[] {
  const now = new Date();
  const t = (mins: number) => new Date(now.getTime() - mins * 60_000).toISOString();
  return [
    { id: "w1", kind: "dispute", title: "Dispute needs review", subtitle: "Order o_91DD • evidence uploaded", tone: "warn", href: ROUTES.disputes, createdAt: t(12) },
    { id: "w2", kind: "import_failure", title: "Import failure spike", subtitle: "Queue burst • check retries", tone: "warn", href: ROUTES.importFailures, createdAt: t(25) },
    { id: "w3", kind: "risk_hold", title: "Risk hold applied", subtitle: "Order o_8A19 • verify signals", tone: "bad", href: ROUTES.risk, createdAt: t(41) },
    { id: "w4", kind: "internal_ticket", title: "Internal ticket assigned", subtitle: "Finance ↔ Ops • payout review", tone: "neutral", href: ROUTES.internalTickets, createdAt: t(70) },
  ];
}

// ---------- Search ----------
function buildSearchIndex(): SearchHit[] {
  return [
    { title: "Orders (All)", subtitle: "Local + international", href: ROUTES.orders, requires: "orders.view", keywords: ["orders", "order", "purchase"] },
    { title: "Local Orders", subtitle: "Domestic fulfillment", href: ROUTES.ordersLocal, requires: "orders.local.view", keywords: ["local", "domestic", "orders"] },
    { title: "International Orders", subtitle: "Paste-link imports", href: ROUTES.ordersInternational, requires: "orders.international.view", keywords: ["international", "import", "orders"] },
    { title: "Disputes", subtitle: "Customer/vendor disputes", href: ROUTES.disputes, requires: "disputes.view", keywords: ["dispute", "chargeback", "complaint"] },

    { title: "Imports", subtitle: "International product import pipeline", href: ROUTES.imports, requires: "imports.view", keywords: ["import", "paste link", "pipeline"] },
    { title: "Import failures", subtitle: "Retries & triage", href: ROUTES.importFailures, requires: "imports.view", keywords: ["import failures", "failed", "retry"] },

    { title: "Pricing & FX", subtitle: "Commission + conversion rules", href: ROUTES.pricing, requires: "pricing.view", keywords: ["pricing", "fx", "commission", "rate"] },
    { title: "Pricing rules", subtitle: "Config/pricing policies", href: ROUTES.pricingRules, requires: "pricing.view", keywords: ["pricing rules", "rules", "config"] },

    { title: "Payments", subtitle: "Payment operations", href: ROUTES.payments, requires: "payments.view", keywords: ["payments", "capture", "refund"] },
    { title: "Wallet", subtitle: "Balances & adjustments", href: ROUTES.wallet, requires: "wallet.view", keywords: ["wallet", "balance", "topup"] },
    { title: "Ledger", subtitle: "Double-entry ledger", href: ROUTES.ledger, requires: "ledger.view", keywords: ["ledger", "journal", "entries"] },

    { title: "Risk console", subtitle: "Fraud + holds", href: ROUTES.risk, requires: "risk.view", keywords: ["risk", "fraud", "hold"] },

    { title: "Internal tickets", subtitle: "Admin↔Admin tickets", href: ROUTES.internalTickets, requires: "internal_tickets.view", keywords: ["internal ticket", "ticket", "handoff"] },

    { title: "Events", subtitle: "Real-time event stream", href: ROUTES.events, requires: "events.view", keywords: ["events", "stream", "activity"] },
    { title: "Audit log", subtitle: "Security actions", href: ROUTES.audit, requires: "audit.view", keywords: ["audit", "security", "trace"] },

    { title: "System health", subtitle: "Status checks", href: ROUTES.health, requires: "system.health.view", keywords: ["health", "status", "uptime"] },
    { title: "Queues", subtitle: "Workers & backlog", href: ROUTES.queues, requires: "system.health.view", keywords: ["queue", "backlog", "jobs"] },

    { title: "Vendors", subtitle: "Seller management", href: ROUTES.vendors, requires: "vendors.view", keywords: ["vendor", "seller"] },
    { title: "Customers", subtitle: "Customer management", href: ROUTES.customers, requires: "customers.view", keywords: ["customer", "buyer"] },

    { title: "Subadmins", subtitle: "Department access", href: ROUTES.subadmins, requires: "subadmins.view", keywords: ["subadmin", "department"] },
    { title: "Roles", subtitle: "Role templates", href: ROUTES.roles, requires: "roles.view", keywords: ["roles", "rbac"] },
    { title: "Permissions", subtitle: "Permission matrix", href: ROUTES.permissions, requires: "permissions.view", keywords: ["permissions", "rbac"] },

    { title: "BNPL", subtitle: "Loans & installments", href: ROUTES.bnpl, requires: "bnpl.view", keywords: ["bnpl", "loan"] },
  ];
}

function scoreHit(q: string, hit: SearchHit) {
  const query = q.toLowerCase().trim();
  if (!query) return 0;
  const hay = `${hit.title} ${hit.subtitle ?? ""} ${hit.keywords.join(" ")}`.toLowerCase();
  let s = 0;
  if (hay.includes(query)) s += 6;
  for (const token of query.split(/\s+/).filter(Boolean)) {
    if (hit.title.toLowerCase().includes(token)) s += 5;
    else if ((hit.subtitle ?? "").toLowerCase().includes(token)) s += 3;
    else if (hit.keywords.some((k) => k.toLowerCase().includes(token))) s += 2;
    else if (hay.includes(token)) s += 1;
  }
  return s;
}

function NavItem({ href, label, active, disabled }: { href: string; label: string; active: boolean; disabled?: boolean }) {
  return (
    <Link
      href={href}
      className={cx(
        "flex items-center justify-between rounded-2xl px-3 py-2 text-sm font-extrabold transition",
        disabled
          ? "pointer-events-none bg-slate-50 text-slate-400"
          : active
            ? "bg-slate-900 text-white shadow-sm"
            : "text-slate-900 hover:bg-slate-50",
      )}
    >
      <span className="truncate">{label}</span>
      <span className={disabled ? "text-slate-300" : active ? "text-white/70" : "text-slate-400"}>›</span>
    </Link>
  );
}

function formatRecipientLabel(me: Me, dir: AdminDirectoryUser[], r: ChatRecipient) {
  if (r.kind === "all") return "All Admins";
  if (r.kind === "dept") return `My Department • ${me.department}`;
  const u = dir.find((x) => x.id === r.userId);
  return u ? `${u.name} • ${u.department}${u.online ? " • online" : ""}` : r.label;
}

function relTime(iso: string) {
  const t = new Date(iso).getTime();
  const diff = Math.max(0, Date.now() - t);
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h`;
}

export default function AdminDashboardPage() {
  const pathname = usePathname();
  const profile = useDropdown();

  // user + data
  const [me, setMe] = useState<Me>(() => mockMe());
  const [directory, setDirectory] = useState<AdminDirectoryUser[]>(() => mockDirectory());
  const [alerts, setAlerts] = useState<AlertsSnapshot>(() => mockAlerts());
  const [health, setHealth] = useState<HealthSnapshot>(() => mockHealth());
  const [events, setEvents] = useState<EventRow[]>(() => mockEvents());
  const [workQueue, setWorkQueue] = useState<WorkQueueItem[]>(() => mockWorkQueue());
  const lastEventCursor = useRef<string | null>(null);

  // state
  const [state, setState] = useState<"ready" | "loading" | "error">("ready");
  const [err, setErr] = useState<string | null>(null);

  // search
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement | null>(null);

  const searchIndex = useMemo(() => buildSearchIndex(), []);
  const allowedSearchIndex = useMemo(() => filterByPerm(me, searchIndex), [me, searchIndex]);
  const searchResults = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    return allowedSearchIndex
      .map((h) => ({ h, s: scoreHit(q, h) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 12)
      .map((x) => x.h);
  }, [query, allowedSearchIndex]);

  // sidebar
  const nav = useMemo(
    () => [
      {
        group: "Core",
        defaultOpen: true,
        items: [
          { label: "Control Tower", href: ROUTES.dashboard, requires: "dashboard.view" as Perm },
          { label: "Orders (All)", href: ROUTES.orders, requires: "orders.view" as Perm },
          { label: "Local Orders", href: ROUTES.ordersLocal, requires: "orders.local.view" as Perm },
          { label: "International Orders", href: ROUTES.ordersInternational, requires: "orders.international.view" as Perm },
          { label: "Disputes", href: ROUTES.disputes, requires: "disputes.view" as Perm },
        ],
      },
      {
        group: "International",
        items: [
          { label: "Imports", href: ROUTES.imports, requires: "imports.view" as Perm },
          { label: "Import failures", href: ROUTES.importFailures, requires: "imports.view" as Perm },
          { label: "Pricing", href: ROUTES.pricing, requires: "pricing.view" as Perm },
          { label: "Pricing rules", href: ROUTES.pricingRules, requires: "pricing.view" as Perm },
        ],
      },
      {
        group: "Finance",
        items: [
          { label: "Payments", href: ROUTES.payments, requires: "payments.view" as Perm },
          { label: "Wallet", href: ROUTES.wallet, requires: "wallet.view" as Perm },
          { label: "Ledger", href: ROUTES.ledger, requires: "ledger.view" as Perm },
        ],
      },
      {
        group: "Risk & Ops",
        items: [
          { label: "Risk console", href: ROUTES.risk, requires: "risk.view" as Perm },
          { label: "Internal tickets", href: ROUTES.internalTickets, requires: "internal_tickets.view" as Perm },
        ],
      },
      {
        group: "Events & Audit",
        items: [
          { label: "Events", href: ROUTES.events, requires: "events.view" as Perm },
          { label: "Audit log", href: ROUTES.audit, requires: "audit.view" as Perm },
        ],
      },
      {
        group: "System",
        items: [
          { label: "Health", href: ROUTES.health, requires: "system.health.view" as Perm },
          { label: "Queues", href: ROUTES.queues, requires: "system.health.view" as Perm },
          { label: "Webhooks", href: ROUTES.webhooks, requires: "system.health.view" as Perm },
          { label: "Jobs", href: ROUTES.jobs, requires: "system.health.view" as Perm },
        ],
      },
      {
        group: "People",
        items: [
          { label: "Vendors", href: ROUTES.vendors, requires: "vendors.view" as Perm },
          { label: "Customers", href: ROUTES.customers, requires: "customers.view" as Perm },
        ],
      },
      {
        group: "Governance",
        items: [
          { label: "Subadmins", href: ROUTES.subadmins, requires: "subadmins.view" as Perm },
          { label: "Roles", href: ROUTES.roles, requires: "roles.view" as Perm },
          { label: "Permissions", href: ROUTES.permissions, requires: "permissions.view" as Perm },
        ],
      },
      {
        group: "BNPL",
        items: [{ label: "BNPL", href: ROUTES.bnpl, requires: "bnpl.view" as Perm }],
      },
    ],
    [],
  );

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const g of nav) init[g.group] = !!(g as any).defaultOpen;
    return init;
  });

  // visibility
  const alertsVisible = hasPerm(me, "alerts.view");
  const healthVisible = hasPerm(me, "system.health.view");
  const eventsVisible = hasPerm(me, "events.view");
  const queueVisible = hasPerm(me, "ops.workqueue.view");

  // chat
  const chatVisible = hasPerm(me, "chat.view");
  const canChatPost = hasPerm(me, "chat.post");
  const canCall = hasPerm(me, "chat.call");

  const [composeOpen, setComposeOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const emojiRef = useRef<HTMLDivElement | null>(null);

  const [chatChannel, setChatChannel] = useState<ChatChannel>("general");
  const [recipientKey, setRecipientKey] = useState<string>("dept"); // "dept" | "all" | "dm:<id>"
  const recipient: ChatRecipient = useMemo(() => {
    if (recipientKey === "all") return { kind: "all", label: "All Admins" };
    if (recipientKey === "dept") return { kind: "dept", label: "My Department" };
    if (recipientKey.startsWith("dm:")) {
      const userId = recipientKey.slice(3);
      const u = directory.find((x) => x.id === userId);
      return { kind: "dm", userId, label: u ? `${u.name} • ${u.department}` : "Direct message" };
    }
    return { kind: "dept", label: "My Department" };
  }, [recipientKey, directory]);

  const [chatText, setChatText] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [callState, setCallState] = useState<CallState>({ status: "idle" });
  const [callMuted, setCallMuted] = useState(false);
  const [callCamera, setCallCamera] = useState(false);

  function openSearchResults() {
    setSearchOpen(true);
    setTimeout(() => searchRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  useEffect(() => {
    function onDown(e: MouseEvent) {
      const el = emojiRef.current;
      if (!el) return;
      if (e.target instanceof Node && !el.contains(e.target)) setEmojiOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  function insertEmoji(e: string) {
    setChatText((v) => (v ? `${v} ${e}` : e));
    setEmojiOpen(false);
  }

  function callTimerLabel() {
    if (callState.status !== "in_call") return "";
    const sec = Math.floor((Date.now() - callState.startedAt) / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  }

  function startCall() {
    if (!canCall) return;
    if (!ENABLE_DASHBOARD_API) {
      setCallState({ status: "in_call", startedAt: Date.now(), recipient, channel: chatChannel });
      return;
    }
    void fetch("/api/admin/chat/call/start", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel: chatChannel, recipientKey }),
    }).catch(() => {});
    setCallState({ status: "in_call", startedAt: Date.now(), recipient, channel: chatChannel });
  }

  function endCall(reason?: string) {
    if (callState.status === "idle") return;
    if (ENABLE_DASHBOARD_API) void fetch("/api/admin/chat/call/end", { method: "POST", credentials: "include" }).catch(() => {});
    setCallState({ status: "ended", endedAt: Date.now(), reason });
    setTimeout(() => setCallState({ status: "idle" }), 900);
  }

  async function sendChat() {
    if (!canChatPost) return;
    const text = chatText.trim();
    if (!text) return;

    setChatText("");

    if (!ENABLE_DASHBOARD_API) {
      const now = new Date();
      setChatMessages((prev) => [
        ...prev,
        {
          id: `local_${now.getTime()}`,
          at: now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          fromId: me.id,
          fromName: me.name,
          fromDept: me.department,
          recipient,
          channel: chatChannel,
          text,
        },
      ]);
      return;
    }

    try {
      await fetch("/api/admin/chat/messages", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: chatChannel, recipientKey, text }),
      });
    } catch {}
  }

  // load accurate data
  async function loadAccurate() {
    setState("loading");
    setErr(null);
    try {
      if (!ENABLE_DASHBOARD_API) {
        setAlerts(mockAlerts());
        setHealth(mockHealth());
        setDirectory(mockDirectory());
        setEvents(mockEvents());
        setWorkQueue(mockWorkQueue());
        setState("ready");
        return;
      }

      const [meOut, alertsOut, healthOut, eventsOut, queueOut, dirOut] = await Promise.all([
        apiJson<Me>("/api/admin/me"),
        apiJson<AlertsSnapshot>("/api/admin/dashboard/alerts"),
        apiJson<HealthSnapshot>("/api/admin/system/health"),
        apiJson<{ cursor: string | null; events: EventRow[] }>("/api/admin/events?limit=50"),
        apiJson<{ items: WorkQueueItem[] }>("/api/admin/workqueue?limit=80"),
        apiJson<{ users: AdminDirectoryUser[] }>("/api/admin/directory?limit=250"),
      ]);

      setMe(meOut);
      setAlerts(alertsOut);
      setHealth(healthOut);
      setEvents(eventsOut.events ?? []);
      lastEventCursor.current = eventsOut.cursor ?? null;
      setWorkQueue(queueOut.items ?? []);
      setDirectory(dirOut.users ?? []);
      setState("ready");
    } catch (e) {
      setState("error");
      setErr(e instanceof Error ? e.message : String(e));
      setAlerts(mockAlerts());
      setHealth(mockHealth());
      setDirectory(mockDirectory());
      setEvents(mockEvents());
      setWorkQueue(mockWorkQueue());
    }
  }

  useEffect(() => void loadAccurate(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // polling: events (2s), alerts (5s), health (10s) — best-effort
  useEffect(() => {
    if (!eventsVisible) return;
    let alive = true;
    const interval = setInterval(async () => {
      try {
        if (!ENABLE_DASHBOARD_API) return;
        const cursor = lastEventCursor.current;
        const url = cursor ? `/api/admin/events?since=${encodeURIComponent(cursor)}&limit=50` : `/api/admin/events?limit=50`;
        const out = await apiJson<{ cursor: string | null; events: EventRow[] }>(url);
        if (!alive) return;
        lastEventCursor.current = out.cursor ?? lastEventCursor.current;
        if (Array.isArray(out.events) && out.events.length) setEvents((prev) => [...out.events, ...prev].slice(0, 60));
      } catch {}
    }, 2000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [eventsVisible]);

  useEffect(() => {
    if (!alertsVisible) return;
    let alive = true;
    const interval = setInterval(async () => {
      try {
        if (!ENABLE_DASHBOARD_API) {
          if (!alive) return;
          setAlerts((prev) => ({ ...prev, updatedAt: new Date().toLocaleString() }));
          return;
        }
        const out = await apiJson<AlertsSnapshot>("/api/admin/dashboard/alerts");
        if (!alive) return;
        setAlerts(out);
      } catch {}
    }, 5000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [alertsVisible]);

  useEffect(() => {
    if (!healthVisible) return;
    let alive = true;
    const interval = setInterval(async () => {
      try {
        if (!ENABLE_DASHBOARD_API) {
          if (!alive) return;
          setHealth((prev) => ({ ...prev, updatedAt: new Date().toLocaleString() }));
          return;
        }
        const out = await apiJson<HealthSnapshot>("/api/admin/system/health");
        if (!alive) return;
        setHealth(out);
      } catch {}
    }, 10_000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [healthVisible]);

  // workqueue polling (only if allowed)
  useEffect(() => {
    if (!queueVisible) return;
    let alive = true;
    const interval = setInterval(async () => {
      try {
        if (!ENABLE_DASHBOARD_API) return;
        const out = await apiJson<{ items: WorkQueueItem[] }>("/api/admin/workqueue?limit=80");
        if (!alive) return;
        setWorkQueue(out.items ?? []);
      } catch {}
    }, 6000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [queueVisible]);

  // chat polling only while compose open
  useEffect(() => {
    if (!composeOpen || !chatVisible) return;

    let alive = true;
    const load = async () => {
      try {
        if (!ENABLE_DASHBOARD_API) {
          if (!alive) return;
          if (!chatMessages.length) {
            const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            setChatMessages([
              {
                id: "m1",
                at: "10:21",
                fromId: "a_ops_02",
                fromName: "Nadia",
                fromDept: "Operations",
                recipient: { kind: "all", label: "All Admins" },
                channel: "general",
                text: "Quick heads-up: dispute queue is rising.",
              },
              {
                id: "m2",
                at: now,
                fromId: "a_fin_01",
                fromName: "Cédric",
                fromDept: "Finance",
                recipient: { kind: "dept", label: "My Department" },
                channel: "finance",
                text: "Payout queue is stable again.",
              },
            ]);
          }
          return;
        }

        const params = new URLSearchParams();
        params.set("channel", chatChannel);
        params.set("recipientKey", recipientKey);
        params.set("limit", "120");
        const out = await apiJson<{ messages: ChatMessage[] }>(`/api/admin/chat/messages?${params.toString()}`);
        if (!alive) return;
        setChatMessages(out.messages ?? []);
      } catch {}
    };

    void load();
    const interval = setInterval(() => void load(), 2000);
    return () => {
      alive = false;
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeOpen, chatVisible, chatChannel, recipientKey]);

  useEffect(() => {
    if (!composeOpen) return;
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [composeOpen, chatMessages.length]);

  const allowedAlerts = useMemo(() => filterByPerm(me, alerts.alerts), [me, alerts.alerts]);

  const pinned = useMemo(() => {
    // “Pinned” is non-sensitive: show only permitted shortcuts
    const items: Array<{ label: string; href: string; requires?: Perm; icon: string; desc: string }> = [
      { label: "Disputes", href: ROUTES.disputes, requires: "disputes.view", icon: "🧾", desc: "Review → decide → resolve" },
      { label: "Import failures", href: ROUTES.importFailures, requires: "imports.view", icon: "📦", desc: "Retry + triage" },
      { label: "Pricing rules", href: ROUTES.pricingRules, requires: "pricing.view", icon: "🏷️", desc: "Commission + FX" },
      { label: "Payments", href: ROUTES.payments, requires: "payments.view", icon: "💳", desc: "Ops + incidents" },
      { label: "Risk console", href: ROUTES.risk, requires: "risk.view", icon: "🛡️", desc: "Holds + signals" },
      { label: "Internal tickets", href: ROUTES.internalTickets, requires: "internal_tickets.view", icon: "🧩", desc: "Admin handoffs" },
      { label: "Events", href: ROUTES.events, requires: "events.view", icon: "📡", desc: "Live stream" },
      { label: "System health", href: ROUTES.health, requires: "system.health.view", icon: "🩺", desc: "API/DB/queues" },
    ];
    return items.filter((x) => hasPerm(me, x.requires));
  }, [me]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* soft background */}
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,rgba(15,23,42,0.08),transparent_45%),radial-gradient(ellipse_at_bottom,rgba(99,102,241,0.07),transparent_55%)]" />

      {/* Top bar */}
      <div className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto max-w-[1800px] px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm">
                  ⚡
                </span>
                <div className="leading-tight">
                  <div className="text-base font-black tracking-tight">Zanira Admin</div>
                  <div className="text-[11px] font-semibold text-slate-500">Control Tower</div>
                </div>
              </div>

              <span className={cx("rounded-full px-2 py-1 text-[11px] font-black", pillClasses(ENABLE_DASHBOARD_API ? "ok" : "neutral"))}>
                {ENABLE_DASHBOARD_API ? "Live" : "Mock"}
              </span>

              <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-black text-slate-700 ring-1 ring-slate-200">
                Dept: {me.department}
              </span>

              <span className="rounded-full bg-slate-900 px-2 py-1 text-[11px] font-black text-white">XOF</span>
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="w-[560px] max-w-full">
                <Input
                  value={query}
                  onChange={(v) => {
                    setQuery(v);
                    if (!v.trim()) setSearchOpen(false);
                  }}
                  placeholder="Search modules (RBAC): disputes, imports, pricing, payments, risk, tickets…"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      openSearchResults();
                    }
                  }}
                />
              </div>

              <Button variant="soft" onClick={() => void loadAccurate()}>
                Refresh
              </Button>

              {/* Profile dropdown */}
              <div className="relative" ref={profile.ref}>
                <button
                  className="inline-flex h-11 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-extrabold text-slate-900 shadow-sm hover:bg-slate-50"
                  onClick={() => profile.setOpen(!profile.open)}
                >
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white">
                    {me.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline">{me.name}</span>
                  <span className="text-slate-400">▾</span>
                </button>

                {profile.open ? (
                  <div className="absolute right-0 mt-2 w-[360px] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
                    <div className="px-5 py-4">
                      <div className="text-sm font-black text-slate-900">{me.name}</div>
                      <div className="text-xs text-slate-500">{me.email}</div>
                      <div className="mt-2 inline-flex rounded-full bg-slate-100 px-2 py-1 text-[11px] font-black text-slate-700 ring-1 ring-slate-200">
                        Department: {me.department}
                      </div>
                    </div>
                    <div className="border-t border-slate-100 p-2">
                      <Link className="block rounded-2xl px-3 py-2 text-sm font-extrabold text-slate-900 hover:bg-slate-50" href={ROUTES.events}>
                        Events
                      </Link>
                      <Link className="block rounded-2xl px-3 py-2 text-sm font-extrabold text-slate-900 hover:bg-slate-50" href={ROUTES.audit}>
                        Audit
                      </Link>
                      <div className="my-2 h-px bg-slate-100" />
                      <button
                        className="w-full rounded-2xl px-3 py-2 text-left text-sm font-extrabold text-rose-700 hover:bg-rose-50"
                        onClick={() => {
                          profile.setOpen(false);
                          alert("Hook this to /api/auth/logout");
                        }}
                      >
                        Sign out
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {state === "error" && err ? (
            <div className="mt-3 rounded-3xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900">
              <div className="font-black">Data source warning</div>
              <div className="mt-1">{err}</div>
              <div className="mt-2 text-xs text-rose-800">
                Showing safe fallback. Enable APIs then set <span className="font-mono">ENABLE_DASHBOARD_API=true</span>.
              </div>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div>
              State: <span className="font-bold text-slate-700">{state}</span> · Currency{" "}
              <span className="font-bold text-slate-700">XOF</span>
            </div>
            <div className="hidden md:block">Sensitive business KPIs hidden by default (department RBAC)</div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="mx-auto max-w-[1800px] px-4 py-6">
        {/* 3-column control tower layout */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_1fr_360px]">
          {/* Sidebar */}
          <div className="space-y-4">
            <Card title="Modules" subtitle="RBAC-filtered navigation">
              <div className="space-y-3">
                {nav.map((g) => {
                  const open = openGroups[g.group] ?? false;
                  const visibleItems = g.items.filter((it) => hasPerm(me, it.requires));
                  const hasAnything = visibleItems.length > 0;
                  return (
                    <div key={g.group} className={hasAnything ? "" : "opacity-60"}>
                      <button
                        className="flex w-full items-center justify-between rounded-2xl bg-slate-50 px-3 py-2 text-xs font-black text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                        onClick={() => setOpenGroups((s) => ({ ...s, [g.group]: !open }))}
                      >
                        <span>{g.group}</span>
                        <span className="text-slate-400">{open ? "▾" : "▸"}</span>
                      </button>
                      {open ? (
                        <div className="mt-2 space-y-1">
                          {g.items.map((it) => {
                            const allowed = hasPerm(me, it.requires);
                            const active = pathname === it.href || (it.href !== ROUTES.dashboard && pathname?.startsWith(it.href));
                            return <NavItem key={it.href} href={it.href} label={it.label} active={active} disabled={!allowed} />;
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="text-xs font-black text-slate-800">Security note</div>
                <div className="mt-1 text-xs text-slate-600">
                  UI hides restricted modules. API must enforce RBAC/ABAC and audit every sensitive action.
                </div>
              </div>
            </Card>

            {/* Pinned shortcuts */}
            <Card title="Pinned shortcuts" subtitle="Fast access (non-sensitive)">
              <div className="grid grid-cols-1 gap-2">
                {pinned.length ? (
                  pinned.map((p) => (
                    <Link
                      key={p.href}
                      href={p.href}
                      className="group rounded-2xl border border-slate-200 bg-white px-4 py-3 hover:bg-slate-50"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-base">{p.icon}</span>
                            <div className="truncate text-sm font-black text-slate-900">{p.label}</div>
                          </div>
                          <div className="mt-1 text-xs text-slate-500">{p.desc}</div>
                        </div>
                        <div className="text-xs font-black text-slate-400 group-hover:text-slate-900">Open →</div>
                      </div>
                    </Link>
                  ))
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
                    No shortcuts available for your department.
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Main */}
          <div className="space-y-4">
            {/* Hero */}
            <Card
              className="overflow-hidden"
              title="Control Tower"
              subtitle="Operational overview with RBAC-safe signals"
              right={
                <div className="inline-flex items-center gap-2">
                  <span className={cx("h-2 w-2 rounded-full", state === "ready" ? "bg-emerald-500" : state === "loading" ? "bg-amber-500" : "bg-rose-500")} />
                  <span className="text-xs font-black text-slate-700">{state}</span>
                </div>
              }
            >
              <div className="relative">
                <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-slate-900/5 blur-2xl" />
                <div className="absolute -left-16 -bottom-16 h-48 w-48 rounded-full bg-indigo-500/10 blur-2xl" />

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="rounded-3xl border border-slate-200 bg-white px-4 py-4">
                    <div className="text-xs font-black text-slate-600">Today’s focus</div>
                    <div className="mt-2 text-sm text-slate-800">
                      Resolve disputes, keep import pipeline healthy, and monitor payment incidents. Use events for context.
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {hasPerm(me, "disputes.view") ? <Button href={ROUTES.disputes} variant="soft">Disputes</Button> : null}
                      {hasPerm(me, "imports.view") ? <Button href={ROUTES.importFailures} variant="soft">Import failures</Button> : null}
                      {hasPerm(me, "events.view") ? <Button href={ROUTES.events} variant="soft">Events</Button> : null}
                    </div>
                  </div>

                  <div className="rounded-3xl border border-slate-200 bg-white px-4 py-4">
                    <div className="text-xs font-black text-slate-600">Collaboration</div>
                    <div className="mt-2 text-sm text-slate-800">
                      Use internal tickets for handoffs (ops → risk → finance). Use chat for quick coordination.
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {hasPerm(me, "internal_tickets.view") ? (
                        <Button href={ROUTES.internalTickets} variant="soft">Internal tickets</Button>
                      ) : (
                        <Button variant="soft" disabled>Internal tickets</Button>
                      )}
                      {chatVisible ? (
                        <Button variant="solid" onClick={() => setComposeOpen(true)}>Message</Button>
                      ) : (
                        <Button variant="solid" disabled>Message</Button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-3xl border border-slate-200 bg-white px-4 py-4">
                    <div className="text-xs font-black text-slate-600">Sensitive metrics</div>
                    <div className="mt-2 text-sm text-slate-800">
                      GMV / active counts / totals are hidden unless explicitly granted by governance.
                    </div>
                    <div className="mt-3 rounded-2xl bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200">
                      Dept: <span className="font-black text-slate-800">{me.department}</span> • Currency:{" "}
                      <span className="font-black text-slate-800">XOF</span>
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            {/* Search results */}
            <div ref={searchRef} />
            {searchOpen && query.trim() ? (
              <Card
                title={`Search results for "${query.trim()}"`}
                subtitle="Only shows what you’re allowed to access"
                right={
                  <div className="flex items-center gap-2">
                    <Button variant="soft" onClick={() => setSearchOpen(false)}>Close</Button>
                    <Button variant="soft" onClick={() => setQuery("")}>Clear</Button>
                  </div>
                }
              >
                {searchResults.length ? (
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {searchResults.map((r) => (
                      <Link
                        key={r.href}
                        href={r.href}
                        className="group rounded-3xl border border-slate-200 bg-white px-4 py-4 hover:bg-slate-50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-black text-slate-900">{r.title}</div>
                          <span className="text-xs font-black text-slate-400 group-hover:text-slate-900">Open →</span>
                        </div>
                        <div className="mt-1 text-xs text-slate-500">{r.subtitle ?? r.href}</div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-3xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
                    No matches in your allowed modules.
                  </div>
                )}
              </Card>
            ) : null}

            {/* Work queue */}
            <Card
              title="My work queue"
              subtitle="Department-safe operational tasks (not business KPIs)"
              right={queueVisible ? <span className="text-xs text-slate-500">auto-refresh</span> : <span className="text-xs text-slate-500">restricted</span>}
            >
              {queueVisible ? (
                <div className="space-y-2">
                  {workQueue.slice(0, 8).map((w) => (
                    <Link
                      key={w.id}
                      href={w.href}
                      className="group flex items-start justify-between gap-3 rounded-3xl border border-slate-200 bg-white px-4 py-3 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={cx("h-2 w-2 rounded-full", toneDot(w.tone))} />
                          <div className="truncate text-sm font-black text-slate-900">{w.title}</div>
                        </div>
                        {w.subtitle ? <div className="mt-1 truncate text-xs text-slate-500">{w.subtitle}</div> : null}
                      </div>
                      <div className="shrink-0 text-xs font-black text-slate-400 group-hover:text-slate-900">
                        {relTime(w.createdAt)} → 
                      </div>
                    </Link>
                  ))}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {hasPerm(me, "disputes.view") ? <Button href={ROUTES.disputes} variant="soft">Disputes</Button> : null}
                    {hasPerm(me, "imports.view") ? <Button href={ROUTES.importFailures} variant="soft">Import failures</Button> : null}
                    {hasPerm(me, "internal_tickets.view") ? <Button href={ROUTES.internalTickets} variant="soft">Internal tickets</Button> : null}
                  </div>
                </div>
              ) : (
                <div className="rounded-3xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
                  Work queue is restricted for your department.
                  <div className="mt-1 text-xs text-slate-500">Ask governance to grant ops.workqueue.view.</div>
                </div>
              )}
            </Card>
          </div>

          {/* Right rail */}
          <div className="space-y-4">
            <Card title="Alerts" subtitle="Accurate when API enabled" right={<span className="text-xs text-slate-500">{alerts.updatedAt}</span>}>
              {alertsVisible ? (
                <div className="flex flex-wrap gap-2">
                  {allowedAlerts.map((a) => (
                    <ChipPill key={a.label} label={a.label} count={a.count} tone={a.tone} href={a.href} />
                  ))}
                </div>
              ) : (
                <div className="text-sm text-slate-700">Restricted.</div>
              )}
            </Card>

            <Card title="Events (real-time)" subtitle="Minimal, safe, no payload dumping">
              {eventsVisible ? (
                <div className="space-y-2">
                  {events.slice(0, 10).map((e) => (
                    <div key={e.id} className="rounded-3xl border border-slate-200 bg-white px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm">
                            <span className="font-black text-slate-900">{e.actor}</span>{" "}
                            <span className="text-slate-700">{e.type}</span>{" "}
                            {e.target ? <span className="text-slate-500">({e.target})</span> : null}
                          </div>
                          <div className="mt-1 text-xs text-slate-500">{e.ts}</div>
                        </div>
                        {e.href ? (
                          <Link href={e.href} className="shrink-0 text-xs font-black text-slate-900 hover:underline">
                            open
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button href={ROUTES.events} variant="soft">Full events</Button>
                    {hasPerm(me, "audit.view") ? <Button href={ROUTES.audit} variant="soft">Audit</Button> : null}
                  </div>
                </div>
              ) : (
                <div className="text-sm text-slate-700">Restricted.</div>
              )}
            </Card>

            <Card title="System health" subtitle="Accurate checks when API enabled" right={<span className="text-xs text-slate-500">{health.updatedAt}</span>}>
              {healthVisible ? (
                <div className="space-y-2">
                  {health.checks.map((c) => {
                    const tone: Tone = c.status === "up" ? "ok" : c.status === "degraded" ? "warn" : "bad";
                    return (
                      <div key={c.name} className="flex items-center justify-between gap-2 rounded-3xl border border-slate-200 bg-white px-4 py-3">
                        <div className="min-w-0">
                          <div className="text-sm font-black text-slate-900">{c.name}</div>
                          <div className="mt-1 text-xs text-slate-500">{c.detail ?? ""}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={cx("rounded-full px-2 py-1 text-xs font-black", pillClasses(tone))}>{c.status}</span>
                          {c.href ? (
                            <Link href={c.href} className="text-xs font-black text-slate-900 hover:underline">
                              open
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-sm text-slate-700">Restricted.</div>
              )}
            </Card>
          </div>
        </div>
      </div>

      {/* Corner chat launcher (hidden by default) */}
      {chatVisible ? (
        <>
          <button
            className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-3xl bg-slate-900 px-4 py-3 text-sm font-black text-white shadow-2xl hover:bg-slate-800"
            onClick={() => {
              setComposeOpen(true);
              setEmojiOpen(false);
              setErr(null);
            }}
            title="Open chat composer"
          >
            💬 Message
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-black">Admin</span>
          </button>

          {/* Compose modal */}
          {composeOpen ? (
            <div className="fixed inset-0 z-[60]">
              <div
                className="absolute inset-0 bg-slate-900/30"
                onClick={() => {
                  setComposeOpen(false);
                  setEmojiOpen(false);
                }}
              />
              <div className="absolute bottom-5 right-5 w-[560px] max-w-[94vw]">
                <div className="rounded-[28px] border border-slate-200 bg-white shadow-2xl">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
                    <div className="min-w-0">
                      <div className="text-sm font-black text-slate-900">Send message</div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        Hidden by default • Opens when needed • Server must enforce permissions + auditing
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="soft"
                        onClick={() => (callState.status === "in_call" ? endCall("user_end") : startCall())}
                        disabled={!canCall}
                        className="px-3"
                        title={!canCall ? "No permission: chat.call" : "Start/End call"}
                      >
                        {callState.status === "in_call" ? `End (${callTimerLabel()})` : "Call"}
                      </Button>
                      <button
                        className="rounded-2xl px-3 py-2 text-sm font-black text-slate-700 hover:bg-slate-50"
                        onClick={() => {
                          setComposeOpen(false);
                          setEmojiOpen(false);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  <div className="px-5 py-5" ref={emojiRef}>
                    {/* ONE receiver dropdown */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_190px]">
                      <div>
                        <div className="text-[11px] font-black text-slate-600">Receiver</div>
                        <select
                          className="mt-2 h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-extrabold text-slate-900 shadow-sm outline-none focus:border-slate-400 focus:ring-4 focus:ring-slate-100"
                          value={recipientKey}
                          onChange={(e) => setRecipientKey(e.target.value)}
                        >
                          <option value="dept">{`My Department • ${me.department}`}</option>
                          <option value="all">All Admins</option>
                          <option disabled>────────</option>
                          {directory
                            .filter((u) => u.id !== me.id)
                            .sort(
                              (a, b) =>
                                Number(!!b.online) - Number(!!a.online) ||
                                a.department.localeCompare(b.department) ||
                                a.name.localeCompare(b.name),
                            )
                            .map((u) => (
                              <option key={u.id} value={`dm:${u.id}`}>
                                {u.online ? "● " : ""}{u.name} — {u.department}
                              </option>
                            ))}
                        </select>
                        <div className="mt-2 text-[11px] text-slate-500">
                          Sending to:{" "}
                          <span className="font-black text-slate-700">{formatRecipientLabel(me, directory, recipient)}</span>
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] font-black text-slate-600">Channel</div>
                        <select
                          className="mt-2 h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-extrabold text-slate-900 shadow-sm outline-none focus:border-slate-400 focus:ring-4 focus:ring-slate-100"
                          value={chatChannel}
                          onChange={(e) => setChatChannel(e.target.value as ChatChannel)}
                        >
                          <option value="general">#general</option>
                          <option value="ops">#ops</option>
                          <option value="risk">#risk</option>
                          <option value="imports">#imports</option>
                          <option value="finance">#finance</option>
                        </select>
                      </div>
                    </div>

                    {/* History */}
                    <div className="mt-4">
                      <div className="text-[11px] font-black text-slate-600">Recent messages</div>
                      <div className="mt-2 h-[240px] overflow-auto rounded-3xl border border-slate-200 bg-white p-2">
                        {chatMessages.length ? (
                          <div className="space-y-2">
                            {chatMessages
                              .filter((m) => m.channel === chatChannel)
                              .slice(-60)
                              .map((m) => {
                                const mine = m.fromId === me.id;
                                return (
                                  <div
                                    key={m.id}
                                    className={cx(
                                      "rounded-3xl border px-4 py-3",
                                      mine ? "border-slate-200 bg-slate-900 text-white" : "border-slate-200 bg-slate-50 text-slate-900",
                                    )}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="truncate text-xs font-black">
                                        {m.fromName}{" "}
                                        <span className={cx("font-normal", mine ? "text-white/70" : "text-slate-500")}>
                                          ({m.fromDept})
                                        </span>
                                      </div>
                                      <div className={cx("text-[11px]", mine ? "text-white/70" : "text-slate-500")}>{m.at}</div>
                                    </div>
                                    <div className={cx("mt-1 text-sm", mine ? "text-white/90" : "text-slate-800")}>{m.text}</div>
                                  </div>
                                );
                              })}
                            <div ref={chatEndRef} />
                          </div>
                        ) : (
                          <div className="rounded-3xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
                            No history yet.
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Composer */}
                    <div className="mt-4">
                      <div className="flex items-center justify-between">
                        <div className="text-[11px] font-black text-slate-600">Message</div>
                        <button
                          className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-900 shadow-sm hover:bg-slate-50"
                          onClick={() => setEmojiOpen((v) => !v)}
                        >
                          😊 Emoji
                        </button>
                      </div>

                      {emojiOpen ? (
                        <div className="mt-2 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm">
                          <div className="mb-2 text-[11px] font-black text-slate-600">Emoji</div>
                          <div className="grid grid-cols-8 gap-1">
                            {EMOJIS.map((e) => (
                              <button key={e} className="rounded-2xl px-2 py-2 text-lg hover:bg-slate-50" onClick={() => insertEmoji(e)}>
                                {e}
                              </button>
                            ))}
                          </div>
                          <div className="mt-2 text-[11px] text-slate-500">Shift+Enter = newline</div>
                        </div>
                      ) : null}

                      <div className="mt-2">
                        <TextArea
                          value={chatText}
                          onChange={setChatText}
                          placeholder="Type… (Enter to send • Shift+Enter newline)"
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              void sendChat();
                            }
                          }}
                        />
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="text-[11px] text-slate-500">
                          To <span className="font-black text-slate-700">{formatRecipientLabel(me, directory, recipient)}</span> • #{chatChannel}
                        </div>
                        <div className="flex items-center gap-2">
                          <Button variant="soft" onClick={() => setChatText("")}>Clear</Button>
                          <Button variant="solid" onClick={() => void sendChat()} disabled={!canChatPost || !chatText.trim()}>
                            Send
                          </Button>
                        </div>
                      </div>

                      <div className="mt-2 text-[11px] text-slate-500">
                        Don’t paste secrets. Server must enforce permissions and audit every message/call.
                      </div>
                    </div>

                    {/* Call banner */}
                    {callState.status !== "idle" ? (
                      <div
                        className={cx(
                          "mt-4 rounded-3xl border px-4 py-3",
                          callState.status === "in_call" ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900">
                              {callState.status === "in_call" ? `In call • ${callTimerLabel()}` : "Call ended"}
                            </div>
                            <div className="mt-1 text-[11px] text-slate-600">
                              Recipient: {formatRecipientLabel(me, directory, callState.status === "in_call" ? callState.recipient : recipient)} • #{chatChannel}
                            </div>
                          </div>

                          {callState.status === "in_call" ? (
                            <div className="flex items-center gap-2">
                              <Button variant="soft" onClick={() => setCallMuted((v) => !v)} className="px-3">
                                {callMuted ? "Unmute" : "Mute"}
                              </Button>
                              <Button variant="soft" onClick={() => setCallCamera((v) => !v)} className="px-3">
                                {callCamera ? "Cam off" : "Cam"}
                              </Button>
                              <Button variant="danger" onClick={() => endCall("user_end")} className="px-3">
                                Hang up
                              </Button>
                            </div>
                          ) : (
                            <Button variant="soft" onClick={() => setCallState({ status: "idle" })} className="px-3">
                              Dismiss
                            </Button>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* Footer */}
      <div className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500">
          <div>© {new Date().getFullYear()} Zanira • Admin Console</div>
          <div className="flex flex-wrap gap-3">
            {hasPerm(me, "system.health.view") ? (
              <>
                <Link className="hover:underline" href={ROUTES.health}>Health</Link>
                <Link className="hover:underline" href={ROUTES.queues}>Queues</Link>
                <Link className="hover:underline" href={ROUTES.webhooks}>Webhooks</Link>
              </>
            ) : null}
            {hasPerm(me, "events.view") ? <Link className="hover:underline" href={ROUTES.events}>Events</Link> : null}
            {hasPerm(me, "audit.view") ? <Link className="hover:underline" href={ROUTES.audit}>Audit</Link> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
