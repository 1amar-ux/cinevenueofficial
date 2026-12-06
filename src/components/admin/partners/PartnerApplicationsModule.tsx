import React, { useState, useEffect, useCallback } from "react";
import { Building2, CheckCircle2, XCircle, HelpCircle, RefreshCw, Search, ShieldCheck, Clock } from "lucide-react";
import apiClient from "../../../services/apiClient";

interface PartnerApplication {
  id: string;
  businessName: string;
  ownerName: string;
  email: string;
  mobile?: string | null;
  category: string;
  status: string;
  city?: string | null;
  state?: string | null;
  gstNumber?: string | null;
  panNumber?: string | null;
  theatreId?: string | null;
  rejectionReason?: string | null;
  moreInfoRequiredText?: string | null;
  appliedAt?: string;
}

export default function PartnerApplicationsModule() {
  const [partners, setPartners] = useState<PartnerApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const loadPartners = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get("/partners");
      const list = res.data?.partners || res.data?.data?.partners || [];
      setPartners(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to load partner applications");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPartners();
  }, [loadPartners]);

  const updateStatus = async (partnerId: string, status: string, promptReason?: boolean) => {
    let reason: string | undefined;
    if (promptReason) {
      const entered = window.prompt(`Enter reason/notes for status '${status}':`);
      if (entered === null) return;
      reason = entered.trim() || undefined;
    }

    setActionBusyId(partnerId);
    try {
      const res = await apiClient.patch(`/partners/${partnerId}/status`, { status, reason });
      const updated = res.data?.partner || res.data?.data?.partner;
      if (updated) {
        setPartners((prev) => prev.map((p) => (p.id === partnerId ? { ...p, ...updated } : p)));
      } else {
        await loadPartners();
      }
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to update partner status");
    } finally {
      setActionBusyId(null);
    }
  };

  const filtered = partners.filter((p) => {
    if (statusFilter !== "ALL" && p.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        String(p.businessName || "").toLowerCase().includes(q) ||
        String(p.ownerName || "").toLowerCase().includes(q) ||
        String(p.email || "").toLowerCase().includes(q) ||
        String(p.city || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-white tracking-wide flex items-center gap-2">
            <Building2 className="w-6 h-6 text-gold" />
            Partner Ecosystem Applications
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Approve, request KYC updates, or suspend partner applications synchronized with the Partner Portal
          </p>
        </div>
        <button
          type="button"
          onClick={loadPartners}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-text-secondary absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by business name, owner, email, or city..."
            className="w-full bg-[#121213] border border-white/10 rounded-xl pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-gold"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-[#121213] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-gold"
        >
          <option value="ALL">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="UNDER_REVIEW">Under Review</option>
          <option value="MORE_INFO_REQUIRED">More Info Required</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-400">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-xs text-text-secondary bg-[#121213] border border-white/5 rounded-2xl">
          Loading partner applications from Core API...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 text-center text-xs text-text-secondary bg-[#121213] border border-white/5 rounded-2xl">
          No partner applications match the current filters.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => (
            <div key={p.id} className="bg-[#121213] border border-white/5 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-white text-sm">{p.businessName}</span>
                  <span className="px-2 py-0.5 rounded bg-gold/10 border border-gold/20 text-gold text-[10px] font-mono font-bold">
                    {p.category}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                      p.status === "APPROVED"
                        ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                        : p.status === "REJECTED" || p.status === "SUSPENDED"
                          ? "bg-red-500/10 border-red-500/20 text-red-400"
                          : "bg-amber-500/10 border-amber-500/20 text-amber-400"
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                <div className="text-text-secondary">
                  Owner: <strong className="text-white">{p.ownerName}</strong> • {p.email} {p.mobile ? `• ${p.mobile}` : ""}
                </div>
                <div className="text-[11px] text-text-secondary font-mono">
                  {p.city || "India"}{p.state ? `, ${p.state}` : ""} {p.gstNumber ? `• GST: ${p.gstNumber}` : ""} {p.theatreId ? `• Linked Theatre: ${p.theatreId}` : ""}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {p.status !== "APPROVED" && (
                  <button
                    type="button"
                    disabled={actionBusyId === p.id}
                    onClick={() => updateStatus(p.id, "APPROVED")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve
                  </button>
                )}
                <button
                  type="button"
                  disabled={actionBusyId === p.id}
                  onClick={() => updateStatus(p.id, "MORE_INFO_REQUIRED", true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-[11px] font-bold cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  Request Info
                </button>
                {p.status !== "REJECTED" && (
                  <button
                    type="button"
                    disabled={actionBusyId === p.id}
                    onClick={() => updateStatus(p.id, "REJECTED", true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-[11px] font-bold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                )}
                {p.status === "APPROVED" && (
                  <button
                    type="button"
                    disabled={actionBusyId === p.id}
                    onClick={() => updateStatus(p.id, "SUSPENDED", true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-zinc-200 text-[11px] font-bold cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Suspend
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

