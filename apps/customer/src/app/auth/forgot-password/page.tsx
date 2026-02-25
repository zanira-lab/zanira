"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Mail, ShieldCheck, Lock, Eye, EyeOff, AlertTriangle } from "lucide-react";

function isValidEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

function normalizeEmail(v: string) {
  return v.trim().toLowerCase();
}

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/**
 * ✅ Forces input visibility (fix “invisible text” + autofill)
 */
const inputBase =
  "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 shadow-sm outline-none " +
  "focus:border-blue-600 focus:ring-2 focus:ring-blue-500 " +
  "disabled:bg-gray-50 disabled:text-gray-700 disabled:placeholder:text-gray-400 " +
  "[&:-webkit-autofill]:shadow-[0_0_0px_1000px_white_inset] " +
  "[&:-webkit-autofill]:[-webkit-text-fill-color:rgb(17,24,39)]";

type Phase = "request" | "verify";

export default function ForgotPasswordPage() {
  const [phase, setPhase] = useState<Phase>("request");

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef<number | null>(null);
  const canResend = cooldown <= 0 && !loading;

  const title = useMemo(() => {
    return phase === "request" ? "Reset your password" : "Verify code & set new password";
  }, [phase]);

  useEffect(() => {
    if (cooldown <= 0) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      return;
    }
    if (timerRef.current) return;

    timerRef.current = window.setInterval(() => {
      setCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [cooldown]);

  function resetAlerts() {
    setError(null);
    setInfo(null);
  }

  async function preflightCsrf() {
    await fetch("/api/auth/csrf", { method: "GET", credentials: "include" });
  }

  function validateRequest() {
    const em = normalizeEmail(email);
    if (!isValidEmail(em)) return "Enter a valid email address.";
    return null;
  }

  function validateVerify() {
    if (!otp || otp.trim().length < 4) return "Enter the code you received.";
    if (newPassword.length < 8) return "Password must be at least 8 characters.";
    if (newPassword !== confirm) return "Passwords do not match.";
    return null;
  }

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const v = validateRequest();
    if (v) return setError(v);

    try {
      setLoading(true);
      await preflightCsrf();

      const res = await fetch("/api/auth/password/reset/request", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "email", email: normalizeEmail(email) }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Could not send reset code");

      setInfo("We sent a code to your email.");
      setPhase("verify");
      setCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Could not send reset code");
    } finally {
      setLoading(false);
    }
  }

  async function verifyAndReset(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const v = validateVerify();
    if (v) return setError(v);

    try {
      setLoading(true);

      const res = await fetch("/api/auth/password/reset/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "email",
          email: normalizeEmail(email),
          otp: otp.trim(),
          newPassword,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Reset failed");

      setInfo("Password updated successfully. Redirecting to sign in…");
      setTimeout(() => {
        window.location.href = "/auth/login";
      }, 1000);
    } catch (err: any) {
      setError(err?.message || "Reset failed");
    } finally {
      setLoading(false);
    }
  }

  async function resend() {
    resetAlerts();

    const v = validateRequest();
    if (v) return setError(v);

    try {
      setLoading(true);

      const res = await fetch("/api/auth/password/reset/request", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "email", email: normalizeEmail(email) }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Could not resend code");

      setInfo("Code resent to your email.");
      setCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Could not resend code");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-100 via-blue-50 to-white flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        {/* Brand */}
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center justify-center">
            <span className="text-3xl font-extrabold tracking-tight text-blue-700">ZANIRA</span>
          </Link>
          <p className="text-gray-700 text-sm mt-2">Recover access to your account</p>
        </div>

        {/* Card */}
        <div className="bg-white/95 backdrop-blur rounded-2xl shadow-xl border border-blue-100 overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-blue-700 via-blue-600 to-sky-400" />

          <div className="p-8">
            {/* Header */}
            <div className="flex items-start gap-3 mb-6">
              <div className="h-11 w-11 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                <ShieldCheck className="text-blue-700" size={20} />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
                <p className="text-xs text-gray-700 mt-1">
                  {phase === "request"
                    ? "We’ll email you a code to reset your password."
                    : "Enter the code and choose a new password."}
                </p>
              </div>
            </div>

            {/* Alerts */}
            {error && (
              <div className="mb-4 text-sm bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg flex items-start gap-2">
                <AlertTriangle size={16} className="mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            {info && (
              <div className="mb-4 text-sm bg-blue-50 border border-blue-200 text-blue-900 px-3 py-2 rounded-lg">
                {info}
              </div>
            )}

            {phase === "request" ? (
              <form onSubmit={requestCode} className="space-y-5">
                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-900">Email</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      type="email"
                      autoComplete="email"
                      className={cn(inputBase, "pl-10")}
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={loading}
                    />
                  </div>
                </div>

                <button
                  disabled={loading}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60 shadow-sm"
                >
                  {loading && <Loader2 className="animate-spin" size={18} />}
                  Send email code
                </button>

                <div className="flex items-center justify-between text-sm">
                  <Link
                    href="/auth/login"
                    className="text-gray-800 hover:text-gray-900 font-semibold inline-flex items-center gap-2"
                  >
                    <ArrowLeft size={16} />
                    Back to sign in
                  </Link>
                  <Link href="/help" className="text-blue-700 hover:underline font-semibold">
                    Need help?
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={verifyAndReset} className="space-y-5">
                <div className="text-sm text-gray-900">
                  Code sent to <span className="font-semibold">{normalizeEmail(email)}</span>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-900">Email code</label>
                  <input
                    inputMode="numeric"
                    className={cn(inputBase, "text-center tracking-[0.35em] text-lg")}
                    placeholder="000000"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
                    disabled={loading}
                  />
                  <p className="text-xs text-gray-700 mt-2">
                    {cooldown > 0 ? `Resend available in ${cooldown}s` : "Didn’t receive it?"}
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-900">New password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      type={showPass ? "text" : "password"}
                      autoComplete="new-password"
                      className={cn(inputBase, "pl-10 pr-12")}
                      placeholder="New password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-3 text-gray-600 hover:text-blue-600"
                      disabled={loading}
                      aria-label={showPass ? "Hide password" : "Show password"}
                    >
                      {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  <p className="text-xs text-gray-700 mt-2">Use at least 8 characters.</p>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-900">Confirm password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      type={showConfirm ? "text" : "password"}
                      autoComplete="new-password"
                      className={cn(inputBase, "pl-10 pr-12")}
                      placeholder="Confirm password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      className="absolute right-3 top-3 text-gray-600 hover:text-blue-600"
                      disabled={loading}
                      aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                    >
                      {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <button
                  disabled={loading}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60 shadow-sm"
                >
                  {loading && <Loader2 className="animate-spin" size={18} />}
                  Update password
                </button>

                <div className="flex items-center justify-between text-sm">
                  <button
                    type="button"
                    onClick={() => {
                      resetAlerts();
                      setPhase("request");
                      setOtp("");
                      setNewPassword("");
                      setConfirm("");
                      setCooldown(0);
                    }}
                    className="text-gray-800 hover:text-gray-900 font-semibold"
                    disabled={loading}
                  >
                    Change email
                  </button>

                  <button
                    type="button"
                    disabled={!canResend}
                    onClick={resend}
                    className={cn(
                      "text-blue-700 hover:underline font-semibold",
                      !canResend && "opacity-50 pointer-events-none"
                    )}
                  >
                    Resend code
                  </button>
                </div>
              </form>
            )}

            <p className="text-center text-xs text-gray-600 mt-6">
              If you no longer have access to your email, contact support.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
