"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Eye,
  EyeOff,
  Loader2,
  User,
  Mail,
  Lock,
  Smartphone,
  ShieldCheck,
  ArrowLeftRight,
} from "lucide-react";

type SignupMode = "email" | "phone";
type PhonePhase = "request" | "verify";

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
  "disabled:bg-gray-50 disabled:text-gray-700 disabled:placeholder:text-gray-400";

export default function SignupPage() {
  const [signupMode, setSignupMode] = useState<SignupMode>("email");

  // profile
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");

  // email mode fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // phone mode fields
  const [phone, setPhone] = useState("");
  const [phonePhase, setPhonePhase] = useState<PhonePhase>("request");
  const [otp, setOtp] = useState("");

  // terms & ui
  const [agree, setAgree] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // resend cooldown
  const [cooldown, setCooldown] = useState(0);
  const timerRef = useRef<number | null>(null);
  const canResend = cooldown <= 0 && !loading;

  const subtitle = useMemo(() => {
    return signupMode === "email"
      ? "Create an account using your email and password."
      : "Create an account using your phone number (SMS verification).";
  }, [signupMode]);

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

  function switchMode(next: SignupMode) {
    resetAlerts();
    setSignupMode(next);

    // reset phone flow when switching
    if (next === "phone") {
      setPhonePhase("request");
      setOtp("");
      setCooldown(0);
    }
  }

  function validateBase() {
    if (!firstName.trim() || !lastName.trim()) return "Enter your first and last name.";
    if (!agree) return "You must accept the Terms & Privacy Policy.";
    return null;
  }

  function validateEmailMode() {
    const base = validateBase();
    if (base) return base;

    const em = normalizeEmail(email);
    if (!isValidEmail(em)) return "Enter a valid email address.";
    if (password.length < 8) return "Password must be at least 8 characters.";
    if (password !== confirm) return "Passwords do not match.";
    return null;
  }

  function validatePhoneForRequest() {
    const base = validateBase();
    if (base) return base;

    const ph = normalizePhone(phone);
    if (!isValidPhoneE164(ph)) return "Enter a valid phone number in E.164 format, e.g. +14155552671";
    return null;
  }

  async function preflightCsrf() {
    await fetch("/api/auth/csrf", { method: "GET", credentials: "include" });
  }

  // -----------------------------
  // EMAIL SIGNUP (password-based)
  // -----------------------------
  async function submitEmailSignup(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const v = validateEmailMode();
    if (v) {
      setError(v);
      return;
    }

    try {
      setLoading(true);
      await preflightCsrf();

      const res = await fetch("/api/auth/signup/email", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: normalizeEmail(email),
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Signup failed");

      setInfo("Account created. Redirecting to sign in…");
      setTimeout(() => {
        window.location.href = "/auth/login";
      }, 1200);
    } catch (err: any) {
      setError(err?.message || "Signup error");
    } finally {
      setLoading(false);
    }
  }

  // -----------------------------
  // PHONE SIGNUP (passwordless)
  // Step 1: request OTP
  // Step 2: verify OTP -> account created
  // -----------------------------
  async function requestPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const v = validatePhoneForRequest();
    if (v) {
      setError(v);
      return;
    }

    try {
      setLoading(true);
      await preflightCsrf();

      const res = await fetch("/api/auth/signup/phone/request", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: normalizePhone(phone),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Could not send SMS code");

      setInfo("We sent a 6-digit code by SMS.");
      setPhonePhase("verify");
      setCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Could not send SMS code");
    } finally {
      setLoading(false);
    }
  }

  async function verifyPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    resetAlerts();

    const base = validateBase();
    if (base) {
      setError(base);
      return;
    }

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

      const res = await fetch("/api/auth/signup/phone/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: ph,
          otp: otp.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Invalid code");

      setInfo("Account created. Redirecting…");
      setTimeout(() => {
        window.location.href = "/account";
      }, 900);
    } catch (err: any) {
      setError(err?.message || "Verification failed");
    } finally {
      setLoading(false);
    }
  }

  async function resendOtp() {
    resetAlerts();

    const v = validatePhoneForRequest();
    if (v) {
      setError(v);
      return;
    }

    try {
      setLoading(true);

      const res = await fetch("/api/auth/signup/phone/request", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: normalizePhone(phone),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Could not resend SMS code");

      setInfo("Code resent by SMS.");
      setCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Could not resend SMS code");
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
          <p className="text-gray-600 text-sm mt-2">Create your customer account</p>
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
                <h1 className="text-xl font-semibold text-gray-900">Sign up</h1>
                <p className="text-xs text-gray-600 mt-1">{subtitle}</p>
              </div>
            </div>

            {/* Alerts */}
            {error && (
              <div className="mb-4 text-sm bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg">
                {error}
              </div>
            )}
            {info && (
              <div className="mb-4 text-sm bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-lg">
                {info}
              </div>
            )}

            {/* Mode switch */}
            <div className="grid grid-cols-2 gap-2 mb-6">
              <button
                type="button"
                onClick={() => switchMode("email")}
                className={cn(
                  "px-3 py-2.5 rounded-xl text-sm font-semibold border transition",
                  signupMode === "email"
                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                    : "bg-white text-gray-800 border-gray-200 hover:border-blue-200 hover:bg-blue-50"
                )}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <Mail size={16} />
                  Email
                </span>
              </button>

              <button
                type="button"
                onClick={() => switchMode("phone")}
                className={cn(
                  "px-3 py-2.5 rounded-xl text-sm font-semibold border transition",
                  signupMode === "phone"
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

            {/* Shared: Name fields */}
            <div className="grid grid-cols-2 gap-3 mb-5">
              <div className="relative">
                <User className="absolute left-3 top-3.5 text-gray-400" size={18} />
                <input
                  className={cn(inputBase, "pl-10")}
                  placeholder="First name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  disabled={loading || (signupMode === "phone" && phonePhase === "verify")}
                />
              </div>
              <div className="relative">
                <User className="absolute left-3 top-3.5 text-gray-400" size={18} />
                <input
                  className={cn(inputBase, "pl-10")}
                  placeholder="Last name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  disabled={loading || (signupMode === "phone" && phonePhase === "verify")}
                />
              </div>
            </div>

            {/* EMAIL MODE (with password) */}
            {signupMode === "email" && (
              <form onSubmit={submitEmailSignup} className="space-y-5">
                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-800">Email</label>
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

                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-800">Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      type={showPass ? "text" : "password"}
                      autoComplete="new-password"
                      className={cn(inputBase, "pl-10 pr-12")}
                      placeholder="Create a password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-3 text-gray-500 hover:text-blue-600"
                      aria-label={showPass ? "Hide password" : "Show password"}
                      disabled={loading}
                    >
                      {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  <p className="text-xs text-gray-600 mt-2">Use at least 8 characters.</p>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-gray-800">Confirm password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3.5 text-gray-400" size={18} />
                    <input
                      type={showConfirm ? "text" : "password"}
                      autoComplete="new-password"
                      className={cn(inputBase, "pl-10 pr-12")}
                      placeholder="Re-enter your password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      className="absolute right-3 top-3 text-gray-500 hover:text-blue-600"
                      aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                      disabled={loading}
                    >
                      {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                {/* Terms */}
                <label className="flex items-start gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={agree}
                    onChange={(e) => setAgree(e.target.checked)}
                    className="accent-blue-600 mt-1"
                    disabled={loading}
                  />
                  <span>
                    I agree to the{" "}
                    <Link href="/terms" className="text-blue-700 hover:underline font-semibold">
                      Terms
                    </Link>{" "}
                    and{" "}
                    <Link href="/privacy" className="text-blue-700 hover:underline font-semibold">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>

                <button
                  disabled={loading}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60 shadow-sm"
                >
                  {loading && <Loader2 className="animate-spin" size={18} />}
                  Create account
                </button>
              </form>
            )}

            {/* PHONE MODE (passwordless, OTP) */}
            {signupMode === "phone" && (
              <div className="space-y-5">
                {phonePhase === "request" ? (
                  <form onSubmit={requestPhoneOtp} className="space-y-5">
                    <div>
                      <label className="block text-sm font-semibold mb-1.5 text-gray-800">Phone number</label>
                      <div className="relative">
                        <Smartphone className="absolute left-3 top-3.5 text-gray-400" size={18} />
                        <input
                          type="tel"
                          autoComplete="tel"
                          inputMode="tel"
                          className={cn(inputBase, "pl-10")}
                          placeholder="+14155552671"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          disabled={loading}
                        />
                      </div>
                      <p className="text-xs text-gray-600 mt-2">
                        Use international format (E.164), example:{" "}
                        <span className="font-semibold text-gray-800">+14155552671</span>
                      </p>
                    </div>

                    {/* Terms */}
                    <label className="flex items-start gap-2 text-sm text-gray-700">
                      <input
                        type="checkbox"
                        checked={agree}
                        onChange={(e) => setAgree(e.target.checked)}
                        className="accent-blue-600 mt-1"
                        disabled={loading}
                      />
                      <span>
                        I agree to the{" "}
                        <Link href="/terms" className="text-blue-700 hover:underline font-semibold">
                          Terms
                        </Link>{" "}
                        and{" "}
                        <Link href="/privacy" className="text-blue-700 hover:underline font-semibold">
                          Privacy Policy
                        </Link>
                        .
                      </span>
                    </label>

                    <button
                      disabled={loading}
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60 shadow-sm"
                    >
                      {loading && <Loader2 className="animate-spin" size={18} />}
                      Send SMS code
                    </button>

                    <p className="text-xs text-gray-600 text-center">
                      We’ll verify your phone number and create your account.
                    </p>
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
                        disabled={loading}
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
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold flex items-center justify-center gap-2 disabled:opacity-60 shadow-sm"
                    >
                      {loading && <Loader2 className="animate-spin" size={18} />}
                      Verify & Create account
                    </button>

                    <div className="flex items-center justify-between text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          resetAlerts();
                          setPhonePhase("request");
                          setOtp("");
                          setCooldown(0);
                        }}
                        className="text-gray-700 hover:text-gray-900 font-semibold"
                        disabled={loading}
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

            {/* Footer links */}
            <div className="mt-8 pt-6 border-t text-xs text-gray-600 flex items-center justify-between">
              <Link href="/auth/login" className="hover:underline font-semibold inline-flex items-center gap-2">
                <ArrowLeftRight size={14} />
                Already have an account?
              </Link>
              <Link href="/help" className="hover:underline font-semibold">
                Need help?
              </Link>
            </div>

            <p className="text-center text-xs text-gray-500 mt-4">
              By continuing, you agree to Zanira’s Terms & Privacy Policy.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
