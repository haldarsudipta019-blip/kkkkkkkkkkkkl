import React, { useState } from "react";
import { Lock, AlertTriangle, Check, Copy, Trash2, Eye, Shield, Maximize2, FileText, Download, Save } from "lucide-react";
import { Message, P2PFileCardState } from "../types";

interface MessageItemProps {
  msg: Message;
  isMine: boolean;
  myDna?: string;
  copiedMessageId?: string | null;
  revealedMediaIds?: Set<string>;
  isNearDecay?: boolean;
  onSwipeReply?: () => void;
  onCopyMessage?: (id: string, text: string) => void;
  onDeleteMessage?: (id: string) => void;
  onToggleReveal?: (id: string) => void;
  onOpenLightbox?: (url: string) => void;
  onImageLoad?: () => void;
  p2pCardState?: P2PFileCardState;
  onDownloadP2PFile?: (msg: Message) => void;
  onSaveAgainP2PFile?: (transferId: string) => void;
}

export const MessageItem: React.FC<MessageItemProps> = ({
  msg,
  isMine,
  copiedMessageId,
  isNearDecay = false,
  onCopyMessage,
  onDeleteMessage,
  onOpenLightbox,
  onImageLoad,
  p2pCardState,
  onDownloadP2PFile,
  onSaveAgainP2PFile,
}) => {
  const [imageError, setImageError] = useState(false);

  // Check if payload is an image (by type or Base64 WebP prefix)
  const isImage =
    msg.type === "image" ||
    (typeof msg.mediaUrl === "string" && msg.mediaUrl.startsWith("data:image/")) ||
    (typeof msg.fileUrl === "string" && msg.fileUrl.startsWith("data:image/"));

  const isAudio =
    msg.type === "audio" ||
    (typeof msg.fileUrl === "string" && msg.fileUrl.startsWith("data:audio/"));

  // Check if decryption is still pending or payload unreadable
  const isDecryptionPending =
    msg.text === "[NULLSTATE DECRYPTION PENDING...]" ||
    msg.text === "[Decryption Key Pending]" ||
    (msg.isEncrypted && !msg.text && !msg.mediaUrl && !msg.fileUrl);

  const imageSrc =
    msg.mediaUrl ||
    msg.fileUrl ||
    (typeof msg.text === "string" && msg.text.startsWith("data:image/") ? msg.text : "");

  if (msg.p2pKind === "p2p-file-accept") return null;

  const isP2PFile = msg.p2pKind === "p2p-file-offer";
  const displayFileName = (msg.fileName || "shared-file").replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_").slice(0, 160);
  const formatFileSize = (size: number) => {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  };
  const fileStatus = p2pCardState?.status || "waiting";
  const fileStatusLabel = fileStatus === "waiting" ? "Waiting for peer..." : fileStatus === "connecting" ? "Connecting..." : fileStatus === "streaming" ? "Streaming..." : fileStatus === "complete" ? "Completed" : "Error";

  return (
    <div
      className={`flex flex-col max-w-[92%] sm:max-w-[72%] lg:max-w-[64%] ${
        isMine ? "self-end items-end ml-auto" : "self-start items-start mr-auto"
      } relative group animate-in fade-in duration-200 shrink-0 flex-shrink-0`}
    >
      {/* Sender Metadata Tag */}
      <div className={`flex items-center gap-1.5 px-1 mb-0.5 text-[10px] font-mono text-slate-400 ${isMine ? "justify-end" : "justify-start"}`}>
        <span className="text-xs">{msg.gender === "girl" ? "👩" : "👦"}</span>
        <span className={isMine ? "text-cyan-300 font-semibold" : "text-slate-300 font-semibold"}>
          {msg.nickname || "OPERATIVE"}
        </span>
        <span className="text-slate-600 text-[10px]">[{msg.senderDna || "OP"}]</span>
        {msg.isEncrypted && (
          <span className="text-[9px] font-mono text-cyan-400/80 bg-cyan-950/40 px-1 py-0.2 rounded border border-cyan-800/40">
            NULLSTATE
          </span>
        )}
      </div>

      {/* Message Bubble Container */}
      <div
        className={`rounded-[1.25rem] p-3 sm:p-3.5 text-sm font-sans relative backdrop-blur-md transition-all shadow-md min-w-[120px] ${
          isMine
            ? "rounded-br-md bg-cyan-950/30 border border-cyan-500/40 text-cyan-50 shadow-[0_2px_14px_rgba(6,182,212,0.12)]"
            : "rounded-bl-md bg-[#111624]/90 border border-slate-800/90 text-slate-100 shadow-[0_2px_14px_rgba(0,0,0,0.4)]"
        }`}
      >
        {/* Reply quote snippet */}
        {msg.replyTo && (
          <div className="mb-2 p-2 bg-slate-950/70 border-l-2 border-cyan-400 rounded-r-lg font-mono text-xs text-slate-400 truncate">
            <span className="text-cyan-300 font-bold">&gt;&gt; &lt;{msg.replyTo.sender}&gt;: </span>
            <span className="text-slate-300">{msg.replyTo.text}</span>
          </div>
        )}

        {/* 1. Status Indicator: Decryption Pending */}
        {isP2PFile ? (
          <div className="w-full min-w-0 max-w-sm space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 text-cyan-300" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-100 truncate text-[13px]" title={displayFileName}>{displayFileName}</div>
                <div className="text-[10px] text-slate-400 font-mono truncate">{formatFileSize(msg.fileSize || 0)} · {p2pCardState?.usedTurn ? "TURN Relay • 50 MB Max" : "Direct P2P • Unlimited"}</div>
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
              <span>{fileStatusLabel}</span><span>{p2pCardState?.progress || 0}%</span>
            </div>
            <div className="h-1 rounded-full bg-slate-900 overflow-hidden border border-slate-700">
              <div className={`h-full transition-all ${fileStatus === "error" ? "bg-rose-500" : fileStatus === "complete" ? "bg-emerald-400" : "bg-cyan-400"}`} style={{ width: `${fileStatus === "complete" ? 100 : p2pCardState?.progress || 0}%` }} />
            </div>
            {fileStatus !== "complete" && p2pCardState?.errorMessage && <div className="text-[10px] text-rose-300 font-mono">{p2pCardState.errorMessage}</div>}
            {!isMine && fileStatus !== "complete" && fileStatus !== "streaming" && fileStatus !== "connecting" && (
              <button type="button" onClick={() => onDownloadP2PFile?.(msg)} className="w-full min-h-10 flex items-center justify-center gap-2 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 active:scale-[0.99] text-slate-950 font-bold text-xs transition-all">
                <Download className="w-3.5 h-3.5" /> Download
              </button>
            )}
            {!isMine && fileStatus === "complete" && p2pCardState?.blobUrl && (
              <div className="space-y-2">
                <button type="button" onClick={() => onSaveAgainP2PFile?.(msg.transferId || "")} className="w-full min-h-10 flex items-center justify-center gap-2 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 active:scale-[0.99] text-slate-950 font-bold text-xs transition-all">
                  <Save className="w-3.5 h-3.5" /> Save File
                </button>
                <button type="button" onClick={() => onSaveAgainP2PFile?.(msg.transferId || "")} className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-200 font-bold text-xs transition-colors border border-slate-700">
                  <Save className="w-3.5 h-3.5" /> Save Again
                </button>
              </div>
            )}
          </div>
        ) : isDecryptionPending ? (
          <div className="flex items-center gap-2 py-1.5 px-2.5 rounded-lg bg-cyan-950/40 border border-cyan-500/30 text-cyan-300 font-mono text-xs shadow-inner">
            <Lock className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />
            <span className="tracking-wide animate-pulse font-medium">
              [NULLSTATE DECRYPTION PENDING...]
            </span>
          </div>
        ) : isImage ? (
          /* 2. Base64 WebP Image Renderer with Graceful Fallback Guard */
          <div className="relative my-1 max-w-xs">
            {!imageSrc ? (
              <div className="flex items-center gap-2 py-1.5 px-2.5 rounded-lg bg-cyan-950/40 border border-cyan-500/30 text-cyan-300 font-mono text-xs shadow-inner">
                <Lock className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />
                <span className="tracking-wide animate-pulse font-medium">
                  [NULLSTATE DECRYPTION PENDING...]
                </span>
              </div>
            ) : imageError ? (
              <div className="p-2.5 text-xs font-mono text-cyan-400/90 bg-cyan-950/30 border border-cyan-500/30 rounded-lg flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-cyan-400 animate-pulse shrink-0" />
                <span className="animate-pulse">[NULLSTATE MEDIA RECONSTRUCTION PENDING...]</span>
              </div>
            ) : (
              <div className="relative group max-w-full">
                <img
                  src={imageSrc}
                  alt="Encrypted media payload"
                  onLoad={onImageLoad}
                  onError={() => setImageError(true)}
                  className="max-w-full rounded-lg border border-cyan-500/20 shadow-md object-contain w-full h-auto max-h-[380px] sm:max-h-[460px] cursor-pointer hover:opacity-95 transition-all"
                  onClick={() => onOpenLightbox?.(imageSrc)}
                />
                <div className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded bg-black/80 border border-cyan-500/40 text-[9px] font-mono text-cyan-300 font-semibold backdrop-blur-md flex items-center gap-1 shadow-sm pointer-events-none">
                  <Shield className="w-2.5 h-2.5 text-cyan-400" />
                  <span>NULLSTATE WEBP</span>
                </div>
                {onOpenLightbox && (
                  <button
                    type="button"
                    onClick={() => onOpenLightbox(imageSrc)}
                    className="absolute bottom-2 right-2 p-1 rounded-md bg-black/80 border border-slate-700 text-slate-300 hover:text-cyan-300 backdrop-blur-sm transition-colors cursor-pointer"
                    title="Expand image"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        ) : isAudio ? (
          /* 3. Audio Note */
          <div className="p-2 bg-slate-950/60 rounded-lg border border-slate-800">
            <audio controls src={msg.fileUrl || msg.mediaUrl} className="w-full max-w-xs" />
          </div>
        ) : (
          /* 4. Text Content */
          <p className="break-words whitespace-pre-wrap leading-relaxed font-mono text-xs sm:text-sm">
            {msg.text && msg.text.trim() && msg.text !== "[EMPTY MESSAGE]" ? (
              msg.text
            ) : (
              <span className="flex items-center gap-1.5 text-cyan-400/80 font-mono text-xs italic animate-pulse">
                <Lock className="w-3 h-3 text-cyan-400 shrink-0" />
                [NULLSTATE DECRYPTION PENDING...]
              </span>
            )}
          </p>
        )}
      </div>

      {/* Timestamp & Action Buttons */}
      <div className="flex items-center gap-2 mt-0.5 px-1 text-[9px] font-mono text-slate-500 font-medium">
        <span>
          {new Date(msg.timestamp || Date.now()).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>

        {msg.type === "text" && msg.text && !isDecryptionPending && onCopyMessage && (
          <button
            type="button"
            onClick={() => onCopyMessage(msg.id, msg.text || "")}
            className="hover:text-cyan-400 transition-colors p-0.5 rounded cursor-pointer flex items-center gap-0.5"
            title="Copy message text"
          >
            {copiedMessageId === msg.id ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span className="text-emerald-400 font-bold text-[9px]">COPIED</span>
              </>
            ) : (
              <Copy className="w-3 h-3 text-slate-500 hover:text-slate-300" />
            )}
          </button>
        )}

        {isMine && onDeleteMessage && (
          <button
            type="button"
            onClick={() => onDeleteMessage(msg.id)}
            title="Delete message from room"
            className="text-slate-500 hover:text-rose-400 transition-colors p-0.5 rounded cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
};
