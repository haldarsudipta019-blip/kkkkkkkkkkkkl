import React from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, ShieldAlert, Lock, Sparkles, X } from "lucide-react";

export type PhantomClearance = "18_unrestricted" | "under_18_protected";

export interface AgeGateModalProps {
  isOpen: boolean;
  onSelectClearance: (tier: PhantomClearance) => void;
  onCancel?: () => void;
}

export function AgeGateModal({ isOpen, onSelectClearance, onCancel }: AgeGateModalProps) {
  if (!isOpen) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
      className="fixed inset-0 z-[999] flex items-center justify-center p-4 sm:p-6 bg-[#02040a]/80 backdrop-blur-xl animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-xl bg-[#0a0f18]/95 border border-white/10 rounded-3xl p-5 sm:p-7 shadow-[0_24px_80px_rgba(0,0,0,0.55)] text-left overflow-hidden flex flex-col gap-6 select-none">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent" />

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-cyan-300/80">Phantom Chat</div>
            <h2 id="age-gate-title" className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Choose your access lane
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-slate-400">
              Select the pool that matches your age. Rooms stay temporary, and the two pools never mix.
            </p>
          </div>
          {onCancel && (
            <button type="button" onClick={onCancel} className="rounded-full p-2 text-slate-500 hover:bg-white/5 hover:text-white transition-colors" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Clearance Stream Buttons */}
        <div className="grid gap-3 sm:grid-cols-2">
          {/* OPTION 1: UNRESTRICTED ACCESS (18+) */}
          <button
            type="button"
            onClick={() => onSelectClearance("18_unrestricted")}
            className="group relative flex flex-col justify-between gap-6 p-4 sm:p-5 rounded-2xl border border-cyan-400/25 bg-cyan-400/[0.04] hover:bg-cyan-400/[0.09] hover:border-cyan-300/60 transition-all text-left cursor-pointer active:scale-[0.99]"
          >
            <div className="flex items-center justify-between w-full mb-1.5">
              <span className="text-sm font-semibold text-cyan-200 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-300 group-hover:scale-110 transition-transform" />
                <span>18 and over</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-1 rounded-full bg-cyan-300/10 text-cyan-200">
                ADULT
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Standard temporary rooms and adult-only matching.
            </p>
          </button>

          {/* OPTION 2: PROTECTED STREAM (UNDER 18) */}
          <button
            type="button"
            onClick={() => onSelectClearance("under_18_protected")}
            className="group relative flex flex-col justify-between gap-6 p-4 sm:p-5 rounded-2xl border border-amber-300/25 bg-amber-300/[0.04] hover:bg-amber-300/[0.09] hover:border-amber-200/60 transition-all text-left cursor-pointer active:scale-[0.99]"
          >
            <div className="flex items-center justify-between w-full mb-1.5">
              <span className="text-sm font-semibold text-amber-200 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-300 group-hover:scale-110 transition-transform" />
                <span>Under 18</span>
              </span>
              <span className="text-[10px] font-mono px-2 py-1 rounded-full bg-amber-300/10 text-amber-200">
                PROTECTED
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Protected matching with stricter safety and contact controls.
            </p>
          </button>
        </div>

        <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 font-mono">
          <div className="flex items-center gap-1.5">
            <Lock className="w-3 h-3 text-cyan-400" />
            <span>RAM-ONLY</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-amber-400" />
            <span>NO DISK LOGS</span>
          </div>
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3 h-3 text-emerald-400" />
            <span>SEPARATE POOLS</span>
          </div>
        </div>

        {/* Optional Back / Cancel button */}
        {onCancel && <button type="button" onClick={onCancel} className="text-center text-xs text-slate-500 hover:text-slate-200 transition-colors cursor-pointer py-1">Return to landing page</button>}
      </div>
    </div>,
    document.body
  );
}
