"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Smartphone,
  Lock,
  Mail,
} from "lucide-react";

type Mode = "password" | "phone_otp";
type OtpPhase = "request" | "verify";

function isValidEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

// E.164 format: +14155552671
function isValidPhoneE164(v: string) {
  const s = v.trim().replace(/\s+/g, "");
  return /^\+[1-9]\d{7,14}$/.test(s);
}

function normalizeEmail(v: string) {
  return v.trim().toLowerCase();
}

function normalizePhone(v: string) {
  return v.trim().replace(/\s+/g, "");
}

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

const inputBase =
  "w-full rounded-xl border bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 shadow-sm outline-none " +
  "border-gray-200 focus:border-blue-600 focus:ring-2 focus:ring-blue-500 " +
  "disabled:bg-gray-50 disabled:text-gray-500 disabled:placeholder:text-gray-400";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("password");

  // password login
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPass, setShowPass] = useState(false);

  // phone otp login
  const [otpPhase, setOtpPhase] = useState<OtpPhase>("request");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // resend cooldown
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef<number | null>(null);

  const canResend = cooldown <= 0 && !loading;

  const title = useMemo(() => {
    if (mode === "password") return "Sign in";
    return otpPhase === "request" ? "Sign in with Phone" : "Verify SMS Code";
  }, [mode, otpPhase]);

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

  function goPassword() {
    resetAlerts();
    setMode("password");
    setOtpPhase("request");
    setOtp("");
    setCooldown(0);
  }

  function goPhoneOtp() {
    resetAlerts();
    setMode("phone_otp");
    setOtpPhase("request");
    setOtp("");
    setCooldown(0);
  }

  async function preflightCsrf() {
    await fetch("/api/auth/csrf", { method: "GET", credentials: "include" });
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const em = normalizeEmail(email);
    if (!isValidEmail(em) || !password) {
      setError("Please enter a valid email and your password.");
      return;
    }

    try {
      setLoading(true);
      await preflightCsrf();

      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: em, password, remember }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Login failed");

      window.location.href = "/account";
    } catch (err: any) {
      setError(err?.message || "Login error");
    } finally {
      setLoading(false);
    }
  }

  async function requestPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const ph = normalizePhone(phone);
    if (!isValidPhoneE164(ph)) {
      setError("Enter a valid phone number in international format (E.164), e.g. +14155552671");
      return;
    }

    try {
      setLoading(true);
      await preflightCsrf();

      const res = await fetch("/api/auth/otp/phone/request", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: ph }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Could not send OTP");

      setInfo("We sent a 6-digit code by SMS.");
      setOtpPhase("verify");
      setCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Could not send OTP");
    } finally {
      setLoading(false);
    }
  }

  async function verifyPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const ph = normalizePhone(phone);
    if (!isValidPhoneE164(ph)) {
      setError("Phone number is invalid. Go back and try again.");
      return;
    }
    if (!otp || otp.trim().length < 4) {
      setError("Enter the SMS code.");
      return;
    }

    try {
      setLoading(true);

      const res = await fetch("/api/auth/otp/phone/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: ph, otp: otp.trim() }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Invalid code");

      window.location.href = "/account";
    } catch (err: any) {
      setError(err?.message || "OTP verification failed");
    } finally {
      setLoading(false);
    }
  }

  async function resendOtp() {
    resetAlerts();

    const ph = normalizePhone(phone);
    if (!isValidPhoneE164(ph)) {
      setError("Enter a valid phone number first.");
      return;
    }

    try {
      setLoading(true);

      const res = await fetch("/api/auth/otp/phone/request", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: ph }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Could not resend OTP");

      setInfo("OTP resent by SMS.");
      setCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Could not resend OTP");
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
          <p className="text-gray-600 text-sm mt-2">Sign in to continue to your account</p>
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
              <div>
                <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
                <p className="text-xs text-gray-600 mt-1">
                  {mode === "password"
                    ? "Use your email and password."
                    : "Use your phone number to receive an SMS code."}
                </p>
              </div>
            </div>

            {/* Alerts */}
            {error && (
              <div className="mb-4 text-sm bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg">
                {error}
              </div>
            )}
            {info && (
              <div className="mb-4 text-sm bg-blue-50 border border-blue-200 text-blue-800 px-3 py-2 rounded-lg">
                {info}
              </div>
            )}

            {/* Mode switch */}
            <div className="grid grid-cols-2 gap-2 mb-6">
              <button
                type="button"
                onClick={goPassword}
                className={cn(
                  "px-3 py-2.5 rounded-xl text-sm font-semibold border transition",
                  mode === "password"
                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                    : "bg-white text-gray-800 border-gray-200 hover:border-blue-200 hover:bg-blue-50"
                )}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <Mail size={16} />
                  Email & Password
                </span>
              </button>

              <button
                type="button"
                onClick={goPhoneOtp}
                className={cn(
                  "px-3 py-2.5 rounded-xl text-sm font-semibold border transition",
                  mode === "phone_otp"
                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                    : "bg-white text-gray-800 border-gray-200 hover:border-blue-200 hover:bg-blue-50"
                )}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <Smartphone size={16} />
                  Phone (SMS)
                </span>
              </button>
            </div>

            {/* PASSWORD FORM */}
            {mode === "password" && (
              <form onSubmit={handlePasswordLogin} className="space-y-5">
                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-800">Email</label>
                  <div className="relative">
                    <span className="absolute left-3 top-3.5 text-gray-400">
                      <Mail size={18} />
                    </span>
                    <input
                      type="email"
                      autoComplete="email"
                      className={cn(inputBase, "pl-10")}
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-800">Password</label>
                  <div className="relative">
                    <span className="absolute left-3 top-3.5 text-gray-400">
                      <Lock size={18} />
                    </span>
                    <input
                      type={showPass ? "text" : "password"}
                      autoComplete="current-password"
                      className={cn(inputBase, "pl-10 pr-12")}
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-3 text-gray-500 hover:text-blue-600"
                      aria-label={showPass ? "Hide password" : "Show password"}
                    >
                      {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-sm">
                  <label className="flex items-center gap-2 text-gray-800">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                      className="accent-blue-600"
                    />
                    Remember me
                  </label>

                  <Link href="/auth/forgot" className="text-blue-700 hover:underline font-semibold">
                    Forgot password?
                  </Link>
                </div>

                <button
                  disabled={loading}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold transition disabled:opacity-60 flex items-center justify-center gap-2 shadow-sm"
                >
                  {loading && <Loader2 className="animate-spin" size={18} />}
                  Sign in
                </button>

                <p className="text-xs text-gray-600 text-center">
                  Don’t have an account?{" "}
                  <Link href="/auth/signup" className="text-blue-700 hover:underline font-semibold">
                    Create one
                  </Link>
                </p>
              </form>
            )}

            {/* PHONE OTP */}
            {mode === "phone_otp" && (
              <div className="space-y-5">
                {otpPhase === "request" ? (
                  <form onSubmit={requestPhoneOtp} className="space-y-5">
                    <div>
                      <label className="block text-sm font-semibold mb-1.5 text-gray-800">Phone number</label>
                      <div className="relative">
                        <span className="absolute left-3 top-3.5 text-gray-400">
                          <Smartphone size={18} />
                        </span>
                        <input
                          type="tel"
                          autoComplete="tel"
                          inputMode="tel"
                          className={cn(inputBase, "pl-10")}
                          placeholder="+14155552671"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                        />
                      </div>
                      <p className="text-xs text-gray-600 mt-2">
                        Use international format (E.164), example:{" "}
                        <span className="font-semibold text-gray-800">+14155552671</span>
                      </p>
                    </div>

                    <button
                      disabled={loading}
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold transition disabled:opacity-60 flex items-center justify-center gap-2 shadow-sm"
                    >
                      {loading && <Loader2 className="animate-spin" size={18} />}
                      Send SMS code
                    </button>

                    <div className="text-center">
                      <button
                        type="button"
                        onClick={goPassword}
                        className="text-sm text-gray-700 hover:text-gray-900 inline-flex items-center gap-2 font-semibold"
                      >
                        <ArrowLeft size={16} />
                        Back to email login
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={verifyPhoneOtp} className="space-y-5">
                    <div className="text-sm text-gray-800">
                      Code sent to <span className="font-semibold">{normalizePhone(phone)}</span>
                    </div>

                    <div>
                      <label className="block text-sm font-semibold mb-1.5 text-gray-800">SMS Code</label>
                      <input
                        inputMode="numeric"
                        className={cn(inputBase, "text-center tracking-[0.35em] text-lg")}
                        placeholder="000000"
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
                      />
                      <p className="text-xs text-gray-600 mt-2">
                        {cooldown > 0 ? (
                          <span>Resend available in {cooldown}s</span>
                        ) : (
                          <span>Didn’t receive it?</span>
                        )}
                      </p>
                    </div>

                    <button
                      disabled={loading}
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold transition disabled:opacity-60 flex items-center justify-center gap-2 shadow-sm"
                    >
                      {loading && <Loader2 className="animate-spin" size={18} />}
                      Verify & Sign in
                    </button>

                    <div className="flex items-center justify-between text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          resetAlerts();
                          setOtpPhase("request");
                          setOtp("");
                          setCooldown(0);
                        }}
                        className="text-gray-700 hover:text-gray-900 font-semibold"
                      >
                        Change phone
                      </button>

                      <button
                        type="button"
                        disabled={!canResend}
                        onClick={resendOtp}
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
              </div>
            )}

            {/* Bottom */}
            <div className="mt-8 pt-6 border-t text-xs text-gray-600 flex items-center justify-between">
              <Link href="/auth/signup" className="hover:underline text-blue-700 font-semibold">
                Create account
              </Link>
              <Link href="/help" className="hover:underline font-semibold">
                Need help?
              </Link>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-gray-500 mt-6">
          By continuing, you agree to Zanira’s Terms & Privacy Policy.
        </p>
      </div>
    </div>
  );
}
