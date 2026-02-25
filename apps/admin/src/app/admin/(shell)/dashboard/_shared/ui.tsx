// apps/admin/src/app/admin/(shell)/dashboard/_shared/ui.tsx

"use client";

import Link from "next/link";
import * as React from "react";

type BtnVariant = "default" | "ghost" | "danger";

export function Button(props: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  variant?: BtnVariant;
  type?: "button" | "submit";
}) {
  const variant = props.variant ?? "default";

  const base =
    "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium " +
    "transition active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed";

  const styles =
    variant === "ghost"
      ? "border border-black/10 bg-white hover:bg-black/5"
      : variant === "danger"
        ? "bg-red-600 text-white hover:bg-red-700"
        : "bg-black text-white hover:bg-black/85";

  return (
    <button
      type={props.type ?? "button"}
      onClick={props.onClick}
      disabled={props.disabled}
      className={`${base} ${styles} ${props.className ?? ""}`}
    >
      {props.children}
    </button>
  );
}

export function Badge(props: { children: React.ReactNode; tone?: "neutral" | "ok" | "warn" | "danger" }) {
  const tone = props.tone ?? "neutral";
  const base =
    "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold border";

  const styles =
    tone === "ok"
      ? "bg-green-50 text-green-700 border-green-200"
      : tone === "warn"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : tone === "danger"
          ? "bg-red-50 text-red-700 border-red-200"
          : "bg-gray-50 text-gray-700 border-gray-200";

  return <span className={`${base} ${styles}`}>{props.children}</span>;
}

export function TinyMuted(props: { children: React.ReactNode; className?: string }) {
  return <div className={`text-xs opacity-70 ${props.className ?? ""}`}>{props.children}</div>;
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={
        "w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm " +
        "outline-none focus:ring-2 focus:ring-black/15 " +
        (props.className ?? "")
      }
    />
  );
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={
        "rounded-lg border border-black/10 bg-white px-3 py-2 text-sm " +
        "outline-none focus:ring-2 focus:ring-black/15 " +
        (props.className ?? "")
      }
    />
  );
}

export function Card(props: {
  title?: string;
  children: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl border border-black/10 bg-white p-3 shadow-sm ${props.className ?? ""}`}>
      {props.title ? (
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="text-sm font-semibold">{props.title}</div>
          {props.right ? <div className="shrink-0">{props.right}</div> : null}
        </div>
      ) : null}
      {props.children}
    </div>
  );
}

/**
 * Optional helper: consistent link button
 */
export function LinkButton(props: { href: string; label: string; variant?: BtnVariant; className?: string }) {
  return (
    <Link href={props.href} className={props.className ?? ""}>
      <Button variant={props.variant ?? "ghost"} className="w-full">
        {props.label}
      </Button>
    </Link>
  );
}
