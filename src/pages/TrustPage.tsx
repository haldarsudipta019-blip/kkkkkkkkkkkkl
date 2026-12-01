import React from "react";
import { Github, Lock, Globe, ShieldCheck, ArrowLeft, CheckCircle2, XCircle } from "lucide-react";

export interface TrustPageProps {
  onBack?: () => void;
}

export const TrustPage: React.FC<TrustPageProps> = ({ onBack }) => {
  const jsonLdPayload = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": "Phantom Chat",
    "url": "https://phantomchat.space",
    "operatingSystem": "Web Browser",
    "applicationCategory": "SecurityApplication",
    "description": "Account-free, ephemeral terminal web application featuring RAM-only data persistence, client-side cryptographic primitives, and zero server logging.",
    "downloadUrl": "https://github.com/phantomxchat-dev/phantomchat-client",
    "sameAs": "https://github.com/phantomxchat-dev/phantomchat-client",
    "offers": {
      "@type": "Offer",
      "price": "0",
      "priceCurrency": "USD"
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-16 flex flex-col gap-6 text-left font-sans w-full max-w-full overflow-x-hidden">
      {/* Hidden JSON-LD Structured Data Injection */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdPayload) }}
      />

      {/* Optional Back Button */}
      {onBack && (
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-[#0c1017]/95 border border-slate-800 hover:border-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
            <span>Back to Terminal</span>
          </button>
        </div>
      )}

      {/* Page Header */}
      <div>
        <h1 className="text-2xl sm:text-4xl lg:text-5xl font-bold text-white mb-2">
          Protocol & Security Transparency
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 break-words mb-4">
          Ephemeral room architecture with clear operational privacy limits.
        </p>

        {/* Machine Verifiable Architecture Banner */}
        <div className="text-[10px] tracking-widest text-cyan-400 font-mono uppercase bg-cyan-950/60 border border-cyan-500/30 px-2.5 py-1 rounded-full w-fit mb-3">
          MACHINE VERIFIABLE ARCHITECTURE
        </div>
        <p className="text-xs sm:text-sm text-slate-400 break-words leading-relaxed mb-6">
          Phantom Chat operates with an open client, browser-side cryptographic features, and ephemeral room design. Room state is intended to be temporary, while hosting, storage, CAPTCHA, security, and other operational providers may still process technical records.
        </p>
      </div>

      {/* Card 1: Verified Open Source Client */}
      <div className="bg-[#0c1017]/95 backdrop-blur-xl border border-cyan-500/20 rounded-xl p-4 sm:p-6 md:p-8 shadow-2xl">
        <div className="bg-cyan-950/40 border border-cyan-500/30 text-cyan-400 p-2.5 rounded-lg w-fit mb-4">
          <Github className="w-6 h-6" />
        </div>
        <h2 className="text-white font-semibold text-xl mb-2">
          Verified Open Source Client
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 break-words leading-relaxed opacity-100">
          The WebGL/React frontend is 100% public. Full source is maintained at{" "}
          <a
            href="https://github.com/phantomxchat-dev/phantomchat-client"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-400 hover:text-cyan-300 underline font-medium"
          >
            GitHub repo
          </a>
        </p>
      </div>

      {/* Card 2: Ephemeral Room State */}
      <div className="bg-[#0c1017]/95 backdrop-blur-xl border border-cyan-500/20 rounded-xl p-4 sm:p-6 md:p-8 shadow-2xl">
        <div className="bg-cyan-950/40 border border-cyan-500/30 text-cyan-400 p-2.5 rounded-lg w-fit mb-4">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-white font-semibold text-xl mb-2">
          Ephemeral Room State
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 break-words leading-relaxed opacity-100">
          Room messages and media are designed for temporary handling and may be cleared when a room is closed. This does not guarantee instant deletion of provider-side technical records, browser copies, backups, screenshots, or files saved by participants.
        </p>
      </div>

      {/* Card 3: No Identity Required */}
      <div className="bg-[#0c1017]/95 backdrop-blur-xl border border-cyan-500/20 rounded-xl p-4 sm:p-6 md:p-8 shadow-2xl">
        <div className="bg-cyan-950/40 border border-cyan-500/30 text-cyan-400 p-2.5 rounded-lg w-fit mb-4">
          <Globe className="w-6 h-6" />
        </div>
        <h2 className="text-white font-semibold text-xl mb-2">
          No Identity Required
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 break-words leading-relaxed opacity-100">
          Pairing uses short-lived 6-digit sync codes without requiring an account, email, or phone number. A Device ID is pseudonymous app identity—not GPS, advertising, or movement tracking—but it should not be treated as complete anonymity.
        </p>
      </div>

      {/* Card 4: Browser-Native Encryption */}
      <div className="bg-[#0c1017]/95 backdrop-blur-xl border border-cyan-500/20 rounded-xl p-4 sm:p-6 md:p-8 shadow-2xl">
        <div className="bg-cyan-950/40 border border-cyan-500/30 text-cyan-400 p-2.5 rounded-lg w-fit mb-4">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h2 className="text-white font-semibold text-xl mb-2">
          Browser-Native Encryption
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 break-words leading-relaxed opacity-100">
          All end-to-end payload operations utilize client-side cryptographic primitives prior to edge broadcast.
        </p>
      </div>

      {/* Section 5: The Verdict for Privacy Advocates */}
      <div className="bg-[#0c1017]/95 backdrop-blur-xl border border-cyan-500/20 rounded-xl p-4 sm:p-6 md:p-8 shadow-2xl">
        <h2 className="text-2xl font-bold text-white mb-4">
          The Verdict for Privacy Advocates
        </h2>
        <p className="text-xs sm:text-sm text-slate-400 break-words mb-6">
          Phantom Chat's open-client model makes important client behavior inspectable, while the Privacy Notice explains the operational services involved in delivering and protecting the app.
        </p>

        <div className="overflow-x-auto -mx-2 sm:mx-0">
          <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[540px]">
            <thead>
              <tr className="border-b border-cyan-500/20 text-zinc-400 font-mono text-[11px] sm:text-xs uppercase tracking-wider">
                <th className="py-3 px-3">Architecture Pillar</th>
                <th className="py-3 px-3 text-cyan-400">Phantom Chat Protocol</th>
                <th className="py-3 px-3 text-zinc-500">Traditional Platforms</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              <tr>
                <td className="py-3.5 px-3 text-white font-medium">Frontend Code</td>
                <td className="py-3.5 px-3 text-cyan-400 font-medium">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>100% Open & Auditable</span>
                  </div>
                </td>
                <td className="py-3.5 px-3 text-zinc-400">
                  <div className="flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>Closed / Proprietary</span>
                  </div>
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-3 text-white font-medium">Account Identity</td>
                <td className="py-3.5 px-3 text-cyan-400 font-medium">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Zero Identity Required</span>
                  </div>
                </td>
                <td className="py-3.5 px-3 text-zinc-400">
                  <div className="flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>Required / Linked to Identity</span>
                  </div>
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-3 text-white font-medium">Data Retention</td>
                <td className="py-3.5 px-3 text-cyan-400 font-medium">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Temporary Room State</span>
                  </div>
                </td>
                <td className="py-3.5 px-3 text-zinc-400">
                  <div className="flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>Persistent Database Logs</span>
                  </div>
                </td>
              </tr>
              <tr>
                <td className="py-3.5 px-3 text-white font-medium">Payload Encryption</td>
                <td className="py-3.5 px-3 text-cyan-400 font-medium">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Client-Side Cryptographic Primitives</span>
                  </div>
                </td>
                <td className="py-3.5 px-3 text-zinc-400">
                  <div className="flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>Server-Side / Decryptable in Transit</span>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 6: NullState Cryptographic Engine */}
      <div className="mt-8 p-4 sm:p-6 md:p-8 bg-slate-900/60 border border-cyan-900/40 rounded-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <h2 className="text-xl font-bold text-white">
            NullState Cryptographic Engine
          </h2>
          <span className="text-[10px] tracking-widest text-cyan-400 font-mono uppercase border border-cyan-900/50 px-2 py-0.5 rounded">
            [ 4-PHASE ARCHITECTURE ]
          </span>
        </div>
        <p className="text-xs sm:text-sm text-slate-400 break-words mb-6">
          Deep-dive cryptographic mechanics powering zero-knowledge session routing.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 mt-6">
          {/* Phase 1: Identity & Key Exchange */}
          <div className="bg-slate-950/70 border border-slate-800 p-4 rounded-lg hover:border-cyan-500/40 transition-all group">
            <div className="flex items-center gap-2 mb-3">
              <svg
                className="w-5 h-5 text-cyan-400 shrink-0 inline-block mr-2"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M8 7h12m0 0l-4 4m4-4-4-4"
                />
              </svg>
              <span className="font-semibold text-white">Phase 1: Identity & Key Exchange</span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-300 break-words whitespace-normal leading-relaxed">
              RSA-4096 signature verification paired with prime256v1 ECDH handshake for zero-trust peer authentication.
            </p>
          </div>

          {/* Phase 2: Outer Packet Auth */}
          <div className="bg-slate-950/70 border border-slate-800 p-4 rounded-lg hover:border-cyan-500/40 transition-all group">
            <div className="flex items-center gap-2 mb-3">
              <svg
                className="w-5 h-5 text-cyan-400 shrink-0 inline-block mr-2"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                />
              </svg>
              <span className="font-semibold text-white">Phase 2: Outer Packet Auth</span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-300 break-words whitespace-normal leading-relaxed">
              IPsec-inspired HMAC-SHA256 authentication preventing packet injection and replay attacks.
            </p>
          </div>

          {/* Phase 3: Hybrid Cipher Engine */}
          <div className="bg-slate-950/70 border border-slate-800 p-4 rounded-lg hover:border-cyan-500/40 transition-all group">
            <div className="flex items-center gap-2 mb-3">
              <svg
                className="w-5 h-5 text-cyan-400 shrink-0 inline-block mr-2"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                />
              </svg>
              <span className="font-semibold text-white">Phase 3: Hybrid Cipher Engine</span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-300 break-words whitespace-normal leading-relaxed">
              High-throughput ChaCha20-Poly1305 for text streams; hardware-accelerated AES-256-GCM for binary media payloads.
            </p>
          </div>

          {/* Phase 4: Double Ratchet State Mutation */}
          <div className="bg-slate-950/70 border border-slate-800 p-4 rounded-lg hover:border-cyan-500/40 transition-all group">
            <div className="flex items-center gap-2 mb-3">
              <svg
                className="w-5 h-5 text-cyan-400 shrink-0 inline-block mr-2"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              <span className="font-semibold text-white">Phase 4: Double Ratchet State Mutation</span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-300 break-words whitespace-normal leading-relaxed">
              HKDF root key rotation per payload execution with immediate zero-state memory wiping.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TrustPage;
