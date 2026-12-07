import React, { useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clipboard,
  Code2,
  Copy,
  Download,
  KeyRound,
  Laptop,
  MessageSquare,
  ShieldCheck,
  Terminal,
  Users,
  Zap,
} from "lucide-react";

interface DownloadCliPageProps {
  onBack?: () => void;
  onOpenTerminal?: () => void;
}

const terminalCommands = [
  {
    command: "phantom create [--ttl <mins>]",
    description: "Create a self-destructing encrypted room with anti-spam verification and a mandatory #hash invite link. The default TTL is 2 minutes.",
  },
  {
    command: "phantom join <room>#<key>",
    description: "Join an active room with its room code and #hash secret key. Bare room codes without a #hash are rejected.",
  },
  {
    command: "phantom pair <code>",
    description: "Sync your CLI TR-XXXXX identity with phantomchat.space using a 6-digit browser pairing code.",
  },
  {
    command: "phantom inbox",
    description: "Check and decrypt incoming room invitations and direct transmissions sent to your TR-XXXXX Device ID.",
  },
  {
    command: "phantom contacts",
    description: "View verified contacts and pending handshake requests.",
  },
  {
    command: "phantom contact add <TR-xxxxx>",
    description: "Send a verified contact handshake request to another operator.",
  },
  {
    command: "phantom contact accept <TR-xxxxx|id>",
    description: "Accept an incoming contact handshake request.",
  },
  {
    command: "phantom --help / phantom -h",
    description: "Display usage instructions and exit codes.",
  },
];

const roomCommands = [
  {
    command: "/inbox",
    description: "View synced transmissions without leaving an active chat room.",
  },
  {
    command: "/contacts",
    description: "Check verified contacts mid-session.",
  },
  {
    command: "/panic",
    description: "Emergency wipe: destroy the active room on the server, purge local session keys from memory, and exit.",
  },
  {
    command: "/exit",
    description: "Disconnect and leave the room cleanly.",
  },
];

const capabilities = [
  {
    icon: KeyRound,
    title: "Mandatory #hash encryption",
    text: "The NullState decryption key stays inside the URL #hash fragment and never touches Phantom Chat servers.",
  },
  {
    icon: Laptop,
    title: "Cross-device inbox",
    text: "Pair your terminal with phantomchat.space using a 6-digit code to share your TR-XXXXX identity, contacts, and encrypted inbox.",
  },
  {
    icon: Zap,
    title: "Live presence and /panic",
    text: "Track active room participants and wipe sensitive rooms instantly with the /panic command.",
  },
  {
    icon: MessageSquare,
    title: "Text-focused speed",
    text: "phantom-cli is built for fast, distraction-free encrypted text. Open the same #hash room link in the web app for files and media.",
  },
];

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-cyan-500/25 bg-slate-950/70 px-2.5 text-[10px] font-mono font-semibold text-cyan-300 transition-colors hover:border-cyan-400/60 hover:bg-cyan-950/30 active:scale-[0.98]"
      title={`Copy ${value}`}
      aria-label={`Copy command ${value}`}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

function CommandCard({ command, description }: { command: string; description: string }) {
  return (
    <article className="group rounded-2xl border border-slate-800/90 bg-[#080c14]/80 p-4 shadow-[0_10px_35px_rgba(0,0,0,0.16)] transition-colors hover:border-cyan-500/30">
      <div className="flex items-start justify-between gap-3">
        <code className="min-w-0 break-all rounded-lg bg-black/40 px-2.5 py-2 text-[11px] font-mono font-semibold leading-relaxed text-cyan-200 sm:text-xs">
          {command}
        </code>
        <CopyButton value={command} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-slate-400">{description}</p>
    </article>
  );
}

