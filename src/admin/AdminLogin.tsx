import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Shield, Lock, Mail, ArrowRight, UserCheck, KeyRound, AlertCircle, HelpCircle, X, Sparkles } from "lucide-react";
import CineVenueLogo from "../components/CineVenueLogo";
import ThemeToggle from "../components/ThemeToggle";
import { employeeService } from "../services/employeeService";
import { apiClient } from "../services/apiClient";

interface AdminLoginProps {
  defaultMode?: "admin" | "employee";
}

export default function AdminLogin({ defaultMode }: AdminLoginProps = {}) {
  const [searchParams] = useSearchParams();
  const urlMode = searchParams.get("mode");
  const urlUsername = searchParams.get("username") || searchParams.get("user") || searchParams.get("email") || "";

  const [loginMode, setLoginMode] = useState<"admin" | "employee">(() => {
    if (urlMode === "admin") return "admin";
    if (urlMode === "employee") return "employee";
    return defaultMode || "employee";
  });
  const [identifier, setIdentifier] = useState(() => urlUsername); // Username or Email
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);

  // Super Admin MFA OTP Verification state
  const [otpStep, setOtpStep] = useState(false);
  const [otpChallengeToken, setOtpChallengeToken] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpDestination, setOtpDestination] = useState("");
  const [otpDevHint, setOtpDevHint] = useState("");
  const [otpInfoMsg, setOtpInfoMsg] = useState("");

  const navigate = useNavigate();

  useEffect(() => {
    if (urlUsername && !identifier) {
      setIdentifier(urlUsername);
    }
    if (urlMode === "employee" && loginMode !== "employee") {
      setLoginMode("employee");
    } else if (urlMode === "admin" && loginMode !== "admin") {
      setLoginMode("admin");
    }
  }, [urlUsername, urlMode]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    const cleanInput = identifier.trim().toLowerCase();
    const cleanPass = password.trim();

    try {
      if (loginMode === "employee") {
        // Secure Employee Authentication via Centralized Backend Gateway
        const res = await employeeService.loginEmployee(cleanInput, cleanPass);
        if (res.success && res.employee) {
          navigate("/?admin=true");
          return;
        } else {
          setError(res.message || "Invalid employee credentials. Please check your username and password.");
        }
      } else {
        // Production Backend Super Admin & Venue Administrator Gateway
        try {
          const res = await apiClient.post("/auth/login", {
            identifier: cleanInput,
            password: cleanPass,
            requireAdminOtp: true
          });

          const data = res.data?.data || res.data;
          if (res.data?.requiresOtp || data?.requiresOtp) {
            setOtpChallengeToken(res.data?.challengeToken || data?.challengeToken || "");
            setOtpDestination(res.data?.destination || data?.destination || cleanInput);
            setOtpDevHint(res.data?.devCode || data?.devCode || "");
            setOtpInfoMsg(res.data?.message || data?.message || "Enter the 4-digit OTP to verify Super Admin access.");
            setOtpCode("");
            setOtpStep(true);
            return;
          }

          const user = data?.user;
          const tokens = data?.tokens;
          const accessToken = tokens?.accessToken || data?.token;

          if (!user || !accessToken) {
            throw new Error("Invalid response received from authentication gateway.");
          }

          // Enforce role separation: Deny regular customers from accessing administrative console
          if (user.role === "CUSTOMER") {
            setError("Unauthorized access. This account does not possess administrative privileges.");
            return;
          }

          // Clear any active employee session to prevent privilege mixups
          localStorage.removeItem("cine_current_employee");
          localStorage.setItem("cine_access_token", accessToken);
          localStorage.setItem("cine_auth_token", accessToken);
          localStorage.setItem("adminToken", accessToken);
          localStorage.setItem("cine_user", JSON.stringify(user));
          localStorage.setItem("cine_user_email", user.email || cleanInput);

          if (tokens?.refreshToken) {
            localStorage.setItem("cine_refresh_token", tokens.refreshToken);
          }

          // Scoped navigation for theatre admin
          if (user.role === "THEATRE_ADMIN" && user.theatreId) {
            navigate(`/theatre-admin?theatreId=${user.theatreId}`);
            return;
          }

          navigate("/?admin=true");
          return;
        } catch (apiErr: any) {
          // If admin login fails, check if credentials belong to an employee
          const empRes = await employeeService.loginEmployee(cleanInput, cleanPass);
          if (empRes.success && empRes.employee) {
            navigate("/?admin=true");
            return;
          }

          const errMsg =
            apiErr?.response?.data?.error?.message ||
            apiErr?.response?.data?.message ||
            apiErr?.message ||
            "Invalid credentials. Please verify your email/username and password.";
          setError(errMsg);
        }
      }
    } catch (err: any) {
      setError(err?.message || "An unexpected error occurred during authentication.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiClient.post("/auth/verify-admin-otp", {
        challengeToken: otpChallengeToken,
        otp: otpCode.trim()
      });
      const data = res.data?.data || res.data;
      const user = data?.user;
      const tokens = data?.tokens;
      const accessToken = tokens?.accessToken || res.data?.token || data?.token;

      if (!user || !accessToken) {
        throw new Error("Invalid OTP verification response.");
      }

      localStorage.removeItem("cine_current_employee");
      localStorage.setItem("cine_access_token", accessToken);
      localStorage.setItem("cine_auth_token", accessToken);
      localStorage.setItem("adminToken", accessToken);
      localStorage.setItem("cine_user", JSON.stringify(user));
      localStorage.setItem("cine_user_email", user.email || identifier.trim().toLowerCase());
      if (tokens?.refreshToken) {
        localStorage.setItem("cine_refresh_token", tokens.refreshToken);
      }

      navigate("/?admin=true");
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          err?.message ||
          "Invalid or expired OTP code."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError("");
    setLoading(true);
    try {
      const res = await apiClient.post("/auth/resend-admin-otp", {
        challengeToken: otpChallengeToken
      });
      const data = res.data;
      if (data?.devCode) setOtpDevHint(data.devCode);
      setOtpInfoMsg(data?.message || "A new 4-digit OTP has been sent.");
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to resend OTP.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0A0B] flex items-center justify-center p-6 text-left select-none relative overflow-hidden">
      {/* Theme Toggle Top Right */}
      <div className="absolute top-6 right-6 z-20">
        <ThemeToggle variant="segmented" />
      </div>

      {/* Background Ambient Glow */}
      <div className="absolute top-1/4 left-1/4 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-gold/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 translate-x-1/2 translate-y-1/2 w-80 h-80 bg-gold/5 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-[#121215] border border-white/10 rounded-2xl p-8 space-y-6 shadow-2xl relative z-10">
        <div className="text-center space-y-2">
          <CineVenueLogo size="lg" subText="Central Control System" />
          <p className="text-xs text-text-secondary pt-1">
            Central Management Gateway for CineVenue Holding Operations
          </p>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 p-1 bg-white/[0.03] border border-white/10 rounded-xl text-xs font-bold font-mono">
          <button
            type="button"
            onClick={() => {
              setLoginMode("employee");
              setError("");
            }}
            className={`py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              loginMode === "employee"
                ? "bg-gold text-black shadow-md"
                : "text-text-secondary hover:text-white"
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Employee Login</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLoginMode("admin");
              setError("");
            }}
            className={`py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              loginMode === "admin"
                ? "bg-gold text-black shadow-md"
                : "text-text-secondary hover:text-white"
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Super Admin</span>
          </button>
        </div>

        {/* Security Info */}
        <div className="bg-white/[0.02] border border-white/10 rounded-xl p-3.5 space-y-1">
          <div className="text-[10px] font-bold text-gold uppercase tracking-wider flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-gold" />
            <span>{loginMode === "employee" ? "Employee Access Portal" : "Master Security Gateway"}</span>
          </div>
          <p className="text-[11px] text-text-secondary leading-relaxed">
            {loginMode === "employee"
              ? "Sign in with your official CineVenue employee username or email. Your access is scoped to authorized operational modules."
              : "Authorized administrators only. Enter root credentials to unlock full platform controls."}
          </p>
        </div>

        {error && (
          <div className="p-3.5 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {urlUsername && loginMode === "employee" && (
          <div className="p-3 bg-gold/10 border border-gold/30 rounded-xl text-xs flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-text-secondary">Staff Link Activated:</span>
              <span className="font-mono font-bold text-gold">@{urlUsername}</span>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-gold/20 text-gold font-bold">PRE-FILLED</span>
          </div>
        )}

        {!otpStep ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                {loginMode === "employee" ? "Employee Username or Official Email" : "Administrator Email"}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={loginMode === "employee" ? "username or user@cinevenue.com" : "admin@cinevenue.com"}
                  className="w-full bg-white/[0.03] border border-white/10 rounded-lg pl-10 pr-4 py-3 text-xs text-text-primary focus:outline-none focus:border-gold font-mono"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <label className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                  Security Password
                </label>
                <button
                  type="button"
                  onClick={() => setIsForgotModalOpen(true)}
                  className="text-[10px] font-mono text-gold hover:text-gold-light cursor-pointer hover:underline"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-white/[0.03] border border-white/10 rounded-lg pl-10 pr-4 py-3 text-xs text-text-primary focus:outline-none focus:border-gold font-mono"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-gold hover:bg-gold-light disabled:opacity-50 text-black text-xs font-bold uppercase tracking-wider rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-gold/15 mt-2"
            >
              <span>{loading ? "Authenticating..." : loginMode === "employee" ? "Sign In as Employee" : "Verify Credentials & Send OTP"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-[11px] text-emerald-300 space-y-1">
              <div className="font-bold uppercase tracking-wider flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                <span>2-Step Super Admin OTP Verification</span>
              </div>
              <p className="text-zinc-300">{otpInfoMsg || `Enter the 4-digit OTP dispatched to ${otpDestination}.`}</p>
              {otpDevHint && (
                <p className="font-mono text-gold">
                  Verification OTP: <strong className="tracking-widest">{otpDevHint}</strong>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                Enter 4-Digit Security OTP
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="w-full bg-white/[0.03] border border-white/10 rounded-lg px-4 py-3 text-center text-lg tracking-[0.6em] text-gold focus:outline-none focus:border-gold font-mono font-bold"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading || otpCode.length !== 4}
              className="w-full py-3 bg-gold hover:bg-gold-light disabled:opacity-50 text-black text-xs font-bold uppercase tracking-wider rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-gold/15"
            >
              <span>{loading ? "Verifying OTP..." : "Verify OTP & Unlock Admin Panel"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={loading}
                className="text-gold hover:underline cursor-pointer bg-transparent border-0"
              >
                Resend OTP
              </button>
              <button
                type="button"
                onClick={() => {
                  setOtpStep(false);
                  setOtpCode("");
                  setError("");
                }}
                className="text-text-muted hover:text-white cursor-pointer bg-transparent border-0"
              >
                ← Back to Password
              </button>
            </div>
          </form>
        )}

        <div className="text-center pt-2">
          <button
            onClick={() => navigate("/")}
            className="text-[11px] text-[#475569] dark:text-[#9CA3AF] hover:text-[#19283D] dark:hover:text-gold transition-colors font-mono cursor-pointer bg-transparent border-none font-semibold"
          >
            ← Return to Main Website
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* FORGOT PASSWORD MODAL */}
      {/* ======================================================== */}
      {isForgotModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in text-left">
          <div className="bg-[#121214] border border-white/10 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl p-6 space-y-4">
            <div className="flex justify-between items-start">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    Forgot Password?
                  </h3>
                  <p className="text-[11px] text-text-secondary">
                    CineVenue Employee Password Recovery
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsForgotModalOpen(false)}
                className="p-1 rounded-lg text-text-muted hover:text-white hover:bg-white/5 transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-white/[0.02] border border-white/5 p-4 rounded-xl space-y-2 text-xs text-text-secondary leading-relaxed font-sans">
              <p className="font-semibold text-white">
                Zero-Trust Password Security Policy:
              </p>
              <p>
                For security reasons, employee passwords are cryptographically hashed and can never be retrieved or emailed in plaintext.
              </p>
              <p>
                To reset your password or obtain a one-time temporary security key, please contact the <strong className="text-gold">CineVenue Super Admin</strong> or your department administrator.
              </p>
            </div>

            <div className="p-3 bg-gold/10 border border-gold/20 rounded-xl text-[11px] text-gold font-mono flex items-center gap-2">
              <HelpCircle className="w-4 h-4 shrink-0" />
              <span>Contact: superadmin@cinevenue.com</span>
            </div>

            <button
              onClick={() => setIsForgotModalOpen(false)}
              className="w-full py-2.5 bg-white/5 hover:bg-white/10 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer"
            >
              Understood
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
