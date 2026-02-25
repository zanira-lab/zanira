"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Boxes,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  Filter,
  Gauge,
  HandCoins,
  LayoutGrid,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Store,
  Truck,
  User,
  X,
  Bell,
  Columns,
  ShieldAlert,
  Timer,
} from "lucide-react";

import { TierBanner } from "@/components/tier/TierBanner";
import { mockMeStandard } from "@/lib/tier/mock";
// import { mockMePremium } from "@/lib/tier/mock";

/* --------------------------------- Types --------------------------------- */

type NavTab =
  | "Catalog"
  | "Inventory"
  | "Pricing"
  | "Orders"
  | "Advertising"
  | "Storefront"
  | "Reports"
  | "Performance"
  | "BNPL"
  | "Funds";

type SavedOrderView = "All" | "Pending" | "Unshipped" | "Returns";
type OrderStatus = "Pending" | "Unshipped" | "Shipped" | "Returned";

type OrderRow = {
  id: string;
  date: string; // ISO
  customer: string;
  items: number;
  totalXof: number;
  status: OrderStatus;
  channel: "Zanira" | "Imported";
};

type ProductRow = {
  id: string;
  title: string;
  sku: string;
  priceXof: number;
  stock: number;
  status: "Active" | "Draft" | "Suppressed";
  updatedAt: string; // ISO
};

type MessageRow = {
  id: string;
  from: string;
  subject: string;
  time: string; // ISO
  unread: boolean;
};

type FundsRow = {
  id: string;
  date: string; // ISO
  method: "Bank" | "Mobile Money";
  amountXof: number;
  status: "Scheduled" | "Paid" | "Failed";
};

type BnplRow = {
  id: string;
  applicant: string;
  amountXof: number;
  status: "New" | "Pending" | "Approved" | "Rejected";
  createdAt: string; // ISO
};

/* ------------------------------ Small utilities ------------------------------ */

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function nowISO() {
  return new Date().toISOString();
}

function formatDateShort(iso: string) {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatTimeShort(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function safeNumber(n: unknown, def = 0) {
  const x = typeof n === "number" ? n : Number(n);
  return Number.isFinite(x) ? x : def;
}

function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number>>) {
  const lines = [header.join(",")].concat(
    rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")),
  );
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function useDebouncedValue<T>(value: T, delayMs = 200) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

/** Accessible row keyboard handler */
function rowKeyHandler(e: React.KeyboardEvent, onOpen: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    onOpen();
  }
}

/** Single source of truth for redirects */
const ROUTES = {
  home: "/vendor/dashboard",
  upgrade: "/vendor/upgrade",
  help: "/vendor/help",
  notifications: "/vendor/notifications",
  messages: "/vendor/messages",

  account: "/vendor/account",
  accountSecurity: "/vendor/account/security",
  accountPermissions: "/vendor/account/permissions",
  billingFunds: "/vendor/funds",
  storeSettings: "/vendor/store/settings",

  tabs: {
    Catalog: "/vendor/catalog",
    Inventory: "/vendor/inventory",
    Pricing: "/vendor/pricing",
    Orders: "/vendor/orders",
    Advertising: "/vendor/advertising",
    Storefront: "/vendor/storefront",
    Reports: "/vendor/reports",
    Performance: "/vendor/performance",
    BNPL: "/vendor/bnpl",
    Funds: "/vendor/funds",
  } as Record<NavTab, string>,

  orders: {
    list: "/vendor/orders",
    view: (orderId: string) => `/vendor/orders/${encodeURIComponent(orderId)}`,
    create: "/vendor/orders/new",
  },

  products: {
    list: "/vendor/catalog/products",
    view: (productId: string) => `/vendor/catalog/products/${encodeURIComponent(productId)}`,
    create: "/vendor/catalog/products/new",
  },

  funds: {
    list: "/vendor/funds",
    view: (fundId: string) => `/vendor/funds/${encodeURIComponent(fundId)}`,
  },

  bnpl: {
    list: "/vendor/bnpl",
    view: (appId: string) => `/vendor/bnpl/${encodeURIComponent(appId)}`,
  },
};

const TAB_LABELS: Record<NavTab, { title: string; subtitle: string; breadcrumb: Array<{ label: string; href?: string }> }> = {
  Catalog: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Catalog" }],
    title: "Catalog Dashboard",
    subtitle: "Manage products, content, and listing quality.",
  },
  Inventory: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Inventory" }],
    title: "Inventory Dashboard",
    subtitle: "Track stock, restock alerts, and fulfillment readiness.",
  },
  Pricing: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Pricing" }],
    title: "Pricing Dashboard",
    subtitle: "Set prices, promotions, and competitiveness.",
  },
  Orders: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Orders" }],
    title: "Orders Dashboard",
    subtitle: "View, filter, fulfill, and resolve order issues.",
  },
  Advertising: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Advertising" }],
    title: "Advertising Dashboard",
    subtitle: "Launch and monitor campaigns to grow sales.",
  },
  Storefront: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Storefront" }],
    title: "Storefront Dashboard",
    subtitle: "Customize your store and brand experience.",
  },
  Reports: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Reports" }],
    title: "Reports Dashboard",
    subtitle: "Download reports and track performance insights.",
  },
  Performance: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Performance" }],
    title: "Performance Dashboard",
    subtitle: "Account health, metrics, and policy compliance.",
  },
  BNPL: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "BNPL" }],
    title: "BNPL Dashboard",
    subtitle: "Review applications and manage approvals.",
  },
  Funds: {
    breadcrumb: [{ label: "Home", href: ROUTES.home }, { label: "Funds" }],
    title: "Funds Dashboard",
    subtitle: "Track scheduled payments, history, and issues.",
  },
};

/* --------------------------------- Page --------------------------------- */