export function DownloadCliPage({ onBack, onOpenTerminal }: DownloadCliPageProps) {
  return (
    <div className="min-h-full w-full overflow-y-auto bg-transparent text-slate-100">
      <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-800 bg-slate-950/60 text-slate-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"
                aria-label="Go back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <div className="flex items-center gap-2 text-[10px] font-mono font-bold uppercase tracking-[0.22em] text-cyan-400">
                <Terminal className="h-3.5 w-3.5" /> Phantom CLI
              </div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">Command reference</h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                Fast, account-free encrypted text from your terminal, paired with the Phantom web companion for rooms, files, and media.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://github.com/phantomxchat-dev/PHANTOMCLI"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-950/30 px-4 text-xs font-bold text-cyan-200 transition-colors hover:border-cyan-300 hover:bg-cyan-900/40 hover:text-white"
            >
              <Download className="h-4 w-4" /> Get phantom.exe from GitHub
            </a>
            {onOpenTerminal && (
              <button
                type="button"
                onClick={onOpenTerminal}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400"
              >
                Open web terminal <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </header>

        <section className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {capabilities.map(({ icon: Icon, title, text }) => (
            <article key={title} className="rounded-2xl border border-cyan-500/15 bg-[#070b13]/70 p-4 backdrop-blur-sm">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-950/30 text-cyan-300">
                <Icon className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">{text}</p>
            </article>
          ))}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-cyan-400">01 // Terminal</p>
                <h2 className="mt-1 text-xl font-semibold text-white">Terminal commands</h2>
              </div>
              <Code2 className="h-5 w-5 text-slate-600" />
            </div>
            <div className="space-y-3">
              {terminalCommands.map((item) => <CommandCard key={item.command} {...item} />)}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em] text-cyan-400">02 // Active room</p>
                <h2 className="mt-1 text-xl font-semibold text-white">In-room slash commands</h2>
              </div>
              <MessageSquare className="h-5 w-5 text-slate-600" />
            </div>
            <div className="space-y-3">
              {roomCommands.map((item) => <CommandCard key={item.command} {...item} />)}
            </div>
          </section>
        </div>

        <section className="mt-8 grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="rounded-2xl border border-slate-800/90 bg-[#080c14]/80 p-5 sm:p-6">
            <div className="flex items-center gap-2 text-cyan-400">
              <Users className="h-4 w-4" />
              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em]">Anonymous identity</p>
            </div>
            <h2 className="mt-2 text-xl font-semibold text-white">No signup required</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              On first run, phantom locally generates a persistent <code className="text-cyan-300">TR-XXXXX</code> Device ID and a deterministic <code className="text-cyan-300">phantom-XXXX</code> codename. No email, password, or account is required.
            </p>
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-950/15 p-3 text-xs leading-relaxed text-emerald-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>Your identity is generated locally and can be paired to the web companion through a short-lived 6-digit code.</span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-[#080c14]/80 p-5 sm:p-6">
            <div className="flex items-center gap-2 text-cyan-400">
              <Download className="h-4 w-4" />
              <p className="text-[10px] font-mono font-bold uppercase tracking-[0.2em]">Optional global access</p>
            </div>
            <h2 className="mt-2 text-xl font-semibold text-white">Add Windows PATH</h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">Run these PowerShell commands to make <code className="text-cyan-300">phantom.exe</code> available from any terminal directory.</p>
            <a
              href="https://github.com/phantomxchat-dev/PHANTOMCLI"
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
            >
              <Code2 className="h-3.5 w-3.5" /> Open the PHANTOMCLI GitHub repository
              <ChevronRight className="h-3.5 w-3.5" />
            </a>
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-800 bg-black/45">
              <pre className="overflow-x-auto p-3 text-[10px] leading-relaxed text-cyan-200"><code>{`New-Item -ItemType Directory -Force -Path "$env:LOCALAPPDATA\\PhantomCLI"
Move-Item -Path "$env:USERPROFILE\\Downloads\\phantom.exe" -Destination "$env:LOCALAPPDATA\\PhantomCLI\\phantom.exe" -Force
[Environment]::SetEnvironmentVariable("PATH", [Environment]::GetEnvironmentVariable("PATH", [EnvironmentVariableTarget]::User) + ";$env:LOCALAPPDATA\\PhantomCLI", [EnvironmentVariableTarget]::User)`}</code></pre>
              <div className="border-t border-slate-800 p-2">
                <CopyButton value={`New-Item -ItemType Directory -Force -Path "$env:LOCALAPPDATA\\PhantomCLI"\nMove-Item -Path "$env:USERPROFILE\\Downloads\\phantom.exe" -Destination "$env:LOCALAPPDATA\\PhantomCLI\\phantom.exe" -Force\n[Environment]::SetEnvironmentVariable("PATH", [Environment]::GetEnvironmentVariable("PATH", [EnvironmentVariableTarget]::User) + ";$env:LOCALAPPDATA\\PhantomCLI", [EnvironmentVariableTarget]::User)`} />
              </div>
            </div>
          </div>
        </section>

        <footer className="mt-8 flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-5 text-[11px] leading-relaxed text-slate-500">
          <Clipboard className="h-3.5 w-3.5 text-cyan-500" />
          <span>For files and media, open the same #hash room link at</span>
          <a className="text-cyan-400 hover:text-cyan-300" href="https://phantomchat.space" target="_blank" rel="noreferrer">phantomchat.space</a>
          <span>.</span>
        </footer>
      </div>
    </div>
  );
}
