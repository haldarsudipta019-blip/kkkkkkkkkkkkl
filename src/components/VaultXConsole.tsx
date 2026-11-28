import React, { useState, useEffect } from "react";
import { 
  ShieldAlert, ShieldCheck, Lock, AlertTriangle, Trash2, CheckCircle2, 
  RotateCcw, FileText, Terminal, Users, Key, Radio, Eye, EyeOff, Search,
  RefreshCw, ChevronDown, ChevronUp, AlertCircle, Sparkles, MessageSquare, Database
} from "lucide-react";
import { subscribeToAllRooms, clearRoomPayload } from "../utils/realtimeDb";
import {
  getDailyMediaUploadCount,
  getTodayDateKey,
  getDailyMediaStorageKey,
  FREE_TIER_DAILY_MEDIA_LIMIT,
} from "../utils/usageTracker";

export interface VaultReport {
  id: string;
  reference: string;
  targetId: string;
  targetType: "IDEA" | "REPLY" | "CLIP" | "USER";
  reporterDna: string;
  reportedAuthorDna: string;
  reason: string;
  explanation: string;
  targetContent: {
    title?: string;
    summary?: string;
    problem?: string;
    text?: string;
    audioUrl?: string;
  };
  status: "OPEN" | "UNDER_REVIEW" | "DISMISSED" | "REMOVED" | "RESTORED";
  createdAt: number;
  updatedAt: number;
  auditTrail: Array<{
    action: string;
    actorAdminId: string;
    timestamp: number;
    note?: string;
  }>;
}

interface VaultXConsoleProps {
  myDna: string;
  vaultAuth: boolean;
  onAuthenticated: (token: string, adminId: string) => void;
  onLogout: () => void;
  onNavigateHome: () => void;
  fetchWithAdmin: (url: string, options?: RequestInit) => Promise<Response>;
}

