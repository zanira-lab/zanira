"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Menu,
  Search,
  ChevronDown,
  MapPin,
  Globe,
  ShoppingCart,
  User,
  Flame,
  Star,
  Tags,
  Package,
  Wallet,
  CreditCard,
  HelpCircle,
  Store,
  Laptop,
  Shirt,
  Smartphone,
  Heart,
  Gift,
  Home,
  BookOpen,
  Baby,
  Dumbbell,
  Car,
  Copy,
} from "lucide-react";

type CustomerNavbarProps = {
  userName?: string;
  cartCount?: number;

  lang?: "EN" | "FR";
  onLangChange?: (lang: "EN" | "FR") => void;

  categories?: Array<{ id: string; label: string }>;
  defaultCategoryId?: string;
  onSearch?: (query: string, categoryId: string) => void;

  meEndpoint?: string;
  walletEndpoint?: string;
  geoReverseEndpoint?: string;
  timezone?: string;
};

type SourceKey = "amazon" | "shein" | "walmart" | "unknown";

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function Badge({ n }: { n?: number }) {
  if (!n || n <= 0) return null;
  const txt = n > 99 ? "99+" : String(n);
  return (
    <span className="absolute -top-2 left-4 min-w-[20px] h-[20px] px-1 rounded-full bg-orange-500 text-white text-[12px] font-extrabold grid place-items-center shadow">
      {txt}
    </span>
  );
}

function useOutsideClick<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!ref.current) return;
      if (!ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);
  return ref;
}

type DrawerSection = {
  title: string;
  items: Array<{ label: string; href: string; icon?: React.ReactNode }>;
};

function formatMoney(amountMajor: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amountMajor);
  } catch {
    return `${amountMajor.toFixed(2)} ${currency}`;
  }
}

/**
 * ✅ Correct timezone greeting:
 * We DO NOT construct a Date string (browser would interpret it in local tz).
 * We instead read the hour directly in that timezone using Intl + timeZone.
 */
function greetingFromHour(h: number) {
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  if (h >= 17 && h < 22) return "Good evening";
  return "Hello";
}

function getHourInTimezone(tz?: string) {
  if (!tz) return new Date().getHours();
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const hourStr = parts.find((p) => p.type === "hour")?.value;
    const hour = hourStr ? Number(hourStr) : NaN;
    return Number.isFinite(hour) ? hour : new Date().getHours();
  } catch {
    return new Date().getHours();
  }
}

function timeGreeting(tz?: string) {
  return greetingFromHour(getHourInTimezone(tz));
}

function detectSourceFromUrl(url: string): SourceKey {
  const raw = url.trim();
  if (!raw) return "unknown";
  const s = raw.toLowerCase();
  const normalized = s.startsWith("http") ? s : `https://${s}`;

  try {
    const u = new URL(normalized);
    const host = u.hostname.replace(/^www\./, "");
    if (host.includes("amazon.")) return "amazon";
    if (host.includes("shein.")) return "shein";
    if (host.includes("walmart.")) return "walmart";
    return "unknown";
  } catch {
    if (s.includes("amazon.")) return "amazon";
    if (s.includes("shein.")) return "shein";
    if (s.includes("walmart.")) return "walmart";
    return "unknown";
  }
}

function SourceBadge({ src }: { src: SourceKey }) {
  if (src === "unknown") return null;

  const map: Record<Exclude<SourceKey, "unknown">, { label: string; cls: string }> = {
    amazon: { label: "Amazon", cls: "bg-orange-500/15 text-orange-200 border-orange-400/30" },
    shein: { label: "Shein", cls: "bg-pink-500/15 text-pink-200 border-pink-400/30" },
    walmart: { label: "Walmart", cls: "bg-blue-500/15 text-blue-200 border-blue-400/30" },
  };

  const { label, cls } = map[src as Exclude<SourceKey, "unknown">];
  return (
    <span
      className={cn(
        "hidden lg:inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-extrabold border",
        cls
      )}
    >
      {label} link detected
    </span>
  );
}