export default function VendorDashboardPage() {
  const router = useRouter();
  const pathname = usePathname();

  const me = mockMeStandard;
  const tier = String((me as any).tier ?? "Standard");
  const canUpgrade = tier.toLowerCase() !== "premium";

  const activeTab: NavTab = useMemo(() => {
    const candidates = Object.keys(ROUTES.tabs) as NavTab[];
    const found = candidates.find((t) => pathname?.startsWith(ROUTES.tabs[t]));
    // If user is on /vendor/dashboard, treat as Orders dashboard “home”
    return found ?? "Orders";
  }, [pathname]);

  const meta = TAB_LABELS[activeTab];

  // Global search (debounced for performance)
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 200);

  // Mobile + dropdowns
  const [mobileMenu, setMobileMenu] = useState(false);
  const [openAcct, setOpenAcct] = useState(false);
  const [openLang, setOpenLang] = useState(false);
  const [openQuick, setOpenQuick] = useState(false);
  const [openBell, setOpenBell] = useState(false);

  const acctRef = useRef<HTMLDivElement | null>(null);
  const langRef = useRef<HTMLDivElement | null>(null);
  const quickRef = useRef<HTMLDivElement | null>(null);
  const bellRef = useRef<HTMLDivElement | null>(null);

  // Collapsible groups (Seller Central style)
  const [openGroupOrders, setOpenGroupOrders] = useState(true);
  const [openGroupProducts, setOpenGroupProducts] = useState(true);
  const [openGroupInventory, setOpenGroupInventory] = useState(true);
  const [openGroupPerformance, setOpenGroupPerformance] = useState(true);
  const [openGroupFunds, setOpenGroupFunds] = useState(true);
  const [openGroupBnpl, setOpenGroupBnpl] = useState(true);

  // Saved views + filters
  const [savedView, setSavedView] = useState<SavedOrderView>("Pending");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "Any">("Any");
  const [channelFilter, setChannelFilter] = useState<"Any" | "Zanira" | "Imported">("Any");
  const [dateRange, setDateRange] = useState<"7d" | "30d" | "90d">("30d");

  // Column controls (orders)
  const [showColCustomer, setShowColCustomer] = useState(true);
  const [showColChannel, setShowColChannel] = useState(true);
  const [showColItems, setShowColItems] = useState(true);

  /* ------------------------------ Mock data ------------------------------ */
  // Swap to backend later; keep lightweight + memoized derivations for performance.
  const [orders] = useState<OrderRow[]>(() => [
    { id: "ZA-100234", date: nowISO(), customer: "A. Mensah", items: 2, totalXof: 24500, status: "Pending", channel: "Zanira" },
    { id: "ZA-100229", date: new Date(Date.now() - 1000 * 60 * 60 * 22).toISOString(), customer: "K. Traoré", items: 1, totalXof: 11900, status: "Unshipped", channel: "Imported" },
    { id: "ZA-100201", date: new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString(), customer: "S. Diallo", items: 4, totalXof: 78200, status: "Shipped", channel: "Zanira" },
    { id: "ZA-100190", date: new Date(Date.now() - 1000 * 60 * 60 * 72).toISOString(), customer: "R. Ouédraogo", items: 1, totalXof: 9900, status: "Returned", channel: "Zanira" },
  ]);

  const [products] = useState<ProductRow[]>(() => [
    { id: "PRD-8012", title: "Wireless Earbuds Pro", sku: "KE-EBP-01", priceXof: 19900, stock: 14, status: "Active", updatedAt: new Date(Date.now() - 1000 * 60 * 55).toISOString() },
    { id: "PRD-8011", title: "USB-C Fast Charger 33W", sku: "KE-CHG-33", priceXof: 6900, stock: 3, status: "Active", updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 10).toISOString() },
    { id: "PRD-7999", title: "Smartwatch Series 5", sku: "KE-SW-05", priceXof: 35900, stock: 0, status: "Suppressed", updatedAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 2).toISOString() },
  ]);

  const [messages] = useState<MessageRow[]>(() => [
    { id: "MSG-1", from: "Buyer: A. Mensah", subject: "Where is my order?", time: new Date(Date.now() - 1000 * 60 * 20).toISOString(), unread: true },
    { id: "MSG-2", from: "Zanira Support", subject: "Policy reminder (restricted items)", time: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(), unread: true },
    { id: "MSG-3", from: "Buyer: S. Diallo", subject: "Thank you!", time: new Date(Date.now() - 1000 * 60 * 60 * 30).toISOString(), unread: false },
  ]);

  const [funds] = useState<FundsRow[]>(() => [
    { id: "FD-90021", date: new Date(Date.now() + 1000 * 60 * 60 * 24 * 2).toISOString(), method: "Bank", amountXof: 185000, status: "Scheduled" },
    { id: "FD-90012", date: new Date(Date.now() - 1000 * 60 * 60 * 24 * 10).toISOString(), method: "Mobile Money", amountXof: 92000, status: "Paid" },
    { id: "FD-89990", date: new Date(Date.now() - 1000 * 60 * 60 * 24 * 25).toISOString(), method: "Bank", amountXof: 141000, status: "Paid" },
  ]);

  const [bnpl] = useState<BnplRow[]>(() => [
    { id: "BNPL-1209", applicant: "C. Kouassi", amountXof: 65000, status: "New", createdAt: new Date(Date.now() - 1000 * 60 * 40).toISOString() },
    { id: "BNPL-1201", applicant: "S. Diallo", amountXof: 120000, status: "Pending", createdAt: new Date(Date.now() - 1000 * 60 * 60 * 8).toISOString() },
    { id: "BNPL-1193", applicant: "R. Ouédraogo", amountXof: 45000, status: "Approved", createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 5).toISOString() },
  ]);

  const counts = useMemo(() => {
    const pending = orders.filter((o) => o.status === "Pending").length;
    const unshipped = orders.filter((o) => o.status === "Unshipped").length;
    const returns = orders.filter((o) => o.status === "Returned").length;
    const unread = messages.filter((m) => m.unread).length;

    const lowStock = products.filter((p) => p.stock > 0 && p.stock <= 5).length;
    const outOfStock = products.filter((p) => p.stock === 0).length;
    const suppressed = products.filter((p) => p.status === "Suppressed").length;

    const bnplNew = bnpl.filter((b) => b.status === "New").length;
    const bnplPending = bnpl.filter((b) => b.status === "Pending").length;

    const fundsScheduled = funds.filter((f) => f.status === "Scheduled").length;
    const fundsFailed = funds.filter((f) => f.status === "Failed").length;

    return {
      pending,
      unshipped,
      returns,
      unread,
      lowStock,
      outOfStock,
      suppressed,
      bnplNew,
      bnplPending,
      fundsScheduled,
      fundsFailed,
    };
  }, [orders, messages, products, bnpl, funds]);

  // Close dropdowns on outside click / escape
  useEffect(() => {
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (acctRef.current && !acctRef.current.contains(t)) setOpenAcct(false);
      if (langRef.current && !langRef.current.contains(t)) setOpenLang(false);
      if (quickRef.current && !quickRef.current.contains(t)) setOpenQuick(false);
      if (bellRef.current && !bellRef.current.contains(t)) setOpenBell(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenAcct(false);
        setOpenLang(false);
        setOpenQuick(false);
        setOpenBell(false);
        setMobileMenu(false);
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const kycPct = me.kycReady ? 100 : 62;

  const kpis = useMemo(
    () => [
      { label: "Orders (30d)", value: String(safeNumber(me.orders30d)), icon: Package, hint: "Total orders (30 days)", onClick: () => router.push(ROUTES.orders.list) },
      { label: "Revenue (30d)", value: `${safeNumber((me as any).revenue30dXof).toLocaleString()} XOF`, icon: HandCoins, hint: "Estimated net sales (30 days)", onClick: () => router.push(ROUTES.tabs.Reports) },
      { label: "Rating", value: safeNumber((me as any).rating).toFixed(1), icon: Star, hint: "Customer rating average", onClick: () => router.push(`${ROUTES.tabs.Performance}?view=feedback`) },
      { label: "KYC", value: me.kycReady ? "Ready" : "Incomplete", icon: ShieldCheck, hint: me.kycReady ? "Verified" : "Complete to enable full funds", onClick: () => router.push(`${ROUTES.tabs.Performance}?view=kyc`) },
    ],
    [me, router],
  );

  const navTabs: NavTab[] = useMemo(
    () => ["Catalog", "Inventory", "Pricing", "Orders", "BNPL", "Funds", "Reports", "Performance"],
    [],
  );

  // Filtered orders (uses debounced query)
  const filteredOrders = useMemo(() => {
    let rows = orders;

    if (savedView === "Pending") rows = rows.filter((r) => r.status === "Pending");
    if (savedView === "Unshipped") rows = rows.filter((r) => r.status === "Unshipped");
    if (savedView === "Returns") rows = rows.filter((r) => r.status === "Returned");

    if (statusFilter !== "Any") rows = rows.filter((r) => r.status === statusFilter);
    if (channelFilter !== "Any") rows = rows.filter((r) => r.channel === channelFilter);

    const q = debouncedQuery.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.id.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q));

    const days = dateRange === "7d" ? 7 : dateRange === "30d" ? 30 : 90;
    const minTs = Date.now() - days * 24 * 60 * 60 * 1000;
    rows = rows.filter((r) => new Date(r.date).getTime() >= minTs);

    return rows;
  }, [orders, savedView, statusFilter, channelFilter, debouncedQuery, dateRange]);

  function go(href: string) {
    router.push(href);
  }

  function onRefresh() {
    // Wire to backend later (invalidate + refetch).
  }

  function onExportOrdersCsv() {
    downloadCsv(
      `orders_${savedView.toLowerCase()}_${dateRange}.csv`,
      ["id", "date", "customer", "items", "totalXof", "status", "channel"],
      filteredOrders.map((r) => [r.id, r.date, r.customer, r.items, r.totalXof, r.status, r.channel]),
    );
  }

  function onExportProductsCsv() {
    downloadCsv(
      `products_${dateRange}.csv`,
      ["id", "title", "sku", "priceXof", "stock", "status", "updatedAt"],
      products.map((p) => [p.id, p.title, p.sku, p.priceXof, p.stock, p.status, p.updatedAt]),
    );
  }

  /* --------------------------------- Render --------------------------------- */

  return (
    <div className="min-h-screen bg-[#eef1f4]">
      {/* Sticky top nav (Seller Central feel) */}
      <header className="sticky top-0 z-40 border-b bg-[#131A22]">
        <div className="mx-auto max-w-[1480px] px-3">
          {/* Row 1 */}
          <div className="flex items-center gap-2 py-2">
            <button
              className="mr-1 inline-flex items-center justify-center rounded-md p-2 text-white/90 hover:bg-white/10 lg:hidden"
              onClick={() => setMobileMenu((s) => !s)}
              aria-label="Open menu"
            >
              {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            {/* Brand */}
            <Link href={ROUTES.home} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-white/10">
              <div className="rounded bg-[#FF9900] px-2 py-1 text-xs font-extrabold text-[#111827]">zanira</div>
              <div className="hidden text-sm font-extrabold text-white sm:block">Seller Central</div>
            </Link>

            {/* Search */}
            <div className="ml-2 hidden flex-1 items-center lg:flex">
              <div className="flex w-full max-w-[760px] items-center overflow-hidden rounded-md">
                <div className="flex items-center gap-2 bg-white px-3 py-2">
                  <Search className="h-4 w-4 text-slate-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search orders, products, customers, IDs..."
                    className="w-[600px] bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
                  />
                </div>
                <button
                  onClick={() => go(ROUTES.orders.list)}
                  className="bg-[#FF9900] px-4 py-2 text-sm font-extrabold text-[#111827] hover:bg-[#f2a63b]"
                >
                  Search
                </button>
              </div>
            </div>

            {/* Right tools */}
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              {/* Quick actions */}
              <div className="relative" ref={quickRef}>
                <button
                  onClick={() => setOpenQuick((s) => !s)}
                  className="hidden items-center gap-2 rounded-md bg-white/10 px-3 py-2 text-sm font-bold text-white hover:bg-white/15 sm:inline-flex"
                >
                  Quick actions <ChevronDown className="h-4 w-4 text-white/80" />
                </button>
                {openQuick ? (
                  <Dropdown className="right-0 mt-2 w-[320px]">
                    <DropdownItem icon={Plus} label="Add product" onClick={() => go(ROUTES.products.create)} />
                    <DropdownItem icon={Boxes} label="Manage products" onClick={() => go(ROUTES.products.list)} />
                    <DropdownItem icon={Package} label="New orders" onClick={() => go(ROUTES.orders.create)} />
                    <DropdownItem icon={ClipboardList} label="Manage orders" onClick={() => go(ROUTES.orders.list)} />
                    <DropdownItem icon={HandCoins} label="Funds" onClick={() => go(ROUTES.funds.list)} />
                    <DropdownItem icon={ShieldCheck} label="BNPL applications" onClick={() => go(ROUTES.bnpl.list)} />
                    <DropdownItem icon={FileText} label="Reports" onClick={() => go(ROUTES.tabs.Reports)} />
                  </Dropdown>
                ) : null}
              </div>

              <TopIcon icon={MessageSquare} label={`Messages (${counts.unread})`} onClick={() => go(ROUTES.messages)} />
              <TopIcon icon={CircleHelp} label="Help" onClick={() => go(ROUTES.help)} />

              {/* Notifications dropdown */}
              <div className="relative" ref={bellRef}>
                <button
                  onClick={() => setOpenBell((s) => !s)}
                  className="inline-flex items-center justify-center rounded-md p-2 text-white/90 hover:bg-white/10"
                  aria-label="Notifications"
                  title="Notifications"
                >
                  <div className="relative">
                    <Bell className="h-5 w-5" />
                    {(counts.pending + counts.unshipped + counts.bnplNew + counts.bnplPending) > 0 ? (
                      <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF9900] px-1 text-[10px] font-extrabold text-[#111827]">
                        {Math.min(99, counts.pending + counts.unshipped + counts.bnplNew + counts.bnplPending)}
                      </span>
                    ) : null}
                  </div>
                </button>

                {openBell ? (
                  <Dropdown className="right-0 mt-2 w-[360px]">
                    <div className="px-3 py-2">
                      <div className="text-xs font-extrabold text-slate-900">Notifications</div>
                      <div className="text-[11px] text-slate-500">Operational items that need attention</div>
                    </div>
                    <div className="border-t" />
                    <button
                      onClick={() => go(`${ROUTES.orders.list}?view=pending`)}
                      className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <Truck className="mt-0.5 h-4 w-4 text-slate-500" />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900">Pending orders</div>
                        <div className="truncate text-xs text-slate-600">{counts.pending} awaiting processing</div>
                      </div>
                      <ChevronRight className="ml-auto mt-0.5 h-4 w-4 text-slate-400" />
                    </button>
                    <button
                      onClick={() => go(`${ROUTES.orders.list}?view=unshipped`)}
                      className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <Package className="mt-0.5 h-4 w-4 text-slate-500" />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900">Unshipped orders</div>
                        <div className="truncate text-xs text-slate-600">{counts.unshipped} need shipment</div>
                      </div>
                      <ChevronRight className="ml-auto mt-0.5 h-4 w-4 text-slate-400" />
                    </button>
                    <button
                      onClick={() => go(`${ROUTES.bnpl.list}?view=new`)}
                      className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-slate-50"
                    >
                      <ShieldCheck className="mt-0.5 h-4 w-4 text-slate-500" />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900">BNPL applications</div>
                        <div className="truncate text-xs text-slate-600">{counts.bnplNew} new • {counts.bnplPending} pending</div>
                      </div>
                      <ChevronRight className="ml-auto mt-0.5 h-4 w-4 text-slate-400" />
                    </button>
                    <div className="border-t" />
                    <div className="px-3 py-2">
                      <button onClick={() => go(ROUTES.notifications)} className="text-xs font-extrabold text-slate-700 hover:underline">
                        View all notifications
                      </button>
                    </div>
                  </Dropdown>
                ) : null}
              </div>

              {/* Language dropdown */}
              <div className="relative hidden sm:block" ref={langRef}>
                <button
                  onClick={() => setOpenLang((s) => !s)}
                  className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-bold text-white hover:bg-white/10"
                >
                  EN <ChevronDown className="h-4 w-4 text-white/80" />
                </button>
                {openLang ? (
                  <Dropdown className="right-0 mt-2 w-[180px]">
                    <DropdownItem label="English (EN)" onClick={() => setOpenLang(false)} />
                    <DropdownItem label="Français (FR)" onClick={() => setOpenLang(false)} />
                  </Dropdown>
                ) : null}
              </div>

              {/* Account dropdown */}
              <div className="relative" ref={acctRef}>
                <button
                  onClick={() => setOpenAcct((s) => !s)}
                  className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-white/10"
                >
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15">
                    <User className="h-4 w-4 text-white" />
                  </div>
                  <div className="hidden text-left sm:block">
                    <div className="max-w-[160px] truncate text-xs font-extrabold text-white">{me.name}</div>
                    <div className="text-[11px] text-white/70">Vendor account</div>
                  </div>
                  <ChevronDown className="h-4 w-4 text-white/80" />
                </button>

                {openAcct ? (
                  <Dropdown className="right-0 mt-2 w-[340px]">
                    <div className="px-3 py-2">
                      <div className="text-xs font-extrabold text-slate-900">{me.name}</div>
                      <div className="text-[11px] text-slate-500">Vendor • Tier: {tier}</div>
                    </div>
                    <div className="border-t" />
                    <DropdownItem icon={LayoutGrid} label="Vendor Dashboard" onClick={() => go(ROUTES.home)} />
                    <DropdownItem icon={Store} label="Store settings" onClick={() => go(ROUTES.storeSettings)} />
                    <DropdownItem icon={ShieldCheck} label="Login & security" onClick={() => go(ROUTES.accountSecurity)} />
                    <DropdownItem icon={Settings} label="User permissions" onClick={() => go(ROUTES.accountPermissions)} />
                    <DropdownItem icon={CreditCard} label="Funds" onClick={() => go(ROUTES.funds.list)} />
                    <div className="border-t" />
                    <DropdownItem icon={LogOut} label="Logout" tone="danger" onClick={() => go("/logout")} />
                  </Dropdown>
                ) : null}
              </div>
            </div>
          </div>

          {/* Row 2: Tabs */}
          <div className="hidden items-center gap-1 pb-2 lg:flex">
            {navTabs.map((t) => {
              const href = ROUTES.tabs[t];
              const isActive = pathname?.startsWith(href);
              return (
                <button
                  key={t}
                  onClick={() => go(href)}
                  className={cx(
                    "rounded-md px-3 py-2 text-sm font-extrabold",
                    isActive ? "bg-white text-[#111827]" : "text-white/90 hover:bg-white/10",
                  )}
                >
                  {t}
                </button>
              );
            })}
          </div>

          {/* Mobile: search + tabs */}
          {mobileMenu ? (
            <div className="pb-3 lg:hidden">
              <div className="rounded-md bg-white p-2">
                <div className="flex items-center gap-2 rounded-md border px-3 py-2">
                  <Search className="h-4 w-4 text-slate-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search..."
                    className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 outline-none"
                  />
                  <button
                    onClick={() => go(ROUTES.orders.list)}
                    className="rounded-md bg-[#FF9900] px-3 py-1.5 text-sm font-extrabold text-[#111827]"
                  >
                    Go
                  </button>
                </div>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                {navTabs.map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      go(ROUTES.tabs[t]);
                      setMobileMenu(false);
                    }}
                    className={cx(
                      "rounded-md px-3 py-2 text-sm font-extrabold",
                      pathname?.startsWith(ROUTES.tabs[t]) ? "bg-white text-[#111827]" : "bg-white/10 text-white hover:bg-white/15",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </header>

      {/* CONTENT */}
      <main className="mx-auto max-w-[1480px] px-3 py-4">
        {/* TierBanner is the ONLY upgrade CTA source */}
        <div className="mb-4">
          <TierBanner me={me} />
        </div>

        {/* Slim dashboard strip (replaces big header) */}
        <div className="mb-3 rounded-lg border bg-white px-4 py-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-slate-900">
                Vendor Dashboard
                <span className="ml-2 text-[11px] font-semibold text-slate-500">
                  • {me.name} • Tier: {tier.toLowerCase()}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Timer className="h-3.5 w-3.5" />
                  {new Date().toLocaleString()}
                </span>
                <span className="text-slate-300">•</span>
                <button onClick={() => go(ROUTES.products.create)} className="font-extrabold text-slate-700 hover:underline">
                  Add product
                </button>
                <span className="text-slate-300">•</span>
                <button onClick={() => go(ROUTES.orders.list)} className="font-extrabold text-slate-700 hover:underline">
                  Manage orders
                </button>
                <span className="text-slate-300">•</span>
                <button onClick={() => go(ROUTES.funds.list)} className="font-extrabold text-slate-700 hover:underline">
                  Funds
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={onRefresh}
                className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-4 w-4" />
                Refresh
              </button>

              <button
                onClick={() => go(ROUTES.upgrade)}
                className={cx(
                  "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-extrabold",
                  canUpgrade ? "bg-[#FF9900] text-[#111827] hover:bg-[#f2a63b]" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
                )}
              >
                {canUpgrade ? "Manage plan / Upgrade" : "Manage plan"}
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Breadcrumb + page title per tab */}
        <div className="mb-4 rounded-lg border bg-white px-4 py-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <Breadcrumb items={meta.breadcrumb} />
              <div className="mt-1 text-lg font-extrabold text-slate-900">{meta.title}</div>
              <div className="mt-0.5 text-sm text-slate-600">{meta.subtitle}</div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                onClick={onExportOrdersCsv}
              >
                <Download className="h-4 w-4" />
                Export Orders CSV
              </button>

              <div className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2">
                <SlidersHorizontal className="h-4 w-4 text-slate-500" />
                <select
                  value={dateRange}
                  onChange={(e) => setDateRange(e.target.value as any)}
                  className="bg-transparent text-sm font-extrabold text-slate-700 outline-none"
                >
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="90d">Last 90 days</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* 3-column layout (Seller Central) */}
        <div className="grid gap-4 lg:grid-cols-[300px_1fr_360px]">
          {/* LEFT SIDEBAR (sticky) */}
          <aside className="space-y-4 lg:sticky lg:top-[76px] lg:self-start">
            <CollapsibleGroup title="Orders" open={openGroupOrders} onToggle={() => setOpenGroupOrders((s) => !s)}>
              <SavedViews
                value={savedView}
                onChange={(v) => {
                  setSavedView(v);
                  // Mirror Seller Central: saved view changes the center table without route changes.
                }}
                counts={{ All: orders.length, Pending: counts.pending, Unshipped: counts.unshipped, Returns: counts.returns }}
              />
              <Divider />
              <SidebarLink label="Pending" badge={String(counts.pending)} icon={Truck} active={savedView === "Pending"} onClick={() => setSavedView("Pending")} />
              <SidebarLink label="Unshipped" badge={String(counts.unshipped)} icon={Package} active={savedView === "Unshipped"} onClick={() => setSavedView("Unshipped")} />
              <SidebarLink label="Returns" badge={String(counts.returns)} icon={ClipboardList} active={savedView === "Returns"} onClick={() => setSavedView("Returns")} />
              <SidebarLink label="All orders" badge={String(orders.length)} icon={FileText} active={savedView === "All"} onClick={() => setSavedView("All")} />
              <div className="mt-2 px-2">
                <button
                  onClick={() => go(ROUTES.orders.list)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                >
                  Open Orders Center <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </CollapsibleGroup>

            <CollapsibleGroup title="Products" open={openGroupProducts} onToggle={() => setOpenGroupProducts((s) => !s)}>
              <SidebarLink label="Add product" icon={Plus} onClick={() => go(ROUTES.products.create)} />
              <SidebarLink label="Manage products" icon={Boxes} onClick={() => go(ROUTES.products.list)} />
              <SidebarLink label="Listing quality" badge={String(counts.suppressed)} icon={Gauge} onClick={() => go(`${ROUTES.tabs.Catalog}?view=quality`)} />
              <SidebarLink label="Suppressed" badge={String(counts.suppressed)} icon={ShieldAlert} onClick={() => go(`${ROUTES.products.list}?status=suppressed`)} />
            </CollapsibleGroup>

            <CollapsibleGroup title="Inventory" open={openGroupInventory} onToggle={() => setOpenGroupInventory((s) => !s)}>
              <SidebarLink label="Manage inventory" icon={Boxes} onClick={() => go(ROUTES.tabs.Inventory)} />
              <SidebarLink label="Low stock" badge={String(counts.lowStock)} icon={AlertTriangle} onClick={() => go(`${ROUTES.tabs.Inventory}?view=low-stock`)} />
              <SidebarLink label="Out of stock" badge={String(counts.outOfStock)} icon={AlertTriangle} onClick={() => go(`${ROUTES.tabs.Inventory}?view=out-of-stock`)} />
            </CollapsibleGroup>

            <CollapsibleGroup title="BNPL" open={openGroupBnpl} onToggle={() => setOpenGroupBnpl((s) => !s)}>
              <SidebarLink label="Applications" icon={ShieldCheck} onClick={() => go(ROUTES.bnpl.list)} />
              <SidebarLink label="New" badge={String(counts.bnplNew)} icon={Megaphone} onClick={() => go(`${ROUTES.bnpl.list}?status=new`)} />
              <SidebarLink label="Pending" badge={String(counts.bnplPending)} icon={ClipboardList} onClick={() => go(`${ROUTES.bnpl.list}?status=pending`)} />
            </CollapsibleGroup>

            <CollapsibleGroup title="Funds" open={openGroupFunds} onToggle={() => setOpenGroupFunds((s) => !s)}>
              <SidebarLink label="Overview" icon={HandCoins} onClick={() => go(ROUTES.funds.list)} />
              <SidebarLink label="Scheduled" badge={String(counts.fundsScheduled)} icon={CreditCard} onClick={() => go(`${ROUTES.funds.list}?status=scheduled`)} />
              <SidebarLink label="Failed" badge={String(counts.fundsFailed)} icon={AlertTriangle} onClick={() => go(`${ROUTES.funds.list}?status=failed`)} />
            </CollapsibleGroup>

            <CollapsibleGroup title="Performance" open={openGroupPerformance} onToggle={() => setOpenGroupPerformance((s) => !s)}>
              <SidebarLink label="Messages" badge={String(counts.unread)} icon={MessageSquare} onClick={() => go(ROUTES.messages)} />
              <SidebarLink label="Feedback" icon={Star} onClick={() => go(`${ROUTES.tabs.Performance}?view=feedback`)} />
              <SidebarLink label="Account health" badge="Good" icon={ShieldCheck} onClick={() => go(`${ROUTES.tabs.Performance}?view=health`)} />
            </CollapsibleGroup>

            {/* KPI mini */}
            <div className="rounded-lg border bg-white">
              <div className="border-b px-4 py-3">
                <div className="text-sm font-extrabold text-slate-900">At a glance</div>
                <div className="mt-0.5 text-xs text-slate-500">Key metrics</div>
              </div>
              <div className="grid gap-0 sm:grid-cols-2">
                {kpis.map((k, i) => (
                  <button
                    key={k.label}
                    onClick={k.onClick}
                    className={cx(
                      "p-4 text-left hover:bg-slate-50",
                      i === 0 ? "border-b sm:border-b-0 sm:border-r" : "",
                      i === 1 ? "border-b sm:border-b-0" : "",
                      i === 2 ? "sm:border-r" : "",
                      "border-slate-200",
                    )}
                    title="Open dashboard"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-slate-500">{k.label}</div>
                        <div className="mt-1 text-lg font-extrabold text-slate-900">{k.value}</div>
                        <div className="mt-1 text-[11px] text-slate-500">{k.hint}</div>
                      </div>
                      <div className="rounded-md bg-slate-50 p-2 ring-1 ring-slate-100">
                        <k.icon className="h-5 w-5 text-slate-800" />
                      </div>
                    </div>

                    {k.label === "KYC" ? (
                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                          <span>Verification</span>
                          <span>{kycPct}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-[#131A22]" style={{ width: `${kycPct}%` }} />
                        </div>
                      </div>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* CENTER: Orders + Coach + Products + Messages */}
          <section className="space-y-4">
            {/* Orders widget: saved views + filters + columns */}
            <div className="rounded-lg border bg-white">
              <div className="border-b px-4 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      Recent Orders{" "}
                      <span className="ml-2 text-xs font-semibold text-slate-500">({filteredOrders.length} shown)</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">Saved views + filters + search</div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2">
                      <Filter className="h-4 w-4 text-slate-500" />
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as any)}
                        className="bg-transparent text-sm font-extrabold text-slate-700 outline-none"
                      >
                        <option value="Any">Any status</option>
                        <option value="Pending">Pending</option>
                        <option value="Unshipped">Unshipped</option>
                        <option value="Shipped">Shipped</option>
                        <option value="Returned">Returned</option>
                      </select>
                    </div>

                    <div className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2">
                      <Filter className="h-4 w-4 text-slate-500" />
                      <select
                        value={channelFilter}
                        onChange={(e) => setChannelFilter(e.target.value as any)}
                        className="bg-transparent text-sm font-extrabold text-slate-700 outline-none"
                      >
                        <option value="Any">Any channel</option>
                        <option value="Zanira">Zanira</option>
                        <option value="Imported">Imported</option>
                      </select>
                    </div>

                    {/* Columns dropdown */}
                    <div className="relative">
                      <button
                        onClick={() => setOpenQuick(false)}
                        className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                      >
                        <Columns className="h-4 w-4" />
                        Columns
                      </button>
                      {/* lightweight “inline columns toggles” (no extra dropdown state) */}
                      <div className="ml-0.5 mt-2 flex flex-wrap gap-2">
                        <ToggleChip label="Customer" on={showColCustomer} setOn={setShowColCustomer} />
                        <ToggleChip label="Items" on={showColItems} setOn={setShowColItems} />
                        <ToggleChip label="Channel" on={showColChannel} setOn={setShowColChannel} />
                      </div>
                    </div>

                    <button
                      className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                      onClick={() => {
                        setSavedView("All");
                        setStatusFilter("Any");
                        setChannelFilter("Any");
                        setQuery("");
                      }}
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </div>

              <div className="px-4 py-4">
                <OrdersTable
                  rows={filteredOrders}
                  showColCustomer={showColCustomer}
                  showColItems={showColItems}
                  showColChannel={showColChannel}
                  onRowClick={(id) => go(ROUTES.orders.view(id))}
                  onQuickAction={(id, action) => {
                    if (action === "view") go(ROUTES.orders.view(id));
                    if (action === "print") go(`${ROUTES.orders.view(id)}?print=1`);
                    if (action === "ship") go(`${ROUTES.orders.view(id)}?action=mark-shipped`);
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-white px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => go(ROUTES.orders.create)}
                    className="inline-flex items-center gap-2 rounded-md bg-[#131A22] px-3 py-2 text-sm font-extrabold text-white hover:bg-[#0f151c]"
                  >
                    <Package className="h-4 w-4" />
                    Create shipment
                  </button>
                  <button
                    onClick={() => go(ROUTES.orders.list)}
                    className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                  >
                    Manage orders <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                    onClick={onExportOrdersCsv}
                  >
                    <Download className="h-4 w-4" />
                    Export
                  </button>
                </div>
              </div>
            </div>

            {/* Selling Coach (powerful + actionable) */}
            <Card
              title="Zanira Selling Coach"
              subtitle="Recommended actions to grow sales and protect your account"
              right={<span className="text-[11px] font-semibold text-slate-500">Last updated: today</span>}
            >
              <div className="grid gap-3 lg:grid-cols-[190px_1fr]">
                <div className="space-y-2">
                  <CoachTab label="Inventory" active onClick={() => go(`${ROUTES.tabs.Inventory}?view=coach`)} />
                  <CoachTab label="Pricing" onClick={() => go(`${ROUTES.tabs.Pricing}?view=coach`)} />
                  <CoachTab label="Growth" onClick={() => go(`${ROUTES.tabs.Reports}?view=growth`)} />
                  <CoachTab label="Advertising" onClick={() => go(ROUTES.tabs.Advertising)} />
                  <CoachTab label="Fulfillment" onClick={() => go(`${ROUTES.orders.list}?view=unshipped`)} />
                </div>

                <div className="rounded-lg border bg-slate-50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">Improve listing quality</div>
                      <div className="mt-1 text-sm text-slate-600">
                        Complete attributes, add photos, and optimize titles to increase conversion.
                      </div>
                    </div>
                    <div className="rounded-md bg-white p-2 ring-1 ring-slate-200">
                      <Gauge className="h-5 w-5 text-slate-900" />
                    </div>
                  </div>

                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    <CoachAction
                      title="Fix 4 listings"
                      desc="Missing attributes"
                      pill="High"
                      onFix={() => go(`${ROUTES.products.list}?fix=attributes`)}
                      onSnooze={() => go(`${ROUTES.tabs.Catalog}?snooze=attributes`)}
                      onDismiss={() => go(`${ROUTES.tabs.Catalog}?dismiss=attributes`)}
                    />
                    <CoachAction
                      title="Adjust pricing"
                      desc="2 items above market"
                      pill="Medium"
                      onFix={() => go(`${ROUTES.tabs.Pricing}?view=pricing-alerts`)}
                      onSnooze={() => go(`${ROUTES.tabs.Pricing}?snooze=pricing`)}
                      onDismiss={() => go(`${ROUTES.tabs.Pricing}?dismiss=pricing`)}
                    />
                    <CoachAction
                      title="Restock soon"
                      desc="3 SKUs low inventory"
                      pill="High"
                      onFix={() => go(`${ROUTES.tabs.Inventory}?view=low-stock`)}
                      onSnooze={() => go(`${ROUTES.tabs.Inventory}?snooze=restock`)}
                      onDismiss={() => go(`${ROUTES.tabs.Inventory}?dismiss=restock`)}
                    />
                    <CoachAction
                      title="Reply messages"
                      desc={`${counts.unread} unread`}
                      pill={counts.unread > 0 ? "High" : "Low"}
                      onFix={() => go(ROUTES.messages)}
                      onSnooze={() => go(`${ROUTES.messages}?snooze=1`)}
                      onDismiss={() => go(`${ROUTES.messages}?dismiss=1`)}
                    />
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      onClick={() => go(`${ROUTES.tabs.Reports}?view=recommendations`)}
                      className="rounded-md bg-[#131A22] px-3 py-2 text-sm font-extrabold text-white hover:bg-[#0f151c]"
                    >
                      View recommendations
                    </button>
                    <button
                      onClick={() => go(`${ROUTES.tabs.Performance}?view=preferences`)}
                      className="rounded-md border bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Set preferences
                    </button>
                  </div>
                </div>
              </div>
            </Card>

            {/* Products widget */}
            <div className="rounded-lg border bg-white">
              <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
                <div>
                  <div className="text-sm font-extrabold text-slate-900">Manage products</div>
                  <div className="mt-0.5 text-xs text-slate-500">Recent updates and inventory status</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={onExportProductsCsv}
                    className="inline-flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Export
                  </button>
                  <button
                    onClick={() => go(ROUTES.products.create)}
                    className="inline-flex items-center gap-2 rounded-md bg-[#FF9900] px-3 py-2 text-sm font-extrabold text-[#111827] hover:bg-[#f2a63b]"
                  >
                    <Plus className="h-4 w-4" />
                    Add product
                  </button>
                </div>
              </div>
              <div className="px-4 py-4">
                <ProductsTable rows={products} onRowClick={(id) => go(ROUTES.products.view(id))} />
                <div className="mt-3">
                  <button onClick={() => go(ROUTES.products.list)} className="text-xs font-extrabold text-slate-700 hover:underline">
                    Open Products Center
                  </button>
                </div>
              </div>
            </div>

            {/* Messages widget */}
            <div className="rounded-lg border bg-white">
              <div className="border-b px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      Messages{" "}
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-extrabold text-slate-700">
                        {counts.unread} unread
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">Buyer questions, support, and updates</div>
                  </div>
                  <button onClick={() => go(ROUTES.messages)} className="text-xs font-extrabold text-slate-700 hover:underline">
                    View all
                  </button>
                </div>
              </div>

              <div className="px-4 py-3">
                <MessagesList
                  rows={messages}
                  onOpen={(id) => go(`${ROUTES.messages}?thread=${encodeURIComponent(id)}`)}
                  onReply={(id) => go(`${ROUTES.messages}?compose=1&replyTo=${encodeURIComponent(id)}`)}
                />
              </div>
            </div>
          </section>

          {/* RIGHT: Alerts + Funds + BNPL + Account + News */}
          <aside className="space-y-4">
            {/* Alerts */}
            <div className="rounded-lg border bg-white">
              <div className="border-b px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">Alerts</div>
                    <div className="mt-0.5 text-xs text-slate-500">Risks & important notices</div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-extrabold text-slate-700">
                    {Number(counts.lowStock > 0) + Number(!me.kycReady) + Number(counts.unshipped > 0)}
                  </span>
                </div>
              </div>

              <div className="space-y-2 px-4 py-4">
                <AlertRow
                  title="Fulfillment risk"
                  desc={`${counts.unshipped} unshipped orders. Ship within 24h to protect rating.`}
                  tone={counts.unshipped > 0 ? "warn" : "good"}
                  onClick={() => go(`${ROUTES.orders.list}?view=unshipped`)}
                />
                <AlertRow
                  title="Inventory"
                  desc={`${counts.lowStock} low stock • ${counts.outOfStock} out of stock.`}
                  tone={counts.lowStock + counts.outOfStock > 0 ? "info" : "good"}
                  onClick={() => go(`${ROUTES.tabs.Inventory}?view=stock`)}
                />
                <AlertRow
                  title="Funds verification"
                  desc={me.kycReady ? "All good." : "Complete KYC to enable full funds access."}
                  tone={me.kycReady ? "good" : "warn"}
                  onClick={() => go(`${ROUTES.tabs.Performance}?view=kyc`)}
                />
              </div>
            </div>

            {/* Funds */}
            <div className="rounded-lg border bg-white">
              <div className="border-b px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">Funds</div>
                    <div className="mt-0.5 text-xs text-slate-500">Schedule, history, and issues</div>
                  </div>
                  <button onClick={() => go(ROUTES.funds.list)} className="text-xs font-extrabold text-slate-700 hover:underline">
                    View all
                  </button>
                </div>
              </div>

              <div className="px-4 py-4">
                <FundsTable rows={funds} onRowClick={(id) => go(ROUTES.funds.view(id))} />
              </div>
            </div>

            {/* BNPL */}
            <div className="rounded-lg border bg-white">
              <div className="border-b px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">BNPL</div>
                    <div className="mt-0.5 text-xs text-slate-500">New and pending applications</div>
                  </div>
                  <button onClick={() => go(ROUTES.bnpl.list)} className="text-xs font-extrabold text-slate-700 hover:underline">
                    View all
                  </button>
                </div>
              </div>

              <div className="px-4 py-4">
                <BnplTable rows={bnpl} onRowClick={(id) => go(ROUTES.bnpl.view(id))} />
              </div>
            </div>

            {/* Account shortcuts */}
            <div className="rounded-lg border bg-white">
              <div className="border-b px-4 py-3">
                <div className="text-sm font-extrabold text-slate-900">Account</div>
                <div className="mt-0.5 text-xs text-slate-500">Settings & security</div>
              </div>

              <div className="space-y-2 px-4 py-4">
                <RightLink icon={LayoutGrid} label="Vendor Dashboard" onClick={() => go(ROUTES.home)} />
                <RightLink icon={Store} label="Store settings" onClick={() => go(ROUTES.storeSettings)} />
                <RightLink icon={CreditCard} label="Funds" onClick={() => go(ROUTES.funds.list)} />
                <RightLink icon={ShieldCheck} label="Login & security" onClick={() => go(ROUTES.accountSecurity)} />
                <RightLink icon={Settings} label="User permissions" onClick={() => go(ROUTES.accountPermissions)} />
                <div className="border-t pt-2">
                  <button
                    onClick={() => go("/logout")}
                    className="w-full rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
                  >
                    Logout
                  </button>
                </div>
              </div>
            </div>

            {/* News */}
            <Card
              title="News"
              subtitle="Latest updates and announcements"
              right={
                <button onClick={() => go(`${ROUTES.tabs.Reports}?view=news`)} className="text-xs font-extrabold text-slate-700 hover:underline">
                  See all
                </button>
              }
            >
              <div className="space-y-2">
                <NewsRow
                  title="Premium Shipping eligibility requirements"
                  date="Aug 14"
                  icon={Megaphone}
                  onClick={() => go(`${ROUTES.tabs.Performance}?view=shipping`)}
                />
                <NewsRow
                  title="Policy updates: restricted items reminder"
                  date="Aug 2"
                  icon={ShieldCheck}
                  onClick={() => go(`${ROUTES.tabs.Performance}?view=policy`)}
                />
                <NewsRow
                  title="New reporting templates available"
                  date="Jul 28"
                  icon={FileText}
                  onClick={() => go(`${ROUTES.tabs.Reports}?view=templates`)}
                />
              </div>
            </Card>
          </aside>
        </div>
      </main>
    </div>
  );
}

/* --------------------------------- UI atoms --------------------------------- */

function TopIcon({ icon: Icon, label, onClick }: { icon: any; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center justify-center rounded-md p-2 text-white/90 hover:bg-white/10"
      aria-label={label}
      title={label}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}

function Dropdown({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cx("absolute z-50 rounded-md border bg-white shadow-xl ring-1 ring-black/5", className)}>
      {children}
    </div>
  );
}

function DropdownItem({
  icon: Icon,
  label,
  tone = "base",
  onClick,
}: {
  icon?: any;
  label: string;
  tone?: "base" | "danger";
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold",
        tone === "danger" ? "text-rose-700 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-50",
      )}
    >
      {Icon ? <Icon className="h-4 w-4 text-slate-500" /> : null}
      <span className="text-left">{label}</span>
    </button>
  );
}

function Card({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-white">
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div>
          <div className="text-sm font-extrabold text-slate-900">{title}</div>
          {subtitle ? <div className="mt-0.5 text-xs text-slate-500">{subtitle}</div> : null}
        </div>
        {right ? <div className="pt-0.5">{right}</div> : null}
      </div>
      <div className="px-4 py-4">{children}</div>
    </div>
  );
}

function Divider() {
  return <div className="my-2 border-t" />;
}

function CollapsibleGroup({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-white">
      <button onClick={onToggle} className="flex w-full items-center justify-between border-b px-4 py-3 text-left">
        <div className="text-sm font-extrabold text-slate-900">{title}</div>
        <ChevronDown className={cx("h-4 w-4 text-slate-500 transition-transform", open && "rotate-180")} />
      </button>
      {open ? <div className="px-2 py-2">{children}</div> : null}
    </div>
  );
}

function SidebarLink({
  label,
  badge,
  icon: Icon,
  onClick,
  active,
}: {
  label: string;
  badge?: string;
  icon: any;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex w-full items-center justify-between rounded-md px-3 py-2 text-sm font-semibold hover:bg-slate-50",
        active ? "bg-slate-50 text-slate-900" : "text-slate-700",
      )}
    >
      <span className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-slate-500" />
        {label}
      </span>
      {badge != null ? (
        <span className="min-w-7 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-extrabold text-slate-700">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

function RightLink({ icon: Icon, label, onClick }: { icon: any; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-md border bg-white px-3 py-2 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
    >
      <span className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-slate-500" />
        {label}
      </span>
      <ChevronRight className="h-4 w-4 text-slate-400" />
    </button>
  );
}

function Breadcrumb({ items }: { items: Array<{ label: string; href?: string }> }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
      {items.map((it, i) => (
        <span key={`${it.label}-${i}`} className="inline-flex items-center gap-2">
          {it.href ? (
            <button onClick={() => (window.location.href = it.href!)} className="hover:underline">
              {it.label}
            </button>
          ) : (
            <span className={i === items.length - 1 ? "text-slate-700" : ""}>{it.label}</span>
          )}
          {i !== items.length - 1 ? <ChevronRight className="h-3.5 w-3.5 text-slate-400" /> : null}
        </span>
      ))}
    </div>
  );
}

function SavedViews({
  value,
  onChange,
  counts,
}: {
  value: SavedOrderView;
  onChange: (v: SavedOrderView) => void;
  counts: Record<SavedOrderView, number>;
}) {
  const items: Array<{ v: SavedOrderView; label: string }> = [
    { v: "All", label: "All" },
    { v: "Pending", label: "Pending" },
    { v: "Unshipped", label: "Unshipped" },
    { v: "Returns", label: "Returns" },
  ];

  return (
    <div className="px-2">
      <div className="flex items-center justify-between px-2 py-1">
        <div className="text-xs font-extrabold text-slate-700">Saved views</div>
        <div className="text-[11px] text-slate-500">Quick filters</div>
      </div>

      <div className="flex flex-wrap gap-2 px-2 py-2">
        {items.map((it) => (
          <button
            key={it.v}
            onClick={() => onChange(it.v)}
            className={cx(
              "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-extrabold",
              value === it.v ? "border-[#131A22] bg-[#131A22] text-white" : "bg-white text-slate-700 hover:bg-slate-50",
            )}
          >
            {it.label}
            <span className={value === it.v ? "text-white/80" : "text-slate-500"}>{counts[it.v]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ToggleChip({ label, on, setOn }: { label: string; on: boolean; setOn: (v: boolean) => void }) {
  return (
    <button
      onClick={() => setOn(!on)}
      className={cx(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-extrabold",
        on ? "border-[#131A22] bg-[#131A22] text-white" : "bg-white text-slate-700 hover:bg-slate-50",
      )}
      title="Toggle column"
    >
      {label}
      <span className={on ? "text-white/80" : "text-slate-400"}>{on ? "On" : "Off"}</span>
    </button>
  );
}

function CoachTab({ label, active, onClick }: { label: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex w-full items-center justify-between rounded-md border px-3 py-2 text-sm font-extrabold",
        active ? "border-[#131A22] bg-[#131A22] text-white" : "bg-white text-slate-700 hover:bg-slate-50",
      )}
    >
      {label}
      <ChevronRight className="h-4 w-4" />
    </button>
  );
}

function CoachAction({
  title,
  desc,
  pill,
  onFix,
  onSnooze,
  onDismiss,
}: {
  title: string;
  desc: string;
  pill: "High" | "Medium" | "Low";
  onFix: () => void;
  onSnooze: () => void;
  onDismiss: () => void;
}) {
  const pillCls =
    pill === "High"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : pill === "Medium"
      ? "bg-amber-50 text-amber-800 border-amber-200"
      : "bg-emerald-50 text-emerald-800 border-emerald-200";

  return (
    <div className="rounded-md border bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-slate-900">{title}</div>
          <div className="mt-0.5 text-xs text-slate-500">{desc}</div>
        </div>
        <span className={cx("rounded-full border px-2 py-0.5 text-[11px] font-extrabold", pillCls)}>{pill}</span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={onFix}
          className="rounded-md bg-[#131A22] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#0f151c]"
        >
          Fix now
        </button>
        <button onClick={onSnooze} className="rounded-md border bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700 hover:bg-slate-50">
          Snooze
        </button>
        <button onClick={onDismiss} className="rounded-md border bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700 hover:bg-slate-50">
          Dismiss
        </button>
      </div>
    </div>
  );
}

function AlertRow({
  title,
  desc,
  tone,
  onClick,
}: {
  title: string;
  desc: string;
  tone: "warn" | "info" | "good";
  onClick: () => void;
}) {
  const pill =
    tone === "warn"
      ? "bg-amber-50 text-amber-800 border-amber-200"
      : tone === "good"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : "bg-sky-50 text-sky-800 border-sky-200";

  const icon =
    tone === "warn" ? (
      <AlertTriangle className="h-4 w-4 text-amber-700" />
    ) : tone === "good" ? (
      <BadgeCheck className="h-4 w-4 text-emerald-700" />
    ) : (
      <ShieldCheck className="h-4 w-4 text-sky-700" />
    );

  return (
    <button onClick={onClick} className="w-full rounded-md border bg-white p-3 text-left hover:bg-slate-50">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-md bg-slate-50 p-2 ring-1 ring-slate-100">{icon}</div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900">{title}</div>
            <div className="mt-0.5 text-sm text-slate-600">{desc}</div>
          </div>
        </div>
        <span className={cx("rounded-full border px-2 py-0.5 text-[11px] font-extrabold", pill)}>{tone.toUpperCase()}</span>
      </div>
    </button>
  );
}

function NewsRow({
  title,
  date,
  icon: Icon,
  onClick,
}: {
  title: string;
  date: string;
  icon: any;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-start justify-between gap-3 rounded-md border bg-white p-3 text-left hover:bg-slate-50"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md bg-slate-50 p-2 ring-1 ring-slate-100">
          <Icon className="h-4 w-4 text-slate-700" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-slate-900">{title}</div>
          <div className="mt-0.5 text-xs text-slate-500">Read the latest update</div>
        </div>
      </div>
      <div className="text-xs font-semibold text-slate-500">{date}</div>
    </button>
  );
}

/* --------------------------------- Pills --------------------------------- */

function StatusPill(status: OrderStatus) {
  const cls =
    status === "Pending"
      ? "bg-amber-50 text-amber-800 border-amber-200"
      : status === "Unshipped"
      ? "bg-sky-50 text-sky-800 border-sky-200"
      : status === "Returned"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-emerald-50 text-emerald-800 border-emerald-200";

  return (
    <span className={cx("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold", cls)}>
      {status.toUpperCase()}
    </span>
  );
}

function FundsPill(status: FundsRow["status"]) {
  const cls =
    status === "Scheduled"
      ? "bg-sky-50 text-sky-800 border-sky-200"
      : status === "Failed"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-emerald-50 text-emerald-800 border-emerald-200";

  return (
    <span className={cx("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold", cls)}>
      {status.toUpperCase()}
    </span>
  );
}

function BnplPill(status: BnplRow["status"]) {
  const cls =
    status === "New"
      ? "bg-sky-50 text-sky-800 border-sky-200"
      : status === "Pending"
      ? "bg-amber-50 text-amber-800 border-amber-200"
      : status === "Rejected"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-emerald-50 text-emerald-800 border-emerald-200";

  return (
    <span className={cx("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold", cls)}>
      {status.toUpperCase()}
    </span>
  );
}

function ProductPill(status: ProductRow["status"]) {
  const cls =
    status === "Active"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : status === "Draft"
      ? "bg-slate-50 text-slate-700 border-slate-200"
      : "bg-rose-50 text-rose-700 border-rose-200";

  return (
    <span className={cx("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold", cls)}>
      {status.toUpperCase()}
    </span>
  );
}

/* --------------------------------- Tables --------------------------------- */

const OrdersTable = memo(function OrdersTable({
  rows,
  onRowClick,
  onQuickAction,
  showColCustomer,
  showColItems,
  showColChannel,
}: {
  rows: OrderRow[];
  onRowClick: (id: string) => void;
  onQuickAction: (id: string, action: "view" | "print" | "ship") => void;
  showColCustomer: boolean;
  showColItems: boolean;
  showColChannel: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-md border">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50">
            <tr className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
              <th className="px-3 py-2">Order</th>
              <th className="px-3 py-2">Date</th>
              {showColCustomer ? <th className="px-3 py-2">Customer</th> : null}
              {showColItems ? <th className="px-3 py-2">Items</th> : null}
              <th className="px-3 py-2">Total</th>
              <th className="px-3 py-2">Status</th>
              {showColChannel ? <th className="px-3 py-2">Channel</th> : null}
              <th className="px-3 py-2">Actions</th>
            </tr>
          </thead>

          <tbody className="divide-y bg-white">
            {rows.length === 0 ? (
              <tr>
                <td className="px-3 py-6 text-center text-sm text-slate-600" colSpan={8}>
                  No results. Try changing filters.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr
                  key={r.id}
                  className="group cursor-pointer hover:bg-slate-50"
                  onClick={() => onRowClick(r.id)}
                  onKeyDown={(e) => rowKeyHandler(e, () => onRowClick(r.id))}
                  role="button"
                  tabIndex={0}
                >
                  <td className="px-3 py-2 font-extrabold text-slate-900">{r.id}</td>
                  <td className="px-3 py-2 text-slate-700">{formatDateShort(r.date)}</td>
                  {showColCustomer ? <td className="px-3 py-2 text-slate-700">{r.customer}</td> : null}
                  {showColItems ? <td className="px-3 py-2 text-slate-700">{r.items}</td> : null}
                  <td className="px-3 py-2 font-bold text-slate-900">{r.totalXof.toLocaleString()} XOF</td>
                  <td className="px-3 py-2">{StatusPill(r.status)}</td>
                  {showColChannel ? <td className="px-3 py-2 text-slate-700">{r.channel}</td> : null}
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => onQuickAction(r.id, "view")}
                        className="inline-flex items-center gap-1 rounded-md border bg-white px-2 py-1 text-xs font-extrabold text-slate-700 hover:bg-slate-50"
                      >
                        View <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onQuickAction(r.id, "print")}
                        className="hidden items-center gap-1 rounded-md border bg-white px-2 py-1 text-xs font-extrabold text-slate-700 hover:bg-slate-50 group-hover:inline-flex"
                      >
                        Print
                      </button>
                      <button
                        onClick={() => onQuickAction(r.id, "ship")}
                        className="hidden items-center gap-1 rounded-md border bg-white px-2 py-1 text-xs font-extrabold text-slate-700 hover:bg-slate-50 group-hover:inline-flex"
                      >
                        Mark shipped
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-2 border-t bg-white px-3 py-2">
        <div className="text-xs text-slate-500">
          Showing <span className="font-bold text-slate-700">{rows.length}</span> orders
        </div>
        <div className="flex items-center gap-2">
          <button className="rounded-md border bg-white px-2 py-1 text-xs font-extrabold text-slate-700 hover:bg-slate-50">
            Prev
          </button>
          <button className="rounded-md border bg-white px-2 py-1 text-xs font-extrabold text-slate-700 hover:bg-slate-50">
            Next
          </button>
        </div>
      </div>
    </div>
  );
});

const ProductsTable = memo(function ProductsTable({
  rows,
  onRowClick,
}: {
  rows: ProductRow[];
  onRowClick: (id: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-md border">
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50">
            <tr className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">SKU</th>
              <th className="px-3 py-2">Price</th>
              <th className="px-3 py-2">Stock</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y bg-white">
            {rows.map((p) => (
              <tr
                key={p.id}
                className="cursor-pointer hover:bg-slate-50"
                onClick={() => onRowClick(p.id)}
                onKeyDown={(e) => rowKeyHandler(e, () => onRowClick(p.id))}
                role="button"
                tabIndex={0}
              >
                <td className="px-3 py-2">
                  <div className="font-extrabold text-slate-900">{p.title}</div>
                  <div className="text-[11px] text-slate-500">{p.id}</div>
                </td>
                <td className="px-3 py-2 text-slate-700">{p.sku}</td>
                <td className="px-3 py-2 font-bold text-slate-900">{p.priceXof.toLocaleString()} XOF</td>
                <td className="px-3 py-2 text-slate-700">
                  <span className={cx(p.stock === 0 ? "text-rose-700 font-extrabold" : p.stock <= 5 ? "text-amber-800 font-extrabold" : "")}>
                    {p.stock}
                  </span>
                </td>
                <td className="px-3 py-2">{ProductPill(p.status)}</td>
                <td className="px-3 py-2 text-slate-700">{formatDateShort(p.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});

const MessagesList = memo(function MessagesList({
  rows,
  onOpen,
  onReply,
}: {
  rows: MessageRow[];
  onOpen: (id: string) => void;
  onReply: (id: string) => void;
}) {
  return (
    <div className="space-y-2">
      {rows.map((m) => (
        <button
          key={m.id}
          onClick={() => onOpen(m.id)}
          className={cx(
            "w-full rounded-md border bg-white p-3 text-left hover:bg-slate-50",
            m.unread && "ring-1 ring-[#FF9900]/30",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="text-xs font-extrabold text-slate-900">{m.from}</div>
                {m.unread ? (
                  <span className="rounded-full bg-[#FF9900]/15 px-2 py-0.5 text-[11px] font-extrabold text-[#8a4b00]">
                    UNREAD
                  </span>
                ) : null}
              </div>
              <div className="mt-1 truncate text-sm font-semibold text-slate-700">{m.subject}</div>
            </div>

            <div className="text-right">
              <div className="text-xs font-semibold text-slate-500">{formatDateShort(m.time)}</div>
              <div className="text-[11px] text-slate-500">{formatTimeShort(m.time)}</div>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onReply(m.id);
              }}
              className="rounded-md bg-[#131A22] px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#0f151c]"
            >
              Reply
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpen(m.id);
              }}
              className="rounded-md border bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700 hover:bg-slate-50"
            >
              Open thread
            </button>
          </div>
        </button>
      ))}
    </div>
  );
});

const FundsTable = memo(function FundsTable({
  rows,
  onRowClick,
}: {
  rows: FundsRow[];
  onRowClick: (id: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-md border">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-slate-50">
          <tr className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
            <th className="px-3 py-2">Date</th>
            <th className="px-3 py-2">Method</th>
            <th className="px-3 py-2">Amount</th>
            <th className="px-3 py-2">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y bg-white">
          {rows.map((p) => (
            <tr
              key={p.id}
              onClick={() => onRowClick(p.id)}
              onKeyDown={(e) => rowKeyHandler(e, () => onRowClick(p.id))}
              className="cursor-pointer hover:bg-slate-50"
              role="button"
              tabIndex={0}
            >
              <td className="px-3 py-2 text-slate-700">{formatDateShort(p.date)}</td>
              <td className="px-3 py-2 text-slate-700">{p.method}</td>
              <td className="px-3 py-2 font-bold text-slate-900">{p.amountXof.toLocaleString()} XOF</td>
              <td className="px-3 py-2">{FundsPill(p.status)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});

const BnplTable = memo(function BnplTable({
  rows,
  onRowClick,
}: {
  rows: BnplRow[];
  onRowClick: (id: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-md border">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-slate-50">
          <tr className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
            <th className="px-3 py-2">Applicant</th>
            <th className="px-3 py-2">Amount</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Created</th>
          </tr>
        </thead>
        <tbody className="divide-y bg-white">
          {rows.map((b) => (
            <tr
              key={b.id}
              onClick={() => onRowClick(b.id)}
              onKeyDown={(e) => rowKeyHandler(e, () => onRowClick(b.id))}
              className="cursor-pointer hover:bg-slate-50"
              role="button"
              tabIndex={0}
            >
              <td className="px-3 py-2">
                <div className="font-extrabold text-slate-900">{b.applicant}</div>
                <div className="text-[11px] text-slate-500">{b.id}</div>
              </td>
              <td className="px-3 py-2 font-bold text-slate-900">{b.amountXof.toLocaleString()} XOF</td>
              <td className="px-3 py-2">{BnplPill(b.status)}</td>
              <td className="px-3 py-2 text-slate-700">{formatDateShort(b.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
});