export function VaultXConsole({
  myDna,
  vaultAuth,
  onAuthenticated,
  onLogout,
  onNavigateHome,
  fetchWithAdmin,
}: VaultXConsoleProps) {
  // Login / Auth Modal State
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [adminIdInput, setAdminIdInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  // Console Active View
  const [activeTab, setActiveTab] = useState<"reports" | "rooms" | "terminal" | "vips" | "online" | "clips" | "audit">("reports");

  // Data states
  const [stats, setStats] = useState<any>(null);
  const [reports, setReports] = useState<VaultReport[]>([]);
  const [vips, setVips] = useState<any[]>([]);
  const [pros, setPros] = useState<any[]>([]);
  const [clips, setClips] = useState<any[]>([]);
  const [rtdbRooms, setRtdbRooms] = useState<any[]>([]);
  const [localMediaUsage, setLocalMediaUsage] = useState<number>(() => getDailyMediaUploadCount());
  const [terminalLogs, setTerminalLogs] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Moderation notes and audit filters
  const [selectedAuditReportId, setSelectedAuditReportId] = useState<string | null>(null);
  const [noteInputText, setNoteInputText] = useState<{ [reportId: string]: string }>({});
  const [reportFilter, setReportFilter] = useState<"ALL" | "OPEN" | "REMOVED" | "DISMISSED" | "RESTORED">("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Operator VIP / PRO grant forms
  const [vipTargetDna, setVipTargetDna] = useState("");
  const [vipDuration, setVipDuration] = useState("1d");
  const [targetDna, setTargetDna] = useState("");
  const [proDuration, setProDuration] = useState("1m");
  const [proActionError, setProActionError] = useState<string | null>(null);
  const [proActionSuccess, setProActionSuccess] = useState<string | null>(null);
  const [proListError, setProListError] = useState<string | null>(null);
  const [isGrantingPro, setIsGrantingPro] = useState(false);

  // Admin message broadcaster
  const [adminMsgDna, setAdminMsgDna] = useState("");
  const [adminMsgBody, setAdminMsgBody] = useState("");
  const [adminMsgFeedback, setAdminMsgFeedback] = useState<string | null>(null);

  const parseAdminJsonResponse = async (
    res: Response | null
  ): Promise<{ ok: boolean; status: number; data?: any; error?: string; isHtml?: boolean }> => {
    if (!res) {
      return { ok: false, status: 0, error: "Network request failed. Please check your connection and retry." };
    }
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    let rawText = "";
    try {
      rawText = await res.text();
    } catch {
      return { ok: false, status: res.status, error: "Failed to read response from server." };
    }

    const trimmed = rawText.trim();
    if (
      contentType.includes("text/html") ||
      trimmed.startsWith("<!DOCTYPE") ||
      trimmed.toLowerCase().startsWith("<html")
    ) {
      return {
        ok: false,
        status: res.status,
        isHtml: true,
        error: "Server returned HTML instead of JSON. Admin API endpoint did not return a valid JSON response.",
      };
    }

    let parsed: any = null;
    try {
      parsed = trimmed ? JSON.parse(trimmed) : null;
    } catch {
      return {
        ok: false,
        status: res.status,
        error: "Invalid JSON response received from server.",
      };
    }

    if (!res.ok) {
      const serverErr =
        parsed?.error ||
        (res.status === 401 || res.status === 403
          ? "Unauthorized: Server administrator authentication is required."
          : `Request failed with HTTP status ${res.status}.`);
      return {
        ok: false,
        status: res.status,
        data: parsed,
        error: serverErr,
      };
    }

    return { ok: true, status: res.status, data: parsed };
  };

  // Fetch all Vault-X / Secret Console data securely
  const loadVaultData = async () => {
    setIsLoading(true);
    try {
      const [statsRes, reportsRes, vipsRes, prosRes, clipsRes] = await Promise.all([
        fetchWithAdmin("/api/database/stats").catch(() => null),
        fetchWithAdmin("/api/vault-x/reports").catch(() => null),
        fetchWithAdmin("/api/database/vip").catch(() => null),
        fetchWithAdmin("/api/database/pro").catch(() => null),
        fetchWithAdmin("/api/clips").catch(() => null),
      ]);

      const statsParsed = await parseAdminJsonResponse(statsRes);
      if (statsParsed.ok && statsParsed.data) setStats(statsParsed.data);

      const reportsParsed = await parseAdminJsonResponse(reportsRes);
      if (reportsParsed.ok && reportsParsed.data) {
        setReports(reportsParsed.data.reports || []);
      }

      const vipsParsed = await parseAdminJsonResponse(vipsRes);
      if (vipsParsed.ok && Array.isArray(vipsParsed.data)) {
        setVips(vipsParsed.data);
      }

      const prosParsed = await parseAdminJsonResponse(prosRes);
      if (prosParsed.ok && Array.isArray(prosParsed.data)) {
        setPros(prosParsed.data);
        setProListError(null);
      } else if (!prosParsed.ok) {
        setProListError(prosParsed.error || "Failed to load active Pro entitlements.");
      }

      const clipsParsed = await parseAdminJsonResponse(clipsRes);
      if (clipsParsed.ok && Array.isArray(clipsParsed.data)) {
        setClips(clipsParsed.data);
      }
    } catch (err) {
      console.error("[VAULT-X] Data synchronization failure:", err);
      setProListError("Failed to synchronize Pro entitlements.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadVaultData();
    const interval = setInterval(loadVaultData, 5000);
    const unsubRtdb = subscribeToAllRooms((rooms) => {
      setRtdbRooms(rooms);
    });
    const mediaInterval = setInterval(() => {
      setLocalMediaUsage(getDailyMediaUploadCount());
    }, 2000);

    return () => {
      clearInterval(interval);
      clearInterval(mediaInterval);
      unsubRtdb();
    };
  }, [vaultAuth]);

  // Handle server-side admin authentication
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setIsAuthenticating(true);

    try {
      const targetAdminId = adminIdInput.trim() || "admin-root";
      const res = await fetch("/api/vault-x/auth", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          adminId: targetAdminId,
          password: passwordInput.trim(),
        }),
      });

      const parsed = await parseAdminJsonResponse(res);
      if (parsed.ok && parsed.data && parsed.data.authenticated === true) {
        onAuthenticated(parsed.data.token || "", parsed.data.adminId || targetAdminId);
        setShowAuthModal(false);
        setPasswordInput("");
        setAdminIdInput("");
        setProActionError(null);
        setProListError(null);
        await loadVaultData();
      } else {
        setAuthError(
          parsed.error ||
            "403 Forbidden: Administrator credentials or server allowlist check failed."
        );
      }
    } catch (err) {
      setAuthError("Gateway connection failed.");
    } finally {
      setIsAuthenticating(false);
    }
  };

  // Moderation Handlers
  const handleRemovePost = async (reportId: string) => {
    if (!confirm("Confirm: Remove this content from public visibility?")) return;
    try {
      const res = await fetchWithAdmin(`/api/vault-x/reports/${reportId}/remove`, {
        method: "POST"
      });
      if (res.ok) {
        const data = await res.json();
        setReports(prev => prev.map(r => r.id === reportId ? data.report : r));
      } else {
        alert("Operation denied: Server admin verification required.");
      }
    } catch (err) {
      alert("Network error.");
    }
  };

  const handleRestorePost = async (reportId: string) => {
    if (!confirm("Confirm: Restore this content to public visibility?")) return;
    try {
      const res = await fetchWithAdmin(`/api/vault-x/reports/${reportId}/restore`, {
        method: "POST"
      });
      if (res.ok) {
        const data = await res.json();
        setReports(prev => prev.map(r => r.id === reportId ? data.report : r));
      } else {
        alert("Operation denied: Server admin verification required.");
      }
    } catch (err) {
      alert("Network error.");
    }
  };

  const handleDismissReport = async (reportId: string) => {
    try {
      const res = await fetchWithAdmin(`/api/vault-x/reports/${reportId}/dismiss`, {
        method: "POST"
      });
      if (res.ok) {
        const data = await res.json();
        setReports(prev => prev.map(r => r.id === reportId ? data.report : r));
      } else {
        alert("Operation denied: Server admin verification required.");
      }
    } catch (err) {
      alert("Network error.");
    }
  };

  const handleAddAuditNote = async (reportId: string) => {
    const note = noteInputText[reportId]?.trim();
    if (!note) return;
    try {
      const res = await fetchWithAdmin(`/api/vault-x/reports/${reportId}/note`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note })
      });
      if (res.ok) {
        const data = await res.json();
        setReports(prev => prev.map(r => r.id === reportId ? data.report : r));
        setNoteInputText(prev => ({ ...prev, [reportId]: "" }));
      } else {
        alert("Failed to append note.");
      }
    } catch (err) {
      alert("Network error.");
    }
  };

  // VIP / PRO Grant Handlers
  const handleGrantVip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vipTargetDna.trim()) return;
    try {
      const res = await fetchWithAdmin("/api/database/vip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dna: (vipTargetDna || "").trim().toUpperCase(), duration: vipDuration })
      });
      if (res.ok) {
        setVipTargetDna("");
        loadVaultData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleRevokeVip = async (dna: string) => {
    if (!confirm(`Revoke VIP license for ${dna}?`)) return;
    try {
      const res = await fetchWithAdmin(`/api/database/vip/${dna}`, { method: "DELETE" });
      if (res.ok) loadVaultData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleGrantProRemote = async (e?: React.MouseEvent | React.FormEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    setProActionError(null);
    setProActionSuccess(null);

    const cleanDeviceId = (targetDna || "").trim().toUpperCase();
    if (!cleanDeviceId) {
      setProActionError("Device DNA is required. Please enter a valid Device DNA before granting Pro.");
      return;
    }

    if (
      cleanDeviceId.length < 3 ||
      cleanDeviceId.length > 32 ||
      !/^[A-Z0-9-]+$/.test(cleanDeviceId)
    ) {
      setProActionError("Please enter a valid alphanumeric Device DNA (e.g. TR-V868D).");
      return;
    }

    const allowedDurations = new Set(["1m", "3m", "1y", "forever"]);
    if (!allowedDurations.has(proDuration)) {
      setProActionError("Invalid duration selected. Allowed options: 1 Month, 3 Months, 1 Year, Lifetime.");
      return;
    }

    setIsGrantingPro(true);
    try {
      const res = await fetchWithAdmin("/api/database/pro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dna: cleanDeviceId,
          duration: proDuration,
        }),
      });

      const parsed = await parseAdminJsonResponse(res);
      if (!parsed.ok || !parsed.data || parsed.data.success !== true) {
        if (parsed.status === 401 || parsed.status === 403) {
          setShowAuthModal(true);
        }
        setProActionError(
          parsed.error ||
            parsed.data?.error ||
            "Failed to grant Pro entitlement. Server did not return a success result."
        );
        // On error, keep targetDna entered and do not show success
        return;
      }

      // Explicit server-verified success only
      setTargetDna("");
      const durationLabel = parsed.data.durationLabel || parsed.data.remaining || proDuration;
      setProActionSuccess(
        `Successfully granted PRO (${durationLabel}) to ${cleanDeviceId}.`
      );
      await loadVaultData();
    } catch (err: any) {
      setProActionError(err?.message || "Network error while requesting Pro grant from server.");
    } finally {
      setIsGrantingPro(false);
    }
  };

  const handleRevokePro = async (dna: string) => {
    const cleanDna = (dna || "").trim().toUpperCase();
    if (!cleanDna) return;
    if (!confirm(`Revoke PRO license for ${cleanDna}?`)) return;

    setProActionError(null);
    setProActionSuccess(null);

    try {
      const res = await fetchWithAdmin(`/api/database/pro/${encodeURIComponent(cleanDna)}`, {
        method: "DELETE",
      }).catch(() => null);

      const parsed = await parseAdminJsonResponse(res);
      if (!parsed.ok || !parsed.data || parsed.data.success !== true) {
        if (parsed.status === 401 || parsed.status === 403) {
          setShowAuthModal(true);
        }
        setProActionError(
          parsed.error ||
            parsed.data?.error ||
            `Failed to revoke Pro entitlement for ${cleanDna}.`
        );
        return;
      }

      if (cleanDna === myDna?.toUpperCase()) {
        window.dispatchEvent(
          new CustomEvent("phantom_pro_updated", {
            detail: { dna: cleanDna, isPro: false, expiresAt: 0 },
          })
        );
      }

      setProActionSuccess(`Revoked PRO entitlement for ${cleanDna}.`);
      await loadVaultData();
    } catch (err: any) {
      setProActionError(err?.message || `Network error while revoking Pro for ${cleanDna}.`);
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    if (!confirm(`Permanently remove clip ${clipId}?`)) return;
    try {
      const res = await fetchWithAdmin(`/api/clips/${clipId}`, { method: "DELETE" });
      if (res.ok) loadVaultData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleNukeDatabase = async () => {
    if (confirm("⚠️ CRITICAL OVERRIDE: NUKE ALL DATABASE RECORDS? This will purge all active rooms, messages, and licenses.")) {
      if (confirm("FINAL CONFIRMATION: Type YES mentally and click OK to execute.")) {
        try {
          const res = await fetchWithAdmin("/api/database/nuke", { method: "POST" });
          if (res.ok) {
            alert("Database nuked.");
            loadVaultData();
          }
        } catch (err) {
          console.error(err);
        }
      }
    }
  };

  // Filtered reports
  const filteredReports = reports.filter(r => {
    if (reportFilter !== "ALL" && r.status !== reportFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        r.reference?.toLowerCase().includes(q) ||
        r.reportedAuthorDna?.toLowerCase().includes(q) ||
        r.reporterDna?.toLowerCase().includes(q) ||
        r.reason?.toLowerCase().includes(q) ||
        r.targetContent?.title?.toLowerCase().includes(q) ||
        r.targetContent?.text?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openReportsCount = reports.filter(r => r.status === "OPEN" || r.status === "UNDER_REVIEW").length;

  // Direct unauthenticated access for obfuscated route /v8x-99a2-tr
  if (!vaultAuth) {
    return (
      <div className="flex-grow flex flex-col items-center justify-center h-full bg-black border border-red-500/40 rounded-2xl p-6 sm:p-10 font-mono text-center space-y-6 shadow-[0_0_50px_rgba(239,68,68,0.2)]">
        <div className="w-16 h-16 rounded-2xl bg-red-950/60 border-2 border-red-500 flex items-center justify-center text-red-500 shadow-[0_0_20px_rgba(239,68,68,0.4)] animate-pulse">
          <ShieldAlert className="w-8 h-8" />
        </div>
        
        <div className="space-y-2 max-w-md">
          <h2 className="text-xl sm:text-2xl font-black text-red-500 uppercase tracking-widest">
            ADMIN ACCESS RESTRICTED
          </h2>
          <p className="text-xs sm:text-sm text-red-300/90 leading-relaxed font-sans">
            Unauthorized intrusion attempt detected on restricted administrative sector <strong className="text-red-400 font-mono">/v8x-99a2-tr</strong>. This terminal is strictly guarded against uninvited entities. Provide the correct backend access password to proceed.
          </p>
        </div>

        <div className="w-full max-w-md bg-[#0F0507] border-2 border-red-500/60 rounded-xl p-5 space-y-4 shadow-2xl">
          <div className="flex items-center justify-center gap-2 text-xs font-bold text-red-400 uppercase tracking-wider">
            <Lock className="w-4 h-4 text-red-400" />
            <span>ENTER ADMIN PASSWORD</span>
          </div>

          {authError && (
            <div className="p-3 bg-red-950/80 border border-red-500 rounded-lg text-xs text-red-200 font-bold animate-shake">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            <input
              type="password"
              placeholder="Enter secure password..."
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              autoFocus
              className="w-full bg-black border-2 border-red-500/50 rounded-xl px-4 py-3 text-sm text-red-300 placeholder-red-700/50 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-500/30 text-center font-mono font-bold tracking-widest"
            />
            <button
              type="submit"
              disabled={isAuthenticating || !passwordInput.trim()}
              className="w-full py-3 bg-red-600 hover:bg-red-500 disabled:bg-slate-800 disabled:text-slate-600 text-white font-black text-xs uppercase tracking-widest rounded-xl transition-all cursor-pointer shadow-lg shadow-red-950/50"
            >
              {isAuthenticating ? "VERIFYING CREDENTIALS..." : "UNLOCK ADMIN PANEL"}
            </button>
          </form>

          <button
            type="button"
            onClick={onNavigateHome}
            className="text-[11px] text-gray-500 hover:text-gray-300 underline uppercase tracking-wider cursor-pointer pt-1 block mx-auto"
          >
            ← Return to Active Terminal Room
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-grow flex flex-col h-full bg-black/60 border border-[#FF00BD]/20 rounded-xl p-4 sm:p-6 glass-panel overflow-hidden">
      {/* Top Header & Telemetry */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-900 pb-4 mb-4">
        <div className="flex items-center space-x-3">
          <div className="p-2 bg-[#FF00BD]/10 border border-[#FF00BD]/30 rounded-lg">
            <ShieldCheck className="w-6 h-6 text-[#FF00BD]" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black font-cyber tracking-widest text-white uppercase flex items-center space-x-2">
              <span>SECRET OPERATOR CONSOLE</span>
              <span className="text-[9px] font-mono px-2 py-0.5 bg-[#FF00BD]/20 border border-[#FF00BD]/40 text-[#FF00BD] rounded">
                ROUTE: /v8x-99a2-tr
              </span>
            </h2>
            <p className="text-[10px] font-mono text-gray-500 uppercase tracking-wider">
              REAL-TIME ROOM GOVERNANCE &amp; DIRECT TELEMETRY MATRIX
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {!vaultAuth && (
            <button
              type="button"
              onClick={() => setShowAuthModal(true)}
              className="px-3 py-2 bg-black border border-[#00BFFF]/50 hover:bg-[#00BFFF] hover:text-black text-[#00BFFF] rounded font-mono text-[10px] font-bold uppercase tracking-widest transition-all cursor-pointer flex items-center space-x-1"
            >
              <Lock className="w-3 h-3" />
              <span>ADMIN LOGIN</span>
            </button>
          )}
          <button
            onClick={loadVaultData}
            disabled={isLoading}
            className="px-3 py-2 bg-black border border-gray-800 hover:border-gray-600 text-gray-400 hover:text-white rounded font-mono text-[10px] uppercase tracking-wider flex items-center space-x-1 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isLoading ? "animate-spin" : ""}`} />
            <span>SYNC</span>
          </button>
          <button
            onClick={onLogout}
            className="px-4 py-2 bg-black border border-[#FF00BD]/40 hover:bg-[#FF00BD] hover:text-black text-[#FF00BD] rounded font-mono text-[10px] font-bold uppercase tracking-widest transition-all cursor-pointer"
          >
            LOG OUT ADMIN
          </button>
        </div>
      </div>

      {showAuthModal && (
        <div className="mb-4 p-4 bg-[#07090F] border border-[#00BFFF]/40 rounded-xl font-mono space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-[#00BFFF] uppercase tracking-widest flex items-center gap-2">
              <Lock className="w-4 h-4" />
              <span>SERVER ADMIN AUTHORIZATION REQUIRED</span>
            </span>
            <button
              type="button"
              onClick={() => setShowAuthModal(false)}
              className="text-xs text-gray-500 hover:text-white cursor-pointer"
            >
              CLOSE
            </button>
          </div>
          {authError && (
            <div className="p-2 bg-red-950/40 border border-red-500/40 rounded text-[11px] text-red-300">
              {authError}
            </div>
          )}
          <form onSubmit={handleAuthSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="Admin ID (e.g. admin-root)"
              value={adminIdInput}
              onChange={(e) => setAdminIdInput(e.target.value)}
              className="flex-1 bg-black border border-gray-800 rounded px-3 py-2 text-xs text-white outline-none focus:border-[#00BFFF]/50"
            />
            <input
              type="password"
              placeholder="Server Master Key"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className="flex-1 bg-black border border-gray-800 rounded px-3 py-2 text-xs text-white outline-none focus:border-[#00BFFF]/50"
            />
            <button
              type="submit"
              disabled={isAuthenticating}
              className="px-4 py-2 bg-[#00BFFF] hover:bg-[#00D5FF] text-black font-black text-xs uppercase tracking-widest rounded transition-colors cursor-pointer disabled:opacity-50"
            >
              {isAuthenticating ? "VERIFYING..." : "AUTHORIZE"}
            </button>
          </form>
        </div>
      )}

      {/* Stats Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3 mb-4">
        <div className="bg-[#050505] border border-[#00BFFF]/20 rounded-lg p-3 font-mono">
          <span className="text-[8px] text-gray-500 font-bold uppercase tracking-wider block">ACTIVE ROOMS</span>
          <span className="text-xl sm:text-2xl font-black text-[#00BFFF]">{stats?.activeRoomsCount ?? "-"}</span>
        </div>
        <div className="bg-[#050505] border border-gray-900 rounded-lg p-3 font-mono">
          <span className="text-[8px] text-gray-500 font-bold uppercase tracking-wider block">TOTAL ROOMS</span>
          <span className="text-xl sm:text-2xl font-black text-gray-300">{stats?.totalRoomsEver ?? "-"}</span>
        </div>
        <div className="bg-[#050505] border border-[#FF00BD]/20 rounded-lg p-3 font-mono">
          <span className="text-[8px] text-gray-500 font-bold uppercase tracking-wider block">USERS ONLINE</span>
          <span className="text-xl sm:text-2xl font-black text-[#FF00BD]">{stats?.activeUsersCount ?? "-"}</span>
        </div>
        <div className="bg-[#050505] border border-pink-500/20 rounded-lg p-3 font-mono">
          <span className="text-[8px] text-gray-500 font-bold uppercase tracking-wider block">MESSAGES</span>
          <span className="text-xl sm:text-2xl font-black text-pink-400">{stats?.totalMessagesSent ?? "-"}</span>
        </div>
        <div className="bg-[#050505] border border-amber-500/20 rounded-lg p-3 font-mono">
          <span className="text-[8px] text-gray-500 font-bold uppercase tracking-wider block">VIP / PRO KEYS</span>
          <span className="text-xl sm:text-2xl font-black text-amber-400">{(vips?.length || 0) + (pros?.length || 0)}</span>
        </div>
        <div className="bg-[#050505] border border-red-500/30 rounded-lg p-3 font-mono">
          <span className="text-[8px] text-red-400 font-bold uppercase tracking-wider block">OPEN REPORTS</span>
          <span className="text-xl sm:text-2xl font-black text-red-500">{openReportsCount}</span>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex border-b border-gray-900 mb-4 font-mono text-xs overflow-x-auto whitespace-nowrap scrollbar-none gap-1 pb-1">
        <button
          onClick={() => setActiveTab("reports")}
          className={`px-4 py-2.5 font-bold tracking-widest uppercase transition-colors cursor-pointer flex items-center space-x-2 ${
            activeTab === "reports"
              ? "border-b-2 border-red-500 text-red-400 bg-red-500/5"
              : "text-gray-500 hover:text-gray-300"
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>REPORTS &amp; MODERATION</span>
          {openReportsCount > 0 && (
            <span className="px-1.5 py-0.2 bg-red-500 text-black text-[9px] font-black rounded-full">
              {openReportsCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab("rooms")}
          className={`px-4 py-2.5 font-bold tracking-widest uppercase transition-colors cursor-pointer flex items-center space-x-2 ${
            activeTab === "rooms"
              ? "border-b-2 border-cyan-400 text-cyan-300 bg-cyan-500/5"
              : "text-gray-500 hover:text-gray-300"
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span>ACTIVE ROOMS &amp; RTDB ({rtdbRooms.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("vips")}
          className={`px-4 py-2.5 font-bold tracking-widest uppercase transition-colors cursor-pointer flex items-center space-x-2 ${
            activeTab === "vips"
              ? "border-b-2 border-amber-500 text-amber-400 bg-amber-500/5"
              : "text-gray-500 hover:text-gray-300"
          }`}
        >
          <Key className="w-3.5 h-3.5" />
          <span>VIP &amp; PRO LICENSES</span>
        </button>

        <button
          onClick={() => setActiveTab("online")}
          className={`px-4 py-2.5 font-bold tracking-widest uppercase transition-colors cursor-pointer flex items-center space-x-2 ${
            activeTab === "online"
              ? "border-b-2 border-[#00BFFF] text-[#00BFFF] bg-[#00BFFF]/5"
              : "text-gray-500 hover:text-gray-300"
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>ONLINE OPERATORS</span>
        </button>

        <button
          onClick={() => setActiveTab("clips")}
          className={`px-4 py-2.5 font-bold tracking-widest uppercase transition-colors cursor-pointer flex items-center space-x-2 ${
            activeTab === "clips"
              ? "border-b-2 border-[#FF00BD] text-[#FF00BD] bg-[#FF00BD]/5"
              : "text-gray-500 hover:text-gray-300"
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span>AUDIO CLIPS ({clips.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("terminal")}
          className={`px-4 py-2.5 font-bold tracking-widest uppercase transition-colors cursor-pointer flex items-center space-x-2 ${
            activeTab === "terminal"
              ? "border-b-2 border-gray-400 text-white bg-white/5"
              : "text-gray-500 hover:text-gray-300"
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>SYSTEM LOGS</span>
        </button>
      </div>

      {/* Tab Panels */}
      <div className="flex-grow overflow-y-auto pr-1 space-y-4 font-mono">
        {/* === 1. REPORTS & MODERATION === */}
        {activeTab === "reports" && (
          <div className="space-y-4">
            {/* Filters Bar */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[#050505] border border-gray-900 p-3 rounded-lg">
              <div className="flex items-center space-x-1 overflow-x-auto w-full sm:w-auto">
                {(["ALL", "OPEN", "REMOVED", "RESTORED", "DISMISSED"] as const).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setReportFilter(filter)}
                    className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded transition-all cursor-pointer ${
                      reportFilter === filter
                        ? "bg-red-500/20 text-red-400 border border-red-500/40"
                        : "text-gray-500 hover:text-gray-300"
                    }`}
                  >
                    {filter}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-gray-600 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Search DNA, reference..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-black border border-gray-900 rounded pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-700 outline-none focus:border-gray-700"
                />
              </div>
            </div>

            {filteredReports.length === 0 ? (
              <div className="border border-dashed border-gray-900 rounded-lg p-12 text-center bg-black/20">
                <ShieldCheck className="w-8 h-8 text-gray-700 mx-auto mb-2" />
                <p className="text-xs text-gray-500 font-bold uppercase tracking-wider">
                  No moderation reports matching criteria.
                </p>
                <p className="text-[10px] text-gray-600 mt-1">
                  Community reports will appear here with reported author and reporter device codes.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredReports.map((report) => {
                  const isAuditOpen = selectedAuditReportId === report.id;
                  const isRemoved = report.status === "REMOVED";

                  return (
                    <div
                      key={report.id}
                      className={`border rounded-xl p-4 bg-[#050505] transition-all ${
                        isRemoved
                          ? "border-red-900/40 bg-red-950/5"
                          : report.status === "RESTORED"
                          ? "border-emerald-900/40 bg-emerald-950/5"
                          : report.status === "DISMISSED"
                          ? "border-gray-900 opacity-70"
                          : "border-red-500/30"
                      }`}
                    >
                      {/* Top Meta Line */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-900 pb-2.5 mb-3">
                        <div className="flex items-center space-x-2">
                          <span className="text-xs font-black text-white uppercase tracking-wider">
                            {report.reference || report.id}
                          </span>
                          <span className="text-[9px] px-2 py-0.5 bg-gray-900 text-gray-400 border border-gray-800 rounded font-bold uppercase">
                            TYPE: {report.targetType}
                          </span>
                          <span
                            className={`text-[9px] px-2 py-0.5 rounded font-black tracking-wider uppercase ${
                              report.status === "REMOVED"
                                ? "bg-red-500/20 text-red-400 border border-red-500/30"
                                : report.status === "RESTORED"
                                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                                : report.status === "DISMISSED"
                                ? "bg-gray-800 text-gray-400"
                                : "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                            }`}
                          >
                            STATUS: {report.status}
                          </span>
                        </div>

                        <span className="text-[9px] text-gray-500">
                          {new Date(report.createdAt).toLocaleString()}
                        </span>
                      </div>

                      {/* Device Fingerprints (ADMIN-ONLY ACCESS) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 bg-black/60 border border-gray-900 rounded-lg mb-3">
                        <div>
                          <span className="text-[8px] text-red-400 font-black uppercase tracking-widest block">
                            REPORTED AUTHOR DEVICE CODE:
                          </span>
                          <span className="text-xs font-black text-red-300 font-mono tracking-wider">
                            {report.reportedAuthorDna || "UNKNOWN"}
                          </span>
                        </div>
                        <div>
                          <span className="text-[8px] text-[#00BFFF] font-black uppercase tracking-widest block">
                            REPORTER DEVICE CODE:
                          </span>
                          <span className="text-xs font-black text-[#00BFFF] font-mono tracking-wider">
                            {report.reporterDna || "ANONYMOUS"}
                          </span>
                        </div>
                      </div>

                      {/* Report Reason & Details */}
                      <div className="mb-3 space-y-1 text-xs">
                        <div className="flex items-center space-x-2">
                          <span className="text-[9px] text-gray-500 font-bold uppercase tracking-wider">REASON:</span>
                          <span className="text-white font-bold tracking-wider uppercase">{report.reason}</span>
                        </div>
                        {report.explanation && (
                          <div className="text-[11px] text-gray-400 italic bg-gray-950/40 p-2 rounded border border-gray-900/60">
                            "{report.explanation}"
                          </div>
                        )}
                      </div>

                      {/* Content Preview */}
                      {report.targetContent && (
                        <div className="p-3 bg-black border border-gray-900 rounded-lg mb-3 text-xs space-y-1">
                          <div className="text-[9px] text-gray-500 font-bold uppercase tracking-wider">
                            TARGET CONTENT PREVIEW:
                          </div>
                          {report.targetContent.title && (
                            <div className="font-bold text-white uppercase tracking-wide">
                              {report.targetContent.title}
                            </div>
                          )}
                          {report.targetContent.summary && (
                            <div className="text-gray-400 text-[11px] line-clamp-2">
                              {report.targetContent.summary}
                            </div>
                          )}
                          {report.targetContent.text && (
                            <div className="text-gray-300 text-[11px]">
                              {report.targetContent.text}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Actions Toolbar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-900">
                        <div className="flex flex-wrap items-center gap-2">
                          {report.status !== "REMOVED" ? (
                            <button
                              onClick={() => handleRemovePost(report.id)}
                              className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white font-black text-[9px] tracking-widest rounded transition-colors uppercase cursor-pointer flex items-center space-x-1"
                            >
                              <EyeOff className="w-3 h-3" />
                              <span>REMOVE POST</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => handleRestorePost(report.id)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-black font-black text-[9px] tracking-widest rounded transition-colors uppercase cursor-pointer flex items-center space-x-1"
                            >
                              <Eye className="w-3 h-3" />
                              <span>RESTORE POST</span>
                            </button>
                          )}

                          {report.status !== "DISMISSED" && (
                            <button
                              onClick={() => handleDismissReport(report.id)}
                              className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-gray-300 font-black text-[9px] tracking-widest rounded transition-colors uppercase cursor-pointer"
                            >
                              DISMISS
                            </button>
                          )}

                          <button
                            onClick={() => setSelectedAuditReportId(isAuditOpen ? null : report.id)}
                            className="px-3 py-1.5 bg-black border border-gray-800 hover:border-gray-700 text-gray-400 hover:text-white font-bold text-[9px] tracking-widest rounded transition-colors uppercase cursor-pointer flex items-center space-x-1"
                          >
                            <FileText className="w-3 h-3" />
                            <span>AUDIT TRAIL ({report.auditTrail?.length || 0})</span>
                            {isAuditOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        </div>
                      </div>

                      {/* Expandable Audit Trail & Note append */}
                      {isAuditOpen && (
                        <div className="mt-3 pt-3 border-t border-gray-900 space-y-3 bg-black/40 p-3 rounded-lg">
                          <div className="text-[10px] text-gray-400 font-bold uppercase tracking-wider flex items-center space-x-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-red-400" />
                            <span>MODERATOR ACTIONS AUDIT LOG</span>
                          </div>

                          {report.auditTrail && report.auditTrail.length > 0 ? (
                            <div className="space-y-1.5 text-[10px]">
                              {report.auditTrail.map((entry, idx) => (
                                <div key={idx} className="p-2 bg-black border border-gray-900 rounded flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                  <div>
                                    <span className="font-bold text-white uppercase">{entry.action}</span>
                                    <span className="text-gray-500 ml-2">by Admin: <strong className="text-red-400">{entry.actorAdminId}</strong></span>
                                    {entry.note && (
                                      <div className="text-gray-400 italic mt-0.5">Note: "{entry.note}"</div>
                                    )}
                                  </div>
                                  <span className="text-[9px] text-gray-600">
                                    {new Date(entry.timestamp).toLocaleString()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[10px] text-gray-600 italic">No previous moderator actions recorded.</p>
                          )}

                          {/* Add audit note form */}
                          <div className="flex items-center space-x-2 pt-1">
                            <input
                              type="text"
                              placeholder="Append moderator note..."
                              value={noteInputText[report.id] || ""}
                              onChange={(e) => setNoteInputText({ ...noteInputText, [report.id]: e.target.value })}
                              className="flex-1 bg-black border border-gray-800 rounded px-2.5 py-1 text-xs text-white placeholder-gray-700 outline-none focus:border-gray-700"
                            />
                            <button
                              onClick={() => handleAddAuditNote(report.id)}
                              className="px-3 py-1 bg-gray-900 hover:bg-gray-800 text-gray-300 font-bold text-[9px] uppercase tracking-wider rounded cursor-pointer"
                            >
                              ADD NOTE
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* === ACTIVE ROOMS & RTDB SYNCHRONIZATION === */}
        {activeTab === "rooms" && (
          <div className="space-y-4">
            {/* Daily Usage Quota & Cloudflare D1 identity overview */}
            <div className="bg-[#050505] border border-cyan-500/20 rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-900 pb-2.5">
                <div>
                  <span className="text-xs font-black text-cyan-400 uppercase tracking-widest flex items-center gap-2">
                    <Database className="w-4 h-4 text-cyan-400" />
                    <span>DEVICE IDENTITY &amp; MEDIA QUOTA SYNCHRONIZATION</span>
                  </span>
                  <span className="text-[10px] text-gray-500">
                    Direct Cloudflare D1 Identity + Firebase Realtime Database
                  </span>
                </div>
                <div className="text-[11px] font-mono text-cyan-300 font-bold bg-cyan-950/40 border border-cyan-500/40 px-3 py-1 rounded-lg">
                  ADMIN IDENTITY: {myDna}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="bg-black/60 border border-gray-900 rounded-lg p-3">
                  <span className="text-[9px] text-gray-500 font-bold uppercase tracking-wider block">
                    TODAY'S DATE KEY
                  </span>
                  <span className="text-xs font-mono font-bold text-white">
                    {getTodayDateKey()}
                  </span>
                  <span className="text-[8px] text-gray-600 block mt-0.5">
                    {getDailyMediaStorageKey()}
                  </span>
                </div>

                <div className="bg-black/60 border border-gray-900 rounded-lg p-3">
                  <span className="text-[9px] text-gray-500 font-bold uppercase tracking-wider block">
                    LOCAL MEDIA USAGE
                  </span>
                  <span className="text-xs font-mono font-bold text-cyan-300">
                    {localMediaUsage} / {FREE_TIER_DAILY_MEDIA_LIMIT} IMAGES
                  </span>
                  <span className="text-[8px] text-gray-600 block mt-0.5">
                    Resets automatically at 00:00 midnight
                  </span>
                </div>

                <div className="bg-black/60 border border-gray-900 rounded-lg p-3 flex flex-col justify-between">
                  <span className="text-[9px] text-gray-500 font-bold uppercase tracking-wider block">
                    QUOTA ACTION
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem(getDailyMediaStorageKey());
                      setLocalMediaUsage(0);
                    }}
                    className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white rounded text-[10px] font-bold uppercase transition-colors cursor-pointer w-fit mt-1"
                  >
                    RESET DAILY MEDIA COUNT
                  </button>
                </div>
              </div>
            </div>

            {/* Active Realtime Rooms list */}
            <div className="bg-[#050505] border border-gray-900 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-gray-900 pb-2">
                <span className="text-xs font-black text-white uppercase tracking-widest flex items-center gap-2">
                  <Radio className="w-4 h-4 text-cyan-400" />
                  <span>LIVE RTDB ROOM PAYLOADS ({rtdbRooms.length})</span>
                </span>
                <span className="text-[9px] text-emerald-400 font-bold">
                  ● REALTIME SYNCED
                </span>
              </div>

              {rtdbRooms.length === 0 ? (
                <div className="border border-dashed border-gray-900 rounded-lg p-8 text-center bg-black/20">
                  <Database className="w-6 h-6 text-gray-700 mx-auto mb-2" />
                  <p className="text-xs text-gray-500 font-bold uppercase tracking-wider">
                    No active room payloads currently in Firebase Realtime Database.
                  </p>
                  <p className="text-[10px] text-gray-600 mt-1">
                    Rooms automatically initialize upon creation and purge when the countdown expires.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {rtdbRooms.map((room) => {
                    const duration = room.timerSeconds || 300;
                    const elapsed = Math.floor((Date.now() - room.createdAt) / 1000);
                    const remaining = Math.max(0, duration - elapsed);

                    return (
                      <div
                        key={room.roomCode}
                        className="p-3 bg-black/80 border border-cyan-500/20 rounded-xl flex flex-col justify-between space-y-2.5 shadow-md"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-mono font-bold text-white tracking-widest">
                            ROOM: <span className="text-cyan-400">{room.roomCode}</span>
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 bg-cyan-950/60 border border-cyan-500/40 text-cyan-300 rounded font-mono font-bold uppercase">
                            {room.roomType || "PRIVATE"}
                          </span>
                        </div>

                        <div className="space-y-1 text-[10px] font-mono text-slate-400">
                          <div>CREATOR: <span className="text-slate-200">{room.creatorDna}</span></div>
                          <div>MESSAGES: <span className="text-cyan-300 font-bold">{room.messageCount}</span></div>
                          <div>
                            REMAINING:{" "}
                            <span className={remaining <= 10 ? "text-rose-400 font-bold animate-pulse" : "text-emerald-400 font-bold"}>
                              {Math.floor(remaining / 60)}m {remaining % 60}s
                            </span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-gray-900 flex items-center justify-between">
                          <span className="text-[9px] text-slate-600">
                            {new Date(room.createdAt).toLocaleTimeString()}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Purge room payload ${room.roomCode} from Firebase RTDB?`)) {
                                clearRoomPayload(room.roomCode);
                              }
                            }}
                            className="px-2 py-0.5 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-600/40 text-rose-300 rounded text-[9px] font-mono font-bold uppercase transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>PURGE</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* === 2. VIP & PRO LICENSES === */}
        {activeTab === "vips" && (
          <div className="space-y-6">
            {/* VIP Controls */}
            <div className="bg-[#050505] border border-amber-500/20 rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-900 pb-2">
                <span className="text-xs font-black text-amber-400 uppercase tracking-widest flex items-center space-x-2">
                  <Key className="w-4 h-4" />
                  <span>VIP REGISTER ({vips.length})</span>
                </span>
                <span className="text-[10px] text-gray-500">AUTHORITY: SERVER ALLOWLIST</span>
              </div>

              <form onSubmit={handleGrantVip} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  placeholder="TARGET OPERATOR DNA (e.g. AB12C)"
                  value={vipTargetDna}
                  onChange={(e) => setVipTargetDna((e.target.value || "").toUpperCase())}
                  className="flex-1 bg-black border border-gray-800 rounded px-3 py-2 text-xs text-amber-300 uppercase tracking-widest outline-none focus:border-amber-500/50 font-mono"
                />
                <select
                  value={vipDuration}
                  onChange={(e) => setVipDuration(e.target.value)}
                  className="bg-black border border-gray-800 rounded px-3 py-2 text-xs text-white outline-none"
                >
                  <option value="1d">1 DAY</option>
                  <option value="3d">3 DAYS</option>
                  <option value="7d">7 DAYS</option>
                  <option value="30d">30 DAYS</option>
                  <option value="forever">PERMANENT</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-widest rounded transition-colors cursor-pointer"
                >
                  GRANT VIP
                </button>
              </form>

              {vips.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-2">
                  {vips.map((v, i) => (
                    <div key={i} className="flex items-center justify-between p-2 bg-black border border-gray-900 rounded text-xs">
                      <div>
                        <span className="font-bold text-amber-400">{v.dna}</span>
                        <span className="text-[9px] text-gray-500 block">
                          {v.permanent ? "PERMANENT" : `Expires: ${new Date(v.expiresAt).toLocaleDateString()}`}
                        </span>
                      </div>
                      <button
                        onClick={() => handleRevokeVip(v.dna)}
                        className="text-red-500 hover:text-red-400 p-1 cursor-pointer"
                        title="Revoke"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* PRO Controls */}
            <div className="bg-[#050505] border border-[#00BFFF]/20 rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-900 pb-2">
                <span className="text-xs font-black text-[#00BFFF] uppercase tracking-widest flex items-center space-x-2">
                  <Sparkles className="w-4 h-4" />
                  <span>PRO MEMBERSHIP REGISTER ({pros.length})</span>
                </span>
              </div>

              <form onSubmit={handleGrantProRemote} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  placeholder="TR-V868D"
                  value={targetDna}
                  onChange={(e) => {
                    setTargetDna(e.target.value);
                    if (proActionError) setProActionError(null);
                  }}
                  className="flex-1 bg-black border border-gray-800 rounded px-3 py-2 text-xs text-[#00BFFF] uppercase tracking-widest outline-none focus:border-[#00BFFF]/50 font-mono"
                />
                <select
                  value={proDuration}
                  onChange={(e) => setProDuration(e.target.value)}
                  className="bg-black border border-gray-800 rounded px-3 py-2 text-xs text-white outline-none"
                >
                  <option value="1m">1 MONTH</option>
                  <option value="3m">3 MONTHS</option>
                  <option value="1y">1 YEAR</option>
                  <option value="forever">LIFETIME</option>
                </select>
                <button
                  type="button"
                  disabled={isGrantingPro}
                  onClick={handleGrantProRemote}
                  className="px-4 py-2 bg-[#00BFFF] hover:bg-[#00D5FF] text-black font-black text-xs uppercase tracking-widest rounded transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 shrink-0"
                >
                  {isGrantingPro && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isGrantingPro ? "GRANTING..." : "GRANT PRO"}</span>
                </button>
              </form>

              {proActionError && (
                <div className="p-2.5 bg-red-950/40 border border-red-500/40 rounded text-xs text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{proActionError}</span>
                </div>
              )}

              {proActionSuccess && (
                <div className="p-2.5 bg-emerald-950/40 border border-emerald-500/40 rounded text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{proActionSuccess}</span>
                </div>
              )}

              {proListError && (
                <div className="p-2.5 bg-amber-950/30 border border-amber-500/30 rounded text-[11px] text-amber-300 flex items-center justify-between gap-2">
                  <span>{proListError}</span>
                  {!vaultAuth && (
                    <button
                      type="button"
                      onClick={() => setShowAuthModal(true)}
                      className="px-2 py-1 bg-amber-500 text-black font-bold rounded text-[10px] uppercase cursor-pointer shrink-0"
                    >
                      AUTHENTICATE
                    </button>
                  )}
                </div>
              )}

              {pros.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-2">
                  {pros.map((p, i) => (
                    <div key={i} className="flex items-center justify-between p-2 bg-black border border-gray-900 rounded text-xs">
                      <div>
                        <span className="font-bold text-[#00BFFF]">{p.dna}</span>
                        <span className="text-[9px] text-gray-500 block">
                          {p.permanent ? "LIFETIME" : `Expires: ${new Date(p.expiresAt).toLocaleDateString()}`}
                        </span>
                      </div>
                      <button
                        onClick={() => handleRevokePro(p.dna)}
                        className="text-red-500 hover:text-red-400 p-1 cursor-pointer"
                        title="Revoke"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Emergency Nuclear Purge */}
            <div className="p-4 bg-red-950/20 border border-red-500/30 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-black text-red-400 uppercase tracking-wider block">
                  EMERGENCY STATE PURGE (NUKE)
                </span>
                <span className="text-[10px] text-gray-500">
                  Resets active rooms, resets message counts, purges memory caches. Requires master authorization.
                </span>
              </div>
              <button
                onClick={handleNukeDatabase}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase tracking-widest rounded transition-colors cursor-pointer flex items-center space-x-1"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>NUKE DATABASE</span>
              </button>
            </div>
          </div>
        )}

        {/* === 3. ONLINE OPERATORS === */}
        {activeTab === "online" && (
          <div className="space-y-4">
            <div className="bg-[#050505] border border-gray-900 rounded-xl p-4">
              <span className="text-xs font-black text-white uppercase tracking-widest block mb-3">
                LIVE OPERATOR TELEMETRY ({stats?.onlineUsers?.length || 0})
              </span>

              {stats?.onlineUsers && stats.onlineUsers.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {stats.onlineUsers.map((u: any, i: number) => (
                    <div key={i} className="p-3 bg-black border border-gray-900 rounded text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-black text-[#00BFFF]">{u.dna}</span>
                        <span className="text-[9px] px-1.5 py-0.2 bg-emerald-500/10 text-emerald-400 rounded">
                          ONLINE
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-400">ALIAS: {u.nickname || "Anonymous"}</div>
                      <div className="text-[9px] text-gray-500">ROOM: {u.roomCode || "LOBBY"}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">No operators registered within active window.</p>
              )}
            </div>
          </div>
        )}

        {/* === 4. AUDIO CLIPS === */}
        {activeTab === "clips" && (
          <div className="space-y-4">
            <div className="bg-[#050505] border border-gray-900 rounded-xl p-4">
              <span className="text-xs font-black text-white uppercase tracking-widest block mb-3">
                AUDIO TRANSMISSIONS REGISTER ({clips.length})
              </span>

              {clips.length > 0 ? (
                <div className="space-y-2">
                  {clips.map((clip) => (
                    <div key={clip.id} className="p-3 bg-black border border-gray-900 rounded flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-white uppercase tracking-wider">{clip.title || clip.id}</span>
                        <div className="text-[10px] text-gray-500">DNA: {clip.dna} • Duration: {clip.duration || "N/A"}</div>
                      </div>
                      <button
                        onClick={() => handleDeleteClip(clip.id)}
                        className="px-2.5 py-1.5 bg-red-950/40 border border-red-500/30 hover:bg-red-600 text-red-400 hover:text-white rounded text-[10px] font-bold uppercase transition-colors cursor-pointer flex items-center space-x-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>DELETE</span>
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">No active audio clips registered.</p>
              )}
            </div>
          </div>
        )}

        {/* === 5. SYSTEM LOGS === */}
        {activeTab === "terminal" && (
          <div className="bg-black border border-gray-900 rounded-xl p-4 h-96 overflow-y-auto space-y-1 text-xs select-text">
            <div className="text-gray-500 pb-2 border-b border-gray-900 text-[10px]">
              [SYSTEM] Telemetry streaming active. Encryption standards: AES-GCM / SHA-256 HMAC.
            </div>
            {terminalLogs.map((log, i) => (
              <div key={i} className="text-gray-400 break-all leading-normal">
                {log}
              </div>
            ))}
            <div className="text-[#00BFFF]">[SYSTEM] Vault-X secure console active. All operations logged to server audit trail.</div>
          </div>
        )}
      </div>
    </div>
  );
}
