import React, { useState, useEffect, useCallback } from "react";
import { Users, Plus, Shield, ShieldCheck, Mail, Trash2, Key, Info, Loader2, AlertCircle, RefreshCw } from "lucide-react";
import { api } from "../../services/api";

export interface VenueStaff {
  id: string;
  theatreId?: string;
  name: string;
  email: string;
  role: "Manager" | "Cashier" | "Scanner";
  permissions: {
    editSchedules: boolean;
    concessions: boolean;
    scanTickets: boolean;
    financials: boolean;
  };
  status?: string;
}

interface StaffProps {
  theatreId: number | string;
}

export default function Staff({ theatreId }: StaffProps) {
  const [staffList, setStaffList] = useState<VenueStaff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"Manager" | "Cashier" | "Scanner">("Scanner");
  const [isAdding, setIsAdding] = useState(false);

  const fetchStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/theatres/${theatreId}/staff`);
      const responseData = res.data;
      if (responseData?.success && responseData?.data) {
        const staff = responseData.data.staff || [];
        setStaffList(staff);
      } else {
        setError(responseData?.message || "Failed to load staff roster from central database.");
      }
    } catch (err: any) {
      setError(err?.message || "Network error loading staff roster.");
    } finally {
      setLoading(false);
    }
  }, [theatreId]);

  useEffect(() => {
    fetchStaff();
  }, [fetchStaff]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) return;

    setActionLoading(true);
    try {
      const isMgr = newRole === "Manager";
      const isCashier = newRole === "Cashier";

      const permissions = {
        editSchedules: isMgr,
        concessions: isMgr || isCashier,
        scanTickets: true,
        financials: isMgr
      };

      const res = await api.post(`/theatres/${theatreId}/staff`, {
        name: newName.trim(),
        email: newEmail.trim().toLowerCase(),
        role: newRole,
        permissions
      });

      if (res.data?.success || res.status === 201) {
        await fetchStaff();
        setNewName("");
        setNewEmail("");
        setIsAdding(false);
      } else {
        alert("Failed to appoint staff member: " + (res.data?.message || "Server error"));
      }
    } catch (err: any) {
      alert("Error appointing staff: " + (err?.message || "Network error"));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteStaff = async (id: string) => {
    if (!window.confirm("Revoke all partner credentials and remove this staff member?")) {
      return;
    }

    setActionLoading(true);
    try {
      const res = await api.delete(`/theatres/${theatreId}/staff/${id}`);
      if (res.data?.success || res.status === 200) {
        await fetchStaff();
      } else {
        alert("Failed to revoke staff credentials: " + (res.data?.message || "Server error"));
      }
    } catch (err: any) {
      alert("Error revoking staff: " + (err?.message || "Network error"));
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6 text-left select-none">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-display font-bold text-text-primary tracking-wide">
            Staff & Access Credentials
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Centralized database staff accounts, worker roles, and role-based access permissions
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchStaff()}
            disabled={loading}
            className="p-2.5 bg-white/5 hover:bg-white/10 text-text-secondary hover:text-white rounded-xl transition-all cursor-pointer border-0"
            title="Refresh from server"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-gold" : ""}`} />
          </button>
          {!isAdding && (
            <button
              onClick={() => setIsAdding(true)}
              disabled={actionLoading}
              className="px-4 py-2.5 bg-gold hover:bg-gold-light text-black text-xs font-bold uppercase tracking-wider rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer border-0 shadow-lg shadow-gold/10 disabled:opacity-50"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Appoint Staff Member</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-400 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            onClick={() => fetchStaff()}
            className="px-3 py-1 bg-red-500/20 hover:bg-red-500/30 text-white rounded-lg font-mono text-[10px]"
          >
            Retry
          </button>
        </div>
      )}

      {isAdding && (
        <form onSubmit={handleCreateStaff} className="bg-[#121215] border border-white/5 rounded-2xl p-6 space-y-4 max-w-xl text-xs">
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary border-b border-white/5 pb-2">
            Appoint New Crew Worker
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] text-text-secondary uppercase tracking-wider font-bold">Full Legal Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Suresh Kumar"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full bg-[#0A0A0B] border border-white/10 rounded-xl px-3 py-2 text-text-primary focus:border-gold outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] text-text-secondary uppercase tracking-wider font-bold">Corporate / Staff Email</label>
              <input
                type="email"
                required
                placeholder="suresh@cinevenue.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full bg-[#0A0A0B] border border-white/10 rounded-xl px-3 py-2 text-text-primary focus:border-gold outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] text-text-secondary uppercase tracking-wider font-bold">Assigned Duty Role</label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as any)}
              className="w-full bg-[#0A0A0B] border border-white/10 rounded-xl px-3 py-2 text-text-primary focus:border-gold outline-none cursor-pointer"
            >
              <option value="Manager">Operations Floor Manager (Schedules, Concessions, Entry Gate)</option>
              <option value="Cashier">Box Office Cashier (POS Counter Sales, Concessions)</option>
              <option value="Scanner">Gate Usher / Turnstile Scanner (Ticket QR Verification Only)</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-white/5">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="px-3.5 py-1.5 rounded-xl bg-white/5 text-text-secondary hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actionLoading}
              className="px-4 py-1.5 rounded-xl bg-gold text-black font-bold uppercase tracking-wider disabled:opacity-50"
            >
              {actionLoading ? "Provisioning..." : "Provision Credentials"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-3">
          <Loader2 className="w-8 h-8 text-gold animate-spin" />
          <span className="text-xs font-mono text-text-secondary">Loading authoritative staff roster from database...</span>
        </div>
      ) : staffList.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-white/10 rounded-2xl p-8 space-y-3">
          <Users className="w-10 h-10 text-text-muted mx-auto" />
          <h3 className="text-sm font-bold text-text-primary">No Staff Appointed Yet</h3>
          <p className="text-xs text-text-secondary max-w-sm mx-auto">
            Appoint managers, cashiers, and gate ushers to manage daily theatre operations.
          </p>
          <button
            onClick={() => setIsAdding(true)}
            className="px-4 py-2 bg-gold text-black rounded-xl text-xs font-bold uppercase tracking-wider"
          >
            Appoint First Staff Member
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {staffList.map((st) => (
            <div
              key={st.id}
              className="bg-[#121215] border border-white/5 hover:border-gold/20 rounded-2xl p-6 space-y-4 shadow-xl transition-all relative group overflow-hidden"
            >
              <div className="flex justify-between items-start">
                <div className="space-y-1">
                  <span className="text-[10px] font-mono text-text-muted uppercase tracking-wider block">ID: #{st.id}</span>
                  <h3 className="text-base font-bold text-text-primary group-hover:text-gold transition-colors">{st.name}</h3>
                  <span className="text-xs text-text-secondary flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-gold" />
                    {st.email}
                  </span>
                </div>
                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono uppercase tracking-wider ${
                  st.role === "Manager" ? "bg-amber-500/20 text-amber-400 border border-amber-500/30" :
                  st.role === "Cashier" ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" :
                  "bg-blue-500/20 text-blue-400 border border-blue-500/30"
                }`}>
                  {st.role}
                </span>
              </div>

              <div className="py-2.5 border-y border-white/5 space-y-2 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                  Authorized Subsystems
                </span>
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div className={`flex items-center gap-1.5 ${st.permissions.scanTickets ? "text-emerald-400" : "text-zinc-600 line-through"}`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Gate Scanner</span>
                  </div>
                  <div className={`flex items-center gap-1.5 ${st.permissions.concessions ? "text-emerald-400" : "text-zinc-600 line-through"}`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Concessions POS</span>
                  </div>
                  <div className={`flex items-center gap-1.5 ${st.permissions.editSchedules ? "text-emerald-400" : "text-zinc-600 line-through"}`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Show Scheduling</span>
                  </div>
                  <div className={`flex items-center gap-1.5 ${st.permissions.financials ? "text-emerald-400" : "text-zinc-600 line-through"}`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Settlements & DCR</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-between items-center pt-1">
                <span className="text-[10px] text-text-muted font-mono">Status: ACTIVE</span>
                <button
                  onClick={() => handleDeleteStaff(st.id)}
                  disabled={actionLoading}
                  className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500 hover:text-black text-red-400 border border-red-500/10 cursor-pointer transition-all disabled:opacity-50"
                  title="Revoke Credentials"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