export default function CustomerNavbar({
  userName = "Customer",
  cartCount = 0,
  lang = "EN",
  onLangChange,

  categories = [
    { id: "all", label: "All" },
    { id: "imports", label: "Import Link" },
    { id: "deals", label: "Deals" },
    { id: "electronics", label: "Electronics" },
    { id: "fashion", label: "Fashion" },
    { id: "home", label: "Home" },
    { id: "beauty", label: "Beauty" },
    { id: "baby", label: "Baby" },
    { id: "sports", label: "Sports" },
    { id: "auto", label: "Auto" },
  ],
  defaultCategoryId = "all",
  onSearch,

  meEndpoint = "/api/customer/me",
  walletEndpoint,
  geoReverseEndpoint = "/api/geo/reverse",
  timezone,
}: CustomerNavbarProps) {
  // realtime user / wallet / geo
  const [rtName, setRtName] = useState(userName);
  const [walletAmount, setWalletAmount] = useState<number | null>(null);
  const [walletCurrency, setWalletCurrency] = useState("USD");

  const [deliverToLine1, setDeliverToLine1] = useState("Deliver to");
  const [deliverToLine2, setDeliverToLine2] = useState("Your location");
  const [tz, setTz] = useState<string | undefined>(timezone);

  // ✅ greeting now always based on tz (from geo endpoint)
  const [greet, setGreet] = useState(() => timeGreeting(timezone));
  const greetingLine = useMemo(() => `${greet}, ${rtName}`, [greet, rtName]);

  // Row 1 search
  const [query, setQuery] = useState("");
  const [catOpen, setCatOpen] = useState(false);
  const [categoryId, setCategoryId] = useState(defaultCategoryId);

  // Row 2 quick import (ALWAYS VISIBLE)
  const [quickLink, setQuickLink] = useState("");
  const [detected, setDetected] = useState<SourceKey>("unknown");
  const [copied, setCopied] = useState(false);
  const [howOpen, setHowOpen] = useState(false);

  // menus
  const [langOpen, setLangOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const catRef = useOutsideClick<HTMLDivElement>(() => setCatOpen(false));
  const langRef = useOutsideClick<HTMLDivElement>(() => setLangOpen(false));
  const acctRef = useOutsideClick<HTMLDivElement>(() => setAcctOpen(false));

  const selectedCategoryLabel = categories.find((c) => c.id === categoryId)?.label ?? "All";
  const container = "mx-auto max-w-[1300px] px-3";

  function submitSearch(e?: React.FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;

    if (onSearch) onSearch(q, categoryId);
    else window.location.href = `/search?q=${encodeURIComponent(q)}&cat=${encodeURIComponent(categoryId)}`;
  }

  function goImportFromQuickLink() {
    const u = quickLink.trim();
    if (!u) return;
    window.location.href = `/import?url=${encodeURIComponent(u)}`;
  }

  useEffect(() => {
    setDetected(detectSourceFromUrl(quickLink));
  }, [quickLink]);

  async function copyToClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {}
  }

  // ✅ update greeting immediately when timezone changes + refresh every minute
  useEffect(() => {
    const tick = () => setGreet(timeGreeting(tz));
    tick();
    const t = window.setInterval(tick, 60_000);
    return () => window.clearInterval(t);
  }, [tz]);

  // ✅ keep “Deliver to {name}” always synced with rtName
  useEffect(() => {
    setDeliverToLine1(`Deliver to ${rtName}`);
  }, [rtName]);

  // load user/wallet
  useEffect(() => {
    let mounted = true;

    async function loadMe() {
      try {
        const res = await fetch(meEndpoint, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!mounted || !data) return;

        const name = data?.name ?? data?.customer?.name ?? data?.user?.name ?? data?.profile?.name;
        if (typeof name === "string" && name.trim()) setRtName(name.trim());

        const bal = data?.wallet?.balance ?? data?.walletBalance ?? data?.balance ?? data?.wallet_amount;
        const cur = data?.wallet?.currency ?? data?.walletCurrency ?? data?.currency ?? data?.wallet_currency;

        if (typeof bal === "number") setWalletAmount(bal);
        if (typeof cur === "string" && cur.trim()) setWalletCurrency(cur.trim().toUpperCase());
      } catch {}
    }

    async function loadWalletFallback() {
      if (!walletEndpoint) return;
      try {
        const res = await fetch(walletEndpoint, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!mounted || !data) return;

        const bal = data?.balance ?? data?.amount ?? data?.walletBalance;
        const cur = data?.currency ?? data?.walletCurrency;

        if (typeof bal === "number") setWalletAmount(bal);
        if (typeof cur === "string" && cur.trim()) setWalletCurrency(cur.trim().toUpperCase());
      } catch {}
    }

    loadMe();
    loadWalletFallback();

    const t = window.setInterval(() => {
      loadMe();
      loadWalletFallback();
    }, 15_000);

    return () => {
      mounted = false;
      window.clearInterval(t);
    };
  }, [meEndpoint, walletEndpoint]);

  // deliver-to from geo (also sets timezone from API)
  useEffect(() => {
    let cancelled = false;

    async function reverseGeocode(lat: number, lon: number) {
      try {
        const res = await fetch(
          `${geoReverseEndpoint}?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
          { credentials: "include" }
        );
        if (!res.ok) throw new Error("reverse failed");
        const data = await res.json().catch(() => null);
        if (cancelled || !data) return;

        // ✅ accept multiple possible field names
        const tzFromApi = data?.timezone ?? data?.timeZone ?? data?.tz;
        if (typeof tzFromApi === "string" && tzFromApi.trim()) setTz(tzFromApi.trim());

        const line2 =
          data?.line2 ??
          data?.display ??
          data?.formatted ??
          [data?.city, data?.state, data?.zip || data?.postcode].filter(Boolean).join(" ");

        setDeliverToLine2(line2 && typeof line2 === "string" ? line2 : `${lat.toFixed(3)}, ${lon.toFixed(3)}`);
      } catch {
        if (cancelled) return;
        setDeliverToLine2("Enable location");
      }
    }

    if (!navigator.geolocation) {
      setDeliverToLine2("Location unavailable");
      return;
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled) return;
        reverseGeocode(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        if (cancelled) return;
        setDeliverToLine2("Enable location");
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 }
    );

    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(id);
    };
  }, [geoReverseEndpoint]);

  const drawerSections: DrawerSection[] = [
    {
      title: "Trending",
      items: [
        { label: "Top Deals", href: "/deals", icon: <Flame size={18} /> },
        { label: "New Arrivals", href: "/new", icon: <Star size={18} /> },
        { label: "Gift Ideas", href: "/gifts", icon: <Gift size={18} /> },
      ],
    },
    {
      title: "Shop by Category",
      items: [
        { label: "Electronics", href: "/categories/electronics", icon: <Laptop size={18} /> },
        { label: "Phones", href: "/categories/phones", icon: <Smartphone size={18} /> },
        { label: "Fashion", href: "/categories/fashion", icon: <Shirt size={18} /> },
        { label: "Home", href: "/categories/home", icon: <Home size={18} /> },
        { label: "Beauty", href: "/categories/beauty", icon: <Heart size={18} /> },
        { label: "Baby", href: "/categories/baby", icon: <Baby size={18} /> },
        { label: "Sports", href: "/categories/sports", icon: <Dumbbell size={18} /> },
        { label: "Auto", href: "/categories/auto", icon: <Car size={18} /> },
        { label: "Books", href: "/categories/books", icon: <BookOpen size={18} /> },
      ],
    },
    {
      title: "Zanira",
      items: [
        { label: "Import Link", href: "/import", icon: <Tags size={18} /> },
        { label: "Vendors", href: "/vendors", icon: <Store size={18} /> },
        { label: "Wallet", href: "/account/wallet", icon: <Wallet size={18} /> },
        { label: "BNPL", href: "/bnpl", icon: <CreditCard size={18} /> },
      ],
    },
    {
      title: "Help & Settings",
      items: [
        { label: "Your Orders", href: "/account/orders", icon: <Package size={18} /> },
        { label: "Customer Service", href: "/help", icon: <HelpCircle size={18} /> },
      ],
    },
  ];

  useEffect(() => {
    if (!drawerOpen && !howOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen, howOpen]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        setHowOpen(false);
        setCatOpen(false);
        setLangOpen(false);
        setAcctOpen(false);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-50">
      {/* ROW 1 */}
      <div className="bg-[#131921] text-white">
        <div className={container}>
          <div className="h-[60px] flex items-center justify-between gap-3">
            {/* LEFT */}
            <div className="flex items-center gap-3 min-w-0">
              <Link href="/" className="px-2 py-2 rounded-sm hover:outline hover:outline-1 hover:outline-white shrink-0">
                <div className="flex items-baseline gap-1">
                  <span className="text-[26px] font-extrabold tracking-tight leading-none">zanira</span>
                  <span className="text-[14px] font-extrabold text-sky-300 leading-none">prime</span>
                </div>
              </Link>

              <Link
                href="/account/address"
                className="hidden md:flex items-center gap-2 px-2 py-2 rounded-sm hover:outline hover:outline-1 hover:outline-white shrink-0"
              >
                <MapPin size={18} className="text-white/90" />
                <div className="leading-tight">
                  <div className="text-[12px] text-white/70">{deliverToLine1}</div>
                  <div className="text-[14px] font-extrabold max-w-[220px] truncate">{deliverToLine2}</div>
                </div>
              </Link>
            </div>

            {/* CENTER */}
            <div className="flex-1 flex justify-center px-2">
              <form onSubmit={submitSearch} className="w-full max-w-[620px] min-w-[320px]">
                <div className="flex h-[40px]">
                  <div className="relative" ref={catRef}>
                    <button
                      type="button"
                      onClick={() => setCatOpen((v) => !v)}
                      className="h-[40px] px-3 bg-[#e6e6e6] text-[#111] text-[13px] border border-[#cdcdcd] border-r-0 rounded-l-[4px] hover:bg-[#dcdcdc] inline-flex items-center gap-1 w-[110px]"
                      aria-label="Select category"
                    >
                      <span className="truncate">{selectedCategoryLabel}</span>
                      <ChevronDown size={16} className="opacity-80" />
                    </button>

                    {catOpen && (
                      <div className="absolute left-0 mt-1 w-64 bg-white text-[#111] rounded-md shadow-xl border border-gray-200 overflow-hidden z-[70]">
                        <div className="px-3 py-2 text-xs font-extrabold text-gray-600 bg-gray-50">Categories</div>
                        <div className="max-h-[320px] overflow-auto">
                          {categories.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className={cn(
                                "w-full text-left px-3 py-2 text-sm hover:bg-gray-50",
                                c.id === categoryId && "bg-blue-50 font-bold text-blue-800"
                              )}
                              onClick={() => {
                                setCategoryId(c.id);
                                setCatOpen(false);
                              }}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search Zanira"
                    className="h-[40px] flex-1 bg-white text-[#111] placeholder:text-gray-400 px-3 text-[15px] outline-none border border-[#cdcdcd] border-l-0 border-r-0"
                  />

                  <button
                    type="submit"
                    className="h-[40px] w-[52px] bg-[#febd69] hover:bg-[#f3a847] text-[#111] grid place-items-center rounded-r-[4px] border border-[#cdcdcd] border-l-0"
                    aria-label="Search"
                  >
                    <Search size={22} />
                  </button>
                </div>
              </form>
            </div>

            {/* RIGHT */}
            <div className="flex items-center gap-1 shrink-0">
              <div className="relative hidden lg:block" ref={langRef}>
                <button
                  type="button"
                  onClick={() => setLangOpen((v) => !v)}
                  className="px-2 py-2 rounded-sm hover:outline hover:outline-1 hover:outline-white flex items-center gap-1"
                >
                  <Globe size={16} className="text-white/90" />
                  <span className="text-[12px] font-extrabold">{lang}</span>
                  <ChevronDown size={16} className="text-white/80" />
                </button>

                {langOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white text-[#111] rounded-md shadow-xl border overflow-hidden">
                    <div className="px-3 py-2 bg-gray-50 text-xs font-extrabold text-gray-600">Language</div>
                    {(["EN", "FR"] as const).map((x) => (
                      <button
                        key={x}
                        type="button"
                        className={cn(
                          "w-full text-left px-3 py-2 hover:bg-gray-50 text-sm",
                          x === lang && "bg-blue-50 font-bold text-blue-800"
                        )}
                        onClick={() => {
                          setLangOpen(false);
                          onLangChange?.(x);
                        }}
                      >
                        <span className="font-extrabold mr-2">{x}</span>
                        {x === "EN" ? "English" : "Français"}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative" ref={acctRef}>
                <button
                  type="button"
                  onClick={() => setAcctOpen((v) => !v)}
                  className="px-2 py-2 rounded-sm hover:outline hover:outline-1 hover:outline-white text-left"
                >
                  <div className="text-[12px] text-white/90 leading-tight whitespace-nowrap">{greetingLine}</div>
                  <div className="text-[14px] font-extrabold leading-tight inline-flex items-center gap-1 whitespace-nowrap">
                    Account & Lists <ChevronDown size={16} className="text-white/80" />
                  </div>
                </button>

                {acctOpen && (
                  <div className="absolute right-0 mt-2 w-[340px] bg-white text-[#111] rounded-md shadow-xl border overflow-hidden">
                    <div className="p-3 bg-gray-50 border-b">
                      <div className="font-extrabold text-sm">{rtName}</div>
                      <div className="text-xs text-gray-600">Manage your account</div>
                    </div>
                    <div className="p-3 grid grid-cols-2 gap-2">
                      <Link className="px-3 py-2 rounded-md border hover:bg-gray-50 text-sm font-bold" href="/account">
                        Your Account
                      </Link>
                      <Link
                        className="px-3 py-2 rounded-md border hover:bg-gray-50 text-sm font-bold"
                        href="/account/orders"
                      >
                        Orders
                      </Link>
                      <Link
                        className="px-3 py-2 rounded-md border hover:bg-gray-50 text-sm font-bold"
                        href="/account/wallet"
                      >
                        Wallet
                      </Link>
                      <Link className="px-3 py-2 rounded-md border hover:bg-gray-50 text-sm font-bold" href="/help">
                        Help
                      </Link>
                    </div>
                    <div className="px-3 pb-3">
                      <button
                        type="button"
                        className="w-full px-3 py-2 rounded-md border hover:bg-gray-50 text-sm font-bold text-left"
                        onClick={() => {
                          setAcctOpen(false);
                          window.location.href = "/api/auth/logout";
                        }}
                      >
                        Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <Link href="/account/wallet" className="px-2 py-2 rounded-sm hover:outline hover:outline-1 hover:outline-white text-left">
                <div className="text-[12px] text-white/90 leading-tight whitespace-nowrap inline-flex items-center gap-1">
                  <Wallet size={14} className="text-white/80" />
                  Wallet
                </div>
                <div className="text-[14px] font-extrabold leading-tight whitespace-nowrap">
                  {walletAmount === null ? "—" : formatMoney(walletAmount, walletCurrency)}
                </div>
              </Link>

              <Link href="/cart" className="px-2 py-2 rounded-sm hover:outline hover:outline-1 hover:outline-white flex items-end gap-1">
                <div className="relative">
                  <Badge n={cartCount} />
                  <ShoppingCart size={28} />
                </div>
                <div className="text-[14px] font-extrabold pb-0.5 whitespace-nowrap">Cart</div>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* ROW 2 — Always visible Paste Link */}
      <div className="bg-[#232f3e] text-white">
        <div className={container}>
          <div className="h-[39px] flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-2 px-2 py-1 rounded-sm font-extrabold hover:outline hover:outline-1 hover:outline-white whitespace-nowrap"
            >
              <Menu size={18} /> All
            </button>

            <span className="h-5 w-px bg-white/15 mx-1" />

            {/* USA Stores */}
            <a
              href="https://www.amazon.com"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-1 rounded-sm text-[14px] font-bold hover:outline hover:outline-1 hover:outline-white whitespace-nowrap inline-flex items-center gap-2"
              title="Amazon USA"
            >
              <Store size={16} className="text-orange-400" />
              Amazon (USA)
            </a>

            <a
              href="https://us.shein.com"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-1 rounded-sm text-[14px] font-bold hover:outline hover:outline-1 hover:outline-white whitespace-nowrap inline-flex items-center gap-2"
              title="Shein USA"
            >
              <Shirt size={16} className="text-pink-400" />
              Shein (USA)
            </a>

            <a
              href="https://www.walmart.com"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-1 rounded-sm text-[14px] font-bold hover:outline hover:outline-1 hover:outline-white whitespace-nowrap inline-flex items-center gap-2"
              title="Walmart USA"
            >
              <Package size={16} className="text-blue-400" />
              Walmart (USA)
            </a>

            <span className="h-5 w-px bg-white/15 mx-1" />

            {/* Paste link */}
            <div className="flex items-center gap-2 min-w-[260px]">
              <div className="relative group">
                <input
                  value={quickLink}
                  onChange={(e) => setQuickLink(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      goImportFromQuickLink();
                    }
                  }}
                  placeholder="Paste product link…"
                  className={cn(
                    "h-[30px] rounded-md bg-white text-[#111] placeholder:text-gray-400 px-3 text-[13px] outline-none border border-white/10",
                    "w-[200px] sm:w-[260px] lg:w-[360px]"
                  )}
                />

                <div className="pointer-events-none absolute left-2 top-[34px] z-[90] hidden group-hover:block group-focus-within:block">
                  <div className="rounded-md bg-black/90 text-white text-[12px] px-3 py-2 shadow-lg border border-white/10 max-w-[380px]">
                    Tip: open a product on Amazon/Shein/Walmart (USA), then{" "}
                    <span className="font-extrabold">copy the URL</span> and paste it here.
                  </div>
                </div>
              </div>

              <SourceBadge src={detected} />

              <button
                type="button"
                onClick={() => quickLink.trim() && copyToClipboard(quickLink.trim())}
                className={cn(
                  "h-[30px] px-2 sm:px-3 rounded-md text-[13px] font-extrabold inline-flex items-center gap-2 border",
                  quickLink.trim() ? "border-white/15 hover:bg-white/10" : "border-white/10 text-white/60 pointer-events-none"
                )}
                title="Copy the pasted link"
              >
                <Copy size={14} />
                <span className="hidden sm:inline">{copied ? "Copied!" : "Copy"}</span>
              </button>

              <button
                type="button"
                onClick={goImportFromQuickLink}
                className={cn(
                  "h-[30px] px-2 sm:px-3 rounded-md text-[13px] font-extrabold inline-flex items-center gap-2",
                  quickLink.trim() ? "bg-[#febd69] text-[#111] hover:bg-[#f3a847]" : "bg-white/10 text-white/70 pointer-events-none"
                )}
                title="Open Import page"
              >
                <Tags size={14} />
                <span className="hidden sm:inline">Import</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setHowOpen(true)}
              className="ml-auto px-2 py-1 rounded-sm text-[14px] font-extrabold hover:outline hover:outline-1 hover:outline-white whitespace-nowrap inline-flex items-center gap-2"
            >
              <HelpCircle size={16} className="text-sky-300" />
              How it works
            </button>

            <Link
              href="/account/orders"
              className="px-2 py-1 rounded-sm text-[14px] font-bold hover:outline hover:outline-1 hover:outline-white whitespace-nowrap inline-flex items-center gap-2"
            >
              <Package size={16} className="text-white/85" />
              Track
            </Link>
          </div>
        </div>
      </div>

      {/* Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-[80]">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-[86%] max-w-sm bg-white shadow-2xl">
            <div className="bg-[#131921] text-white px-4 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-full bg-white/10 grid place-items-center border border-white/10">
                  <User size={18} />
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-extrabold">{greetingLine}</div>
                  <div className="text-xs text-white/80">Browse Zanira</div>
                </div>
              </div>
              <button
                type="button"
                className="w-10 h-10 rounded-md hover:bg-white/10 grid place-items-center"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="h-[calc(100%-64px)] overflow-auto">
              {drawerSections.map((sec) => (
                <div key={sec.title} className="py-3">
                  <div className="px-4 text-xs font-extrabold text-gray-500 uppercase tracking-wide">{sec.title}</div>
                  <div className="mt-2">
                    {sec.items.map((it) => (
                      <Link
                        key={it.href}
                        href={it.href}
                        onClick={() => setDrawerOpen(false)}
                        className="px-4 py-3 flex items-center gap-3 hover:bg-gray-50 text-gray-900"
                      >
                        <span className="text-gray-700">{it.icon}</span>
                        <span className="text-sm font-semibold">{it.label}</span>
                      </Link>
                    ))}
                  </div>
                  <div className="mt-3 h-px bg-gray-100" />
                </div>
              ))}
              <div className="px-4 py-4 text-xs text-gray-500">© {new Date().getFullYear()} Zanira</div>
            </div>
          </aside>
        </div>
      )}

      {/* Mini tutorial popover */}
      {howOpen && (
        <div className="fixed inset-0 z-[90]">
          <div className="absolute inset-0 bg-black/55" onClick={() => setHowOpen(false)} />
          <div className="absolute left-1/2 top-[90px] -translate-x-1/2 w-[92%] max-w-xl">
            <div className="bg-white rounded-2xl shadow-2xl border overflow-hidden">
              <div className="px-5 py-4 bg-gray-50 border-b flex items-center justify-between">
                <div className="font-extrabold text-gray-900">How Zanira Import Works</div>
                <button
                  type="button"
                  onClick={() => setHowOpen(false)}
                  className="w-9 h-9 rounded-lg hover:bg-black/5 grid place-items-center"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 text-gray-900">
                <ol className="space-y-3 text-sm">
                  <li className="flex gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-600 text-white grid place-items-center font-extrabold text-xs">
                      1
                    </span>
                    <div>
                      <div className="font-extrabold">Open Amazon (USA) / Shein (USA) / Walmart (USA)</div>
                      <div className="text-gray-600">Find your product, then copy the link from the address bar.</div>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-600 text-white grid place-items-center font-extrabold text-xs">
                      2
                    </span>
                    <div>
                      <div className="font-extrabold">Paste the link in Zanira</div>
                      <div className="text-gray-600">
                        Paste it in the navbar (Row 2) — we auto-detect Amazon / Shein / Walmart.
                      </div>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-600 text-white grid place-items-center font-extrabold text-xs">
                      3
                    </span>
                    <div>
                      <div className="font-extrabold">We fetch product details + final price</div>
                      <div className="text-gray-600">We show price conversion + fees, then you checkout.</div>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-600 text-white grid place-items-center font-extrabold text-xs">
                      4
                    </span>
                    <div>
                      <div className="font-extrabold">Pay with Wallet / COD / BNPL</div>
                      <div className="text-gray-600">Confirm delivery address and track orders anytime.</div>
                    </div>
                  </li>
                </ol>

                <div className="mt-5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setHowOpen(false);
                      goImportFromQuickLink();
                    }}
                    className={cn(
                      "px-4 py-2 rounded-xl font-extrabold",
                      quickLink.trim() ? "bg-blue-600 hover:bg-blue-700 text-white" : "bg-gray-200 text-gray-500 pointer-events-none"
                    )}
                    title="Go to Import"
                  >
                    Go to Import
                  </button>

                  <button type="button" onClick={() => setHowOpen(false)} className="px-4 py-2 rounded-xl border font-extrabold hover:bg-gray-50">
                    Close
                  </button>
                </div>

                <div className="mt-3 text-xs text-gray-500">
                  Tip: Press <span className="font-bold">Enter</span> in the paste field to go directly to Import.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <style jsx global>{`
        .no-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .no-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>
    </header>
  );
}
