import React, { useState, useEffect, useCallback } from "react";
import { Layers, Plus, Trash2, Loader2, AlertCircle, RefreshCw } from "lucide-react";
import AddScreen from "./AddScreen";
import { api } from "../../services/api";

export interface ProjectionScreen {
  id: string;
  name: string;
  type: "IMAX" | "Dolby Atmos" | "Standard 2D/3D" | "Luxe Recliner";
  rows: string[];
  seatsPerRow: number;
  totalCapacity: number;
}

interface ScreensProps {
  theatreId: number | string;
}

export default function Screens({ theatreId }: ScreensProps) {
  const [screens, setScreens] = useState<ProjectionScreen[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const fetchScreens = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/theatres/${theatreId}/screens`);
      const responseData = res.data;
      if (responseData?.success && responseData?.data) {
        const rawScreens = responseData.data.screens || (Array.isArray(responseData.data) ? responseData.data : []);
        const mapped: ProjectionScreen[] = rawScreens.map((scr: any) => {
          const capacity = Number(scr.capacity || scr.totalCapacity || 100);
          const rowLetters = scr.rows && Array.isArray(scr.rows) && scr.rows.length > 0
            ? scr.rows
            : Array.from({ length: Math.min(10, Math.max(4, Math.ceil(capacity / 15))) }, (_, i) => String.fromCharCode(65 + i));
          const seatsPerRow = scr.seatsPerRow || Math.round(capacity / Math.max(1, rowLetters.length));
          
          let screenType: ProjectionScreen["type"] = "Dolby Atmos";
          const lowerName = (scr.name || "").toLowerCase();
          if (lowerName.includes("imax")) screenType = "IMAX";
          else if (lowerName.includes("luxe") || lowerName.includes("recliner") || lowerName.includes("gold") || lowerName.includes("vip")) screenType = "Luxe Recliner";
          else if (lowerName.includes("standard") || lowerName.includes("2d")) screenType = "Standard 2D/3D";

          return {
            id: scr.id,
            name: scr.name,
            type: screenType,
            rows: rowLetters,
            seatsPerRow,
            totalCapacity: capacity
          };
        });
        setScreens(mapped);
      } else {
        setError(responseData?.message || "Failed to load screens from central database.");
      }
    } catch (err: any) {
      setError(err?.message || "Network error loading screens.");
    } finally {
      setLoading(false);
    }
  }, [theatreId]);

  useEffect(() => {
    fetchScreens();
  }, [fetchScreens]);

  const handleSaveScreen = async (newScreen: ProjectionScreen) => {
    setActionLoading(true);
    try {
      const res = await api.post(`/theatres/${theatreId}/screens`, {
        name: newScreen.name,
        capacity: newScreen.totalCapacity
      });
      if (res.data?.success || res.status === 201) {
        await fetchScreens();
        setIsAdding(false);
      } else {
        alert("Failed to provision screen on server: " + (res.data?.message || "Server error"));
      }
    } catch (err: any) {
      alert("Error creating screen: " + (err?.message || "Network error"));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteScreen = async (id: string) => {
    if (!window.confirm("Are you sure you want to retire this screen? This will de-publish linked shows.")) {
      return;
    }
    setActionLoading(true);
    try {
      const res = await api.delete(`/theatres/${theatreId}/screens/${id}`);
      if (res.data?.success || res.status === 200) {
        await fetchScreens();
      } else {
        alert("Failed to retire screen: " + (res.data?.message || "Server error"));
      }
    } catch (err: any) {
      alert("Error retiring screen: " + (err?.message || "Network error"));
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6 text-left select-none">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-display font-bold text-text-primary tracking-wide">
            Physical Projection Screens
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Centralized database screens, digital audio processors, and screen allocations
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchScreens()}
            disabled={loading}
            className="p-2.5 bg-white/5 hover:bg-white/10 text-text-secondary hover:text-white rounded-xl transition-all cursor-pointer border-0"
            title="Refresh from PostgreSQL"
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
              <span>Add Screening Hall</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-400 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            onClick={() => fetchScreens()}
            className="px-3 py-1 bg-red-500/20 hover:bg-red-500/30 text-white rounded-lg font-mono text-[10px]"
          >
            Retry
          </button>
        </div>
      )}

      {isAdding ? (
        <AddScreen
          onSave={handleSaveScreen}
          onCancel={() => setIsAdding(false)}
        />
      ) : loading ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-3">
          <Loader2 className="w-8 h-8 text-gold animate-spin" />
          <span className="text-xs font-mono text-text-secondary">Loading authoritative screens from PostgreSQL...</span>
        </div>
      ) : screens.length === 0 ? (
        <div className="py-16 text-center border border-dashed border-white/10 rounded-2xl p-8 space-y-3">
          <Layers className="w-10 h-10 text-text-muted mx-auto" />
          <h3 className="text-sm font-bold text-text-primary">No Screening Halls Configured</h3>
          <p className="text-xs text-text-secondary max-w-sm mx-auto">
            Provision your theatre's auditoriums to schedule movies and open live seat inventory.
          </p>
          <button
            onClick={() => setIsAdding(true)}
            className="px-4 py-2 bg-gold text-black rounded-xl text-xs font-bold uppercase tracking-wider"
          >
            Provision First Screen
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {screens.map((scr) => (
            <div
              key={scr.id}
              className="bg-[#121215] border border-white/5 hover:border-gold/20 rounded-2xl p-6 space-y-4 shadow-xl transition-all relative group overflow-hidden"
            >
              {/* Feature highlight */}
              <div className="absolute top-0 right-0 px-3.5 py-1 rounded-bl-xl bg-gold/10 border-l border-b border-gold/10 text-gold text-[9px] font-bold font-mono uppercase tracking-wider">
                {scr.type}
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] text-text-muted font-mono font-bold uppercase tracking-wider block">
                  Hall ID: #{scr.id}
                </span>
                <h3 className="text-base font-bold text-text-primary group-hover:text-gold transition-colors">
                  {scr.name}
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-4 py-2 border-y border-white/5 text-xs">
                <div>
                  <span className="text-[10px] text-text-secondary uppercase tracking-wider block">Rows Matrix</span>
                  <span className="font-mono text-text-primary font-bold">
                    {scr.rows && scr.rows.length > 0 ? `${scr.rows[0]} to ${scr.rows[scr.rows.length - 1]} (${scr.rows.length} rows)` : "Configured in DB"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-text-secondary uppercase tracking-wider block">Hall Capacity</span>
                  <span className="font-mono text-gold font-bold">{scr.totalCapacity} seats</span>
                </div>
              </div>

              <div className="flex justify-between items-center pt-2">
                <div className="flex gap-1.5 text-[9px] uppercase tracking-wider text-text-secondary font-bold">
                  <span>Seats per Row:</span>
                  <span className="text-text-primary font-mono">{scr.seatsPerRow}</span>
                </div>
                
                <div className="flex gap-2">
                  <button
                    onClick={() => handleDeleteScreen(scr.id)}
                    disabled={actionLoading}
                    className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500 hover:text-black text-red-400 border border-red-500/10 cursor-pointer transition-all disabled:opacity-50"
                    title="Retire Screening Hall"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
