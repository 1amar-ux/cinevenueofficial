import React, { useEffect, useState } from "react";
import apiClient from "../services/apiClient";

type Partner = { id: string; partnerId: string; type: string; businessName: string; ownerName: string; username: string; dashboard: string; status: string; email: string; mobile?: string; lastLoginAt?: string };

export default function PartnerManagementPanel() {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [credential, setCredential] = useState<{ username: string; email: string; temporaryPassword: string } | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [activity, setActivity] = useState<{ partner: Partner; items: any[] } | null>(null);
  const [form, setForm] = useState({ type: "THEATRE", role: "THEATRE_OWNER", businessName: "", ownerName: "", email: "", mobile: "", address: "", username: "", resourceId: "" });
  const [permissions, setPermissions] = useState<string[]>([]);
  const load = async () => {
    try { const { data } = await apiClient.get("/partners/manage"); setPartners(data.partners || []); setError(""); }
    catch (e: any) { setError(e?.response?.data?.message || "Could not load partner accounts."); }
  };
  useEffect(() => { void load(); }, []);
  const create = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setCredential(null);
    try { const { data } = await apiClient.post("/partners/manage", { ...form, permissions }); setCredential(data.credentials); await load(); }
    catch (e: any) { setError(e?.response?.data?.message || "Could not create partner account."); }
    finally { setBusy(false); }
  };
  const setStatus = async (p: Partner, status: string) => {
    setBusy(true); setError("");
    try { await apiClient.patch(`/partners/manage/${encodeURIComponent(p.partnerId)}`, { status }); await load(); }
    catch (e: any) { setError(e?.response?.data?.message || "Could not update account."); }
    finally { setBusy(false); }
  };
  const resetPassword = async (p: Partner) => {
    setBusy(true); setError(""); setCredential(null);
    try { const { data } = await apiClient.post(`/partners/manage/${encodeURIComponent(p.partnerId)}/reset-password`, {}); setCredential({ username: p.username, email: p.email, temporaryPassword: data.temporaryPassword }); }
    catch (e: any) { setError(e?.response?.data?.message || "Could not reset password."); }
    finally { setBusy(false); }
  };
  const loadActivity = async (p: Partner) => {
    try { const { data } = await apiClient.get(`/partners/manage/${encodeURIComponent(p.partnerId)}/activity`); setActivity({ partner: p, items: data.activities || [] }); }
    catch (e: any) { setError(e?.response?.data?.message || "Could not load activity history."); }
  };
  const copy = async () => { if (credential) await navigator.clipboard?.writeText(`Username: ${credential.username}\nEmail: ${credential.email}\nTemporary password: ${credential.temporaryPassword}`); };
  const active = partners.filter(p => p.status === "ACTIVE").length;
  const visiblePartners = partners.filter(p => (typeFilter === "ALL" || p.type === typeFilter) && (statusFilter === "ALL" || p.status === statusFilter) && `${p.businessName} ${p.ownerName} ${p.email} ${p.partnerId}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="space-y-6 text-white">
    <header><h2 className="text-2xl font-bold">Partner Management</h2><p className="mt-1 text-sm text-text-secondary">Provision partner accounts and control their access.</p></header>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><Metric label="All partners" value={partners.length}/><Metric label="Active" value={active}/><Metric label="Suspended" value={partners.filter(p => p.status === "SUSPENDED").length}/></div>
    {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}
    {credential && <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4" role="status"><h3 className="font-semibold">Temporary credentials — shown once</h3><p className="mt-2 break-all font-mono text-sm">{credential.username} · {credential.email} · {credential.temporaryPassword}</p><p className="mt-1 text-xs text-text-secondary">Password expires in 72 hours. Share it securely with the partner.</p><button onClick={copy} className="mt-3 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-black">Copy credentials</button></section>}
    {activity && <section className="rounded-xl border border-white/10 bg-[#121213] p-4"><div className="flex justify-between"><h3 className="font-semibold">Activity · {activity.partner.businessName}</h3><button onClick={()=>setActivity(null)} className="text-sm text-text-secondary">Close</button></div><ul className="mt-3 space-y-2 text-sm">{activity.items.map(item=><li key={item.id} className="border-t border-white/5 pt-2">{item.action}<span className="ml-2 text-xs text-text-secondary">{new Date(item.createdAt).toLocaleString()}</span></li>)}{!activity.items.length && <li className="text-text-secondary">No activity recorded yet.</li>}</ul></section>}
    <section className="rounded-2xl border border-white/10 bg-[#121213] p-4 md:p-6"><h3 className="mb-4 font-semibold">Create partner</h3><form onSubmit={create} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <select aria-label="Partner type" value={form.type} onChange={e => setForm({...form,type:e.target.value,role:e.target.value === "EVENT" ? "EVENT_ORGANIZER" : "THEATRE_OWNER"})} className="rounded-lg bg-black p-3"><option value="THEATRE">Theatre partner</option><option value="EVENT">Event partner</option><option value="FILM_PRODUCTION">Film production (not available)</option><option value="BRAND_MEDIA">Brand and media (not available)</option></select>
      <select aria-label="Partner role" value={form.role} onChange={e=>setForm({...form,role:e.target.value})} className="rounded-lg bg-black p-3">{(form.type === "EVENT" ? ["EVENT_ORGANIZER","EVENT_MANAGER"] : ["THEATRE_OWNER","THEATRE_MANAGER"]).map(r=><option key={r}>{r}</option>)}</select>
      {[['businessName','Business / organisation'],['ownerName','Owner / manager'],['email','Email'],['mobile','Mobile'],['username','Username'],['address','Business address'],['resourceId','Assigned theatre / event ID (optional)']].map(([key,label])=><input key={key} aria-label={label} placeholder={label} required={['businessName','ownerName','email','username'].includes(key)} value={(form as any)[key]} onChange={e=>setForm({...form,[key]:e.target.value})} className="min-w-0 rounded-lg border border-white/10 bg-black p-3 text-sm"/>)}
      <fieldset className="sm:col-span-2 lg:col-span-3"><legend className="mb-2 text-sm text-text-secondary">Allowed modules (manager roles require explicit selections)</legend><div className="flex flex-wrap gap-3">{["SHOWS","BOOKINGS","SCREENS","REVENUE","EVENTS"].map(permission=><label key={permission} className="flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs"><input type="checkbox" checked={permissions.includes(permission)} onChange={e=>setPermissions(e.target.checked?[...permissions,permission]:permissions.filter(p=>p!==permission))}/>{permission}</label>)}</div></fieldset>
      <button disabled={busy} className="rounded-lg bg-amber-400 px-4 py-3 font-bold text-black disabled:opacity-50">{busy ? "Saving…" : "Create account"}</button>
    </form></section>
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#121213]"><div className="flex flex-col gap-3 p-4 md:flex-row"><h3 className="font-semibold md:mr-auto">Partner accounts</h3><input aria-label="Search partners" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search partners" className="rounded-lg border border-white/10 bg-black p-2 text-sm"/><select aria-label="Filter partner type" value={typeFilter} onChange={e=>setTypeFilter(e.target.value)} className="rounded-lg border border-white/10 bg-black p-2 text-sm"><option value="ALL">All types</option>{["THEATRE","EVENT","FILM_PRODUCTION","BRAND_MEDIA"].map(x=><option key={x}>{x}</option>)}</select><select aria-label="Filter status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} className="rounded-lg border border-white/10 bg-black p-2 text-sm"><option value="ALL">All statuses</option>{["ACTIVE","SUSPENDED","DEACTIVATED"].map(x=><option key={x}>{x}</option>)}</select></div><div className="overflow-x-auto"><table className="w-full min-w-[1020px] text-left text-sm"><thead className="bg-white/5 text-text-secondary"><tr>{["Partner","Type / dashboard","Login","Status","Actions"].map(x=><th key={x} className="p-3 font-medium">{x}</th>)}</tr></thead><tbody>{visiblePartners.map(p=><tr key={p.id} className="border-t border-white/5"><td className="p-3"><strong>{p.businessName}</strong><div className="text-xs text-text-secondary">{p.partnerId} · {p.ownerName}</div></td><td className="p-3">{p.type}<div className="text-xs text-text-secondary">{p.dashboard}</div></td><td className="p-3">{p.email}<div className="text-xs text-text-secondary">@{p.username}</div></td><td className="p-3">{p.status}</td><td className="space-x-2 p-3"><button disabled={busy} onClick={()=>void setStatus(p,p.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE")} className="rounded-md border border-white/20 px-3 py-2">{p.status === "ACTIVE" ? "Suspend" : "Reactivate"}</button><button disabled={busy} onClick={()=>void resetPassword(p)} className="rounded-md border border-white/20 px-3 py-2">Reset password</button><button onClick={()=>void loadActivity(p)} className="rounded-md border border-white/20 px-3 py-2">History</button></td></tr>)}{!visiblePartners.length && <tr><td className="p-4 text-text-secondary" colSpan={5}>No partner accounts match these filters.</td></tr>}</tbody></table></div></section>
  </div>;
}
function Metric({label,value}:{label:string;value:number}) { return <div className="rounded-xl border border-white/10 bg-[#121213] p-4"><div className="text-sm text-text-secondary">{label}</div><div className="mt-1 text-2xl font-bold">{value}</div></div>; }
