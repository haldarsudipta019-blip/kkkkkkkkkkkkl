import React from "react";
import { ShieldCheck, ShieldAlert, Lock, AlertTriangle, Sparkles, Terminal } from "lucide-react";

export type PhantomClearance = "18_unrestricted" | "under_18_protected";

export interface AgeGateModalProps {
  isOpen: boolean;
  onSelectClearance: (tier: PhantomClearance) => void;
  onCancel?: () => void;
}

export function AgeGateModal({ isOpen, onSelectClearance, onCancel }: AgeGateModalProps) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
      className="fixed inset-0 z-[999] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-lg bg-zinc-950/95 border-2 border-cyan-500/40 rounded-2xl p-5 sm:p-7 shadow-[0_0_50px_rgba(6,182,212,0.25)] text-left font-mono overflow-hidden flex flex-col gap-5 select-none">
        {/* Subtle Cyberpunk Scanline Glow */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-cyan-500 via-amber-400 to-rose-500 animate-pulse" />
        
        {/* Header Badge & Title */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[10px] tracking-widest text-cyan-400 uppercase bg-cyan-950/70 border border-cyan-500/30 px-2.5 py-1 rounded-full w-fit">
            <Terminal className="w-3 h-3 text-cyan-400" />
            <span>NULLSTATE SAFETY SHIELD // CLEARANCE PROTOCOL</span>
          </div>

          <h2
            id="age-gate-title"
            className="text-xl sm:text-2xl font-bold text-white tracking-wide flex items-center gap-2"
          >
            <span>Age & Pool Verification</span>
          </h2>

          <p className="text-xs text-zinc-400 leading-relaxed font-sans">
            Phantom Chat enforces absolute volatile pool separation between adults and minors.
            Zero cookies, zero persistent databases. Your clearance exists exclusively in volatile
            RAM (<span className="text-cyan-300 font-mono">sessionStorage</span>) and purges upon tab closure.
          </p>
        </div>

        {/* Clearance Stream Buttons */}
        <div className="flex flex-col gap-3 pt-1">
          {/* OPTION 1: UNRESTRICTED ACCESS (18+) */}
          <button
            type="button"
            onClick={() => onSelectClearance("18_unrestricted")}
            className="group relative flex flex-col p-4 rounded-xl border border-cyan-500/40 bg-zinc-900/90 hover:bg-cyan-950/40 hover:border-cyan-400 transition-all text-left cursor-pointer shadow-lg active:scale-[0.99]"
          >
            <div className="flex items-center justify-between w-full mb-1.5">
              <span className="text-xs sm:text-sm font-bold text-cyan-300 tracking-wider flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400 group-hover:scale-110 transition-transform" />
                <span>[ UNRESTRICTED ACCESS // 18+ ]</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950 border border-cyan-500/50 text-cyan-400">
                POOL: ADULT
              </span>
            </div>
            <p className="text-[11px] text-zinc-300 font-sans leading-normal">
              Operators age 18 and older. Standard ephemeral encryption with unfiltered peer matching.
              Direct pairing locked strictly to verified adult queue (<span className="text-cyan-400 font-mono">/queues/adult</span>).
            </p>
          </button>

          {/* OPTION 2: PROTECTED STREAM (UNDER 18) */}
          <button
            type="button"
            onClick={() => onSelectClearance("under_18_protected")}
            className="group relative flex flex-col p-4 rounded-xl border border-amber-500/40 bg-zinc-900/90 hover:bg-amber-950/40 hover:border-amber-400 transition-all text-left cursor-pointer shadow-lg active:scale-[0.99]"
          >
            <div className="flex items-center justify-between w-full mb-1.5">
              <span className="text-xs sm:text-sm font-bold text-amber-300 tracking-wider flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400 group-hover:scale-110 transition-transform" />
                <span>[ PROTECTED STREAM // UNDER 18 ]</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950 border border-amber-500/50 text-amber-400">
                POOL: MINOR
              </span>
            </div>
            <p className="text-[11px] text-zinc-300 font-sans leading-normal">
              Operators under 18 years old. Activates the 2-Pass Canonical Edge Sanitizer, homoglyph flattening,
              and strict anti-grooming link/contact shield (<span className="text-amber-400 font-mono">/queues/under_18</span>).
            </p>
          </button>
        </div>

        {/* Zero-Persistence Security Badges */}
        <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-500 font-mono">
          <div className="flex items-center gap-1.5">
            <Lock className="w-3 h-3 text-cyan-400" />
            <span>RAM-ONLY PURGE</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-amber-400" />
            <span>NO DISK LOGS</span>
          </div>
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="w-3 h-3 text-rose-400" />
            <span>CROSS-POOL ISOLATION</span>
          </div>
        </div>

        {/* Optional Back / Cancel button */}
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-center text-xs text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer py-1"
          >
            ← Return to Landing Page
          </button>
        )}
      </div>
    </div>
  );
}
