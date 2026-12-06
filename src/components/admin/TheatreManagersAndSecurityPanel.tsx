import React, { useState, useEffect, useCallback } from "react";
import {
  UserPlus,
  KeyRound,
  ShieldCheck,
  RefreshCw,
  Copy,
  Check,
  Ban,
  CheckCircle2,
  History,
  Lock,
  Trash2,
  AlertCircle
} from "lucide-react";

function getAdminAuthHeaders(): Record<string, string> {
  const token =
    localStorage.getItem("cine_access_token") ||
    localStorage.getItem("cine_employee_token") ||
    localStorage.getItem("adminToken") ||
    "";
  const passcode = localStorage.getItem("cine_admin_passcode") || "8888";
  return {
    "Content-Type": "application/json",
    "x-admin-passcode": passcode,
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
}

interface TheatreItem {
  id: string | number;
  name: string;
  location?: string;
  city?: string;
}

interface ManagerItem {
  id: string;
  theatreId: string;
  theatreName?: string;
  fullName: string;
  mobile: string;
  email: string;
  employeeId: string;
  assignedRole: string;
  assignedScreens: string[];
  status: "PENDING_ACTIVATION" | "ACTIVE" | "DEACTIVATED" | "SUSPENDED";
  invitedAt: string;
  activatedAt?: string | null;
  lastLoginAt?: string | null;
}

export const TheatreManagersAndSecurityPanel: React.FC<{
  mode: "managers" | "security";
}> = ({ mode }) => {
  const [theatres, setTheatres] = useState<TheatreItem[]>([]);
  const [screens, setScreens] = useState<Array<{ id: string; name: string }>>([]);
  const [managers, setManagers] = useState<ManagerItem[]>([]);
  const [securityCodes, setSecurityCodes] = useState<any[]>([]);
  const [securityLogs, setSecurityLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Create Manager Form
  const [selectedTheatreId, setSelectedTheatreId] = useState<string>("");
  const [fullName, setFullName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [assignedRole, setAssignedRole] = useState("THEATRE_MANAGER");
  const [selectedScreens, setSelectedScreens] = useState<string[]>(["ALL"]);
  const [generatedInvite, setGeneratedInvite] = useState<{ token: string; path: string; email: string } | null>(null);

  // Manager Activity Drawer
  const [activityModalMgr, setActivityModalMgr] = useState<ManagerItem | null>(null);
  const [activityLogs, setActivityLogs] = useState<any[]>([]);

  // Security Code Allocation Form
  const [secTheatreId, setSecTheatreId] = useState<string>("");
  const [secManagerId, setSecManagerId] = useState<string>("");
  const [secShift, setSecShift] = useState<string>("MORNING");
  const [secHours, setSecHours] = useState<number>(8);
  const [secSingleUse, setSecSingleUse] = useState<boolean>(true);
  const [secOps, setSecOps] = useState<string[]>(["ALL"]);
  const [newlyGeneratedCode, setNewlyGeneratedCode] = useState<{ code: string; managerName: string; hint: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadTheatres = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/theatres?limit=100", { headers: getAdminAuthHeaders() });
      const json = await res.json();
      const list = json?.data?.theatres || [];
      setTheatres(list);
      if (list.length > 0 && !selectedTheatreId) {
        setSelectedTheatreId(String(list[0].id));
      }
      if (list.length > 0 && !secTheatreId) {
        setSecTheatreId(String(list[0].id));
      }
    } catch {
      // ignore
    }
  }, [selectedTheatreId, secTheatreId]);

  const loadManagers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/theatre-managers", { headers: getAdminAuthHeaders() });
      const json = await res.json();
      if (res.ok && json.success) {
        const list = json.data?.managers || [];
        setManagers(list);
        if (list.length > 0 && !secManagerId) {
          setSecManagerId(list[0].id);
        }
      }
    } catch (e: any) {
      setError(e.message || "Failed loading managers");
    } finally {
      setLoading(false);
    }
  }, [secManagerId]);

  const loadSecurityCodes = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/admin/security-codes", { headers: getAdminAuthHeaders() });
      const json = await res.json();
      if (res.ok && json.success) {
        setSecurityCodes(json.data?.codes || []);
        setSecurityLogs(json.data?.logs || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadTheatres();
    loadManagers();
    loadSecurityCodes();
  }, [loadTheatres, loadManagers, loadSecurityCodes]);

  // Load screens whenever selectedTheatreId changes
  useEffect(() => {
    if (!selectedTheatreId) return;
    fetch(`/api/v1/theatres/${selectedTheatreId}/screens`, { headers: getAdminAuthHeaders() })
      .then((r) => r.json())
      .then((json) => {
        setScreens(json?.data?.screens || []);
      })
      .catch(() => setScreens([]));
  }, [selectedTheatreId]);

  const handleCreateManager = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/theatre-managers", {
        method: "POST",
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          theatreId: selectedTheatreId,
          fullName,
          mobile,
          email,
          employeeId,
          assignedRole,
          assignedScreens: selectedScreens
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to provision theatre manager");
      }

      setGeneratedInvite({
        token: json.data.activationToken,
        path: json.data.activationPath,
        email
      });
      setFullName("");
      setMobile("");
      setEmail("");
      setEmployeeId("");
      setSelectedScreens(["ALL"]);
      showToastMsg("Theatre manager provisioned! Share the activation token/link.");
      loadManagers();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleChangeManagerStatus = async (mgrId: string, status: "ACTIVE" | "SUSPENDED" | "DEACTIVATED") => {
    try {
      const res = await fetch(`/api/v1/admin/theatre-managers/${mgrId}/status`, {
        method: "PATCH",
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({ status })
      });
      const json = await res.json();
      if (res.ok && json.success) {
        showToastMsg(`Manager status updated to ${status}`);
        loadManagers();
      }
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleResetManagerAccess = async (mgr: ManagerItem) => {
    try {
      const res = await fetch(`/api/v1/admin/theatre-managers/${mgr.id}/reset-access`, {
        method: "POST",
        headers: getAdminAuthHeaders()
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setGeneratedInvite({
          token: json.data.activationToken,
          path: json.data.activationPath,
          email: mgr.email
        });
        showToastMsg(`Reset credentials & issued fresh activation invite for ${mgr.fullName}`);
        loadManagers();
      }
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleOpenActivity = async (mgr: ManagerItem) => {
    setActivityModalMgr(mgr);
    try {
      const res = await fetch(`/api/v1/admin/theatre-managers/${mgr.id}/activity`, {
        headers: getAdminAuthHeaders()
      });
      const json = await res.json();
      setActivityLogs(json?.data?.logs || []);
    } catch {
      setActivityLogs([]);
    }
  };

  const handleAllocateSecurityCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const mgr = managers.find((m) => m.id === secManagerId);
    if (!secTheatreId || !secManagerId) {
      setError("Select both theatre and manager.");
      return;
    }
    try {
      const res = await fetch("/api/v1/admin/security-codes", {
        method: "POST",
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({
          theatreId: secTheatreId,
          managerId: secManagerId,
          managerName: mgr?.fullName,
          managerEmail: mgr?.email,
          employeeId: mgr?.employeeId,
          shift: secShift,
          expiresInHours: secHours,
          singleUse: secSingleUse,
          allowedOperations: secOps
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to generate security code");
      }
      setNewlyGeneratedCode({
        code: json.data.securityCode,
        managerName: json.data.record.managerName,
        hint: json.data.record.codeHint
      });
      showToastMsg("Shift security code generated! Copy immediately—it will never be shown again.");
      loadSecurityCodes();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleRevokeCode = async (codeId: string) => {
    try {
      const res = await fetch(`/api/v1/admin/security-codes/${codeId}/revoke`, {
        method: "POST",
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({ reason: "Revoked from Super Admin Console" })
      });
      if (res.ok) {
        showToastMsg("Security code revoked immediately.");
        loadSecurityCodes();
      }
    } catch {
      // ignore
    }
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleScreenSelection = (screenId: string) => {
    if (screenId === "ALL") {
      setSelectedScreens(["ALL"]);
      return;
    }
    setSelectedScreens((prev) => {
      const filtered = prev.filter((x) => x !== "ALL");
      if (filtered.includes(screenId)) {
        const next = filtered.filter((x) => x !== screenId);
        return next.length === 0 ? ["ALL"] : next;
      }
      return [...filtered, screenId];
    });
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-4 py-3 rounded-xl text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 px-4 py-3 rounded-xl text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {mode === "managers" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Create Manager Form */}
          <form onSubmit={handleCreateManager} className="bg-[#121213] border border-white/5 p-5 rounded-2xl space-y-3 text-xs h-fit">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white border-b border-white/5 pb-2 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-gold" />
              Create Theatre Manager Account
            </h3>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-text-secondary">Assigned Theatre</label>
              <select
                value={selectedTheatreId}
                onChange={(e) => setSelectedTheatreId(e.target.value)}
                required
                className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white focus:outline-none focus:border-gold"
              >
                {theatres.map((t) => (
                  <option key={t.id} value={t.id} className="bg-[#0A0A0B]">
                    {t.name} ({t.city || t.location})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-text-secondary">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="Rajesh Verma"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-text-secondary">Employee ID</label>
                <input
                  type="text"
                  required
                  placeholder="EMP-MGR-01"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-text-secondary">Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="manager@theatre.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-text-secondary">Mobile Number</label>
                <input
                  type="text"
                  required
                  placeholder="9876543210"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-text-secondary">Assigned Role</label>
              <select
                value={assignedRole}
                onChange={(e) => setAssignedRole(e.target.value)}
                className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white focus:outline-none"
              >
                <option value="THEATRE_MANAGER" className="bg-[#0A0A0B]">Theatre Manager</option>
                <option value="ASSISTANT_MANAGER" className="bg-[#0A0A0B]">Assistant Manager</option>
                <option value="SCREEN_MANAGER" className="bg-[#0A0A0B]">Screen Manager (Restricted)</option>
                <option value="FLOOR_SUPERVISOR" className="bg-[#0A0A0B]">Floor Supervisor</option>
                <option value="BOOKING_EXECUTIVE" className="bg-[#0A0A0B]">Booking Counter Executive</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase text-text-secondary">Assigned Screens</label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleScreenSelection("ALL")}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                    selectedScreens.includes("ALL")
                      ? "bg-gold text-black border-gold"
                      : "bg-white/5 text-text-secondary border-white/10"
                  }`}
                >
                  All Screens
                </button>
                {screens.map((scr) => (
                  <button
                    key={scr.id}
                    type="button"
                    onClick={() => toggleScreenSelection(scr.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                      selectedScreens.includes(scr.id)
                        ? "bg-gold/20 text-gold border-gold/50"
                        : "bg-white/5 text-text-secondary border-white/10"
                    }`}
                  >
                    {scr.name}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gold hover:bg-gold-light text-black py-2.5 rounded-xl font-bold uppercase tracking-wider text-[10px] cursor-pointer"
            >
              {loading ? "Provisioning..." : "Create Manager & Issue Activation"}
            </button>

            {generatedInvite && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 p-3 rounded-xl space-y-2">
                <div className="text-[10px] font-bold text-emerald-400 uppercase">Activation Credentials Ready</div>
                <div className="text-[10px] text-white/80">Email: {generatedInvite.email}</div>
                <div className="flex items-center justify-between bg-black/50 px-2.5 py-1.5 rounded-lg font-mono text-[10px] text-gold">
                  <span className="truncate">{generatedInvite.token}</span>
                  <button
                    type="button"
                    onClick={() => copyText(generatedInvite.token, "inv")}
                    className="ml-2 text-white hover:text-gold"
                  >
                    {copiedId === "inv" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-[9px] text-text-muted">
                  Manager enters this activation token on the Partner Portal Welcome screen to set their own password.
                </p>
              </div>
            )}
          </form>

          {/* Managers List */}
          <div className="bg-[#121213] border border-white/5 p-5 rounded-2xl lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between border-b border-white/5 pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                Provisioned Theatre Managers ({managers.length})
              </h3>
              <button
                type="button"
                onClick={loadManagers}
                className="px-2.5 py-1 bg-white/5 hover:bg-white/10 rounded-lg text-[10px] text-white flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>

            <div className="space-y-3">
              {managers.length === 0 ? (
                <p className="text-xs text-text-muted py-6 text-center">No admin-created theatre managers yet.</p>
              ) : (
                managers.map((m) => (
                  <div key={m.id} className="bg-white/[0.02] border border-white/5 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white">{m.fullName}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-gold">{m.employeeId}</span>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                          m.status === "ACTIVE"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                            : m.status === "PENDING_ACTIVATION"
                            ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                            : "bg-red-500/10 text-red-400 border-red-500/20"
                        }`}>
                          {m.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-text-secondary">
                        {m.email} • {m.mobile}
                      </div>
                      <div className="text-[10px] text-text-muted">
                        Theatre: <strong className="text-white">{m.theatreName || m.theatreId}</strong> • Role: <strong className="text-gold">{m.assignedRole}</strong> • Screens: {m.assignedScreens.join(", ")}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {m.status !== "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => handleChangeManagerStatus(m.id, "ACTIVE")}
                          className="px-2 py-1 bg-emerald-500/10 hover:bg-emerald-500 hover:text-black text-emerald-400 rounded text-[10px] font-bold"
                        >
                          Activate
                        </button>
                      )}
                      {m.status === "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => handleChangeManagerStatus(m.id, "SUSPENDED")}
                          className="px-2 py-1 bg-red-500/10 hover:bg-red-500 hover:text-black text-red-400 rounded text-[10px] font-bold"
                        >
                          Suspend
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleResetManagerAccess(m)}
                        className="px-2 py-1 bg-white/5 hover:bg-white/10 text-white rounded text-[10px] font-bold"
                      >
                        Reset Access
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenActivity(m)}
                        className="px-2 py-1 bg-gold/10 hover:bg-gold/20 text-gold rounded text-[10px] font-bold flex items-center gap-1"
                      >
                        <History className="w-3 h-3" /> History
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {mode === "security" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Security Code Generator */}
          <form onSubmit={handleAllocateSecurityCode} className="bg-[#121213] border border-white/5 p-5 rounded-2xl space-y-3 text-xs h-fit">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white border-b border-white/5 pb-2 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-gold" />
              Allocate Manager Security Code
            </h3>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-text-secondary">Theatre</label>
              <select
                value={secTheatreId}
                onChange={(e) => setSecTheatreId(e.target.value)}
                className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white"
              >
                {theatres.map((t) => (
                  <option key={t.id} value={t.id} className="bg-[#0A0A0B]">{t.name}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-text-secondary">Manager</label>
              <select
                value={secManagerId}
                onChange={(e) => setSecManagerId(e.target.value)}
                required
                className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white"
              >
                <option value="" className="bg-[#0A0A0B]">-- Select Manager --</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#0A0A0B]">
                    {m.fullName} ({m.employeeId})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-text-secondary">Shift Window</label>
                <select
                  value={secShift}
                  onChange={(e) => setSecShift(e.target.value)}
                  className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white"
                >
                  <option value="MORNING" className="bg-[#0A0A0B]">Morning Shift</option>
                  <option value="AFTERNOON" className="bg-[#0A0A0B]">Afternoon Shift</option>
                  <option value="EVENING" className="bg-[#0A0A0B]">Evening Shift</option>
                  <option value="NIGHT" className="bg-[#0A0A0B]">Night Shift</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-text-secondary">Valid Hours</label>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={secHours}
                  onChange={(e) => setSecHours(Number(e.target.value))}
                  className="w-full bg-white/[0.02] border border-white/10 px-3 py-2 rounded-xl text-white"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase text-text-secondary">Permitted Sensitive Actions</label>
              <div className="flex flex-wrap gap-1.5">
                {["ALL", "REFUND_CANCELLATION", "SEAT_BLOCK_OVERRIDE", "PRICE_CHANGE", "SHOW_DELETION"].map((op) => (
                  <button
                    key={op}
                    type="button"
                    onClick={() => setSecOps([op])}
                    className={`px-2 py-1 rounded text-[9px] font-bold border ${
                      secOps.includes(op)
                        ? "bg-gold/20 text-gold border-gold/40"
                        : "bg-white/5 text-text-secondary border-white/10"
                    }`}
                  >
                    {op}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-white/80 cursor-pointer">
              <input
                type="checkbox"
                checked={secSingleUse}
                onChange={(e) => setSecSingleUse(e.target.checked)}
              />
              Single-Use Verification Code (Recommended)
            </label>

            <button
              type="submit"
              className="w-full bg-gold hover:bg-gold-light text-black py-2.5 rounded-xl font-bold uppercase tracking-wider text-[10px] cursor-pointer"
            >
              Generate Hashed Security Code
            </button>

            {newlyGeneratedCode && (
              <div className="bg-amber-500/10 border border-amber-500/40 p-3 rounded-xl space-y-2">
                <div className="text-[10px] font-bold text-amber-400 uppercase flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" /> Shown Once Only — Copy Securely
                </div>
                <div className="text-[11px] text-white">For: {newlyGeneratedCode.managerName}</div>
                <div className="flex items-center justify-between bg-black px-3 py-2 rounded-lg font-mono text-sm font-bold text-gold tracking-widest">
                  <span>{newlyGeneratedCode.code}</span>
                  <button
                    type="button"
                    onClick={() => copyText(newlyGeneratedCode.code, "sec")}
                    className="text-white hover:text-gold"
                  >
                    {copiedId === "sec" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Allocated Codes & Verification Logs */}
          <div className="bg-[#121213] border border-white/5 p-5 rounded-2xl lg:col-span-2 space-y-5 text-xs">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-white/5 pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  Allocated Security Codes (Hashed Storage)
                </h3>
                <button
                  type="button"
                  onClick={loadSecurityCodes}
                  className="px-2.5 py-1 bg-white/5 hover:bg-white/10 rounded-lg text-[10px] text-white"
                >
                  Refresh
                </button>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {securityCodes.map((c) => (
                  <div key={c.id} className="bg-white/[0.02] border border-white/5 p-3 rounded-xl flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-white flex items-center gap-2">
                        <span>{c.managerName}</span>
                        <span className="font-mono text-[10px] text-gold">{c.codeHint}</span>
                        <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                          c.status === "ACTIVE"
                            ? "bg-emerald-500/10 text-emerald-400"
                            : c.status === "USED"
                            ? "bg-blue-500/10 text-blue-400"
                            : "bg-red-500/10 text-red-400"
                        }`}>
                          {c.status}
                        </span>
                      </div>
                      <div className="text-[10px] text-text-muted">
                        Shift: {c.shift} • Ops: {(c.allowedOperations || []).join(", ")} • Expires: {new Date(c.expiresAt).toLocaleString()}
                      </div>
                    </div>
                    {c.status === "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => handleRevokeCode(c.id)}
                        className="px-2.5 py-1 bg-red-500/10 hover:bg-red-500 hover:text-black text-red-400 rounded text-[10px] font-bold flex items-center gap-1"
                      >
                        <Ban className="w-3 h-3" /> Revoke
                      </button>
                    )}
                  </div>
                ))}
                {securityCodes.length === 0 && (
                  <p className="text-text-muted py-4 text-center">No security codes allocated yet.</p>
                )}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/5 pt-4">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-gold" /> Verification & Access Logs
              </h4>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {securityLogs.map((l) => (
                  <div key={l.id} className="bg-black/30 border border-white/5 px-3 py-2 rounded-lg flex items-center justify-between text-[10px]">
                    <div>
                      <span className={`font-bold mr-2 ${l.result === "SUCCESS" ? "text-emerald-400" : "text-red-400"}`}>
                        [{l.result}]
                      </span>
                      <span className="text-white">{l.operation}</span> — <span className="text-text-secondary">{l.details}</span>
                    </div>
                    <span className="text-text-muted font-mono shrink-0 ml-2">
                      {new Date(l.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manager Login & Activity History Modal */}
      {activityModalMgr && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#121213] border border-white/10 rounded-2xl max-w-xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/5 pb-3">
              <div>
                <h4 className="font-bold text-white text-sm">{activityModalMgr.fullName} — Activity & Login History</h4>
                <p className="text-[11px] text-text-secondary">{activityModalMgr.email} ({activityModalMgr.employeeId})</p>
              </div>
              <button
                type="button"
                onClick={() => setActivityModalMgr(null)}
                className="px-2.5 py-1 bg-white/5 hover:bg-white/10 rounded-lg text-xs text-white"
              >
                Close
              </button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {activityLogs.length === 0 ? (
                <p className="text-xs text-text-muted text-center py-6">No recorded events yet.</p>
              ) : (
                activityLogs.map((a) => (
                  <div key={a.id} className="bg-white/[0.02] border border-white/5 p-3 rounded-xl text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-bold text-gold">{a.action}</span>
                      <span className="text-[10px] text-text-muted font-mono">{new Date(a.timestamp).toLocaleString()}</span>
                    </div>
                    <p className="text-text-secondary text-[11px]">{a.details}</p>
                    <p className="text-[10px] text-text-muted">Actor: {a.actor}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
