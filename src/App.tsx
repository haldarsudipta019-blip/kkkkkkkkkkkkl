import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { 
  Menu, ShieldCheck, Zap, LogOut, Radio, Send, Image as ImageIcon, 
  Mic, Square, Sparkles, RefreshCw, AlertCircle, Trash2, Check, Copy, Download,
  ExternalLink, Phone, Database, Play, Pause, CircleStop, Clock,
  Shield, MessageSquare, Film, Heart, MessageCircle, Share2, Upload, Volume2, VolumeX, Eye,
  Smile, Globe, HelpCircle, Plus, X, Smartphone, Monitor, ArrowLeft, Link, Reply, Mail, Users, Lightbulb, Lock
} from "lucide-react";
import { Message, RoomConfig, DBStats, VipCheckResponse, Clip, ClipComment } from "./types";
import { getDeviceDNA, getStoredDeviceDNA } from "./utils/dna";
import {
  getPersistentDeviceId,
  generateSecondaryHardwareHashIdAsync,
  getSecondaryHardwareFingerprintString,
  getAudioContextLatencyAsync,
} from "./utils/deviceId";
import {
  computeDeviceFingerprint,
  getCrossBrowserDeviceId,
  getHardwareFingerprintDetails,
  generateDeterministicTRId,
} from "./utils/deviceFingerprint";
import {
  isMobileDevice,
  computeMobileHardwareDeviceId,
  getSynchronousMobileDeviceId,
} from "./utils/deviceHash";
import { uploadRoomMedia, compressImageFile, isValidMediaUrl } from "./utils/firebaseStorage";
import {
  getDailyMediaUploadCount,
  incrementDailyMediaUploadCount,
  checkMediaUploadQuota,
  FREE_TIER_ROOM_TIMER_SECONDS,
} from "./utils/usageTracker";
import {
  sendRoomMessage,
  subscribeToRoomMessages,
  sendTransmission,
  subscribeToTransmissions,
  removeTransmissionFromRtdb,
  deleteRoomMessageFromRtdb,
  clearRoomPayload,
  setRoomConfigInRtdb,
  subscribeToRoomConfig,
  getRoomConfigFromRtdb,
  toggleRoomLockInRtdb,
  registerParticipantAndCheckLockInRtdb,
  normalizeDeviceId,
  subscribeToProLicense,
} from "./utils/realtimeDb";
import {
  P2PTransferManager,
  sendRtdbP2PSignal,
  subscribeRtdbP2PSignals,
  clearRtdbP2PSignal,
  cleanupRtdbP2PSignals,
  P2P_CONNECTION_TIMEOUT_MS,
  P2P_NAT_BLOCKED_MESSAGE,
} from "./utils/webrtc";
import { ParticleBackground } from "./components/ParticleBackground";
import WorldChat from "./components/WorldChat";
import FaqPage from "./components/FaqPage";
import { TrustPage } from "./pages/TrustPage";
import LegalPage, { type LegalPageKind } from "./pages/LegalPage";

const isTrustRoute = (loc?: Location) => {
  if (typeof window === "undefined") return false;
  const l = loc || window.location;
  if (!l) return false;
  const hostname = (l.hostname || "").toLowerCase();
  const pathname = (l.pathname || "").toLowerCase();
  const isSubdomain = hostname.startsWith("trust.") || hostname === "trust";
  const isPath = pathname === "/trust" || pathname.startsWith("/trust/");
  return isSubdomain || isPath;
};

const LEGAL_PATHS: LegalPageKind[] = ["privacy", "terms", "acceptable-use", "safety", "security", "cookies", "accessibility"];
const isLegalPath = (pathname: string) => LEGAL_PATHS.some((kind) => pathname.toLowerCase() === `/${kind}`);
const legalPathToRoute = (pathname: string) => pathname.toLowerCase().slice(1) as LegalPageKind;

import { LandingPage } from "./components/LandingPage";
import { SwipeableMessage } from "./components/SwipeableMessage";
import EntryAnimation from "./components/EntryAnimation";
import ResponsiveLoadingVideo from "./components/ResponsiveLoadingVideo";
import { InboxView } from "./components/InboxView";
import { IdeasBoard } from "./components/IdeasBoard";
import FriendsPage from "./components/FriendsPage";
import { VaultXConsole } from "./components/VaultXConsole";
import { TurnstileWidget } from "./components/TurnstileWidget";
import { TerminalGate } from "./components/TerminalGate";
import { AgeGateModal, type PhantomClearance } from "./components/AgeGateModal";
import { NavigationDrawer } from "./components/NavigationDrawer";
import { UpdateModal } from "./components/UpdateModal";
import { initUpdateManager, subscribeToUpdates } from "./utils/pwaUpdate";
import { InnerRoomView } from "./components/InnerRoomView";
import { PairingModal } from "./components/PairingModal";
import { useSession } from "./context/SessionContext";
import { PanicCalculator, DecoyCalculator } from "./components/PanicCalculator";
import { triggerDecoyMode, exitDecoyMode, isDecoyModeActiveSession } from "./utils/panic";
import {
  createSession,
  closeSession,
  encryptPacket,
  decryptPacket,
  generateDeviceKeyPair,
  generateEphemeralPair,
  isSessionClosed,
  type SessionState,
} from "./crypto/nullstate";
import {
  generateRoomSecret,
  deriveRoomKey,
  normalizeHashKey,
  extractSecretFromInput,
  type DerivedNullStateRoomKey,
} from "./utils/crypto";
import { getPreviewMetadata } from "./utils/previewMetadata";
import { initFetchInterceptor, connectRoomStream, setParticipantToken } from "./utils/fetchInterceptor";
import { containsExplicitContent } from "./workers/relay";

initFetchInterceptor();

const MOST_USED_EMOJIS = ["😂", "❤️", "👍", "🔥", "😍", "😭", "😊", "🙏", "🤔", "👏", "🎉", "✨", "😜", "🙌", "🤣", "💔", "😘", "🙄", "👀", "😎"];

const safeStorage = {
  getItem: (key: string): string | null => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        return localStorage.getItem(key);
      }
    } catch (e) {}
    return null;
  },
  setItem: (key: string, value: string): void => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.setItem(key, value);
      }
    } catch (e) {}
  },
  removeItem: (key: string): void => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.removeItem(key);
      }
    } catch (e) {}
  }
};

const safeSessionStorage = {
  getItem: (key: string): string | null => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        return sessionStorage.getItem(key);
      }
    } catch (e) {}
    return null;
  },
  setItem: (key: string, value: string): void => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        sessionStorage.setItem(key, value);
      }
    } catch (e) {}
  },
  removeItem: (key: string): void => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        sessionStorage.removeItem(key);
      }
    } catch (e) {}
  }
};

// Setup deterministic TR-XXXXX Device DNA based on hardware canvas/WebGL + screen + CPU specs
function generateDeviceDna(): string {
  try {
    if (isMobileDevice()) {
      return getSynchronousMobileDeviceId();
    }
    return generateDeterministicTRId();
  } catch (e) {
    return "TR-7X89K";
  }
}

// Generate an extremely stable hardware-level, browser-agnostic fingerprint for the physical device
function getHardwareFingerprint(): string {
  try {
    const s = window.screen;
    const n = navigator;
    
    // Use orientation-independent width/height to avoid changes when rotating phone
    const screenMax = Math.max(s.width || 0, s.height || 0);
    const screenMin = Math.min(s.width || 0, s.height || 0);
    
    // Retrieve safe WebGL GPU information
    let gpuRenderer = "unknown-renderer";
    try {
      const canvas = document.createElement("canvas");
      const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as any;
      if (gl) {
        const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
        const unmaskedParam = debugInfo ? (debugInfo.UNMASKED_RENDERER_WEBGL || 0x9246) : 0x9246;
        gpuRenderer = gl.getParameter(unmaskedParam) || gl.getParameter(gl.RENDERER) || "unknown-renderer";
      }
    } catch (e) {
      // Safe fallback
    }

    // Stable, browser-agnostic hardware signals only
    const tz = Intl?.DateTimeFormat?.().resolvedOptions?.().timeZone || "unknown";
    const mem = (n as any).deviceMemory || 0;
    
    const rawFingerprint = [
      `screenMax:${screenMax}`,
      `screenMin:${screenMin}`,
      `dpr:${window.devicePixelRatio || 1}`,
      `cpu:${n.hardwareConcurrency || 0}`,
      `mem:${mem}`,
      `tz:${tz}`,
      `gpuRenderer:${gpuRenderer}`,
      `touch:${n.maxTouchPoints || 0}`
    ].join("|");

    // Hash the stable signals exactly as generateDeviceDna hashing logic does
    let hash = 0;
    for (let i = 0; i < rawFingerprint.length; i++) {
      hash = (hash << 5) - hash + rawFingerprint.charCodeAt(i);
      hash |= 0;
    }

    return `HW-${Math.abs(hash)}`;
  } catch (e) {
    return "fallback-fingerprint";
  }
}

async function safeFetchJson<T = any>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    const text = await res.text();
    if (text.trim().startsWith("<!DOCTYPE") || text.trim().startsWith("<html")) {
      throw new Error(`Server returned HTML instead of JSON (Status ${res.status}). Verify Firebase Hosting API rewrite configuration.`);
    }
    throw new Error(`Non-JSON response received (${contentType}): ${text.slice(0, 80)}`);
  }
  return res.json();
}

export default function App() {
  const [showIntro, setShowIntro] = useState(() => {
    try {
      const introSeen = safeSessionStorage.getItem("phantom_vault_seen") === "true";
      const prefersReduced = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      return !introSeen && !prefersReduced;
    } catch (e) {
      return false;
    }
  });

  const [introRevealed, setIntroRevealed] = useState(() => {
    try {
      const introSeen = safeSessionStorage.getItem("phantom_vault_seen") === "true";
      const prefersReduced = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // If the intro is skipped for reduced-motion users, reveal the app immediately.
      return introSeen || prefersReduced;
    } catch (e) {
      return true;
    }
  });

  // Defensive fallback: never leave the app hidden when the intro is not mounted.
  const contentRevealed = introRevealed || !showIntro;

  // Navigation / Routing
  const [route, setRoute] = useState<"landing" | "gate" | "chat" | "v8x-99a2-tr" | "world-chat" | "globallobby" | "faq" | "inbox" | "ideas" | "friends" | "trust" | LegalPageKind>(() => {
    try {
      if (typeof window !== "undefined" && window.location) {
        if (window.location.pathname === "/v8x-99a2-tr" || window.location.hash === "#v8x-99a2-tr") return "v8x-99a2-tr";
        if (window.location.pathname === "/vault-x") {
          window.history.replaceState({}, "", "/");
          return "landing";
        }
        if (window.location.pathname === "/inbox") return "inbox";
        if (window.location.pathname === "/friends") return "friends";
        if (window.location.pathname === "/contacts") {
          window.history.replaceState({}, "", "/friends");
          return "friends";
        }
        if (window.location.pathname === "/globallobby") return "globallobby";
        if (window.location.pathname === "/world-chat") {
          window.history.replaceState({}, "", "/globallobby");
          return "globallobby";
        }
        if (isTrustRoute(window.location)) return "trust";
        if (window.location.pathname.toLowerCase() === "/faq") return "faq";
        if (isLegalPath(window.location.pathname)) return legalPathToRoute(window.location.pathname);
        if (window.location.pathname === "/premium" || window.location.pathname === "/clearance") {
          window.history.replaceState({}, "", "/terminal");
          return "gate";
        }
        if (window.location.pathname === "/games") {
          window.history.replaceState({}, "", "/ideas");
          return "ideas";
        }
        if (window.location.pathname === "/ideas") return "ideas";
        if (window.location.pathname === "/terminal") return "gate";
        if (window.location.pathname.startsWith("/room/")) return "gate";
      }
    } catch (e) {}
    return "landing";
  });

  const [clearance, setClearance] = useState<PhantomClearance | null>(() => {
    const stored = safeSessionStorage.getItem("phantom_clearance");
    return stored === "18_unrestricted" || stored === "under_18_protected" ? stored : null;
  });
  const [showAgeGate, setShowAgeGate] = useState(false);
  const [globalLobbyAccessDenied, setGlobalLobbyAccessDenied] = useState(false);

  useEffect(() => {
    if (route === "gate" && !clearance) {
      setShowAgeGate(true);
    }
    if (route === "globallobby" && clearance !== "18_unrestricted") {
      if (clearance === "under_18_protected") {
        setGlobalLobbyAccessDenied(true);
        window.history.replaceState({}, "", "/terminal");
        setRoute("gate");
      } else {
        setShowAgeGate(true);
      }
    }
  }, [route, clearance]);

  // 6-Digit Browser Identity Sync Context
  const {
    deviceId: sessionDeviceId,
    updateDeviceId,
    isPairingModalOpen,
    pairingMode,
    openPairingModal,
    closePairingModal,
  } = useSession();

  // Client DNA & Identity Engine (Wipe-Resistant Local ID Resolution)
  const [myDna, setMyDna] = useState<string>(() => {
    return getPersistentDeviceId();
  });

  // Automatically keep myDna in sync when deviceId is updated via browser sync
  useEffect(() => {
    if (sessionDeviceId && sessionDeviceId !== myDna) {
      setMyDna(sessionDeviceId);
      safeStorage.setItem("phantom_device_id", sessionDeviceId);
      safeStorage.setItem("deviceId", sessionDeviceId);
      safeStorage.setItem("phantom_device_dna", sessionDeviceId);
    }
  }, [sessionDeviceId, myDna]);

  // Listen to global device sync events for instant UI synchronization without hard refresh
  useEffect(() => {
    const handleDeviceSync = (e: Event) => {
      const customEvent = e as CustomEvent<{ deviceId?: string; isDeviceIdLocked?: boolean }>;
      if (customEvent.detail?.deviceId) {
        const newId = customEvent.detail.deviceId.trim().toUpperCase();
        setMyDna(newId);
        safeStorage.setItem("phantom_device_id", newId);
        safeStorage.setItem("deviceId", newId);
        safeStorage.setItem("phantom_device_dna", newId);
      }
    };
    window.addEventListener("phantom_device_synced", handleDeviceSync);
    window.addEventListener("phantom_device_updated", handleDeviceSync);
    return () => {
      window.removeEventListener("phantom_device_synced", handleDeviceSync);
      window.removeEventListener("phantom_device_updated", handleDeviceSync);
    };
  }, []);

  // Dynamic GEO & SEO Title & Description Updater per Route
  useEffect(() => {
    let title = "Phantom Chat // Identity-Less Ephemeral Messaging Terminal";
    let desc = "Phantom Chat is a free account-free ephemeral messaging terminal. No accounts, no phone numbers, and no advertising profile required. Rooms are ephemeral and may be closed by hosts or safety controls.";

    if (route === "landing") {
      title = "Phantom Chat // Identity-Less Ephemeral Messaging Terminal";
      desc = "Phantom Chat is a free account-free ephemeral messaging terminal. No accounts, no phone numbers, and no advertising profile required. Rooms are ephemeral and may be closed by hosts or safety controls.";
    } else if (route === "gate" || route === "chat") {
      title = "Secure Terminal Room // Phantom Chat";
      desc = "Create or join encrypted temporary chat rooms with browser-side cryptography, ephemeral room design, and no account requirement on Phantom Chat.";
    } else if (route === "globallobby" || (route as any) === "world-chat") {
      title = "Global Lobby // Phantom Chat";
      desc = "Join the live public Global Lobby on Phantom Chat. Ephemeral real-time messaging with self-destructing text.";
    } else if (route === "faq") {
      title = "Frequently Asked Questions // Phantom Chat";
      desc = "Learn how Phantom Chat provides free ephemeral messaging, Device ID pairing, safety controls, and privacy information without accounts.";
    } else if (LEGAL_PATHS.includes(route as LegalPageKind)) {
      const legalKind = route as LegalPageKind;
      const legalTitles: Record<LegalPageKind, string> = { privacy: "Privacy Notice", terms: "Terms of Service", "acceptable-use": "Acceptable Use Policy", safety: "Safety & Child Protection", security: "Security Overview", cookies: "Cookies & Local Storage", accessibility: "Accessibility Statement" };
      title = `${legalTitles[legalKind]} // Phantom Chat`;
      desc = `${legalTitles[legalKind]} for Phantom Chat, the free ephemeral messaging service.`;
    } else if (route === "trust") {
      title = "Protocol & Security Transparency // Phantom Chat";
      desc = "Ephemeral room architecture, browser-side cryptography, safety controls, and public security information.";
    } else if (route === "v8x-99a2-tr") {
      title = "Operator Console // Phantom Chat";
      desc = "Direct system administration and live telemetry matrix.";
    } else if (route === "inbox") {
      title = "Secure Transmission Inbox // Phantom Chat";
      desc = "Encrypted peer-to-peer transmission inbox and handshake requests.";
    } else if (route === "ideas") {
      title = "Ideas Board & Protocol Council // Phantom Chat";
      desc = "Anonymous community proposal board and feature-priority voting council.";
    } else if (route === "friends") {
      title = "Secure Contacts & Peer Handshakes // Phantom Chat";
      desc = "Manage verified peer handshakes and direct secure room connections.";
    }

    document.title = title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute("content", desc);
    }
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.setAttribute("content", title);
    }
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) {
      ogDesc.setAttribute("content", desc);
    }
    const twitterTitle = document.querySelector('meta[name="twitter:title"]');
    if (twitterTitle) {
      twitterTitle.setAttribute("content", title);
    }
    const twitterDesc = document.querySelector('meta[name="twitter:description"]');
    if (twitterDesc) {
      twitterDesc.setAttribute("content", desc);
    }

    const preview = getPreviewMetadata(window.location);
    const absolutePreviewUrl = new URL(preview.imagePath, window.location.origin).href;
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.setAttribute("href", canonicalUrl);
    const ogUrl = document.querySelector('meta[property="og:url"]');
    if (ogUrl) ogUrl.setAttribute("content", canonicalUrl);
    const twitterUrl = document.querySelector('meta[name="twitter:url"]');
    if (twitterUrl) twitterUrl.setAttribute("content", canonicalUrl);
    const ogImage = document.querySelector('meta[property="og:image"]');
    if (ogImage) ogImage.setAttribute("content", absolutePreviewUrl);
    const ogSecureImage = document.querySelector('meta[property="og:image:secure_url"]');
    if (ogSecureImage) ogSecureImage.setAttribute("content", absolutePreviewUrl);
    const ogImageType = document.querySelector('meta[property="og:image:type"]');
    if (ogImageType) ogImageType.setAttribute("content", "image/png");
    const ogImageWidth = document.querySelector('meta[property="og:image:width"]');
    if (ogImageWidth) ogImageWidth.setAttribute("content", String(preview.width));
    const ogImageHeight = document.querySelector('meta[property="og:image:height"]');
    if (ogImageHeight) ogImageHeight.setAttribute("content", String(preview.height));
    const ogImageAlt = document.querySelector('meta[property="og:image:alt"]');
    if (ogImageAlt) ogImageAlt.setAttribute("content", preview.alt);
    const twitterImage = document.querySelector('meta[name="twitter:image"]');
    if (twitterImage) twitterImage.setAttribute("content", absolutePreviewUrl);
    const twitterImageAlt = document.querySelector('meta[name="twitter:image:alt"]');
    if (twitterImageAlt) twitterImageAlt.setAttribute("content", preview.alt);
  }, [route]);

  // PWA & Web App Safe Update System
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [latestUpdateVersion, setLatestUpdateVersion] = useState("2.4.0");

  useEffect(() => {
    initUpdateManager();
    const unsubscribe = subscribeToUpdates((status) => {
      if (status.updateAvailable) {
        setShowUpdateModal(true);
        if (status.latestVersion) {
          setLatestUpdateVersion(status.latestVersion);
        }
      }
    });
    return unsubscribe;
  }, []);

  // Real-time secure inbox & contacts data layer
  const [inboxEntries, setInboxEntries] = useState<any[]>([]);
  const [contactsList, setContactsList] = useState<any[]>([]);
  const [activeLobbyId, setActiveLobbyId] = useState<string | null>(null);

  const fetchInbox = React.useCallback(async () => {
    if (!myDna) return;
    try {
      const cleanDna = (myDna || "").toUpperCase();
      const res = await fetch(`/api/inbox?dna=${encodeURIComponent(cleanDna)}`, {
        headers: { "X-Device-DNA": cleanDna }
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          data.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          setInboxEntries(data);
        }
      }
    } catch (err) {
      // silent catch
    }
  }, [myDna]);

  const fetchContacts = React.useCallback(async () => {
    if (!myDna) return;
    try {
      const cleanDna = (myDna || "").toUpperCase();
      const res = await fetch(`/api/contacts/handshake?dna=${encodeURIComponent(cleanDna)}`, {
        headers: { "X-Device-DNA": cleanDna }
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : Array.isArray(data?.friends) ? data.friends : [];
        setContactsList(list);
      }
    } catch (err) {
      // silent catch
    }
  }, [myDna]);

  const refreshInboxAndContacts = React.useCallback(async () => {
    await Promise.all([fetchInbox(), fetchContacts()]);
  }, [fetchInbox, fetchContacts]);

  const handleAcceptHandshakeFromInbox = React.useCallback(
    async (entryId: string, friendRequestId?: string, fromDna?: string) => {
      const cleanMyDna = (myDna || "").toUpperCase();
      const cleanFromDna = (fromDna || "").toUpperCase();
      const hsId =
        friendRequestId ||
        entryId.replace(/^hs_/, "") ||
        (cleanMyDna && cleanFromDna
          ? cleanMyDna < cleanFromDna
            ? `${cleanMyDna}_${cleanFromDna}`
            : `${cleanFromDna}_${cleanMyDna}`
          : "");

      // Optimistically remove from pending inbox and move peer to Established Contacts
      setInboxEntries((prev) => prev.filter((item) => item.id !== entryId && item.friendRequestId !== hsId));
      if (cleanMyDna && cleanFromDna) {
        const dna1 = cleanMyDna < cleanFromDna ? cleanMyDna : cleanFromDna;
        const dna2 = cleanMyDna < cleanFromDna ? cleanFromDna : cleanMyDna;
        setContactsList((prev) => {
          const exists = prev.some((f) => f.id === hsId || (f.dna1 === dna1 && f.dna2 === dna2));
          if (exists) {
            return prev.map((f) =>
              f.id === hsId || (f.dna1 === dna1 && f.dna2 === dna2)
                ? { ...f, status: "accepted", updatedAt: Date.now() }
                : f
            );
          }
          return [
            {
              id: hsId,
              dna1,
              dna2,
              sender_dna: cleanFromDna,
              recipient_dna: cleanMyDna,
              status: "accepted",
              requesterDna: cleanFromDna,
              updatedAt: Date.now()
            },
            ...prev
          ];
        });
      }

      try {
        await removeTransmissionFromRtdb(cleanMyDna, entryId);
        if (hsId) {
          await removeTransmissionFromRtdb(cleanMyDna, hsId);
        }
        await fetch("/api/contacts/handshake", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Device-DNA": cleanMyDna
          },
          body: JSON.stringify({
            action: "ACCEPT",
            status: "accepted",
            handshakeId: hsId,
            friendRequestId: hsId,
            requesterDna: cleanMyDna,
            sender_dna: cleanFromDna
          })
        });
        await fetch(`/api/inbox?id=${encodeURIComponent(entryId)}`, {
          method: "DELETE",
          headers: { "X-Device-DNA": cleanMyDna }
        });
      } catch (e) {
        console.error("Failed to accept handshake", e);
      } finally {
        await refreshInboxAndContacts();
      }
    },
    [myDna, refreshInboxAndContacts]
  );

  const handleDeclineHandshakeFromInbox = React.useCallback(
    async (entryId: string, friendRequestId?: string, fromDna?: string) => {
      const cleanMyDna = (myDna || "").toUpperCase();
      const cleanFromDna = (fromDna || "").toUpperCase();
      const hsId = friendRequestId || entryId.replace(/^hs_/, "");

      setInboxEntries((prev) => prev.filter((item) => item.id !== entryId && item.friendRequestId !== hsId));
      setContactsList((prev) => prev.filter((f) => f.id !== hsId));

      try {
        await removeTransmissionFromRtdb(cleanMyDna, entryId);
        if (hsId) {
          await removeTransmissionFromRtdb(cleanMyDna, hsId);
        }
        await fetch("/api/contacts/handshake", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Device-DNA": cleanMyDna
          },
          body: JSON.stringify({
            action: "DECLINE",
            status: "declined",
            handshakeId: hsId,
            friendRequestId: hsId,
            requesterDna: cleanMyDna,
            sender_dna: cleanFromDna
          })
        });
        await fetch(`/api/inbox?id=${encodeURIComponent(entryId)}`, {
          method: "DELETE",
          headers: { "X-Device-DNA": cleanMyDna }
        });
      } catch (e) {
        console.error("Failed to decline handshake", e);
      } finally {
        await refreshInboxAndContacts();
      }
    },
    [myDna, refreshInboxAndContacts]
  );

  // Automatically fetch /api/inbox and contacts on page load, subscribe to Realtime DB transmissions, and refresh when switching tabs
  useEffect(() => {
    if (!myDna) return;
    refreshInboxAndContacts();

    const unsubscribeTx = subscribeToTransmissions(myDna, (rtdbItems) => {
      if (!Array.isArray(rtdbItems)) return;
      setInboxEntries((prev) => {
        const mergedMap = new Map<string, any>();
        for (const item of prev) {
          if (item && item.id) mergedMap.set(item.id, item);
        }
        for (const tx of rtdbItems) {
          if (tx && tx.id) {
            mergedMap.set(tx.id, tx);
          }
        }
        return Array.from(mergedMap.values()).sort(
          (a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0)
        );
      });
    });

    const interval = setInterval(refreshInboxAndContacts, 5000);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        refreshInboxAndContacts();
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    return () => {
      unsubscribeTx();
      clearInterval(interval);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [myDna, route, refreshInboxAndContacts]);

  const establishedContacts = contactsList.filter((f) => f.status === "accepted");

  // Handle Deterministic Hardware Fingerprinting & Cloudflare/Backend Device Sync with Collision Protocol
  useEffect(() => {
    async function performHandshake() {
      try {
        // 1. Wipe-Resistant Local ID Resolution:
        // Check localStorage.getItem('phantom_device_id'). If present, use saved ID.
        // If missing (browser data wiped), recalculate primary hardware fingerprint to recover exact same TR-XXXXX ID.
        let activeDna = getPersistentDeviceId();
        setMyDna(activeDna);
        updateDeviceId(activeDna);
        safeStorage.setItem("phantom_device_id", activeDna);
        safeStorage.setItem("deviceId", activeDna);
        safeStorage.setItem("phantom_device_dna", activeDna);

        const fpDetails = await getHardwareFingerprintDetails();

        // 2. Backend Collision Protocol:
        // Register or check Device ID against backend database.
        // If collision occurs from an unrelated device session, instruct client to use secondary TR-XXXXX hash variant.
        try {
          const syncRes = await fetch("/api/device/sync", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Device-DNA": activeDna,
            },
            body: JSON.stringify({
              fingerprint: activeDna,
              deviceId: activeDna,
              hardwareSignature: fpDetails.hardwareSignature,
              hardwareMetrics: fpDetails.metrics,
              isSecondary: false,
            }),
          });

          const syncData = await syncRes.json().catch(() => null);

          // Backend instructed client to use secondary TR-XXXXX hash variant due to collision
          if (
            syncRes.status === 409 ||
            (syncData &&
              (syncData.collision === true ||
                syncData.status === "COLLISION_DETECTED" ||
                syncData.instruction === "USE_SECONDARY_VARIANT"))
          ) {
            console.warn(
              `[BACKEND COLLISION PROTOCOL] Collision detected on ${activeDna}. Switching to secondary TR-XXXXX hash variant.`
            );
            const secondaryId = (await generateSecondaryHardwareHashIdAsync())
              .trim()
              .toUpperCase();
            activeDna = secondaryId;
            setMyDna(activeDna);
            updateDeviceId(activeDna);
            safeStorage.setItem("phantom_device_id", activeDna);
            safeStorage.setItem("deviceId", activeDna);
            safeStorage.setItem("phantom_device_dna", activeDna);

            // Re-register secondary variant with backend
            const audioLatencyMetric = await getAudioContextLatencyAsync();
            const secondarySignature = getSecondaryHardwareFingerprintString(audioLatencyMetric);
            await fetch("/api/device/sync", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Device-DNA": activeDna,
              },
              body: JSON.stringify({
                fingerprint: activeDna,
                deviceId: activeDna,
                hardwareSignature: secondarySignature,
                isSecondary: true,
              }),
            }).catch(() => {});
          } else if (syncRes.ok && syncData) {
            const returnedDeviceId = (
              syncData?.deviceId ||
              syncData?.dna ||
              syncData?.clientDna ||
              ""
            )
              .trim()
              .toUpperCase();
            if (
              returnedDeviceId &&
              !safeStorage.getItem("pairedAt") &&
              safeStorage.getItem("isDeviceIdLocked") !== "true"
            ) {
              activeDna = returnedDeviceId;
              setMyDna(activeDna);
              safeStorage.setItem("phantom_device_id", activeDna);
              safeStorage.setItem("deviceId", activeDna);
              safeStorage.setItem("phantom_device_dna", activeDna);
            }
          }
        } catch (syncErr) {
          console.warn("Cross-browser device sync fallback to local TR ID:", syncErr);
        }

        // 3. Register / Validate with backend Cloudflare D1 DNA record endpoint
        const response = await fetch("/api/dna", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Device-DNA": activeDna,
          },
          body: JSON.stringify({
            clientDna: activeDna,
            hardwareMetrics: {
              screen: fpDetails.metrics.screenDims,
              dpr: fpDetails.metrics.dpr,
              hc: fpDetails.metrics.cpuCores,
              gpu: fpDetails.metrics.gpuRenderer,
            },
          }),
        });

        if (response.ok) {
          const data = await response.json().catch(() => null);
          if (
            data &&
            data.clientDna &&
            !safeStorage.getItem("pairedAt") &&
            safeStorage.getItem("isDeviceIdLocked") !== "true"
          ) {
            const confirmedDna = String(data.clientDna).toUpperCase();
            setMyDna(confirmedDna);
            safeStorage.setItem("phantom_device_id", confirmedDna);
            safeStorage.setItem("deviceId", confirmedDna);
            safeStorage.setItem("phantom_device_dna", confirmedDna);
          }
        }
      } catch (err) {
        console.error("Hybrid Device DNA registration error:", err);
      }
    }
    performHandshake();
  }, []);
  const [nickname, setNickname] = useState(() => safeStorage.getItem("phantom_nickname") || "");
  const [gender, setGender] = useState<"boy" | "girl">(() => {
    return (safeStorage.getItem("phantom_gender") as "boy" | "girl") || "boy";
  });
  const [isVip, setIsVip] = useState<boolean>(() => {
    return safeStorage.getItem("phantom_is_vip") === "true";
  });
  const [vipDetails, setVipDetails] = useState<VipCheckResponse | null>(() => {
    try {
      const cached = safeStorage.getItem("phantom_vip_details");
      return cached ? JSON.parse(cached) : null;
    } catch (e) {
      return null;
    }
  });
  const [isPro, setIsPro] = useState<boolean>(() => {
    return safeStorage.getItem("phantom_is_pro") === "true";
  });
  const [proDetails, setProDetails] = useState<any>(() => {
    try {
      const cached = safeStorage.getItem("phantom_pro_details");
      return cached ? JSON.parse(cached) : null;
    } catch (e) {
      return null;
    }
  });
  const [roomType, setRoomType] = useState<"private" | "group">("private");
  const [pusherWarning, setPusherWarning] = useState<string | null>(null);
  const [vipOpInput, setVipOpInput] = useState("");
  const [proOpInput, setProOpInput] = useState("");

  // Listen for custom phantom_pro_updated events to trigger server-authoritative status refresh
  useEffect(() => {
    const handleProUpdate = (e?: Event) => {
      const customEvt = e as CustomEvent<{ deviceId?: string }>;
      const targetDna =
        customEvt?.detail?.deviceId ||
        safeStorage.getItem("phantom_device_id") ||
        safeStorage.getItem("deviceId") ||
        myDna;

      if (targetDna) {
        const cleanDna = targetDna.trim().toUpperCase();

        // Edge KV check
        fetch(`/api/check-pro?dna=${encodeURIComponent(cleanDna)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data && data.isPro) {
              setIsPro(true);
              setProDetails(data);
              safeStorage.setItem("phantom_is_pro", "true");
              safeStorage.setItem("phantom_pro_whitelisted", "true");
              if (data.expiry) safeStorage.setItem("phantom_pro_expiry", String(data.expiry));
              safeStorage.setItem("phantom_pro_details", JSON.stringify(data));
            }
          })
          .catch(() => {});

        // Authoritative D1 check
        fetch(`/api/database/pro/check/${encodeURIComponent(cleanDna)}`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            const serverPro = Boolean(data && data.isPro);
            setIsPro(serverPro);
            setProDetails(serverPro ? data : null);
            if (serverPro) {
              safeStorage.setItem("phantom_is_pro", "true");
              safeStorage.setItem("phantom_pro_whitelisted", "true");
              if (data.expiry) safeStorage.setItem("phantom_pro_expiry", String(data.expiry));
              safeStorage.setItem("phantom_pro_details", JSON.stringify(data));
            } else {
              if (safeStorage.getItem("phantom_is_pro") !== "true") {
                safeStorage.removeItem("phantom_is_pro");
                safeStorage.removeItem("phantom_pro_details");
                safeStorage.removeItem("phantom_pro_whitelisted");
                safeStorage.removeItem("phantom_pro_expiry");
              }
            }
          })
          .catch(() => {});
      }
    };
    window.addEventListener("phantom_pro_updated", handleProUpdate);
    return () => window.removeEventListener("phantom_pro_updated", handleProUpdate);
  }, [myDna]);

  useEffect(() => {
    safeStorage.setItem("phantom_gender", gender);
  }, [gender]);

  // Turnstile state
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [captchaError, setCaptchaError] = useState("");

  // Turnstile widget handled by TurnstileWidget component

  // Room states
  const [timerSeconds, setTimerSeconds] = useState(FREE_TIER_ROOM_TIMER_SECONDS); // Default 120s (2m) for free tier
  const [copiedDeviceId, setCopiedDeviceId] = useState(false);
  const [copiedDeviceIdToast, setCopiedDeviceIdToast] = useState(false);
  const [inputRoomCode, setInputRoomCode] = useState("");
  const [activeRoom, setActiveRoom] = useState<RoomConfig | null>(null);
  const [roomMessages, setRoomMessages] = useState<Message[]>([]);
  const [isStegoMode, setIsStegoMode] = useState(false);
  const [nullstateSession, setNullstateSession] = useState<SessionState | null>(null);
  const [roomSecretKey, setRoomSecretKey] = useState<string>(() => {
    try {
      if (typeof window !== "undefined") {
        return normalizeHashKey(window.location.hash);
      }
    } catch {}
    return "";
  });
  const roomSecretKeyRef = useRef<string>(roomSecretKey);
  roomSecretKeyRef.current = roomSecretKey;
  const derivedRoomKeysRef = useRef<DerivedNullStateRoomKey | null>(null);
  const decryptedCacheRef = useRef<Map<string, Message>>(new Map());
  const decryptQueueRef = useRef<Promise<any>>(Promise.resolve());
  const [roomAccessDeniedError, setRoomAccessDeniedError] = useState<string | null>(null);
  const [missingKeyError, setMissingKeyError] = useState<string | null>(null);

  // Realtime Firebase RTDB Pro License listener for instant cross-device sync
  useEffect(() => {
    const targetDna = safeStorage.getItem("phantom_device_id") || myDna;
    if (!targetDna) return;
    const cleanDna = targetDna.trim().toUpperCase();
    const unsubPro = subscribeToProLicense(cleanDna, (proData) => {
      if (proData && proData.isPro) {
        setIsPro(true);
        setProDetails(proData);
        safeStorage.setItem("phantom_is_pro", "true");
        safeStorage.setItem("phantom_pro_whitelisted", "true");
        if (proData.expiry) {
          safeStorage.setItem("phantom_pro_expiry", String(proData.expiry));
        }
        safeStorage.setItem("phantom_pro_details", JSON.stringify(proData));
      }
    });

    return () => {
      unsubPro();
    };
  }, [myDna]);

  // Global Clearance Verification API Sync with Cloudflare Edge on startup & room entry
  useEffect(() => {
    let isCancelled = false;

    const verifyProWithEdge = async () => {
      try {
        const targetDna =
          safeStorage.getItem("phantom_device_id") ||
          safeStorage.getItem("deviceId") ||
          myDna;
        if (!targetDna) return;
        const cleanDna = targetDna.trim().toUpperCase();

        // 1. Query Cloudflare KV endpoint
        const res = await fetch(`/api/check-pro?dna=${encodeURIComponent(cleanDna)}`);
        if (res.ok) {
          const data = await res.json();
          if (isCancelled) return;
          if (data && data.isPro) {
            setIsPro(true);
            setProDetails(data);
            safeStorage.setItem("phantom_is_pro", "true");
            safeStorage.setItem("phantom_pro_whitelisted", "true");
            if (data.expiry) {
              safeStorage.setItem("phantom_pro_expiry", String(data.expiry));
            }
            safeStorage.setItem("phantom_pro_details", JSON.stringify(data));
            return;
          }
        }

        // 2. Query authoritative D1 Pro check endpoint
        const d1Res = await fetch(`/api/database/pro/check/${encodeURIComponent(cleanDna)}`);
        if (d1Res.ok) {
          const d1Data = await d1Res.json();
          if (isCancelled) return;
          if (d1Data && d1Data.isPro) {
            setIsPro(true);
            setProDetails(d1Data);
            safeStorage.setItem("phantom_is_pro", "true");
            safeStorage.setItem("phantom_pro_whitelisted", "true");
            if (d1Data.expiry) {
              safeStorage.setItem("phantom_pro_expiry", String(d1Data.expiry));
            }
            safeStorage.setItem("phantom_pro_details", JSON.stringify(d1Data));
          }
        }
      } catch (err) {
        console.warn("[Global Pro Sync] Error checking edge clearance:", err);
      }
    };

    verifyProWithEdge();
  }, [myDna, activeRoom]);
  const nullstateSessionRef = useRef<SessionState | null>(null);
  nullstateSessionRef.current = nullstateSession;

  // NullState device key pair (generated once, held in memory only)
  const [deviceKeys, setDeviceKeys] = useState<{
    publicKeyDer: Uint8Array;
    privateKeyDer: Uint8Array;
  } | null>(null);

  useEffect(() => {
    let isMounted = true;
    (async () => {
      const pair = await generateDeviceKeyPair();
      if (isMounted) {
        setDeviceKeys({
          publicKeyDer: pair.devicePublicKeyDer,
          privateKeyDer: pair.devicePrivateKeyDer,
        });
      }
    })();
    return () => {
      isMounted = false;
    };
  }, []);

  // Initialize NullState session when entering a room (derived strictly from roomCode + URL # secretKey)
  useEffect(() => {
    let isMounted = true;
    (async () => {
      decryptedCacheRef.current.clear();

      // Invalidate the previous session synchronously before deriving the new
      // room key. React state updates are asynchronous; without clearing the
      // ref here, a fast first message after navigation could be encrypted by
      // the previous room session while roomSecretKeyRef already held the new
      // room's secret.
      derivedRoomKeysRef.current = null;
      if (nullstateSessionRef.current && !isSessionClosed(nullstateSessionRef.current)) {
        closeSession(nullstateSessionRef.current);
      }
      nullstateSessionRef.current = null;
      if (isMounted) setNullstateSession(null);

      if (!activeRoom?.roomCode || !roomSecretKey || !deviceKeys) {
        if (isMounted) {
          setMissingKeyError(null);
        }
        return;
      }

      try {
        const derived = await deriveRoomKey(activeRoom.roomCode, roomSecretKey);
        const eph = await generateEphemeralPair();

        // Role A = room creator, Role B = joiner
        const isCreator =
          (activeRoom.creatorDna || "").toUpperCase() === (myDna || "").toUpperCase();
        const role: "A" | "B" = isCreator ? "A" : "B";

        const session = createSession(
          role,
          derived.sessionId,
          {
            root: derived.rootKey,
            sendChain: role === "A" ? derived.chainAtoB : derived.chainBtoA,
            receiveChain: role === "A" ? derived.chainBtoA : derived.chainAtoB,
            sendOuter: role === "A" ? derived.outerAtoB : derived.outerBtoA,
            receiveOuter: role === "A" ? derived.outerBtoA : derived.outerAtoB,
            chainA: derived.chainAtoB,
            chainB: derived.chainBtoA,
          },
          deviceKeys.publicKeyDer,
          deviceKeys.publicKeyDer,
          eph.privateKey,
          eph.publicKey,
          eph.publicKey
        );

        if (isMounted) {
          derivedRoomKeysRef.current = derived;
          setNullstateSession(session);
          nullstateSessionRef.current = session;
          setMissingKeyError(null);
        }
      } catch (err) {
        console.error("NullState session init error:", err);
        if (isMounted) {
          derivedRoomKeysRef.current = null;
          setNullstateSession(null);
          nullstateSessionRef.current = null;
          setMissingKeyError("Invalid or malformed Secret Key.");
        }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [activeRoom?.roomCode, activeRoom?.creatorDna, roomSecretKey, deviceKeys, myDna]);

  const decryptWithFreshFallback = async (wirePacket: any): Promise<{ plaintext: Uint8Array }> => {
    const derived = derivedRoomKeysRef.current;
    if (!derived || !deviceKeys) {
      throw new Error("Missing room key derivation state");
    }
    const packetDirection = wirePacket?.header?.direction === "A->B" ? "A->B" : "B->A";
    const tempRole: "A" | "B" = packetDirection === "A->B" ? "B" : "A";
    const eph = await generateEphemeralPair();
    const tempSession = createSession(
      tempRole,
      derived.sessionId,
      {
        root: derived.rootKey,
        sendChain: tempRole === "A" ? derived.chainAtoB : derived.chainBtoA,
        receiveChain: tempRole === "A" ? derived.chainBtoA : derived.chainAtoB,
        sendOuter: tempRole === "A" ? derived.outerAtoB : derived.outerBtoA,
        receiveOuter: tempRole === "A" ? derived.outerBtoA : derived.outerAtoB,
        chainA: derived.chainAtoB,
        chainB: derived.chainBtoA,
      },
      deviceKeys.publicKeyDer,
      deviceKeys.publicKeyDer,
      eph.privateKey,
      eph.publicKey,
      eph.publicKey
    );
    try {
      return await decryptPacket(tempSession, wirePacket);
    } finally {
      closeSession(tempSession);
    }
  };

  const decryptIncomingMessage = async (msg: Message): Promise<Message> => {
    if (!msg) return msg;
    if (msg.id && decryptedCacheRef.current.has(msg.id)) {
      return decryptedCacheRef.current.get(msg.id)!;
    }
    if (!msg.isEncrypted || !msg.ciphertext) {
      return msg;
    }
    const activeSession = nullstateSessionRef.current;
    if (!activeSession || !roomSecretKeyRef.current) {
      return {
        ...msg,
        text: "[AWAITING SECRET KEY TO DECRYPT]",
        mediaUrl: "",
        fileUrl: "",
      };
    }
    try {
      // Parse the NullState wire packet from the stored ciphertext field
      let wirePacket: any;
      try {
        wirePacket = typeof msg.ciphertext === "string" ? JSON.parse(msg.ciphertext) : msg.ciphertext;
      } catch {
        return {
          ...msg,
          text: "[Legacy format - cannot decrypt with NullState]",
          mediaUrl: "",
          fileUrl: "",
        };
      }

      let result: { plaintext: Uint8Array };
      try {
        // Realtime history, RTDB, and SSE can deliver the same packet more
        // than once and in different orders. Decode from the deterministic
        // room seed first so those deliveries never mutate the live chain.
        result = await decryptWithFreshFallback(wirePacket);
      } catch {
        // Keep the live session as a compatibility fallback for packets from
        // an older in-memory session that has already advanced its chain.
        result = await decryptPacket(activeSession, wirePacket);
      }

      const plaintext = new TextDecoder().decode(result.plaintext);
      const decryptedMsg: Message =
        msg.type === "image" || msg.type === "audio"
          ? {
              ...msg,
              text: "",
              mediaUrl: plaintext,
              fileUrl: plaintext,
            }
          : {
              ...msg,
              text: plaintext,
            };

      if (msg.id) {
        decryptedCacheRef.current.set(msg.id, decryptedMsg);
      }
      return decryptedMsg;
    } catch (err) {
      console.warn("NullState Decryption error for message:", msg.id, err);
      return {
        ...msg,
        text: "[DECRYPTION FAILED // INVALID SECRET KEY]",
        mediaUrl: "",
        fileUrl: "",
      };
    }
  };

  // RTDB and both fallback streams can deliver the same packet concurrently.
  // NullState receive chains are mutable, so every individual decryption must
  // use the same queue as history/list decryption.
  const decryptMessageQueued = (msg: Message): Promise<Message> => {
    const run = () => decryptIncomingMessage(msg);
    const next = decryptQueueRef.current.then(run, run);
    decryptQueueRef.current = next.then(() => undefined, () => undefined);
    return next;
  };

  const decryptMessageList = (list: Message[]): Promise<Message[]> => {
    const run = async () => {
      const sorted = [...list].sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
      const out: Message[] = [];
      for (const m of sorted) {
        out.push(await decryptIncomingMessage(m));
      }
      return out;
    };
    const next = decryptQueueRef.current.then(run, run);
    decryptQueueRef.current = next.then(() => undefined, () => undefined);
    return next;
  };

  // Re-decrypt encrypted messages both when the NullState session becomes available
  // and when messages arrive after the session has already initialized. Without the
  // message-count trigger, a fast history/SSE response could leave a placeholder
  // permanently rendered as "AWAITING SECRET KEY".
  const pendingDecryptCount = roomMessages.reduce(
    (count, message) => count + (message?.isEncrypted && message?.ciphertext && message.text === "[AWAITING SECRET KEY TO DECRYPT]" ? 1 : 0),
    0
  );
  useEffect(() => {
    if (nullstateSession && pendingDecryptCount > 0) {
      decryptMessageList(roomMessages).then((decryptedList) => {
        setRoomMessages(decryptedList);
      });
    }
  }, [nullstateSession, pendingDecryptCount, roomMessages.length]);

  // WebRTC P2P Transfer State
  const [p2pTransferState, setP2pTransferState] = useState<{
    role: "sender" | "receiver";
    fileName: string;
    fileSize: number;
    progress: number;
    status: "connecting" | "waiting" | "streaming" | "complete" | "error" | "declined";
    errorMessage?: string;
    isDirect?: boolean;
    canRetry?: boolean;
  } | null>(null);

  const [incomingP2POffer, setIncomingP2POffer] = useState<{
    transferId: string;
    senderName: string;
    fileName: string;
    fileSize: number;
    fileType: string;
  } | null>(null);

  const p2pManagerRef = useRef<P2PTransferManager | null>(null);
  const processedP2PSignalsRef = useRef<Set<string>>(new Set());
  const pendingPreInitCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const lastP2PFileRef = useRef<File | null>(null);
  const p2pTransferStatusRef = useRef<string | null>(null);
  p2pTransferStatusRef.current = p2pTransferState?.status || null;
  const incomingP2POfferRef = useRef(incomingP2POffer);
  incomingP2POfferRef.current = incomingP2POffer;

  // Subscribe to WebRTC P2P signals via Firebase RTDB when activeRoom changes (Strictly 1-to-1 Private Rooms Only)
  useEffect(() => {
    if (!activeRoom?.roomCode || !myDna) return;

    // Fail closed: Do NOT subscribe to or accept P2P signals in group rooms or Global Lobby
    const isOneToOne =
      activeRoom.roomType !== "group" &&
      activeRoom.roomCode !== "global-lobby" &&
      (!activeRoom.maxPeers || activeRoom.maxPeers <= 2);

    if (!isOneToOne) {
      return;
    }

    const activeRoomCode = activeRoom.roomCode;
    processedP2PSignalsRef.current.clear();
    pendingPreInitCandidatesRef.current = [];

    const unsubscribeSignals = subscribeRtdbP2PSignals(
      activeRoomCode,
      myDna,
      async (signals) => {
        for (const signal of signals) {
          if (!signal || !signal.id) continue;
          if (processedP2PSignalsRef.current.has(signal.rtdbKey || signal.id)) continue;

          // Validate sender is a verified participant of this 1-on-1 room
          const validPeers = (activeRoom.participants || [])
            .filter((p) => p && p.toUpperCase() !== myDna.toUpperCase())
            .map((p) => p.toUpperCase());
          if (activeRoom.creatorDna && activeRoom.creatorDna.toUpperCase() !== myDna.toUpperCase()) {
            validPeers.push(activeRoom.creatorDna.toUpperCase());
          }
          const senderUpper = (signal.senderDna || "").toUpperCase();
          if (!validPeers.includes(senderUpper)) {
            console.warn("[P2P Receiver] Ignored signal from non-participant:", signal.senderDna);
            continue;
          }

          // If incoming offer
          if (signal.type === "offer" && signal.sdp) {
            processedP2PSignalsRef.current.add(signal.rtdbKey || signal.id);
            clearRtdbP2PSignal(activeRoomCode, signal.rtdbKey);

            // Permit only one active transfer per room/session
            const currentStatus = p2pTransferStatusRef.current;
            if (currentStatus && ["connecting", "waiting", "streaming"].includes(currentStatus)) {
              console.warn("[P2P Receiver] Another transfer is already active; rejecting new offer");
              continue;
            }

            if (p2pManagerRef.current) {
              p2pManagerRef.current.close();
            }

            const receiver = new P2PTransferManager();
            p2pManagerRef.current = receiver;
            const senderDna = signal.senderDna || "PEER";

            setP2pTransferState({
              role: "receiver",
              fileName: "incoming_file",
              fileSize: 0,
              progress: 0,
              status: "connecting",
              isDirect: false,
            });

            await receiver.initReceiver(
              signal.sdp,
              async (outSignal) => {
                const sigRes = await sendRtdbP2PSignal(activeRoomCode, senderDna, {
                  ...outSignal,
                  senderDna: myDna,
                  transferId: signal.transferId,
                });
                if (!sigRes.success) {
                  console.warn("[P2P Receiver] Signal write failed:", sigRes.error);
                }
              },
              (file, blobUrl) => {
                // File transfer complete!
                const fileUrl = blobUrl || URL.createObjectURL(file);
                const isImg = file.type.startsWith("image/");
                const p2pMsg: Message = {
                  id: `p2p_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                  roomCode: activeRoomCode,
                  type: isImg ? "image" : "text",
                  senderDna,
                  nickname: "P2P PEER",
                  text: `[P2P FILE RECEIVED: ${file.name}]`,
                  mediaUrl: fileUrl,
                  fileUrl: fileUrl,
                  timestamp: Date.now(),
                };

                setRoomMessages((prev) => [...prev, p2pMsg]);
                setP2pTransferState({
                  role: "receiver",
                  fileName: file.name,
                  fileSize: file.size,
                  progress: 100,
                  status: "complete",
                });

                // Automatically trigger browser download for non-image files with valid size
                if (!isImg && file.size > 0) {
                  try {
                    const a = document.createElement("a");
                    a.href = fileUrl;
                    a.download = file.name;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                  } catch {}
                }

                addTerminalLog("P2P", `P2P FILE TRANSFER COMPLETE: ${file.name}`);

                setTimeout(() => {
                  receiver.close();
                  p2pManagerRef.current = null;
                  setP2pTransferState(null);
                  setIncomingP2POffer(null);
                }, 2500);
              },
              (progress) => {
                setP2pTransferState((prev) => (prev ? { ...prev, progress, status: "streaming" } : null));
              },
              (fileOffer) => {
                // Show Receiver Confirmation Modal (Peer B)
                setP2pTransferState((prev) =>
                  prev
                    ? {
                        ...prev,
                        fileName: fileOffer.fileName,
                        fileSize: fileOffer.fileSize,
                        status: "waiting",
                        isDirect: true,
                      }
                    : null
                );
                setIncomingP2POffer(fileOffer);
              },
              (errMsg) => {
                addTerminalLog("P2P", errMsg || P2P_NAT_BLOCKED_MESSAGE);
                setP2pTransferState({
                  role: "receiver",
                  fileName: incomingP2POfferRef.current?.fileName || "incoming_file",
                  fileSize: incomingP2POfferRef.current?.fileSize || 0,
                  progress: 0,
                  status: "error",
                  errorMessage: errMsg,
                  canRetry: false,
                });
                receiver.close();
                if (p2pManagerRef.current === receiver) {
                  p2pManagerRef.current = null;
                }
              },
              () => {
                // Auto-cleanup Firebase RTDB p2pSignals node once DataChannel opens
                cleanupRtdbP2PSignals(activeRoomCode);
              }
            );

            // Flush any ICE candidates that arrived before the offer initialized the receiver
            if (pendingPreInitCandidatesRef.current.length > 0) {
              const queued = [...pendingPreInitCandidatesRef.current];
              pendingPreInitCandidatesRef.current = [];
              for (const cand of queued) {
                await receiver.handleSignal({ type: "candidate", candidate: cand });
              }
            }
          } else if (signal.type === "answer" || signal.type === "candidate") {
            processedP2PSignalsRef.current.add(signal.rtdbKey || signal.id);
            clearRtdbP2PSignal(activeRoomCode, signal.rtdbKey);

            if (!p2pManagerRef.current) {
              if (signal.type === "candidate" && signal.candidate) {
                pendingPreInitCandidatesRef.current.push(signal.candidate);
              }
              continue;
            }
            await p2pManagerRef.current.handleSignal(signal);
          }
        }
      }
    );

    return () => {
      unsubscribeSignals();
      pendingPreInitCandidatesRef.current = [];
      if (p2pManagerRef.current) {
        p2pManagerRef.current.close();
        p2pManagerRef.current = null;
      }
      cleanupRtdbP2PSignals(activeRoomCode);
    };
  }, [activeRoom?.roomCode, activeRoom?.roomType, myDna]);

  // Peer B accepts incoming P2P file offer
  const handleAcceptP2POffer = (transferId: string) => {
    if (!p2pManagerRef.current || !incomingP2POffer) return;
    p2pManagerRef.current.sendFileResponse(transferId, true);
    setP2pTransferState({
      role: "receiver",
      fileName: incomingP2POffer.fileName,
      fileSize: incomingP2POffer.fileSize,
      progress: 0,
      status: "streaming",
      isDirect: true,
    });
    setIncomingP2POffer(null);
    addTerminalLog("P2P", `ACCEPTED P2P STREAM: ${incomingP2POffer.fileName}`);
  };

  // Peer B declines incoming P2P file offer
  const handleDeclineP2POffer = (transferId: string) => {
    if (p2pManagerRef.current) {
      p2pManagerRef.current.sendFileResponse(transferId, false);
      const mgr = p2pManagerRef.current;
      setTimeout(() => {
        mgr.close();
        if (p2pManagerRef.current === mgr) {
          p2pManagerRef.current = null;
        }
      }, 300);
    }
    setIncomingP2POffer(null);
    setP2pTransferState(null);
    addTerminalLog("P2P", "DECLINED INCOMING P2P FILE OFFER");
  };

  // Handle P2P File Selection (Sender side - Peer A)
  const handleP2PFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile || !activeRoom) return;

    // Reset input value so same file can be selected again
    e.target.value = "";
    lastP2PFileRef.current = rawFile;

    // Enforce 1-on-1 private rooms only (fail closed)
    const isOneToOne =
      activeRoom.roomType !== "group" &&
      activeRoom.roomCode !== "global-lobby" &&
      (!activeRoom.maxPeers || activeRoom.maxPeers <= 2);

    if (!isOneToOne) {
      addTerminalLog("P2P", "TRANSFER REFUSED: P2P Direct Stream is restricted to private 1-on-1 rooms only.");
      return;
    }

    // Permit only one active transfer per room/session
    if (p2pTransferState && ["connecting", "waiting", "streaming"].includes(p2pTransferState.status)) {
      addTerminalLog("P2P", "TRANSFER IN PROGRESS: Please wait for active stream to complete or cancel it.");
      return;
    }

    // Determine target recipient DNA from other room participants
    const otherParticipants = (activeRoom.participants || []).filter(
      (p) => p && p.toUpperCase() !== myDna.toUpperCase()
    );
    let recipientDna = otherParticipants[0];
    if (!recipientDna && activeRoom.creatorDna && activeRoom.creatorDna.toUpperCase() !== myDna.toUpperCase()) {
      recipientDna = activeRoom.creatorDna;
    }

    if (!recipientDna) {
      setP2pTransferState({
        role: "sender",
        fileName: rawFile.name,
        fileSize: rawFile.size,
        progress: 0,
        status: "waiting",
        errorMessage: "Waiting for the other person to join this room.",
        canRetry: true,
      });
      addTerminalLog("P2P", "WAITING FOR PEER: P2P transfer paused until second participant joins 1-on-1 room.");
      return;
    }

    if (p2pManagerRef.current) {
      p2pManagerRef.current.close();
    }

    const sender = new P2PTransferManager();
    p2pManagerRef.current = sender;
    const transferId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const activeRoomCode = activeRoom.roomCode;

    setP2pTransferState({
      role: "sender",
      fileName: rawFile.name,
      fileSize: rawFile.size,
      progress: 0,
      status: "connecting",
      isDirect: false,
      canRetry: false,
    });

    addTerminalLog("P2P", `CONNECTING P2P DIRECT TUNNEL FOR: ${rawFile.name}`);

    try {
      await sender.initSender(
        async (outSignal) => {
          const sigRes = await sendRtdbP2PSignal(activeRoomCode, recipientDna, {
            ...outSignal,
            senderDna: myDna,
            transferId,
          });
          if (!sigRes.success) {
            throw new Error(sigRes.error || "Failed to deliver signaling offer to peer");
          }
        },
        (progress) => {
          setP2pTransferState((prev) => (prev ? { ...prev, progress } : null));
        },
        (errMsg) => {
          addTerminalLog("P2P", errMsg || P2P_NAT_BLOCKED_MESSAGE);
          setP2pTransferState({
            role: "sender",
            fileName: rawFile.name,
            fileSize: rawFile.size,
            progress: 0,
            status: "error",
            errorMessage: errMsg,
            canRetry: true,
          });
          sender.close();
          if (p2pManagerRef.current === sender) {
            p2pManagerRef.current = null;
          }
        },
        () => {
          // Auto-cleanup Firebase RTDB p2pSignals node once DataChannel opens
          cleanupRtdbP2PSignals(activeRoomCode);
        }
      );

      // 6-second timeout for ICE connection & DataChannel open
      await sender.waitForOpen(P2P_CONNECTION_TIMEOUT_MS);
      const directCheck = await sender.verifyDirectConnectivity();
      if (!directCheck.isDirect) {
        throw new Error(directCheck.details || "Direct P2P link could not be established (relayed connections disallowed).");
      }

      setP2pTransferState((prev) => (prev ? { ...prev, status: "waiting", isDirect: true } : null));
      addTerminalLog("P2P", `DIRECT LINK CONFIRMED. WAITING FOR PEER ACCEPTANCE...`);

      // Step 1: Request permission from Peer B via file-offer
      const accepted = await sender.requestFilePermission({
        transferId,
        senderName: nickname || "OPERATIVE",
        fileName: rawFile.name,
        fileSize: rawFile.size,
        fileType: rawFile.type || "application/octet-stream",
      });

      if (!accepted) {
        addTerminalLog("P2P", `PEER DECLINED P2P FILE OFFER: ${rawFile.name}`);
        setP2pTransferState({
          role: "sender",
          fileName: rawFile.name,
          fileSize: rawFile.size,
          progress: 0,
          status: "declined",
          errorMessage: "Peer declined the incoming file transfer.",
          canRetry: true,
        });
        sender.close();
        p2pManagerRef.current = null;
        return;
      }

      // Step 2: Peer B accepted — stream 16KB ArrayBuffer chunks with 64KB/256KB flow control
      setP2pTransferState((prev) => (prev ? { ...prev, status: "streaming", progress: 0 } : null));

      await sender.sendFile(rawFile, (progress) => {
        setP2pTransferState((prev) => (prev ? { ...prev, status: "streaming", progress } : null));
      });

      // Step 3: Transfer complete
      setP2pTransferState((prev) => (prev ? { ...prev, status: "complete", progress: 100 } : null));
      addTerminalLog("P2P", `P2P FILE STREAM COMPLETE: ${rawFile.name}`);

      // Post sender's optimistic confirmation message in room
      const fileUrl = URL.createObjectURL(rawFile);
      const isImg = rawFile.type.startsWith("image/");
      const p2pMsg: Message = {
        id: `p2p_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        roomCode: activeRoomCode,
        type: isImg ? "image" : "text",
        senderDna: myDna,
        nickname: nickname || "OPERATIVE",
        text: `[P2P FILE SENT: ${rawFile.name}]`,
        mediaUrl: fileUrl,
        fileUrl: fileUrl,
        timestamp: Date.now(),
      };
      setRoomMessages((prev) => [...prev, p2pMsg]);

      setTimeout(() => {
        sender.close();
        p2pManagerRef.current = null;
        setP2pTransferState(null);
      }, 2500);
    } catch (err: any) {
      const errMsg = err?.message || P2P_NAT_BLOCKED_MESSAGE;
      console.error("P2P File Transfer failed:", err);
      addTerminalLog("P2P", errMsg);
      sender.close();
      if (p2pManagerRef.current === sender) {
        p2pManagerRef.current = null;
      }
      setP2pTransferState({
        role: "sender",
        fileName: rawFile.name,
        fileSize: rawFile.size,
        progress: 0,
        status: "error",
        errorMessage: errMsg,
        canRetry: true,
      });
    }
  };

  const handleRetryP2P = () => {
    if (lastP2PFileRef.current) {
      const fakeEvent = {
        target: {
          files: [lastP2PFileRef.current],
          value: "",
        },
      } as any;
      handleP2PFileSelected(fakeEvent);
    }
  };

  const handleCancelP2P = () => {
    if (p2pManagerRef.current) {
      p2pManagerRef.current.cancelTransfer();
      p2pManagerRef.current = null;
    }
    if (activeRoom?.roomCode) {
      cleanupRtdbP2PSignals(activeRoom.roomCode);
    }
    setP2pTransferState(null);
    setIncomingP2POffer(null);
  };

  const [isDecoyActive, setIsDecoyActive] = useState<boolean>(() => isDecoyModeActiveSession());

  const handleTriggerPanic = () => {
    triggerDecoyMode({
      onCloseConnections: () => {
        if (streamEventSourceRef.current) {
          streamEventSourceRef.current.close();
          streamEventSourceRef.current = null;
        }
        if (unsubscribeRtdbMessagesRef.current) {
          try {
            unsubscribeRtdbMessagesRef.current();
            unsubscribeRtdbMessagesRef.current = null;
          } catch {}
        }
        if (p2pManagerRef.current) {
          p2pManagerRef.current.close();
          p2pManagerRef.current = null;
        }
      },
      onClearKeys: () => {
        setNullstateSession(null);
        nullstateSessionRef.current = null;
      },
      onSetDecoyActive: (active) => {
        setIsDecoyActive(active);
      },
    });
    addTerminalLog("SYS", "PANIC / DECOY MODE ENGAGED");
  };

  const handleExitPanic = () => {
    exitDecoyMode({
      onSetDecoyActive: (active) => {
        setIsDecoyActive(active);
      },
    });
    addTerminalLog("SYS", "DECOY MODE UNLOCKED // SESSION RESTORED");
  };


  // Check shareable room links & URL # secret key on app load / navigation
  useEffect(() => {
    const checkRoom = async (code: string) => {
      setIsCheckingLinkRoom(true);
      try {
        // Check Firebase RTDB lock gate immediately before allowing entry
        const rtdbConfig = await getRoomConfigFromRtdb(code);
        const cleanMyDna = normalizeDeviceId(myDna);
        if (rtdbConfig?.isLocked === true && !rtdbConfig.activeParticipants?.includes(cleanMyDna)) {
          setRoomAccessDeniedError("[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
          setLinkRoomFull(false);
          setLinkRoomExpired(false);
          setActiveRoom(null);
          setRoomMessages([]);
          setRoute("gate");
          return;
        }

        const res = await fetch(`/api/database/room/${code}?requesterDna=${myDna}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => null);
          const isFull = res.status === 403 && (errData?.status === "ROOM_FULL" || errData?.error?.toLowerCase().includes("full"));
          if (isFull) {
            setLinkRoomFull(true);
            setLinkRoomExpired(false);
          } else {
            setLinkRoomExpired(true);
            setLinkRoomFull(false);
          }
          setRoute("gate");
        } else {
          const data: any = await res.json();
          const roomData: RoomConfig = data.room || data;
          if (roomData.hasExpired || (!roomData.isUnlimited && roomData.remainingSeconds !== undefined && roomData.remainingSeconds === 0)) {
            setLinkRoomExpired(true);
            setLinkRoomFull(false);
            setRoute("gate");
          } else {
            setRoomAccessDeniedError(null);
            setLinkRoomExpired(false);
            setLinkRoomFull(false);
            setRoute("gate");
          }
        }
      } catch (err) {
        console.error("Failed to check shareable room link:", err);
        setLinkRoomExpired(true);
        setLinkRoomFull(false);
        setRoute("gate");
      } finally {
        setIsCheckingLinkRoom(false);
      }
    };

    const runCheck = () => {
      const hashKey = normalizeHashKey(window.location.hash);
      if (hashKey) {
        setRoomSecretKey(hashKey);
        roomSecretKeyRef.current = hashKey;
      }

      let code = "";
      const pathMatch = window.location.pathname.match(/^\/room\/([0-9a-zA-Z]+)/);
      if (pathMatch) {
        code = pathMatch[1];
      } else {
        const hashMatch = window.location.hash.match(/^#room=([0-9a-zA-Z]+)/);
        if (hashMatch) {
          code = hashMatch[1];
        } else {
          const searchParams = new URLSearchParams(window.location.search);
          const qCode = searchParams.get("room");
          if (qCode) code = qCode;
        }
      }
      if (code) {
        setInputRoomCode(code);
        checkRoom(code);
      }
    };

    runCheck();

    window.addEventListener("popstate", runCheck);
    window.addEventListener("hashchange", runCheck);
    return () => {
      window.removeEventListener("popstate", runCheck);
      window.removeEventListener("hashchange", runCheck);
    };
  }, [myDna]);

  const handleResetExpiredRoom = () => {
    setRoomAccessDeniedError(null);
    setLinkRoomExpired(false);
    setLinkRoomFull(false);
    setInputRoomCode("");
    setRoomSecretKey("");
    roomSecretKeyRef.current = "";
    window.history.pushState({}, "", "/terminal");
    setRoute("gate");
  };
  const [isPingSoundEnabled, setIsPingSoundEnabled] = useState<boolean>(() => {
    const saved = safeStorage.getItem("phantom_ping_sound");
    return saved !== "false";
  });

  useEffect(() => {
    safeStorage.setItem("phantom_ping_sound", String(isPingSoundEnabled));
  }, [isPingSoundEnabled]);

  const playPingSound = () => {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.setValueAtTime(1400, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(800, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.15);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch (err) {
      console.warn("Audio blocked/unsupported:", err);
    }
  };
  const [dissolveActive, setDissolveActive] = useState(false);

  // Chat panel inputs
  const [messageText, setMessageText] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [uploadingThumbnail, setUploadingThumbnail] = useState<string | null>(null);
  const [uploadPhotoError, setUploadPhotoError] = useState<string | null>(null);
  const [failedPhotoData, setFailedPhotoData] = useState<{ base64: string; extension: string } | null>(null);
  const [mediaCounter, setMediaCounter] = useState(() => getDailyMediaUploadCount());
  const isUploadCapReached = false;

  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);

  const downloadImage = async (url: string) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      const filename = url.split("/").pop()?.split("?")[0] || "phantom_secure_image.jpg";
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      console.error("Direct download failed, opening in new window:", error);
      window.open(url, "_blank");
    }
  };

  const copyMessageText = (msgId: string, text: string) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedMessageId(msgId);
    setCopiedText(true);
    setTimeout(() => {
      setCopiedMessageId(null);
      setCopiedText(false);
    }, 2000);
  };

  // Feature States: Blur reveal, Streak and Typing
  const [revealedMediaIds, setRevealedMediaIds] = useState<Set<string>>(new Set());
  const toggleRevealMedia = (msgId: string) => {
    setRevealedMediaIds(prev => {
      const next = new Set(prev);
      if (next.has(msgId)) {
        next.delete(msgId);
      } else {
        next.add(msgId);
      }
      return next;
    });
  };

  const [streakDays, setStreakDays] = useState<number>(1);
  const [activeRoomTypers, setActiveRoomTypers] = useState<string[]>([]);
  const roomTypingTimeoutRef = useRef<any>(null);
  const isRoomTypingRef = useRef<boolean>(false);

  const sendRoomTypingStatus = async (isTyping: boolean) => {
    if (!activeRoom) return;
    try {
      await fetch(`/api/rooms/typing/${activeRoom.roomCode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ senderDna: myDna, isTyping }),
      });
    } catch (err) {
      console.error("Error sending room typing status:", err);
    }
  };

  const handleRoomUserTyping = () => {
    if (!activeRoom) return;
    if (!isRoomTypingRef.current) {
      isRoomTypingRef.current = true;
      sendRoomTypingStatus(true);
    }

    if (roomTypingTimeoutRef.current) {
      clearTimeout(roomTypingTimeoutRef.current);
    }

    roomTypingTimeoutRef.current = setTimeout(() => {
      isRoomTypingRef.current = false;
      sendRoomTypingStatus(false);
    }, 3000);
  };

  // PWA Support Prompt State & Schema.org Structured Data
  const [deferredPrompt, setDeferredPrompt] = useState<any>(() => (window as any).deferredPrompt || null);
  const [showPwaGuide, setShowPwaGuide] = useState(false);
  const [pwaGuideTab, setPwaGuideTab] = useState<"ios" | "android">("ios");
  const [isPwaInstalled, setIsPwaInstalled] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    } catch (e) {
      return false;
    }
  });

  useEffect(() => {
    // Burn streak calculation
    const lastOpenStr = safeStorage.getItem("phantom_last_open_time");
    const streakStr = safeStorage.getItem("phantom_streak_count");
    const now = Date.now();
    
    let currentStreak = 1;
    if (streakStr) {
      currentStreak = parseInt(streakStr, 10);
    }

    if (lastOpenStr) {
      const lastOpen = parseInt(lastOpenStr, 10);
      const lastDate = new Date(lastOpen);
      const nowDate = new Date(now);

      const lastDateStr = `${lastDate.getFullYear()}-${lastDate.getMonth()}-${lastDate.getDate()}`;
      const nowDateStr = `${nowDate.getFullYear()}-${nowDate.getMonth()}-${nowDate.getDate()}`;

      if (lastDateStr !== nowDateStr) {
        const oneDayMs = 24 * 60 * 60 * 1000;
        const diffMs = now - lastOpen;

        if (diffMs < oneDayMs * 2) {
          currentStreak += 1;
        } else {
          currentStreak = 1;
        }
        safeStorage.setItem("phantom_streak_count", currentStreak.toString());
      }
    } else {
      safeStorage.setItem("phantom_streak_count", "1");
    }

    safeStorage.setItem("phantom_last_open_time", now.toString());
    setStreakDays(currentStreak);

    // Sync early captured prompt if available
    if ((window as any).deferredPrompt) {
      setDeferredPrompt((window as any).deferredPrompt);
    }

    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      (window as any).deferredPrompt = e;
      console.log("PWA install prompt deferred inside React.");
    };

    // Callback for early capture script in index.html
    (window as any).onDeferredPromptReceived = (e: any) => {
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setIsPwaInstalled(true);
      setDeferredPrompt(null);
      (window as any).deferredPrompt = null;
      console.log("PWA successfully installed.");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // Ingress Structured Data injection dynamically (SEO AI indexers)
    const schemaScriptId = "phantom-struct-data";
    let existingScript = document.getElementById(schemaScriptId);
    if (!existingScript) {
      const script = document.createElement("script");
      script.id = schemaScriptId;
      script.type = "application/ld+json";
      script.text = JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "SoftwareApplication",
            "name": "Phantom Chat",
            "operatingSystem": "All",
            "applicationCategory": "CommunicationApplication",
            "description": "Lightning-fast, anonymous, ephemeral 1-on-1 and group chat terminal with true identity-less communication. Zero account logs or trace registries.",
            "offers": {
              "@type": "Offer",
              "price": "0",
              "priceCurrency": "USD"
            }
          },
          {
            "@type": "FAQPage",
            "mainEntity": [
              {
                "@type": "Question",
                "name": "How do I maintain absolute anonymity on Phantom Chat?",
                "acceptedAnswer": {
                  "@type": "Answer",
                  "text": "Phantom Chat requires zero registered credentials—no emails, no phone numbers, and no profiles. Joining generates a temporary cryptographic DNA signature on-device, offering a complete anonymous chat experience."
                }
              },
              {
                "@type": "Question",
                "name": "Are chat logs persisted or stored?",
                "acceptedAnswer": {
                  "@type": "Answer",
                  "text": "No. All messages, files, and channels crumble permanently when the room's self-destruct countdown values expire, purged securely from transient memory storage."
                }
              }
            ]
          }
        ]
      });
      document.head.appendChild(script);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      if ('onDeferredPromptReceived' in window) {
        delete (window as any).onDeferredPromptReceived;
      }
    };
  }, []);

  const triggerPwaInstall = async () => {
    const activePrompt = deferredPrompt || (window as any).deferredPrompt;
    if (!activePrompt) {
      // Auto-detect if user is on iOS to pre-select correct instructions
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      setPwaGuideTab(isIOS ? "ios" : "android");
      setShowPwaGuide(true);
      return;
    }
    try {
      activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === "accepted") {
        setIsPwaInstalled(true);
        setDeferredPrompt(null);
        (window as any).deferredPrompt = null;
      }
    } catch (err) {
      console.error("Direct PWA prompt error, falling back to guide:", err);
      setShowPwaGuide(true);
    }
  };

  // Side Navigation Drawer
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<{ id: string; sender: string; text: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [linkRoomExpired, setLinkRoomExpired] = useState(false);
  const [linkRoomFull, setLinkRoomFull] = useState(false);
  const [isCheckingLinkRoom, setIsCheckingLinkRoom] = useState(false);
  const [roomLifecycleStatus, setRoomLifecycleStatus] = useState<"CREATING" | "READY" | "CONNECTING" | "ACTIVE" | "CREATE_FAILED" | "CONNECTION_FAILED" | "ROOM_NOT_FOUND" | "ROOM_EXPIRED">("ACTIVE");
  const [roomConnectionStatus, setRoomConnectionStatus] = useState<"CONNECTING" | "CONNECTED" | "CONNECTION_ERROR">("CONNECTED");
  const [connectionRetryTrigger, setConnectionRetryTrigger] = useState(0);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  // Accessible keyboard Escape handling for drawer and modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (sidebarOpen) setSidebarOpen(false);
        if (showPwaGuide) setShowPwaGuide(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sidebarOpen, showPwaGuide]);

  // Vault-X Admin panel state
  const [vaultPassword, setVaultPassword] = useState("");
  const [vaultAuth, setVaultAuth] = useState(false);
  const [adminId, setAdminId] = useState<string>("");
  const [adminToken, setAdminToken] = useState<string>(() => {
    return safeStorage.getItem("phantom_admin_token") || "";
  });
  
  // Negotiation Envelope composer state
  const [prefilledNegotiation, setPrefilledNegotiation] = useState<{
    recipientDna: string;
    ideaId: string;
    ideaTitle: string;
    subject: string;
    body: string;
    conversationType: "DISCUSS" | "CHALLENGE" | "COLLABORATE" | "NEGOTIATE";
  } | null>(() => {
    try {
      const stored = sessionStorage.getItem("phantom_prefilled_negotiation");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const handleOpenNegotiation = (data: {
    recipientDna: string;
    ideaId: string;
    ideaTitle: string;
    subject: string;
    body: string;
    conversationType: "DISCUSS" | "CHALLENGE" | "COLLABORATE" | "NEGOTIATE";
  }) => {
    setPrefilledNegotiation(data);
    try {
      sessionStorage.setItem("phantom_prefilled_negotiation", JSON.stringify(data));
    } catch {}
    navigateTo("inbox");
  };

  const handleClearPrefilledNegotiation = () => {
    setPrefilledNegotiation(null);
    try {
      sessionStorage.removeItem("phantom_prefilled_negotiation");
    } catch {}
  };

  const [prefilledInboxRecipient, setPrefilledInboxRecipient] = useState<string | null>(null);

  const handleInviteToInbox = (targetDna: string) => {
    setPrefilledInboxRecipient(targetDna);
    setPrefilledNegotiation(null);
    try {
      sessionStorage.removeItem("phantom_prefilled_negotiation");
    } catch {}
    navigateTo("inbox");
  };

  const [vaultStats, setVaultStats] = useState<DBStats | null>(null);
  const [vipInputDna, setVipInputDna] = useState("");
  const [vipSelectedDuration, setVipSelectedDuration] = useState("3d");
  const [vipsList, setVipsList] = useState<any[]>([]);
  const [prosList, setProsList] = useState<any[]>([]);
  const [vipOpDuration, setVipOpDuration] = useState("1d");
  const [proOpDuration, setProOpDuration] = useState("1m");
  const [vaultView, setVaultView] = useState<"terminal" | "vips" | "online" | "clips">("terminal");
  const [adminClipsList, setAdminClipsList] = useState<any[]>([]);
  
  // MESSAGE OPERATOR admin tool states
  const [adminMsgToDna, setAdminMsgToDna] = useState("");
  const [adminMsgText, setAdminMsgText] = useState("");
  const [adminMsgRoomCode, setAdminMsgRoomCode] = useState("");
  const [adminMsgStatus, setAdminMsgStatus] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [terminalLogs, setTerminalLogs] = useState<string[]>([
    "[SYSTEM] Security matrix online. Welcome, Admin.",
    "[SEC] ID-092 Connected & verified successfully.",
    "[DB] Encryption handshake mapped to local SQLite emulator memory."
  ]);

  const addTerminalLog = (type: string, msg: string) => {
    const time = new Date().toLocaleTimeString("en-US", { hour12: false });
    setTerminalLogs((prev) => [...prev, `[${time}] [${type}] ${msg}`]);
  };

  // Audio and File refs
  const mobileFileInputRef = useRef<HTMLInputElement>(null);
  const desktopFileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mobileChatEndRef = useRef<HTMLDivElement>(null);
  const desktopChatEndRef = useRef<HTMLDivElement>(null);
  const mobileChatContainerRef = useRef<HTMLDivElement>(null);
  const desktopChatContainerRef = useRef<HTMLDivElement>(null);
  const [isScrolledToBottom, setIsScrolledToBottom] = useState(true);
  const isAtBottomRef = useRef(true);
  const lastMessageCountRef = useRef(0);
  const lastImageSentAtRef = useRef(0);

  const handleChatScroll = () => {
    const activeContainer = window.innerWidth < 1024 ? mobileChatContainerRef.current : desktopChatContainerRef.current;
    if (activeContainer) {
      const { scrollTop, scrollHeight, clientHeight } = activeContainer;
      // Use 50px buffer to prevent subpixel issues while keeping scroll lock tight
      const atBottom = scrollHeight - scrollTop - clientHeight <= 50;
      isAtBottomRef.current = atBottom;
      setIsScrolledToBottom(atBottom);
    }
  };
  const recordingTimerRef = useRef<any>(null);
  const streamEventSourceRef = useRef<EventSource | null>(null);
  const roomCreatedAtRef = useRef<number | null>(null);
  const roomDurationRef = useRef<number>(FREE_TIER_ROOM_TIMER_SECONDS);
  const unsubscribeRtdbMessagesRef = useRef<(() => void) | null>(null);
  const unsubscribeRtdbConfigRef = useRef<(() => void) | null>(null);

  // Keep checking location hash / path in case of browser navigation
  useEffect(() => {
    const handlePopState = () => {
      if (window.location.pathname === "/v8x-99a2-tr" || window.location.hash === "#v8x-99a2-tr") {
        setRoute("v8x-99a2-tr");
      } else if (window.location.pathname === "/vault-x") {
        window.history.replaceState({}, "", "/");
        setRoute("landing");
      } else if (window.location.pathname === "/inbox") {
        setRoute("inbox");
      } else if (window.location.pathname === "/friends") {
        setRoute("friends");
      } else if (window.location.pathname === "/contacts") {
        window.history.replaceState({}, "", "/friends");
        setRoute("friends");
      } else if (window.location.pathname === "/ideas") {
        setRoute("ideas");
      } else if (window.location.pathname === "/globallobby") {
        setRoute("globallobby");
      } else if (window.location.pathname === "/world-chat") {
        window.history.replaceState({}, "", "/globallobby");
        setRoute("globallobby");
      } else if (isTrustRoute(window.location)) {
        setRoute("trust");
      } else if (window.location.pathname.toLowerCase() === "/faq") {
        setRoute("faq");
      } else if (isLegalPath(window.location.pathname)) {
        setRoute(legalPathToRoute(window.location.pathname));
      } else if (window.location.pathname === "/premium" || window.location.pathname === "/clearance") {
        window.history.replaceState({}, "", "/terminal");
        setRoute("gate");
      } else if (window.location.pathname === "/terminal") {
        setActiveRoom(null);
        setRoute("gate");
      } else if (window.location.pathname.startsWith("/room/")) {
        const match = window.location.pathname.match(/^\/room\/([0-9a-zA-Z]+)/);
        if (match) {
          const code = match[1];
          const hashKey = normalizeHashKey(window.location.hash);
          if (hashKey) {
            setRoomSecretKey(hashKey);
            roomSecretKeyRef.current = hashKey;
          }
          setInputRoomCode(code);
          if (!activeRoom || activeRoom.roomCode !== code) {
            setRoute("gate");
          } else {
            setRoute("chat");
          }
        } else {
          setRoute("gate");
        }
      } else {
        setActiveRoom(null);
        setRoute("landing");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [activeRoom]);

  // Keep global media upload counter synced across all rooms without resets
  useEffect(() => {
    setMediaCounter(getDailyMediaUploadCount());
  }, [activeRoom?.roomCode]);

  // Handle centralized state heartbeat ping
  useEffect(() => {
    const pingServer = async () => {
      try {
        await fetch("/api/database/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ 
            dna: myDna, 
            roomCode: activeRoom?.roomCode || null,
            nickname: nickname || "Anonymous",
            gender: gender
          })
        });
      } catch (err) {
        // ignore
      }
    };

    pingServer();
    const interval = setInterval(pingServer, 10000); // heartbeat every 10s
    return () => clearInterval(interval);
  }, [myDna, activeRoom]);

  // Sync VIP status with DB and remove flicker on init
  const checkVipStatus = async () => {
    try {
      const res = await fetch(`/api/database/vip/check/${myDna}`);
      if (res.ok) {
        const data: VipCheckResponse = await safeFetchJson(res);
        setIsVip(data.isVip);
        setVipDetails(data);
        safeStorage.setItem("phantom_is_vip", data.isVip ? "true" : "false");
        safeStorage.setItem("phantom_vip_details", JSON.stringify(data));
      }
    } catch (err) {
      // fallback to offline limits
    }
  };

  // Sync PRO status with DB
  const checkProStatus = async () => {
    try {
      const res = await fetch(`/api/database/pro/check/${myDna}`);
      if (res.ok) {
        const data = await safeFetchJson(res);
        const serverPro = Boolean(data && data.isPro);
        setIsPro(serverPro);
        setProDetails(serverPro ? data : null);
        if (serverPro) {
          safeStorage.setItem("phantom_is_pro", "true");
          safeStorage.setItem("phantom_pro_details", JSON.stringify(data));
        } else {
          safeStorage.removeItem("phantom_is_pro");
          safeStorage.removeItem("phantom_pro_details");
          safeStorage.removeItem("phantom_pro_whitelisted");
          safeStorage.removeItem("phantom_pro_expiry");
        }
      }
    } catch (err) {
      // fallback
    }
  };

  // Sync global upload count with DB & daily local storage
  const fetchGlobalUploadCount = async () => {
    try {
      const localCount = getDailyMediaUploadCount();
      setMediaCounter(localCount);
      const res = await fetch(`/api/upload/count/${myDna}`);
      if (res.ok) {
        const data = await safeFetchJson(res);
        if (data && typeof data.count === "number") {
          const synced = Math.max(localCount, data.count);
          setMediaCounter(synced);
        }
      }
    } catch (err) {
      // fallback
    }
  };

  useEffect(() => {
    checkVipStatus();
    checkProStatus();
    fetchGlobalUploadCount();
    const interval = setInterval(() => {
      checkVipStatus();
      checkProStatus();
      fetchGlobalUploadCount();
    }, 8000);
    return () => clearInterval(interval);
  }, [myDna]);

  // Room timers support zero as the explicit unlimited option.

  // Synchronously verify admin session status on route focus or mount to prevent client-side bypass
  useEffect(() => {
    const verifySession = async () => {
      try {
        const headers: Record<string, string> = {};
        const activeToken = adminToken || safeStorage.getItem("phantom_admin_token");
        if (activeToken) {
          headers["x-admin-token"] = activeToken;
        }
        const res = await fetch("/api/vault-x/session", { credentials: "include", headers });
        const contentType = res.headers.get("content-type") || "";
        if (res.ok && contentType.includes("application/json")) {
          const data = await res.json().catch(() => null);
          if (data && data.authenticated === true) {
            setVaultAuth(true);
            setAdminId(data.adminId || "");
            return;
          }
        }
      } catch (e) {
        console.warn("Session check failed", e);
      }
      setVaultAuth(false);
      setAdminId("");
      setAdminToken("");
      safeStorage.removeItem("phantom_vault_auth");
      safeStorage.removeItem("phantom_admin_token");
      safeStorage.removeItem("phantom_admin_id");
    };

    if (route === "v8x-99a2-tr") {
      verifySession();
    }
  }, [route, adminToken]);

  // Turnstile reset helper
  const resetTurnstile = () => {
    setTurnstileToken("");
    setTurnstileResetSignal((prev) => prev + 1);
    try {
      if ((window as any).turnstile) {
        (window as any).turnstile.reset();
      }
    } catch (e) {}
  };

  

  // Clear stale Turnstile verification error as soon as token is verified
  useEffect(() => {
    if (turnstileToken && captchaError.includes("Turnstile")) {
      setCaptchaError("");
    }
  }, [turnstileToken, captchaError]);

  // Global Lobby display name and human verification are enforced by GlobalLobby Entrance Gatekeeper

  const fetchWithAdmin = async (url: string, options: RequestInit = {}) => {
    const separator = url.includes("?") ? "&" : "?";
    const secureUrl = `${url}${separator}requesterDna=${encodeURIComponent(myDna)}`;
    const currentAdminId = adminId || myDna;
    const secureHeaders: Record<string, string> = {
      ...((options.headers as Record<string, string>) || {}),
      "x-admin-id": currentAdminId,
      "x-admin-dna": myDna,
    };
    const activeToken = adminToken || safeStorage.getItem("phantom_admin_token");
    if (activeToken) {
      secureHeaders["x-admin-token"] = activeToken;
    }
    return fetch(secureUrl, {
      ...options,
      credentials: "include",
      headers: secureHeaders,
    });
  };

  // Periodic Terminal Logs generator for Vault-X dashboard
  useEffect(() => {
    if (route === "v8x-99a2-tr") {
      const interval = setInterval(() => {
        const fakeActions = [
          `Encryption handshake verification success for DNA: ${Math.random().toString(36).substring(2, 5).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
          `Nuke sequence idle... System telemetry operating within nominal bounds.`,
          `Active chat channel secure ping received.`,
          `Pusher channel heartbeat sync validated with ap1 cluster.`,
          `VIP state database clean triggered. No leaks found.`,
          `System diagnostics completed in 12ms. Status: GHOST_ACTIVE.`,
        ];
        const log = `[${new Date().toLocaleTimeString()}] ${fakeActions[Math.floor(Math.random() * fakeActions.length)]}`;
        setTerminalLogs((prev) => [...prev.slice(-30), log]);
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [route]);

  // Keep room stats synchronized in vault-x / secret console panel
  useEffect(() => {
    if (route === "v8x-99a2-tr" && vaultAuth) {
      const fetchVaultData = async () => {
        try {
          const statsRes = await fetchWithAdmin("/api/database/stats");
          if (statsRes.ok && (statsRes.headers.get("content-type") || "").includes("application/json")) {
            const statsData = await statsRes.json();
            setVaultStats(statsData);
          }

          const vipsRes = await fetchWithAdmin("/api/database/vip");
          if (vipsRes.ok && (vipsRes.headers.get("content-type") || "").includes("application/json")) {
            const vipsData = await vipsRes.json();
            if (Array.isArray(vipsData)) setVipsList(vipsData);
          }

          const prosRes = await fetchWithAdmin("/api/database/pro");
          if (prosRes.ok && (prosRes.headers.get("content-type") || "").includes("application/json")) {
            const prosData = await prosRes.json();
            if (Array.isArray(prosData)) setProsList(prosData);
          }

          const clipsRes = await fetchWithAdmin("/api/clips");
          if (clipsRes.ok && (clipsRes.headers.get("content-type") || "").includes("application/json")) {
            const clipsData = await clipsRes.json();
            if (Array.isArray(clipsData)) setAdminClipsList(clipsData);
          }
        } catch (err) {
          // ignore
        }
      };

      fetchVaultData();
      const interval = setInterval(fetchVaultData, 4000);
      return () => clearInterval(interval);
    }
  }, [route, vaultAuth]);

  // Auto-scroll messaging thread on incoming messages conditionally
  useEffect(() => {
    if (isAtBottomRef.current) {
      const activeContainer = window.innerWidth < 1024 ? mobileChatContainerRef.current : desktopChatContainerRef.current;
      if (activeContainer) {
        setTimeout(() => {
          if (activeContainer) {
            activeContainer.scrollTop = activeContainer.scrollHeight;
          }
        }, 10);
      }
    }
  }, [roomMessages]);

  useEffect(() => {
    if (roomMessages.length > lastMessageCountRef.current) {
      if (lastMessageCountRef.current > 0 && isPingSoundEnabled) {
        const lastMsg = roomMessages[roomMessages.length - 1];
        if (lastMsg && lastMsg.senderDna !== myDna) {
          playPingSound();
        }
      }
    }
    lastMessageCountRef.current = roomMessages.length;
  }, [roomMessages, isPingSoundEnabled, myDna]);

  useEffect(() => {
    isAtBottomRef.current = true;
    setIsScrolledToBottom(true);
  }, [route]);

  // Active room countdown listener & Firebase RTDB lock/participant enforcement
  useEffect(() => {
    let interval: any = null;
    let syncInterval: any = null;

    if (activeRoom && route === "chat") {
      const initialCreatedAt = Number(activeRoom.roomCreatedAt || activeRoom.createdAt || Date.now());
      const initialDuration = Number(activeRoom.timerDuration ?? activeRoom.duration ?? activeRoom.timerSeconds ?? FREE_TIER_ROOM_TIMER_SECONDS);
      roomCreatedAtRef.current = initialCreatedAt;
      roomDurationRef.current = initialDuration;
      const cleanMyDna = normalizeDeviceId(myDna);

      // Subscribe to Realtime Database room config for live authoritative updates & lock enforcement
      const unsubscribeConfig = subscribeToRoomConfig(activeRoom.roomCode, (config) => {
        if (!config) return;

        const activeParticipants = Array.isArray(config.activeParticipants)
          ? config.activeParticipants
          : [];
        const isLocked = Boolean(config.isLocked);

        // Abort room entry & detach listeners immediately if room is locked and currentDeviceDna is not in activeParticipants
        if (isLocked && !activeParticipants.includes(cleanMyDna)) {
          if (unsubscribeRtdbMessagesRef.current) {
            try {
              unsubscribeRtdbMessagesRef.current();
              unsubscribeRtdbMessagesRef.current = null;
            } catch {}
          }
          if (streamEventSourceRef.current) {
            try {
              streamEventSourceRef.current.close();
              streamEventSourceRef.current = null;
            } catch {}
          }
          if (p2pManagerRef.current) {
            p2pManagerRef.current.close();
            p2pManagerRef.current = null;
          }
          setActiveRoom(null);
          setRoomMessages([]);
          setRoomAccessDeniedError("[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
          navigateTo("gate");
          return;
        }

        // Auto-lock private (maxPeers === 2) rooms as soon as 2 participants are present
        const maxPeers = Number(config.maxPeers || activeRoom.maxPeers || 2);
        const isPrivateRoom = maxPeers === 2 && (config.roomType || activeRoom.roomType) !== "group";
        if (isPrivateRoom && activeParticipants.length >= 2 && !isLocked) {
          toggleRoomLockInRtdb(activeRoom.roomCode, true).catch(() => {});
        }

        if (config.createdAt || config.roomCreatedAt) {
          roomCreatedAtRef.current = Number(config.roomCreatedAt || config.createdAt);
        }
        const configDuration = Number(config.timerDuration ?? config.duration ?? config.timerSeconds);
        if (Number.isFinite(configDuration) && configDuration >= 0) {
          roomDurationRef.current = configDuration;
        }

        setActiveRoom((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            isLocked: isLocked || (isPrivateRoom && activeParticipants.length >= 2),
            activeParticipants,
          };
        });
      });
      unsubscribeRtdbConfigRef.current = unsubscribeConfig;

      interval = setInterval(() => {
        const baseCreatedAt = roomCreatedAtRef.current || initialCreatedAt;
        const totalDurationSecs = roomDurationRef.current ?? initialDuration;
        const now = Date.now();
        // Zero is unlimited; a negative remaining value is the client sentinel for that state.
        const isUnlimited = totalDurationSecs === 0;
        const remainingSeconds = isUnlimited ? -1 : Math.max(0, Math.floor((baseCreatedAt + totalDurationSecs * 1000 - now) / 1000));
        const remainingMs = isUnlimited ? 0 : remainingSeconds * 1000;

        setActiveRoom((prev) => {
          if (!prev) return null;
          if (prev.remainingSeconds === remainingSeconds) return prev;
          return {
            ...prev,
            createdAt: baseCreatedAt,
            roomCreatedAt: baseCreatedAt,
            timerSeconds: totalDurationSecs,
            timerDuration: totalDurationSecs,
            duration: totalDurationSecs,
            remainingMs,
            remainingSeconds,
          };
        });

        if (remainingSeconds === 0 && !dissolveActive) {
          triggerDissolveSelfDestruct();
        }
      }, 500);

      syncInterval = setInterval(async () => {
        try {
          const res = await fetch(`/api/database/room/${activeRoom.roomCode}?requesterDna=${myDna}`);
          if (res.ok) {
            const data = await res.json();
            const r = data.room || data;
            const serverCreatedAt = r.roomCreatedAt || r.createdAt;
            if (serverCreatedAt) {
              roomCreatedAtRef.current = Number(serverCreatedAt);
            }
            const duration = Number(r.timerDuration ?? r.duration ?? r.timerSeconds ?? roomDurationRef.current);
            if (Number.isFinite(duration) && duration >= 0) {
              roomDurationRef.current = duration;
            }
            // Keep participants in sync so P2P file transfer knows the other person has joined
            if (Array.isArray(r.participants) && r.participants.length > 0) {
              setActiveRoom((prev) => (prev ? { ...prev, participants: r.participants } : null));
            }
          }
        } catch (err) {
          // ignore
        }
      }, 8000);
    }

    return () => {
      if (interval) clearInterval(interval);
      if (syncInterval) clearInterval(syncInterval);
      if (unsubscribeRtdbConfigRef.current) {
        try {
          unsubscribeRtdbConfigRef.current();
          unsubscribeRtdbConfigRef.current = null;
        } catch {}
      }
    };
  }, [activeRoom?.roomCode, route, dissolveActive, myDna]);

  const handleRetryConnection = () => {
    setRoomConnectionStatus("CONNECTING");
    setConnectionRetryTrigger((prev) => prev + 1);
  };

  // Handle Firebase Realtime Database + Event Stream connection for messages (gated by room lock check)
  useEffect(() => {
    if (activeRoom && route === "chat") {
      let isEffectActive = true;
      let eventSource: EventSource | null = null;
      let disconnectStream: (() => void) | null = null;

      const mountRoomListeners = async () => {
        const cleanMyDna = normalizeDeviceId(myDna);
        // Pre-subscription Entry Enforcement Gate on rooms/{roomCode}/config
        const latestConfig = await getRoomConfigFromRtdb(activeRoom.roomCode);
        if (!isEffectActive) return;

        if (
          latestConfig?.isLocked === true &&
          !latestConfig.activeParticipants?.includes(cleanMyDna)
        ) {
          setActiveRoom(null);
          setRoomMessages([]);
          setRoomAccessDeniedError("[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
          navigateTo("gate");
          return;
        }

        setRoomConnectionStatus("CONNECTED");
        setPusherWarning(null);

        // Clean up any previous RTDB message listener
        if (unsubscribeRtdbMessagesRef.current) {
          try {
            unsubscribeRtdbMessagesRef.current();
            unsubscribeRtdbMessagesRef.current = null;
          } catch {}
        }

        // 1. Subscribe to Firebase Realtime Database `rooms/${roomCode}/messages`
        const unsubscribeRtdb = subscribeToRoomMessages(activeRoom.roomCode, async (rtdbMessages) => {
          if (!isEffectActive) return;
          setRoomConnectionStatus("CONNECTED");
          setPusherWarning(null);
          const decryptedList = await decryptMessageList(rtdbMessages);
          if (!isEffectActive) return;
          setRoomMessages((prev) => {
            if (decryptedList.length === 0 && prev.length > 0) {
              return prev;
            }
            const byId = new Map<string, Message>();
            for (const existing of prev) {
              if (existing && existing.id) byId.set(existing.id, existing);
            }
            for (const msg of decryptedList) {
              if (msg && msg.id) {
                byId.set(msg.id, {
                  ...msg,
                  id: msg.id,
                  roomCode: activeRoom.roomCode,
                  nickname: msg.nickname || "GHOST",
                  senderDna: msg.senderDna || "OPERATIVE",
                  type: msg.type || "text",
                  text: msg.text || "",
                  mediaUrl: msg.mediaUrl || msg.fileUrl || "",
                  fileUrl: msg.fileUrl || msg.mediaUrl || "",
                  timestamp: Number(msg.timestamp || Date.now()),
                });
              }
            }
            return Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp);
          });
        });
        unsubscribeRtdbMessagesRef.current = unsubscribeRtdb;

        // 2. Connect to fallback SSE event stream
        eventSource = new EventSource(`/api/rooms/stream/${activeRoom.roomCode}?requesterDna=${myDna}`);
        streamEventSourceRef.current = eventSource;

        eventSource.onopen = () => {
          setRoomConnectionStatus("CONNECTED");
        };

        eventSource.onmessage = (event) => {
          try {
            if (!event.data || event.data.trim() === "") return;
            const data = JSON.parse(event.data);
            if (!data) return;
            if (data.type === "ping" || data.type === "connected") return;

            if (data.type === "typing") {
              setActiveRoomTypers(data.typers || []);
            } else if (data.type === "history") {
              const rawHistory = (data.data || []) as any[];
              const sanitizedHistory: Message[] = rawHistory.map((m: any) => ({
                ...m,
                id: m.id || `msg_${Date.now()}_${Math.random()}`,
                nickname: m.nickname || "GHOST",
                senderDna: m.senderDna || "OPERATIVE",
                type: m.type || "text",
                text: m.text || "",
                mediaUrl: m.mediaUrl || m.fileUrl || "",
                fileUrl: m.fileUrl || m.mediaUrl || "",
              }));
              decryptMessageList(sanitizedHistory).then((decryptedHistory) => {
                if (!isEffectActive) return;
                setRoomMessages((prev) => {
                  const byId = new Map<string, Message>();
                  for (const m of prev) if (m?.id) byId.set(m.id, m);
                  for (const m of decryptedHistory) if (m?.id) byId.set(m.id, m);
                  return Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp);
                });
              });
              setRoomConnectionStatus("CONNECTED");
            } else if (data.type === "delete") {
              setRoomMessages((prev) => prev.filter((m) => m.id !== data.id));
            } else if (data.type === "update" && data.message) {
              const upd = data.message;
              const sanitizedUpdate: Message = {
                ...upd,
                id: upd.id,
                nickname: upd.nickname || "GHOST",
                senderDna: upd.senderDna || "OPERATIVE",
                type: upd.type || "text",
                text: upd.text || "",
                mediaUrl: upd.mediaUrl || upd.fileUrl || "",
                fileUrl: upd.fileUrl || upd.mediaUrl || "",
              };
              decryptMessageQueued(sanitizedUpdate).then((decryptedUpd) => {
                if (!isEffectActive) return;
                setRoomMessages((prev) => prev.map((m) => {
                  if (m.id !== decryptedUpd.id) return m;
                  const failed = decryptedUpd.text === "[DECRYPTION FAILED // INVALID SECRET KEY]";
                  const alreadyDecrypted = m.isEncrypted && (
                    Boolean(m.text && !m.text.startsWith("[")) ||
                    Boolean(m.mediaUrl || m.fileUrl)
                  );
                  return failed && alreadyDecrypted ? m : decryptedUpd;
                }));
              });
            } else {
              // It is a single new message
              const rawMsg = data.message || data;
              if (!rawMsg || (!rawMsg.id && !rawMsg.ciphertext && !rawMsg.text && !rawMsg.mediaUrl && !rawMsg.fileUrl)) return;
              const sanitizedMsg: Message = {
                ...rawMsg,
                id: rawMsg.id || `msg_${Date.now()}_${Math.random()}`,
                nickname: rawMsg.nickname || "GHOST",
                senderDna: rawMsg.senderDna || "OPERATIVE",
                type: rawMsg.type || "text",
                text: rawMsg.text || "",
                mediaUrl: rawMsg.mediaUrl || rawMsg.fileUrl || "",
                fileUrl: rawMsg.fileUrl || rawMsg.mediaUrl || "",
              };
              decryptMessageQueued(sanitizedMsg).then((decryptedMsg) => {
                if (!isEffectActive) return;
                setRoomMessages((prev) => {
                  if (prev.some((m) => m.id === decryptedMsg.id)) return prev;
                  addTerminalLog("RX", `INCOMING PACKET: FROM <${decryptedMsg.nickname || "GHOST"}>`);
                  return [...prev, decryptedMsg];
                });
              });
            }
          } catch (err) {
            console.error("SSE stream parsing error", err);
          }
        };

        eventSource.onerror = () => {
          console.error("SSE stream error");
          setRoomConnectionStatus("CONNECTION_ERROR");
        };

        disconnectStream = connectRoomStream(activeRoom.roomCode, {
          onMessage: (message: Message) => {
            if (!message || !isEffectActive) return;
            const sanitizedMsg: Message = {
              ...message,
              id: message.id || `msg_${Date.now()}_${Math.random()}`,
              nickname: message.nickname || (message as any).alias || "GHOST",
              senderDna: message.senderDna || "OPERATIVE",
              type: message.type || "text",
              text: message.text || "",
              mediaUrl: message.mediaUrl || message.fileUrl || "",
              fileUrl: message.fileUrl || message.mediaUrl || "",
            };
            decryptMessageQueued(sanitizedMsg).then((decryptedMsg) => {
              if (!isEffectActive) return;
              setRoomMessages((prev) => {
                if (prev.some((m) => m.id === decryptedMsg.id)) return prev;
                addTerminalLog("RX", `INCOMING PACKET: FROM <${decryptedMsg.nickname || "GHOST"}>`);
                return [...prev, decryptedMsg];
              });
            });
            setRoomConnectionStatus("CONNECTED");
            setPusherWarning(null);
          },
          onParticipantJoined: (data: any) => {
            addTerminalLog("SYS", `OPERATIVE JOINED ROOM: ${data?.alias || data?.creatorDna || "GHOST"}`);
          },
          onRoomClosed: () => {
            addTerminalLog("SYS", `ROOM CLOSED / SELF-DESTRUCTED`);
            if (activeRoom?.roomCode) {
              cleanupRtdbP2PSignals(activeRoom.roomCode);
              clearRoomPayload(activeRoom.roomCode);
            }
            setActiveRoom(null);
            setRoute("gate");
          },
          onError: () => {
            setRoomConnectionStatus("CONNECTED");
          },
        });
      };

      mountRoomListeners();

      return () => {
        isEffectActive = false;
        if (unsubscribeRtdbMessagesRef.current) {
          try {
            unsubscribeRtdbMessagesRef.current();
            unsubscribeRtdbMessagesRef.current = null;
          } catch {}
        }
        if (eventSource) {
          try {
            eventSource.close();
          } catch {}
        }
        if (streamEventSourceRef.current === eventSource) {
          streamEventSourceRef.current = null;
        }
        if (disconnectStream) {
          try {
            disconnectStream();
          } catch {}
        }
      };
    }
  }, [activeRoom?.roomCode, route, connectionRetryTrigger, myDna]);

  // Self-destruct logic kick back to lobby & clear room payload from Realtime Database
  const triggerDissolveSelfDestruct = () => {
    const expiredRoomCode = activeRoom?.roomCode;
    if (expiredRoomCode) {
      cleanupRtdbP2PSignals(expiredRoomCode);
      clearRoomPayload(expiredRoomCode);
    }
    setDissolveActive(true);
    setTimeout(() => {
      setActiveRoom(null);
      setRoomMessages([]);
      setRoomSecretKey("");
      roomSecretKeyRef.current = "";
      derivedRoomKeysRef.current = null;
      decryptedCacheRef.current.clear();
      setMissingKeyError(null);
      setDissolveActive(false);
      setRoute("gate");
    }, 1500);
  };

  // Best-effort screenshot detection
  useEffect(() => {
    const sendScreenshotAlertMessage = async (roomCode: string) => {
      try {
        const payload = {
          id: `sys_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          roomCode,
          type: "text",
          senderDna: myDna,
          nickname: "[SYSTEM ALERT]",
          text: `[SECURITY ALERT] OPERATOR ${myDna} TRANSMISSION CAPTURED`,
          fileUrl: "",
          timestamp: Date.now(),
        };

        await fetch(`/api/rooms/messages/${roomCode}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      } catch (err) {
        console.error("Error sending security screenshot alert:", err);
      }
    };

    const triggerScreenshotAlert = () => {
      const event = new CustomEvent("phantom-screenshot-alert");
      window.dispatchEvent(event);

      if (activeRoom) {
        sendScreenshotAlertMessage(activeRoom.roomCode);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const isScreenshotKeys = 
        e.key === "PrintScreen" || 
        (e.metaKey && e.shiftKey && (e.key === "3" || e.key === "4" || e.key === "5" || e.key === "s" || e.key === "S")) ||
        (e.ctrlKey && e.key === "p") || 
        (e.metaKey && e.key === "p");

      if (isScreenshotKeys) {
        triggerScreenshotAlert();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeRoom, myDna]);

  // Route URL paths cleanly (keeping room #secretKey purely in window.location.hash)
  const navigateTo = (
    newRoute: "landing" | "gate" | "chat" | "v8x-99a2-tr" | "world-chat" | "globallobby" | "faq" | "inbox" | "ideas" | "friends" | "trust" | LegalPageKind,
    optRoomCode?: string,
    optSecretKey?: string
  ) => {
    const targetRoute = newRoute === "world-chat" ? "globallobby" : newRoute;
    if (targetRoute === "globallobby" && clearance !== "18_unrestricted") {
      setGlobalLobbyAccessDenied(true);
      if (!clearance) setShowAgeGate(true);
      window.history.pushState({}, "", "/terminal");
      setRoute("gate");
      return;
    }
    addTerminalLog("NAV", `ROUTE CHANGED: ${(targetRoute || "").toUpperCase()}`);
    if (targetRoute === "v8x-99a2-tr") {
      window.history.pushState({}, "", "/v8x-99a2-tr");
    } else if (targetRoute === "inbox") {
      window.history.pushState({}, "", "/inbox");
    } else if (targetRoute === "friends") {
      window.history.pushState({}, "", "/friends");
    } else if (targetRoute === "globallobby") {
      window.history.pushState({}, "", "/globallobby");
    } else if (LEGAL_PATHS.includes(targetRoute as LegalPageKind)) {
      window.history.pushState({}, "", `/${targetRoute}`);
    } else if (targetRoute === "faq") {
      window.history.pushState({}, "", "/faq");
    } else if (targetRoute === "trust") {
      window.history.pushState({}, "", "/trust");
    } else if (newRoute === "ideas") {
      window.history.pushState({}, "", "/ideas");
    } else if (newRoute === "landing") {
      window.history.pushState({}, "", "/");
    } else if (newRoute === "gate") {
      window.history.pushState({}, "", "/terminal");
    } else if (newRoute === "chat") {
      const code = optRoomCode || activeRoom?.roomCode;
      const effectiveHash =
        optSecretKey !== undefined
          ? normalizeHashKey(optSecretKey)
          : roomSecretKeyRef.current || normalizeHashKey(window.location.hash);
      if (code) {
        window.history.pushState({}, "", `/room/${code}${effectiveHash ? `#${effectiveHash}` : ""}`);
      } else {
        window.history.pushState({}, "", "/terminal");
      }
    } else {
      window.history.pushState({}, "", "/terminal");
    }
    setRoute(newRoute);
  };

  const handleClearanceSelection = (nextClearance: PhantomClearance) => {
    safeSessionStorage.setItem("phantom_clearance", nextClearance);
    setClearance(nextClearance);
    setShowAgeGate(false);
    if (nextClearance === "under_18_protected" && route === "globallobby") {
      setGlobalLobbyAccessDenied(true);
      window.history.replaceState({}, "", "/terminal");
      setRoute("gate");
    }
  };

  const copyRoomCode = () => {
    if (activeRoom?.roomCode) {
      navigator.clipboard.writeText(activeRoom.roomCode).then(() => {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      }).catch(err => {
        console.error("Failed to copy!", err);
      });
    }
  };

  const copyRoomLink = () => {
    if (activeRoom?.roomCode) {
      const hashKey = roomSecretKeyRef.current || normalizeHashKey(window.location.hash);
      const shareableUrl = `${window.location.origin}/room/${activeRoom.roomCode}${hashKey ? `#${hashKey}` : ""}`;
      navigator.clipboard.writeText(shareableUrl).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      }).catch(err => {
        console.error("Failed to copy link!", err);
      });
    }
  };

  const handleCopyDeviceId = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const targetId = myDna || "TR-LOCAL";
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(targetId);
      } else {
        const ta = document.createElement("textarea");
        ta.value = targetId;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedDeviceId(true);
      setCopiedDeviceIdToast(true);
      setTimeout(() => setCopiedDeviceId(false), 2000);
      setTimeout(() => setCopiedDeviceIdToast(false), 2500);
    } catch {
      setCopiedDeviceId(true);
      setCopiedDeviceIdToast(true);
      setTimeout(() => setCopiedDeviceId(false), 2000);
      setTimeout(() => setCopiedDeviceIdToast(false), 2500);
    }
  };

  // Gracefully and reliably dissolve the active session and return to lobby
  const handleExitRoom = () => {
    if (activeRoom?.roomCode) {
      cleanupRtdbP2PSignals(activeRoom.roomCode);
    }
    if (p2pManagerRef.current) {
      p2pManagerRef.current.close();
      p2pManagerRef.current = null;
    }
    if (streamEventSourceRef.current) {
      streamEventSourceRef.current.close();
      streamEventSourceRef.current = null;
    }
    setActiveRoom(null);
    setRoomMessages([]);
    setParticipantToken(null);
    setRoomSecretKey("");
    roomSecretKeyRef.current = "";
    derivedRoomKeysRef.current = null;
    decryptedCacheRef.current.clear();
    setMissingKeyError(null);
    setRoomAccessDeniedError(null);
    navigateTo("gate");
  };

  const terminateRoomForAbuse = async (reason = "PROTECTED_STREAM_ABUSE") => {
    const roomCode = activeRoom?.roomCode;
    if (!roomCode) return;
    try {
      await fetch("/api/rooms/terminate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomCode, requesterDna: myDna, reason }),
      });
    } catch (err) {
      console.warn("Protected-room termination request failed:", err);
    } finally {
      addTerminalLog("SAFETY", "PROTECTED STREAM TERMINATED AFTER ABUSIVE CONTENT DETECTION");
      handleExitRoom();
    }
  };

  // Host toggles room lock in real time
  const handleToggleRoomLock = async () => {
    if (!activeRoom?.roomCode) return;
    if ((activeRoom.creatorDna || "").toUpperCase() !== (myDna || "").toUpperCase()) return;
    const nextLocked = !Boolean(activeRoom.isLocked);
    setActiveRoom((prev) => (prev ? { ...prev, isLocked: nextLocked } : null));
    await toggleRoomLockInRtdb(activeRoom.roomCode, nextLocked);
  };

  // Submit missing URL # secret key from inline terminal prompt
  const handleSubmitMissingSecretKey = (rawInput: string) => {
    if (!activeRoom?.roomCode) return;
    const { secretKey, roomCode } = extractSecretFromInput(rawInput);
    if (roomCode && roomCode.toUpperCase() !== activeRoom.roomCode.toUpperCase()) {
      setMissingKeyError(`Invite link belongs to room ${roomCode}, not ${activeRoom.roomCode}.`);
      return;
    }
    if (!secretKey) {
      setMissingKeyError("No secret key found. Paste the key or a full invite link containing #<key>.");
      return;
    }
    setMissingKeyError(null);
    setRoomSecretKey(secretKey);
    roomSecretKeyRef.current = secretKey;
    window.history.replaceState({}, "", `/room/${activeRoom.roomCode}#${secretKey}`);
  };

  // Create room flow
  const handleCreateRoom = async () => {
    if (!nickname.trim()) {
      setCaptchaError("Please enter your operator alias first.");
      return;
    }
    if (!turnstileToken || !turnstileToken.trim()) {
      setCaptchaError("Please complete the security verification challenge before creating a room.");
      return;
    }
    const effectiveToken = turnstileToken.trim();

    // Save nickname Locally
    safeStorage.setItem("phantom_nickname", nickname);

    // Zero is the explicit unlimited room option; the server still cleans up empty rooms.
    const finalTimer = Math.max(0, Number(timerSeconds) || 0);
    const maxPeers = roomType === "group" ? 999999 : 2;

    // Prevent duplicate room creation requests
    if (isCreatingRoom) return;
    setIsCreatingRoom(true);

    // Generate random 6-digit code and 256-bit client-side URL # secret key (never sent to servers)
    const generatedCode = Math.floor(100000 + Math.random() * 900000).toString();
    const generatedSecretKey = generateRoomSecret();
    const creationTime = Date.now();
    const cleanCreatorDna = normalizeDeviceId(myDna);

    try {
      const response = await fetch("/api/database/room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: generatedCode,
          creatorDna: myDna,
          timerSeconds: finalTimer,
          timerDuration: finalTimer,
          duration: finalTimer,
          roomType: roomType,
          clearance,
          pool: clearance === "under_18_protected" ? "under_18" : "adult",
          createdByPro: isPro,
          maxPeers,
          createdAt: creationTime,
          roomConfig: {
            createdByPro: isPro,
            timerDuration: finalTimer,
            timerSeconds: finalTimer,
            maxPeers,
            createdAt: creationTime,
            roomType: roomType,
            clearance,
            pool: clearance === "under_18_protected" ? "under_18" : "adult",
            creatorDna: myDna,
          },
          turnstileToken: effectiveToken,
          "cf-turnstile-response": effectiveToken
        })
      });

      if (response.ok) {
        const data = await response.json();
        const serverTime = data.room?.serverTime || Date.now();
        const clientNow = Date.now();
        const clockOffset = serverTime - clientNow;
        const roomCreatedAt = Number(data.room?.roomCreatedAt || data.room?.createdAt || clientNow);
        const duration = Number(data.room?.timerDuration ?? data.room?.duration ?? data.room?.timerSeconds ?? finalTimer);
        const isUnlimited = duration === 0 || Boolean(data.room?.isUnlimited);
        const roomEndsAt = isUnlimited ? 0 : Number(data.room?.roomEndsAt || (roomCreatedAt + duration * 1000));
        const correctedNow = clientNow + clockOffset;
        const remainingMs = isUnlimited ? 0 : Math.max(0, roomEndsAt - correctedNow);
        const remainingSeconds = isUnlimited ? -1 : Math.ceil(remainingMs / 1000);

        // Write room configuration to Firebase Realtime Database (NO secretKey sent)
        setRoomConfigInRtdb(generatedCode, {
          createdAt: roomCreatedAt,
          roomCreatedAt,
          timerSeconds: finalTimer,
          timerDuration: finalTimer,
          duration: finalTimer,
          creatorDna: myDna,
          createdByPro: isPro,
          maxPeers,
          roomType: roomType,
          status: "ACTIVE",
          isLocked: false,
          activeParticipants: [cleanCreatorDna],
        }).catch(() => {});

        roomCreatedAtRef.current = roomCreatedAt;
        roomDurationRef.current = finalTimer;

        // Fire Pusher signaling event for room creation (NO secretKey sent)
        fetch("/api/room/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode: generatedCode,
            creatorDna: myDna,
            timerSeconds: finalTimer,
            timerDuration: finalTimer,
            duration: finalTimer,
          roomType: roomType,
          clearance,
          pool: clearance === "under_18_protected" ? "under_18" : "adult",
          createdByPro: isPro,
            maxPeers,
            createdAt: roomCreatedAt,
            roomConfig: {
              createdByPro: isPro,
              timerDuration: finalTimer,
              timerSeconds: finalTimer,
              maxPeers,
              createdAt: roomCreatedAt,
              roomType: roomType,
              creatorDna: myDna,
            }
          })
        }).catch(() => {});

        setParticipantToken(data.room?.participantToken || data.participantToken || null);
        setRoomAccessDeniedError(null);
        setMissingKeyError(null);
        setRoomSecretKey(generatedSecretKey);
        roomSecretKeyRef.current = generatedSecretKey;
        setActiveRoom({
          roomCode: generatedCode,
          creatorDna: myDna,
          timerSeconds: finalTimer,
          timerDuration: finalTimer,
          duration,
          createdByPro: isPro,
          maxPeers,
          createdAt: roomCreatedAt,
          roomCreatedAt,
          roomEndsAt,
          serverTime,
          clockOffset,
          remainingMs,
          remainingSeconds,
          hasExpired: false,
          isUnlimited,
          roomType: roomType,
          clearance,
          pool: clearance === "under_18_protected" ? "under_18" : "adult",
          status: "ACTIVE",
          participants: [myDna],
          activeParticipants: [cleanCreatorDna],
          isLocked: false,
          appVersion: data.room?.appVersion || "v2.4.0-prod-space",
          firebaseProjectId: data.room?.firebaseProjectId || "ai-studio-174ad183-7451-4ab5-9a6e-3cfe844bbc0a"
        });
        setRoomLifecycleStatus("ACTIVE");
        setRoomConnectionStatus("CONNECTING");
        setRoomMessages([]);
        navigateTo("chat", generatedCode, generatedSecretKey);
      } else {
        const errJson = await response.json().catch(() => null);
        const errMessage = errJson?.error || "Room initialization rejected. Please re-verify.";
        console.error("Create room HTTP error:", response.status, errMessage);
        setCaptchaError(errMessage);
        resetTurnstile();
      }
    } catch (err) {
      console.error("Create room network/parsing error:", err);
      setCaptchaError(`Connection error: ${err instanceof Error ? err.message : String(err)}`);
      resetTurnstile();
    } finally {
      setIsCreatingRoom(false);
    }
  };

  // Join existing room (with pre-entry Firebase RTDB lock gate)
  const handleJoinRoom = async () => {
    if (!nickname.trim()) {
      setCaptchaError("Please enter your operator alias first.");
      return;
    }
    if (!turnstileToken || !turnstileToken.trim()) {
      setCaptchaError("Please complete the security verification challenge before joining a room.");
      return;
    }
    const effectiveToken = turnstileToken.trim();
    const rawJoinInput = inputRoomCode.trim();
    if (!rawJoinInput) {
      setCaptchaError("Room code is required.");
      return;
    }

    const extractedFromJoin = extractSecretFromInput(rawJoinInput);
    const cleanJoinCode = extractedFromJoin.roomCode || rawJoinInput.replace(/[^0-9a-zA-Z]/g, "");
    if (!cleanJoinCode) {
      setCaptchaError("Valid room code is required.");
      return;
    }

    safeStorage.setItem("phantom_nickname", nickname);

    try {
      // Check Firebase RTDB lock gate BEFORE hitting edge join / mounting room
      const preLockCheck = await getRoomConfigFromRtdb(cleanJoinCode);
      const cleanMyDna = normalizeDeviceId(myDna);
      if (preLockCheck?.isLocked === true && !preLockCheck.activeParticipants?.includes(cleanMyDna)) {
        setRoomAccessDeniedError("[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
        setCaptchaError("[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
        return;
      }

      const res = await fetch(`/api/database/room/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: cleanJoinCode,
          requesterDna: myDna,
          clearance,
          pool: clearance === "under_18_protected" ? "under_18" : "adult",
          turnstileToken: effectiveToken,
          "cf-turnstile-response": effectiveToken
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        const isFull = res.status === 403 && (errData?.status === "ROOM_FULL" || errData?.error?.toLowerCase().includes("full"));
        if (isFull) {
          setLinkRoomFull(true);
        }
        const errMessage = errData?.error || (isFull ? "Room full: 1-on-1 rooms are limited to 2 people." : "Connection rejected (Room code not found, full, or expired).");
        setCaptchaError(errMessage);
        resetTurnstile();
        return;
      }

      const data: any = await res.json();
      const roomData: RoomConfig = data.room || data;
      if (roomData.hasExpired || (!roomData.isUnlimited && roomData.remainingSeconds !== undefined && roomData.remainingSeconds === 0)) {
        setCaptchaError("Target terminal has dissolved completely.");
        resetTurnstile();
        return;
      }

      const serverTime = roomData.serverTime || Date.now();
      const clientNow = Date.now();
      const clockOffset = serverTime - clientNow;
      const roomCreatedAt = Number(roomData.roomCreatedAt || roomData.createdAt || clientNow);
      const duration = Number(roomData.timerDuration ?? roomData.duration ?? roomData.timerSeconds ?? FREE_TIER_ROOM_TIMER_SECONDS);
      const isUnlimited = duration === 0 || Boolean(roomData.isUnlimited);
      const roomEndsAt = isUnlimited ? 0 : Number(roomData.roomEndsAt || (roomCreatedAt + duration * 1000));
      const correctedNow = clientNow + clockOffset;
      const remainingMs = isUnlimited ? 0 : Math.max(0, roomEndsAt - correctedNow);
      const remainingSeconds = isUnlimited ? -1 : Math.ceil(remainingMs / 1000);

      if (!isUnlimited && remainingSeconds <= 0) {
        setCaptchaError("Target terminal has dissolved completely.");
        resetTurnstile();
        return;
      }

      const targetCode = roomData.roomCode || cleanJoinCode;

      // Enforce Firebase RTDB lock & auto-lock gate BEFORE mounting room or chat listeners
      const gateResult = await registerParticipantAndCheckLockInRtdb(targetCode, myDna, {
        createdAt: roomCreatedAt,
        roomCreatedAt,
        timerSeconds: duration,
        timerDuration: duration,
        duration,
        createdByPro: Boolean(roomData.createdByPro),
        maxPeers: Number(roomData.maxPeers) || (roomData.roomType === "group" ? 999999 : 2),
        creatorDna: roomData.creatorDna,
        roomType: roomData.roomType || "private",
        status: roomData.status || "ACTIVE",
      });

      if (!gateResult.allowed) {
        setRoomAccessDeniedError(gateResult.reason || "[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
        setCaptchaError(gateResult.reason || "[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
        return;
      }

      // Never reuse the previous room's in-memory key when joining by code.
      // A room key is private to its invite fragment; silently carrying an old
      // key forward makes every packet look like an invalid-secret-key failure.
      const effectiveSecretKey =
        extractedFromJoin.secretKey ||
        normalizeHashKey(window.location.hash);

      setParticipantToken(data.participantToken || data.room?.participantToken || null);
      setRoomAccessDeniedError(null);
      setMissingKeyError(null);
      setRoomSecretKey(effectiveSecretKey);
      roomSecretKeyRef.current = effectiveSecretKey;

      roomCreatedAtRef.current = roomCreatedAt;
      roomDurationRef.current = duration;

      setActiveRoom({
        ...roomData,
        roomCode: targetCode,
        roomCreatedAt,
        createdAt: roomCreatedAt,
        roomEndsAt,
        duration,
        timerDuration: duration,
        timerSeconds: duration,
        createdByPro: Boolean(roomData.createdByPro),
        maxPeers: Number(roomData.maxPeers) || (roomData.roomType === "group" ? 999999 : 2),
        isLocked: gateResult.isLocked,
        activeParticipants: gateResult.activeParticipants,
        serverTime,
        clockOffset,
        remainingMs,
        remainingSeconds,
        hasExpired: !isUnlimited && remainingSeconds <= 0,
        isUnlimited,
        status: roomData.status || "ACTIVE",
        appVersion: roomData.appVersion || "v2.4.0-prod-space",
        firebaseProjectId: roomData.firebaseProjectId || "ai-studio-174ad183-7451-4ab5-9a6e-3cfe844bbc0a"
      });
      setRoomLifecycleStatus("ACTIVE");
      setRoomConnectionStatus("CONNECTING");
      setRoomMessages([]);
      navigateTo("chat", targetCode, effectiveSecretKey);
    } catch (err) {
      console.error("Join room network/parsing error:", err);
      setCaptchaError(`Gateway failed to handshake with designated room: ${err instanceof Error ? err.message : String(err)}`);
      resetTurnstile();
    }
  };

  // Directly join room after 6-digit session pairing redirect
  const joinRoomDirectly = useCallback(async (roomCodeToJoin: string) => {
    const extracted = extractSecretFromInput(roomCodeToJoin);
    const cleanCode = extracted.roomCode || String(roomCodeToJoin || "").trim();
    if (!cleanCode) return;
    setInputRoomCode(cleanCode);

    try {
      const preLockCheck = await getRoomConfigFromRtdb(cleanCode);
      const cleanMyDna = normalizeDeviceId(myDna);
      if (preLockCheck?.isLocked === true && !preLockCheck.activeParticipants?.includes(cleanMyDna)) {
        setRoomAccessDeniedError("[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
        setRoute("gate");
        return;
      }

      const res = await fetch(`/api/database/room/${cleanCode}?requesterDna=${myDna}`);
      if (res.ok) {
        const data: any = await res.json();
        const roomData: RoomConfig = data.room || data;
        const serverTime = roomData.serverTime || Date.now();
        const clientNow = Date.now();
        const clockOffset = serverTime - clientNow;
        const roomCreatedAt = Number(roomData.roomCreatedAt || roomData.createdAt || clientNow);
        const duration = Number(roomData.timerDuration ?? roomData.duration ?? roomData.timerSeconds ?? FREE_TIER_ROOM_TIMER_SECONDS);
        const isUnlimited = duration === 0 || Boolean(roomData.isUnlimited);
        const roomEndsAt = isUnlimited ? 0 : Number(roomData.roomEndsAt || (roomCreatedAt + duration * 1000));
        const correctedNow = clientNow + clockOffset;
        const remainingMs = isUnlimited ? 0 : Math.max(0, roomEndsAt - correctedNow);
        const remainingSeconds = isUnlimited ? -1 : Math.ceil(remainingMs / 1000);

        const targetCode = roomData.roomCode || cleanCode;
        const gateResult = await registerParticipantAndCheckLockInRtdb(targetCode, myDna, {
          createdAt: roomCreatedAt,
          roomCreatedAt,
          timerSeconds: duration,
          timerDuration: duration,
          duration,
          createdByPro: Boolean(roomData.createdByPro),
          maxPeers: Number(roomData.maxPeers) || (roomData.roomType === "group" ? 999999 : 2),
          creatorDna: roomData.creatorDna,
          roomType: roomData.roomType || "private",
          status: roomData.status || "ACTIVE",
        });

        if (!gateResult.allowed) {
          setRoomAccessDeniedError(gateResult.reason || "[ ACCESS DENIED // ROOM LOCKED BY HOST ]");
          setRoute("gate");
          return;
        }

        // Direct links must provide their own #secret fragment. Do not fall
        // back to a key from a previously opened room.
        const effectiveSecretKey =
          extracted.secretKey ||
          normalizeHashKey(window.location.hash);

        setParticipantToken(data.participantToken || data.room?.participantToken || null);
        setRoomAccessDeniedError(null);
        setMissingKeyError(null);
        setRoomSecretKey(effectiveSecretKey);
        roomSecretKeyRef.current = effectiveSecretKey;

        roomCreatedAtRef.current = roomCreatedAt;
        roomDurationRef.current = duration;

        fetch(`/api/database/room/join`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode: targetCode,
            requesterDna: myDna,
            nickname: nickname || "SYNCED_OPERATIVE",
          }),
        }).catch(() => {});

        setActiveRoom({
          ...roomData,
          roomCode: targetCode,
          roomCreatedAt,
          createdAt: roomCreatedAt,
          roomEndsAt,
          duration,
          timerDuration: duration,
          timerSeconds: duration,
          createdByPro: Boolean(roomData.createdByPro),
          maxPeers: Number(roomData.maxPeers) || (roomData.roomType === "group" ? 999999 : 2),
          isLocked: gateResult.isLocked,
          activeParticipants: gateResult.activeParticipants,
          serverTime,
          clockOffset,
          remainingMs,
          remainingSeconds,
          hasExpired: !isUnlimited && remainingSeconds <= 0,
          isUnlimited,
          status: roomData.status || "ACTIVE",
          appVersion: roomData.appVersion || "v2.4.0-prod-space",
          firebaseProjectId: roomData.firebaseProjectId || "ai-studio-174ad183-7451-4ab5-9a6e-3cfe844bbc0a",
        });
        setRoomLifecycleStatus("ACTIVE");
        setRoomConnectionStatus("CONNECTING");
        setRoomMessages([]);
        navigateTo("chat", targetCode, effectiveSecretKey);
      } else {
        setRoute("gate");
      }
    } catch (err) {
      console.error("Direct room joining error:", err);
      setRoute("gate");
    }
  }, [myDna, nickname]);

  // Base64 / Firebase Storage media uploader logic (images, audios)
  const uploadAndSend = async (
    base64Data: string,
    extension: string,
    messageType: "image" | "audio",
    rawFile?: File
  ) => {
    if (messageType === "image") {
      const now = Date.now();
      const elapsed = now - lastImageSentAtRef.current;
      if (elapsed < 5000) {
        const waitSeconds = Math.ceil((5000 - elapsed) / 1000);
        alert(`Please wait ${waitSeconds}s before sending another image.`);
        return;
      }
      lastImageSentAtRef.current = now;
    }

    // Images use the five-second interval above instead of the legacy daily quota.
    if (messageType !== "image") {
      const quota = checkMediaUploadQuota(isPro, isVip);
      if (!quota.allowed) {
        alert(quota.message || "Media upload limit reached");
        return;
      }
    }

    if (messageType === "image") {
      setIsUploadingPhoto(true);
      setUploadingThumbnail(base64Data);
      setUploadPhotoError(null);
      setFailedPhotoData({ base64: base64Data, extension });

      let mediaUrl = base64Data;
      try {
        if (rawFile && !base64Data.startsWith("data:image/webp")) {
          // Instant client-side WebP canvas compression (max 1600px, 0.80 quality)
          const { dataUrl } = await compressImageFile(rawFile, 1600, 0.80);
          if (isValidMediaUrl(dataUrl)) {
            mediaUrl = dataUrl;
          }
        }
      } catch (compressErr) {
        console.warn("Canvas image compression fallback to base64Data:", compressErr);
      }

      if (!isValidMediaUrl(mediaUrl)) {
        setIsUploadingPhoto(false);
        setUploadPhotoError("Invalid media payload. Tap retry.");
        return;
      }

      incrementDailyMediaUploadCount();
      setMediaCounter(getDailyMediaUploadCount());

      // Non-blocking upload count refresh so image dispatches immediately
      fetchGlobalUploadCount().catch(() => {});

      setIsUploadingPhoto(false);
      setUploadingThumbnail(null);
      setUploadPhotoError(null);
      setFailedPhotoData(null);

      await sendMessagePacket("image", undefined, mediaUrl);
      return;
    }

    // Cloudflare Pages has no durable /api/upload route in production. Keep
    // voice notes on the same encrypted packet path as images instead of
    // depending on an unimplemented upload service. The audio data URL is
    // encrypted before it leaves the browser and reconstructed by the peer.
    incrementDailyMediaUploadCount();
    setMediaCounter(getDailyMediaUploadCount());
    fetchGlobalUploadCount().catch(() => {});
    await sendMessagePacket(messageType, undefined, base64Data);
  };

  // Trigger input photo upload via Firebase Storage + Canvas compression helper
  const handlePhotoUploadPress = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files[0]) {
      const file = files[0];
      e.target.value = "";

      try {
        const { dataUrl } = await compressImageFile(file, 1600, 0.80);
        await uploadAndSend(dataUrl, "webp", "image");
      } catch (err) {
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = reader.result as string;
          const ext = file.name.split(".").pop() || "jpg";
          uploadAndSend(base64, ext, "image", file);
        };
        reader.readAsDataURL(file);
      }
    }
  };

  // Launch audio voice capturing
  const startAudioRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = reader.result as string;
          uploadAndSend(base64, "webm", "audio");
        };
        reader.readAsDataURL(audioBlob);
        
        // release stream tracks
        stream.getTracks().forEach((track) => track.stop());
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      alert("Microphone capture permission rejected. Check device settings.");
    }
  };

  // Cancel recording and teardown hooks
  const stopAudioRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
    }
  };

  // General text/media send package dispatch (strictly encrypted; NEVER sends plaintext alongside ciphertext)
  const sendMessagePacket = async (type: "text" | "image" | "audio", customText?: string, resolvedFileUrl?: string) => {
    const payloadText = customText !== undefined ? customText : messageText;
    if (type === "text" && (payloadText.trim() === "9999" || payloadText.trim() === "/panic")) {
      setMessageText("");
      handleTriggerPanic();
      return;
    }
    if (type === "text" && !payloadText.trim()) return;
    if ((type === "image" || type === "audio") && !isValidMediaUrl(resolvedFileUrl)) {
      console.warn("Blocked media message with invalid URL:", resolvedFileUrl);
      return;
    }
    if (!activeRoom) return;

    if (
      clearance === "under_18_protected" &&
      type === "text" &&
      containsExplicitContent(payloadText)
    ) {
      await terminateRoomForAbuse("PROTECTED_STREAM_ABUSE");
      return;
    }

    const validMediaUrl = (type === "image" || type === "audio") && resolvedFileUrl ? resolvedFileUrl.trim() : "";
    const rawContentToEncrypt = type === "text" ? payloadText : validMediaUrl;

    const activeSession = nullstateSessionRef.current;
    if (!activeSession || !roomSecretKeyRef.current) {
      setMissingKeyError("Secret key required before encrypting and sending messages.");
      return;
    }

    let encryptedFields: { ciphertext: string; iv: string; isEncrypted: boolean };
    try {
      const contentType =
        type === "image"
          ? "image/webp"
          : type === "audio"
          ? "audio/webm"
          : "text/plain; charset=utf-8";
      const { wirePacket } = await encryptPacket(activeSession, rawContentToEncrypt, {
        isFile: true,
        contentType,
      });
      encryptedFields = {
        ciphertext: JSON.stringify(wirePacket),
        iv: "",
        isEncrypted: true,
      };
    } catch (encryptErr) {
      console.error("NullState encryption error:", encryptErr);
      return;
    }

    const msgId = `msg_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const nowTs = Date.now();

    const localDisplayMsg: Message = {
      id: msgId,
      roomCode: activeRoom.roomCode,
      type,
      senderDna: myDna,
      nickname: nickname || "OPERATIVE",
      gender,
      text: type === "text" ? payloadText : "",
      mediaUrl: validMediaUrl,
      fileUrl: validMediaUrl,
      timestamp: nowTs,
      replyTo: replyTo || undefined,
      ...encryptedFields,
    };

    // Outbound network payload NEVER includes plaintext `text`, `mediaUrl`, or `fileUrl` alongside `ciphertext`
    const wirePayload: Message = {
      id: msgId,
      roomCode: activeRoom.roomCode,
      type,
      senderDna: myDna,
      nickname: nickname || "OPERATIVE",
      gender,
      timestamp: nowTs,
      replyTo: replyTo
        ? { id: replyTo.id, sender: replyTo.sender, text: "[ENCRYPTED]" }
        : undefined,
      ciphertext: encryptedFields.ciphertext,
      iv: encryptedFields.iv,
      isEncrypted: true,
      clearance: clearance || undefined,
      pool: clearance === "under_18_protected" ? "under_18" : "adult",
    };

    // Cache decrypted copy locally and optimistically add to UI
    decryptedCacheRef.current.set(msgId, localDisplayMsg);
    setRoomMessages((prev) => (prev.some((m) => m.id === msgId) ? prev : [...prev, localDisplayMsg]));

    if (type === "text") {
      setMessageText("");
    }
    setReplyTo(null);

    // 1. Push encrypted payload ONLY to Firebase Realtime Database `rooms/${roomCode}/messages`
    sendRoomMessage(activeRoom.roomCode, wirePayload).catch((rtdbErr) => {
      console.warn("Realtime DB sendRoomMessage error:", rtdbErr);
    });

    // 2. Server API (Cloudflare Pages Function → ROOM_KV/D1 → SSE stream) — encrypted payload ONLY
    fetch(`/api/rooms/messages/${encodeURIComponent(activeRoom.roomCode)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(wirePayload)
    }).then((response) => {
      addTerminalLog("TX", `PACKET DISPATCHED: TYPE=${(type || "").toUpperCase()}`);
      if (roomTypingTimeoutRef.current) {
        clearTimeout(roomTypingTimeoutRef.current);
      }
      isRoomTypingRef.current = false;
      sendRoomTypingStatus(false);
      setIsScrolledToBottom(true);
      isAtBottomRef.current = true;
      const activeContainer = window.innerWidth < 1024 ? mobileChatContainerRef.current : desktopChatContainerRef.current;
      if (activeContainer) {
        activeContainer.scrollTop = activeContainer.scrollHeight;
      }
      window.triggerParticleRipple?.(null);
      if (response.ok) {
        fetch("/api/database/message", { method: "POST" }).catch(() => {});
      }
    }).catch((err) => {
      console.error("Message API fire-and-forget error:", err);
    });
  };

  const deleteMessage = async (messageId: string) => {
    if (!activeRoom) return;
    setRoomMessages((prev) => prev.filter((m) => m.id !== messageId));
    deleteRoomMessageFromRtdb(activeRoom.roomCode, messageId).catch(() => {});
    try {
      await fetch(`/api/rooms/messages/${activeRoom.roomCode}/${messageId}?senderDna=${encodeURIComponent(myDna)}`, {
        method: "DELETE"
      });
    } catch (e) {
      console.error("Error communicating message delete request", e);
    }
  };

  // Handle Vault-X lock validation
  const handleVaultAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const response = await fetch("/api/database/admin-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dna: myDna, password: vaultPassword })
      });
      if (response.ok) {
        setVaultAuth(true);
        safeStorage.setItem("phantom_vault_auth", "true");
        safeStorage.setItem("phantom_is_admin", "true");
      } else {
        alert("⚠️ ACCESS CRITICAL ARREST. MASTER KEY REJECTED.");
      }
    } catch (err) {
      alert("⚠️ Connection to gateway error.");
    }
  };

  // Log Out admin
  const handleVaultLogout = () => {
    setVaultAuth(false);
    safeStorage.removeItem("phantom_vault_auth");
    safeStorage.removeItem("phantom_is_admin");
    navigateTo("landing");
  };

  const handleAdminDeleteClip = async (clipId: string) => {
    try {
      const isAdminLocal = safeStorage.getItem("phantom_is_admin") === "true";
      if (!vaultAuth || !isAdminLocal) {
        alert("⚠️ Unauthorized: Non-admin users are barred from deleting content here.");
        return;
      }
      if (!window.confirm("ARE YOU SURE YOU WANT TO TERMINATE THIS STREAM TRANSMISSION FOR ETHICAL COMPLIANCE?")) return;
      const res = await fetch(`/api/clips/${clipId}?requesterDna=${myDna}`, {
        method: "DELETE",
        headers: {
          "Authorization": "Bearer $&x-12"
        }
      });
      if (res.ok) {
        setTerminalLogs(prev => [
          `[ADMIN] PURGED REEL: clip transmission profile ${clipId} shut down.`,
          ...prev.slice(0, 40)
        ]);
        // Instantly sync active listing
        const clipsRes = await fetch("/api/clips");
        const clipsData = await clipsRes.json();
        setAdminClipsList(clipsData);
      } else {
        const errorData = await res.json();
        alert(errorData.error || "Failed to terminate stream transmission.");
      }
    } catch (e) {
      console.error("Failed terminating clip payload", e);
    }
  };

  const findDnaByAlias = (alias: string) => {
    const cleanAlias = (alias || "").trim().toLowerCase();
    if (!cleanAlias) return "";
    const foundUser = vaultStats?.onlineUsers?.find(
      (u) => (u.nickname || "").toLowerCase() === cleanAlias || (u.dna || "").toLowerCase() === cleanAlias
    );
    return foundUser ? foundUser.dna : (alias || "").toUpperCase();
  };

  const handleOpGrantVip = async () => {
    const targetDna = findDnaByAlias(vipOpInput);
    if (!targetDna) {
      alert("⚠️ INVALID TARGET ID OR NICKNAME.");
      return;
    }
    try {
      const res = await fetchWithAdmin("/api/database/vip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dna: targetDna, duration: vipOpDuration })
      });
      if (res.ok) {
        const payload = await res.json();
        setTerminalLogs((prev) => [
          ...prev, 
          `[SEC] OPERATOR ENROLLED VIP CLEARANCE FOR TARGET: ${targetDna} (${payload.remaining})`
        ]);
        alert(`⚡ PRIVILEGE DISPENSARY: Granted VIP (${payload.remaining}) to DNA: ${targetDna}`);
        if ((targetDna || "").toUpperCase() === (myDna || "").toUpperCase() || (vipOpInput || "").toLowerCase() === (nickname || "").toLowerCase()) {
          setIsVip(true);
        }
        try {
          const vipsRes = await fetchWithAdmin("/api/database/vip");
          const vipsData = await vipsRes.json();
          setVipsList(vipsData || []);
        } catch (e) {
          console.error(e);
        }
        setVipOpInput("");
      }
    } catch (err) {
      alert("Handshake failure. Privilege dispatch aborted.");
    }
  };

  // Add VIP manually from vault panel
  const handleAddVipManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vipInputDna.trim()) return;

    try {
      const res = await fetchWithAdmin("/api/database/vip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dna: vipInputDna.trim(),
          duration: vipSelectedDuration
        })
      });

      if (res.ok) {
        const data = await res.json();
        // refresh list
        const listRes = await fetchWithAdmin("/api/database/vip");
        const listData = await listRes.json();
        setVipsList(listData);
        setVipInputDna("");
        alert(`🧬 DNA Whitelisted successfully!\nUser: ${data.dna}\nValidity: ${data.remaining}`);
      }
    } catch (err) {
      alert("Failed to insert VIP record.");
    }
  };

  // Send admin-only broadcast message
  const handleAdminSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminMsgToDna.trim() || !adminMsgText.trim()) return;

    setAdminMsgStatus(null);
    try {
      const targetOp = (adminMsgToDna || "").trim().toUpperCase();
      const adminPayload = {
        sender_dna: (myDna || "").toUpperCase(),
        fromDna: (myDna || "").toUpperCase(),
        recipient_dna: targetOp,
        toDna: targetOp,
        message: adminMsgText.trim(),
        roomCode: adminMsgRoomCode.trim() || "",
        type: "SYSTEM",
        isAdminMessage: true,
        timestamp: Date.now(),
      };
      sendTransmission(targetOp, adminPayload).catch(() => {});

      const res = await fetch("/api/inbox/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-DNA": (myDna || "").toUpperCase()
        },
        body: JSON.stringify({
          sender_dna: (myDna || "").toUpperCase(),
          fromDna: (myDna || "").toUpperCase(),
          recipient_dna: (adminMsgToDna || "").trim().toUpperCase(),
          toDna: (adminMsgToDna || "").trim().toUpperCase(),
          message: adminMsgText.trim(),
          roomCode: adminMsgRoomCode.trim() || undefined
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to route message.");
      }

      setAdminMsgStatus({
        type: "success",
        text: `✓ Admin broadcast successfully dispatched to Operator: ${(adminMsgToDna || "").trim().toUpperCase()}`
      });
      setAdminMsgToDna("");
      setAdminMsgText("");
      setAdminMsgRoomCode("");
      addTerminalLog("ADM", `DISPATCHED Broadcast to ${(adminMsgToDna || "").toUpperCase()}`);
    } catch (err: any) {
      setAdminMsgStatus({
        type: "error",
        text: `✗ Routing Failed: ${err?.message || "Rejected by system layer"}`
      });
    }
  };

  // Revoke VIP
  const handleRevokeVip = async (dnaToRevoke: string) => {
    if (!confirm(`Revoke VIP clearance for DNA: ${dnaToRevoke}?`)) return;
    try {
      const res = await fetchWithAdmin(`/api/database/vip/${dnaToRevoke}`, { method: "DELETE" });
      if (res.ok) {
        setVipsList((prev) => prev.filter((v) => v.dna !== dnaToRevoke));
      }
    } catch (err) {
      alert("Failed to remove VIP authorization.");
    }
  };

  // Global database reset
  const handleGlobalNuke = async () => {
    if (!confirm("☢️ SYSTEM WARNING: TRIGGER GLOBAL NUKE?\n\nThis wipes all whitelists, active rooms, message history logs, metrics, active logs, and data caches. This action is irreversible.")) return;
    
    try {
      const res = await fetchWithAdmin("/api/database/nuke", { method: "POST" });
      if (res.ok) {
        setTerminalLogs((prev) => [...prev, `[NUKE] !! DATABASE DESTRUCT SEQUENCE INITIATED BY ADMIN !!`]);
        alert("Global database scrub completed cleanly. System reset.");
        window.location.reload();
      }
    } catch (err) {
      alert("Nuclear sequence aborted. Server connection interrupted.");
    }
  };

  // Helper to render remaining audio voice notes beautifully
  const AudioPlayerNode = ({ url }: { url: string }) => {
    const [playing, setPlaying] = useState(false);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    const togglePlay = () => {
      if (!audioRef.current) {
        audioRef.current = new Audio(url);
        audioRef.current.onended = () => setPlaying(false);
      }
      
      if (playing) {
        audioRef.current.pause();
        setPlaying(false);
      } else {
        const p = audioRef.current.play();
        if (p !== undefined) {
          p.then(() => setPlaying(true)).catch((e) => {
            console.warn("Audio playback prevented:", e);
            setPlaying(false);
          });
        } else {
          setPlaying(true);
        }
      }
    };

    return (
      <div className="flex items-center space-x-3 bg-black/40 border border-[#00BFFF]/20 rounded-lg p-3 max-w-[240px]">
        <button 
          onClick={togglePlay}
          className="w-10 h-10 rounded-full flex items-center justify-center bg-[#00BFFF]/10 border border-[#00BFFF] hover:bg-[#00BFFF] hover:text-black transition-colors"
        >
          {playing ? <CircleStop className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
        </button>
        <div className="flex-1">
          <p className="text-xs font-mono text-[#00BFFF] font-bold tracking-wider">SECURE_VOICE.RAW</p>
          <div className="h-2 bg-black/60 rounded overflow-hidden mt-1 flex items-center space-x-0.5 px-0.5">
            {[...Array(12)].map((_, i) => (
              <span 
                key={i} 
                className={`h-full w-1 rounded-full ${playing ? "animate-pulse" : ""}`} 
                style={{ 
                  backgroundColor: playing ? "#FF00BD" : "#00BFFF",
                  opacity: playing ? 0.3 + 0.7 * Math.sin(i) : 0.4,
                  animationDelay: `${i * 100}ms`
                }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  };

  if (isDecoyActive) {
    return <PanicCalculator onUnlock={handleExitPanic} />;
  }

  return (
    <>
      {showIntro && (
        <EntryAnimation 
          onComplete={() => setShowIntro(false)} 
          onReveal={() => setIntroRevealed(true)} 
        />
      )}

      {/* Top-Level Global Fixed Particle Canvas Backdrop */}
      <div 
        id="phantom-global-canvas-backdrop"
        className="fixed inset-0 w-full h-full z-0 pointer-events-none overflow-hidden select-none"
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          zIndex: 0,
          pointerEvents: "none",
          overflow: "hidden",
          contain: "strict",
        }}
      >
        <ParticleBackground interactive={route !== "chat"} />
        <div className="absolute inset-0 overflow-hidden pointer-events-none z-0 opacity-40 select-none">
          <div className="absolute top-[10%] left-[12%] w-[420px] h-[420px] rounded-full bg-gradient-to-br from-[#8b5cf6]/10 to-transparent blur-[200px] animate-pulse pointer-events-none select-none animate-duration-[10s]" />
        </div>
      </div>

      {/* Relative Foreground Wrapper Above Fixed Backdrop */}
      <div className="relative z-10 min-h-screen w-full bg-transparent">
        <div className={`relative ${route === "chat" ? "h-[100dvh] max-h-[100dvh] min-h-0 overflow-hidden" : "min-h-[100dvh]"} bg-transparent text-white w-full flex flex-col font-sans select-none overflow-x-hidden ${!contentRevealed ? "opacity-0 translate-y-2 pointer-events-none" : "transition-all duration-[400ms] ease-out opacity-100 translate-y-0"}`}>

      {/* RENDER VIEW ROUTE */}

      {isCheckingLinkRoom && createPortal(
        <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#050505] font-mono space-y-4 p-4">
          <ResponsiveLoadingVideo size="md" className="w-48 h-48" />
          <div className="text-center space-y-1.5 px-6">
            <p className="text-sm font-black text-[#00BFFF] tracking-[0.2em] text-glow-blue uppercase">
              VERIFYING ENCRYPTED LINK...
            </p>
            <p className="text-[9px] text-gray-500 font-bold uppercase tracking-widest animate-pulse">
              Connecting to secure port gateway
            </p>
          </div>
        </div>,
        document.body
      )}
          {/* Floating Hamburger / Mobile Nav Menu (Globally accessible on all main pages) */}
      {route === "gate" && (
        <div className="absolute top-4 right-4 z-50 lg:hidden">
          <button 
            onClick={() => setSidebarOpen(true)}
            className="p-2.5 bg-[#0F121A] border border-slate-800 rounded-lg text-cyan-400 hover:text-white transition-colors cursor-pointer shadow-lg"
            id="global-drawer-trigger"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      )}

      {route === "landing" && (
        <LandingPage 
          onEnter={() => navigateTo("gate")} 
          onNavigateToFaq={() => navigateTo("faq")}
          onNavigateToTrust={() => navigateTo("trust")}
          onOpenSyncBrowser={() => openPairingModal("host")}
          triggerPwaInstall={triggerPwaInstall}
          isPwaInstalled={isPwaInstalled}
        />
      )}

      {/* ======================= GATE/HOME PAGE MOBILE RENDER SPLIT ======================= */}
      {/* WRAPPED MOBILE UI (lg:hidden) */}
      {route !== "landing" && (
        <div className={`relative flex flex-col ${route === "chat" ? "h-[100dvh] max-h-[100dvh] min-h-0 overflow-hidden flex-1" : "flex-grow min-h-0"} w-full lg:hidden z-10 ${dissolveActive ? "ghost-dissolve" : ""}`}>
          
          {/* 2. GATE / GATEWAY CONTROLLER SYSTEM (Mobile) */}
          {route === "gate" && (
            <div className="w-full flex-grow flex flex-col justify-start bg-[#09090b]/40 backdrop-blur-xs min-h-screen">
              <TerminalGate
                nickname={nickname}
                setNickname={setNickname}
                gender={gender}
                setGender={setGender}
                timerSeconds={timerSeconds}
                setTimerSeconds={setTimerSeconds}
                roomType={roomType}
                setRoomType={setRoomType}
                isPro={isPro}
                isVip={isVip}
                turnstileToken={turnstileToken}
                setTurnstileToken={setTurnstileToken}
                turnstileResetSignal={turnstileResetSignal}
                onResetTurnstile={resetTurnstile}
                captchaError={captchaError}
                setCaptchaError={setCaptchaError}
                isCreatingRoom={isCreatingRoom}
                handleCreateRoom={handleCreateRoom}
                inputRoomCode={inputRoomCode}
                setInputRoomCode={setInputRoomCode}
                handleJoinRoom={handleJoinRoom}
                linkRoomFull={linkRoomFull}
                linkRoomExpired={linkRoomExpired}
                handleResetExpiredRoom={handleResetExpiredRoom}
                myDna={myDna}
                navigateTo={navigateTo}
                clearance={clearance}
                onOpenAgeGate={() => setShowAgeGate(true)}
                roomAccessDeniedError={roomAccessDeniedError || (globalLobbyAccessDenied ? "GLOBAL LOBBY REQUIRES 18+ CLEARANCE" : null)}
              />
            </div>
          )}

        {/* 3. SECURE GHOST CHATROOM TERMINAL (Mobile) */}
        {route === "chat" && activeRoom && (
          <InnerRoomView
            activeRoom={activeRoom}
            roomMessages={roomMessages}
            myDna={myDna}
            nickname={nickname}
            gender={gender}
            isPro={isPro}
            isVip={isVip}
            roomConnectionStatus={roomConnectionStatus}
            onRetryConnection={handleRetryConnection}
            onExitRoom={handleExitRoom}
            messageText={messageText}
            setMessageText={setMessageText}
            onSendMessage={sendMessagePacket}
            onUserTyping={handleRoomUserTyping}
            activeRoomTypers={activeRoomTypers}
            mediaCounter={mediaCounter}
            isUploadCapReached={isUploadCapReached}
            isUploadingPhoto={isUploadingPhoto}
            uploadingThumbnail={uploadingThumbnail}
            uploadPhotoError={uploadPhotoError}
            failedPhotoData={failedPhotoData}
            onRetryPhotoUpload={() => {
              if (failedPhotoData) {
                uploadAndSend(failedPhotoData.base64, failedPhotoData.extension, "image");
              }
            }}
            onDismissPhotoError={() => {
              setUploadPhotoError(null);
              setFailedPhotoData(null);
              setUploadingThumbnail(null);
            }}
            onPhotoSelected={handlePhotoUploadPress}
            isRecording={isRecording}
            recordingSeconds={recordingSeconds}
            startAudioRecording={startAudioRecording}
            stopAudioRecording={stopAudioRecording}
            replyTo={replyTo}
            setReplyTo={setReplyTo}
            revealedMediaIds={revealedMediaIds}
            toggleRevealMedia={toggleRevealMedia}
            onCopyMessage={copyMessageText}
            copiedMessageId={copiedMessageId}
            onDeleteMessage={deleteMessage}
            pusherWarning={pusherWarning}
            onDismissPusherWarning={() => setPusherWarning(null)}
            onP2PFileSelected={handleP2PFileSelected}
            p2pTransferState={p2pTransferState}
            incomingP2POffer={incomingP2POffer}
            onAcceptP2POffer={handleAcceptP2POffer}
            onDeclineP2POffer={handleDeclineP2POffer}
            onCancelP2P={handleCancelP2P}
            isStegoMode={isStegoMode}
            onToggleStegoMode={() => setIsStegoMode((prev) => !prev)}
            onTriggerPanic={handleTriggerPanic}
            roomSecretKey={roomSecretKey}
            onSubmitMissingSecretKey={handleSubmitMissingSecretKey}
            missingKeyError={missingKeyError}
            isRoomLocked={Boolean(activeRoom.isLocked)}
            onToggleRoomLock={handleToggleRoomLock}
          />
        )}
        {/* === SECRET OPERATOR CONSOLE INTEGRATION (/v8x-99a2-tr) === */}
        {route === "v8x-99a2-tr" && (
          <VaultXConsole 
            myDna={myDna}
            vaultAuth={vaultAuth}
            onAuthenticated={(token: string, verifiedAdminId: string) => {
              setVaultAuth(true);
              setAdminId(verifiedAdminId);
              if (token) {
                setAdminToken(token);
                safeStorage.setItem("phantom_admin_token", token);
              }
            }}
            onLogout={async () => {
              try {
                const activeToken = adminToken || safeStorage.getItem("phantom_admin_token");
                await fetch("/api/vault-x/logout", {
                  method: "POST",
                  credentials: "include",
                  headers: activeToken ? { "x-admin-token": activeToken } : {}
                });
              } catch {}
              setVaultAuth(false);
              setAdminId("");
              setAdminToken("");
              safeStorage.removeItem("phantom_admin_token");
              safeStorage.removeItem("phantom_vault_auth");
              safeStorage.removeItem("phantom_is_admin");
              navigateTo("landing");
            }}
            onNavigateHome={() => navigateTo("landing")}
            fetchWithAdmin={fetchWithAdmin}
          />
        )}

          {(route === "globallobby" || (route as any) === "world-chat") && (
            <div className="flex-grow flex flex-col h-full bg-transparent overflow-hidden">
              <header className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-[#0F121A]/95 backdrop-blur-md sticky top-0 z-50">
                <button 
                  onClick={() => {
                    if (activeRoom) {
                      navigateTo("chat");
                    } else {
                      navigateTo("gate");
                    }
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-900 border border-slate-800 rounded-lg transition-colors cursor-pointer"
                  id="mobile-world-chat-back-button"
                  title="Back to Terminal"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  <Globe className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Global Lobby</span>
                </div>
                <button
                  onClick={() => setSidebarOpen(true)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  aria-label="Open navigation menu"
                >
                  <Menu className="w-5 h-5" />
                </button>
              </header>
              <div className="flex-grow flex flex-col p-3 bg-transparent overflow-hidden h-[calc(100dvh-70px)]">
                <WorldChat 
                  myDna={myDna}
                  nickname={nickname}
                  isVip={isVip}
                  isPro={isPro}
                  isPingSoundEnabled={isPingSoundEnabled}
                  onAliasChange={(newAlias) => {
                    setNickname(newAlias);
                    safeStorage.setItem("phantom_nickname", newAlias);
                  }}
                  onBack={() => {
                    if (activeRoom) {
                      navigateTo("chat");
                    } else {
                      navigateTo("gate");
                    }
                  }}
                />
              </div>
            </div>
          )}

          {route === "inbox" && (
            <div className="flex-grow flex flex-col h-full bg-transparent overflow-hidden p-3 h-[calc(100dvh-20px)]">
              <InboxView 
                myDna={myDna}
                inboxEntries={inboxEntries}
                establishedContacts={establishedContacts}
                onRefreshInbox={refreshInboxAndContacts}
                onAcceptHandshake={handleAcceptHandshakeFromInbox}
                onDeclineHandshake={handleDeclineHandshakeFromInbox}
                prefilledNegotiation={prefilledNegotiation}
                clearPrefilledNegotiation={handleClearPrefilledNegotiation}
                prefilledRecipientDna={prefilledInboxRecipient}
                clearPrefilledRecipient={() => setPrefilledInboxRecipient(null)}
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                navigateTo={navigateTo}
              />
            </div>
          )}

          {route === "friends" && (
            <div className="flex-grow flex flex-col h-full bg-transparent overflow-hidden p-3 h-[calc(100dvh-20px)]">
              <FriendsPage 
                myDna={myDna}
                externalFriends={contactsList}
                onRefreshContacts={refreshInboxAndContacts}
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                navigateTo={navigateTo}
                playPingSound={playPingSound}
                onInviteToInbox={handleInviteToInbox}
              />
            </div>
          )}

          {route === "faq" && (
            <div className="flex-grow flex flex-col h-full bg-transparent overflow-hidden p-3 h-[calc(100dvh-20px)]">
              <FaqPage 
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                myDna={myDna}
              />
            </div>
          )}

          {route === "trust" && (
            <div className="flex-grow flex flex-col h-full bg-transparent overflow-y-auto p-3 h-[calc(100dvh-20px)]">
              <TrustPage 
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
              />
            </div>
          )}

          {LEGAL_PATHS.includes(route as LegalPageKind) && (
            <div className="flex-grow flex flex-col h-full bg-transparent overflow-y-auto p-3 h-[calc(100dvh-20px)]">
              <LegalPage
                kind={route as LegalPageKind}
                onBack={() => navigateTo(activeRoom ? "chat" : "gate")}
                onNavigate={(kind) => navigateTo(kind)}
              />
            </div>
          )}

          {route === "ideas" && (
            <div className="flex-grow flex flex-col bg-transparent p-3">
              <IdeasBoard 
                myDna={myDna}
                myAlias={nickname || "ANONYMOUS"}
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                navigateTo={navigateTo}
                onNegotiate={handleOpenNegotiation}
              />
            </div>
          )}
        
        </div>
      )}

      {/* ======================= DESKTOP CYBER_TERMINAL FULL SCREEN SINGLE COLUMN ======================= */}
      {/* WRAPPED DESKTOP SCREEN (hidden lg:flex) */}
      {route !== "landing" && (
        <div className={`hidden lg:flex flex-col h-[100dvh] w-full bg-transparent overflow-hidden main-layout ${dissolveActive ? "ghost-dissolve" : ""}`}>
        
        {/* DESKTOP TOP NAVIGATION BAR */}
        <header className="sticky top-0 z-40 w-full h-14 bg-[#09090b]/75 backdrop-blur-md border-b border-zinc-800/80 px-6 sm:px-8 flex items-center justify-between font-sans shrink-0">
          {/* Brand Wordmark Left */}
          <div 
            onClick={() => {
              if (activeRoom) {
                navigateTo("chat");
              } else {
                navigateTo("gate");
              }
            }}
            className="flex items-center gap-2.5 cursor-pointer group select-none"
          >
            <div className="w-8 h-8 rounded-lg bg-cyan-950/40 border border-cyan-800/40 flex items-center justify-center overflow-hidden group-hover:border-cyan-500/60 transition-colors">
              <img src="/neon-skull-logo.webp" alt="" aria-hidden="true" className="w-6 h-6 object-contain" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-sm text-white tracking-tight">Phantom Chat</span>
              <span className="text-[10px] text-slate-400 font-mono -mt-0.5">Ephemeral Terminal</span>
            </div>
          </div>

          {/* Navigation Links Center */}
          <nav className="flex items-center gap-1">
            <button
              onClick={() => {
                if (activeRoom) {
                  navigateTo("chat");
                } else {
                  navigateTo("gate");
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                route === "gate" || route === "chat"
                  ? "bg-cyan-950/40 border-cyan-500 text-cyan-300 font-semibold"
                  : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              Terminal
            </button>

            <button
              onClick={() => navigateTo("inbox")}
              className={`relative px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer border ${
                route === "inbox"
                  ? "bg-cyan-950/40 border-cyan-500 text-cyan-300 font-semibold"
                  : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              <span>Inbox</span>
              {inboxEntries.length > 0 && (
                <span className="bg-pink-500 text-white font-bold text-[10px] px-1.5 py-0.2 rounded-full">
                  {inboxEntries.length}
                </span>
              )}
            </button>

            <button
              onClick={() => navigateTo("globallobby")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                route === "globallobby" || (route as any) === "world-chat"
                  ? "bg-cyan-950/40 border-cyan-500 text-cyan-300 font-semibold"
                  : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              Global Lobby
            </button>

            <button
              onClick={() => navigateTo("ideas")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                route === "ideas"
                  ? "bg-cyan-950/40 border-cyan-500 text-cyan-300 font-semibold"
                  : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              Ideas
            </button>

            <button
              onClick={() => navigateTo("friends")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                route === "friends"
                  ? "bg-cyan-950/40 border-cyan-500 text-cyan-300 font-semibold"
                  : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              Contacts
            </button>

            <button
              onClick={() => navigateTo("faq")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                route === "faq"
                  ? "bg-cyan-950/40 border-cyan-500 text-cyan-300 font-semibold"
                  : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              FAQ
            </button>

            <button
              onClick={() => navigateTo("trust")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                route === "trust"
                  ? "bg-cyan-950/40 border-cyan-500 text-cyan-300 font-semibold"
                  : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              Trust
            </button>
          </nav>

          <div className="hidden xl:flex items-center gap-1 ml-2 pl-2 border-l border-slate-800">
            <button onClick={() => navigateTo("privacy")} className="px-2 py-1.5 text-[10px] text-slate-500 hover:text-cyan-300 transition-colors cursor-pointer">Privacy</button>
            <button onClick={() => navigateTo("terms")} className="px-2 py-1.5 text-[10px] text-slate-500 hover:text-cyan-300 transition-colors cursor-pointer">Terms</button>
            <button onClick={() => navigateTo("safety")} className="px-2 py-1.5 text-[10px] text-slate-500 hover:text-cyan-300 transition-colors cursor-pointer">Safety</button>
          </div>

          {/* Right Status & DNA */}
          <div className="flex items-center gap-3">
            {!isPwaInstalled && triggerPwaInstall && (
              <button
                onClick={triggerPwaInstall}
                className="hidden xl:inline-flex px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white border border-slate-700 hover:border-slate-600 rounded-md transition-colors cursor-pointer"
              >
                Install App
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyDeviceId}
              title="Click to copy Device ID"
              aria-label={`Copy Device ID ${myDna}`}
              className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/50 rounded text-xs text-slate-400 hover:text-slate-200 font-mono flex items-center gap-1.5 shrink-0 cursor-pointer transition-all active:scale-95 group"
            >
              <span className="text-slate-500">ID:</span> <span className="text-cyan-400 font-semibold">{myDna}</span>
              {copiedDeviceId ? (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-400 font-bold bg-emerald-950/70 border border-emerald-500/40 px-1 py-0.2 rounded animate-pulse">
                  <Check className="w-2.5 h-2.5 text-emerald-400" />
                  <span>COPIED</span>
                </span>
              ) : (
                <Copy className="w-3 h-3 text-slate-500 group-hover:text-cyan-400 transition-colors" />
              )}
            </button>
            {route !== "chat" && (
              <button
                onClick={() => openPairingModal("host")}
                className="px-2.5 py-1 text-xs font-mono font-medium rounded-md border border-cyan-500/40 text-cyan-300 bg-cyan-950/30 hover:bg-cyan-900/40 hover:border-cyan-400 transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
                title="Sync Browser identity using a 6-digit code"
              >
                <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                <span>Sync Browser</span>
              </button>
            )}
            {route !== "chat" && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
                title="Navigation Menu"
                aria-label="Open navigation menu"
              >
                <Menu className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* MAIN CENTER FLEXIBLE WORKSPACE DISPLAY */}
        <main className={`flex-1 min-h-0 w-full overflow-hidden flex flex-col items-center ${route === "chat" ? "bg-transparent" : route === "gate" ? "bg-[#09090b]/40 backdrop-blur-xs min-h-screen" : "bg-[#020202]/30 backdrop-blur-sm"}`}>
          
          {/* Gateways form on PC - Single Centered Column */}
          {route === "gate" && (
            <div className="w-full flex-1 overflow-y-auto px-4 sm:px-6 py-8 flex flex-col items-center">
              <TerminalGate
                nickname={nickname}
                setNickname={setNickname}
                gender={gender}
                setGender={setGender}
                timerSeconds={timerSeconds}
                setTimerSeconds={setTimerSeconds}
                roomType={roomType}
                setRoomType={setRoomType}
                isPro={isPro}
                isVip={isVip}
                turnstileToken={turnstileToken}
                setTurnstileToken={setTurnstileToken}
                turnstileResetSignal={turnstileResetSignal}
                onResetTurnstile={resetTurnstile}
                captchaError={captchaError}
                setCaptchaError={setCaptchaError}
                isCreatingRoom={isCreatingRoom}
                handleCreateRoom={handleCreateRoom}
                inputRoomCode={inputRoomCode}
                setInputRoomCode={setInputRoomCode}
                handleJoinRoom={handleJoinRoom}
                linkRoomFull={linkRoomFull}
                linkRoomExpired={linkRoomExpired}
                handleResetExpiredRoom={handleResetExpiredRoom}
                myDna={myDna}
                navigateTo={navigateTo}
                clearance={clearance}
                onOpenAgeGate={() => setShowAgeGate(true)}
                roomAccessDeniedError={roomAccessDeniedError || (globalLobbyAccessDenied ? "GLOBAL LOBBY REQUIRES 18+ CLEARANCE" : null)}
              />
            </div>
          )}

          {/* PC Chat Terminal Interface layout */}
          {route === "chat" && activeRoom && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] max-h-[calc(100dvh-4.5rem)] min-h-0 p-2 sm:p-4 flex flex-col flex-1 overflow-hidden">
              <div className="flex flex-col flex-1 min-h-0 h-full max-h-full w-full bg-[#0b0f19]/35 border border-slate-800/80 rounded-2xl overflow-hidden shadow-2xl">
                <InnerRoomView
                  activeRoom={activeRoom}
                  roomMessages={roomMessages}
                  myDna={myDna}
                  nickname={nickname}
                  gender={gender}
                  isPro={isPro}
                  isVip={isVip}
                  roomConnectionStatus={roomConnectionStatus}
                  onRetryConnection={handleRetryConnection}
                  onExitRoom={handleExitRoom}
                  messageText={messageText}
                  setMessageText={setMessageText}
                  onSendMessage={sendMessagePacket}
                  onUserTyping={handleRoomUserTyping}
                  activeRoomTypers={activeRoomTypers}
                  mediaCounter={mediaCounter}
                  isUploadCapReached={isUploadCapReached}
                  isUploadingPhoto={isUploadingPhoto}
                  uploadingThumbnail={uploadingThumbnail}
                  uploadPhotoError={uploadPhotoError}
                  failedPhotoData={failedPhotoData}
                  onRetryPhotoUpload={() => {
                    if (failedPhotoData) {
                      uploadAndSend(failedPhotoData.base64, failedPhotoData.extension, "image");
                    }
                  }}
                  onDismissPhotoError={() => {
                    setUploadPhotoError(null);
                    setFailedPhotoData(null);
                    setUploadingThumbnail(null);
                  }}
                  onPhotoSelected={handlePhotoUploadPress}
                  isRecording={isRecording}
                  recordingSeconds={recordingSeconds}
                  startAudioRecording={startAudioRecording}
                  stopAudioRecording={stopAudioRecording}
                  replyTo={replyTo}
                  setReplyTo={setReplyTo}
                  revealedMediaIds={revealedMediaIds}
                  toggleRevealMedia={toggleRevealMedia}
                  onCopyMessage={copyMessageText}
                  copiedMessageId={copiedMessageId}
                  onDeleteMessage={deleteMessage}
                  pusherWarning={pusherWarning}
                  onDismissPusherWarning={() => setPusherWarning(null)}
                  onP2PFileSelected={handleP2PFileSelected}
                  p2pTransferState={p2pTransferState}
                  incomingP2POffer={incomingP2POffer}
                  onAcceptP2POffer={handleAcceptP2POffer}
                  onDeclineP2POffer={handleDeclineP2POffer}
                  onCancelP2P={handleCancelP2P}
                  isStegoMode={isStegoMode}
                  onToggleStegoMode={() => setIsStegoMode((prev) => !prev)}
                  onTriggerPanic={handleTriggerPanic}
                  roomSecretKey={roomSecretKey}
                  onSubmitMissingSecretKey={handleSubmitMissingSecretKey}
                  missingKeyError={missingKeyError}
                  isRoomLocked={Boolean(activeRoom.isLocked)}
                  onToggleRoomLock={handleToggleRoomLock}
                />
              </div>
            </div>
          )}

          {/* Secret Operator Console Panel view (/v8x-99a2-tr) */}
          {route === "v8x-99a2-tr" && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] p-2 sm:p-4 overflow-y-auto">
              <VaultXConsole 
                myDna={myDna}
                vaultAuth={vaultAuth}
                onAuthenticated={(token: string, verifiedAdminId: string) => {
                  setVaultAuth(true);
                  setAdminId(verifiedAdminId);
                  if (token) {
                    setAdminToken(token);
                    safeStorage.setItem("phantom_admin_token", token);
                  }
                }}
                onLogout={async () => {
                  try {
                    const activeToken = adminToken || safeStorage.getItem("phantom_admin_token");
                    await fetch("/api/vault-x/logout", {
                      method: "POST",
                      credentials: "include",
                      headers: activeToken ? { "x-admin-token": activeToken } : {}
                    });
                  } catch {}
                  setVaultAuth(false);
                  setAdminId("");
                  setAdminToken("");
                  safeStorage.removeItem("phantom_admin_token");
                  safeStorage.removeItem("phantom_vault_auth");
                  safeStorage.removeItem("phantom_is_admin");
                  navigateTo("landing");
                }}
                onNavigateHome={() => navigateTo("landing")}
                fetchWithAdmin={fetchWithAdmin}
              />
            </div>
          )}

          {(route === "globallobby" || (route as any) === "world-chat") && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] p-2 sm:p-4 flex flex-col overflow-hidden">
              <WorldChat 
                myDna={myDna}
                nickname={nickname}
                isVip={isVip}
                isPro={isPro}
                isPingSoundEnabled={isPingSoundEnabled}
                onAliasChange={(newAlias) => {
                  setNickname(newAlias);
                  safeStorage.setItem("phantom_nickname", newAlias);
                }}
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
              />
            </div>
          )}

          {route === "inbox" && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] p-2 sm:p-4 flex flex-col overflow-hidden">
              <InboxView 
                myDna={myDna}
                inboxEntries={inboxEntries}
                establishedContacts={establishedContacts}
                onRefreshInbox={refreshInboxAndContacts}
                onAcceptHandshake={handleAcceptHandshakeFromInbox}
                onDeclineHandshake={handleDeclineHandshakeFromInbox}
                prefilledNegotiation={prefilledNegotiation}
                clearPrefilledNegotiation={handleClearPrefilledNegotiation}
                prefilledRecipientDna={prefilledInboxRecipient}
                clearPrefilledRecipient={() => setPrefilledInboxRecipient(null)}
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                navigateTo={navigateTo}
              />
            </div>
          )}

          {route === "friends" && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] p-2 sm:p-4 flex flex-col overflow-hidden">
              <FriendsPage 
                myDna={myDna}
                externalFriends={contactsList}
                onRefreshContacts={refreshInboxAndContacts}
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                navigateTo={navigateTo}
                playPingSound={playPingSound}
                onInviteToInbox={handleInviteToInbox}
              />
            </div>
          )}

          {route === "faq" && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] p-2 sm:p-4 flex flex-col overflow-hidden">
              <FaqPage 
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                myDna={myDna}
              />
            </div>
          )}

          {route === "trust" && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] p-2 sm:p-4 flex flex-col overflow-y-auto">
              <TrustPage 
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
              />
            </div>
          )}

          {LEGAL_PATHS.includes(route as LegalPageKind) && (
            <div className="flex-grow flex flex-col h-full bg-transparent overflow-y-auto p-3">
              <LegalPage
                kind={route as LegalPageKind}
                onBack={() => navigateTo(activeRoom ? "chat" : "gate")}
                onNavigate={(kind) => navigateTo(kind)}
              />
            </div>
          )}

          {route === "ideas" && (
            <div className="w-full max-w-5xl h-[calc(100dvh-4.5rem)] p-2 sm:p-4 flex flex-col overflow-y-auto">
              <IdeasBoard 
                myDna={myDna}
                myAlias={nickname || "ANONYMOUS"}
                onBack={() => {
                  if (activeRoom) {
                    navigateTo("chat");
                  } else {
                    navigateTo("gate");
                  }
                }}
                navigateTo={navigateTo}
                onNegotiate={handleOpenNegotiation}
              />
            </div>
          )}

        </main>
      </div>
      )}

      {/* ========================================================== */}
      {/* GLOBAL HUD SLIDEOUT OVERLAY DRAWER */}
      <NavigationDrawer
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        currentRoute={route}
        navigateTo={navigateTo}
        activeRoom={activeRoom}
        inboxEntriesCount={inboxEntries.filter(e => !e.read).length}
        isPingSoundEnabled={isPingSoundEnabled}
        setIsPingSoundEnabled={setIsPingSoundEnabled}
        playPingSound={playPingSound}
        isPwaInstalled={isPwaInstalled}
        triggerPwaInstall={triggerPwaInstall}
        isPro={isPro}
        isVip={isVip}
        myDna={myDna}
        onOpenPairingModal={route !== "chat" ? () => openPairingModal("host") : undefined}
        onTriggerUpdateModal={() => setShowUpdateModal(true)}
      />

      {/* ========================================================== */}
      {/* PWA / WEB APP SAFE UPDATE MODAL                           */}
      {/* ========================================================== */}
      <UpdateModal
        isOpen={showUpdateModal}
        onClose={() => setShowUpdateModal(false)}
        isInActiveRoom={Boolean(activeRoom)}
        latestVersion={latestUpdateVersion}
      />

      {/* ========================================================== */}
      {/* PWA CUSTOM INSTALLATION GUIDE MODAL                        */}
      {/* ========================================================== */}
      {showPwaGuide && createPortal(
        <div 
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-[99999] flex items-center justify-center overflow-y-auto bg-black/80 backdrop-blur-sm p-4 sm:p-6 animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowPwaGuide(false);
            }
          }}
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg bg-[#0F121A] border border-slate-800 rounded-xl p-6 sm:p-7 shadow-2xl font-sans text-left space-y-5 my-auto transform transition-all"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-cyan-400" />
                <h3 id="pwa-guide-title" className="text-base font-semibold text-white">
                  Install Phantom Chat
                </h3>
              </div>
              <button 
                onClick={() => setShowPwaGuide(false)}
                className="text-slate-400 hover:text-white p-1 rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Install Phantom Chat as a progressive web app (PWA) on your home screen or desktop for fast, standalone access.
            </p>

            {/* Platform Selector Tabs */}
            <div className="flex bg-[#141824] border border-slate-800 rounded-lg p-1">
              <button
                type="button"
                onClick={() => setPwaGuideTab("ios")}
                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  pwaGuideTab === "ios"
                    ? "bg-cyan-950/40 border border-cyan-500/50 text-cyan-300 font-semibold shadow-sm"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                <Smartphone className="w-4 h-4" />
                <span>Apple iOS (Safari)</span>
              </button>
              <button
                type="button"
                onClick={() => setPwaGuideTab("android")}
                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  pwaGuideTab === "android"
                    ? "bg-cyan-950/40 border border-cyan-500/50 text-cyan-300 font-semibold shadow-sm"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                <Monitor className="w-4 h-4" />
                <span>Android / Desktop</span>
              </button>
            </div>

            {/* Instructions */}
            <div className="space-y-3 text-xs text-slate-300">
              {pwaGuideTab === "ios" ? (
                <div className="space-y-2.5">
                  <div className="bg-[#141824] p-3 rounded-lg border border-slate-800 flex items-start gap-3">
                    <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-cyan-950 text-cyan-400 font-bold text-xs">
                      1
                    </span>
                    <p className="text-xs leading-relaxed text-slate-300">
                      Tap the <strong className="text-white">Share</strong> icon (square with an arrow pointing up) in Safari&#39;s bottom toolbar.
                    </p>
                  </div>

                  <div className="bg-[#141824] p-3 rounded-lg border border-slate-800 flex items-start gap-3">
                    <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-cyan-950 text-cyan-400 font-bold text-xs">
                      2
                    </span>
                    <p className="text-xs leading-relaxed text-slate-300">
                      Scroll down the sharing options and select <strong className="text-white">Add to Home Screen</strong>.
                    </p>
                  </div>

                  <div className="bg-[#141824] p-3 rounded-lg border border-slate-800 flex items-start gap-3">
                    <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-cyan-950 text-cyan-400 font-bold text-xs">
                      3
                    </span>
                    <p className="text-xs leading-relaxed text-slate-300">
                      Tap <strong className="text-white">Add</strong> in the top-right corner. The Phantom Chat icon will appear on your home screen.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="bg-[#141824] p-3 rounded-lg border border-slate-800 flex items-start gap-3">
                    <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-cyan-950 text-cyan-400 font-bold text-xs">
                      1
                    </span>
                    <p className="text-xs leading-relaxed text-slate-300">
                      In Chrome, Edge, or Brave, look for the <strong className="text-white">Install</strong> icon in the right side of the address bar.
                    </p>
                  </div>

                  <div className="bg-[#141824] p-3 rounded-lg border border-slate-800 flex items-start gap-3">
                    <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-cyan-950 text-cyan-400 font-bold text-xs">
                      2
                    </span>
                    <p className="text-xs leading-relaxed text-slate-300">
                      Alternatively, click the browser&#39;s <strong className="text-white">3-dot menu</strong> and select <strong className="text-white">Install Phantom Chat</strong> or <strong className="text-white">Add to Home screen</strong>.
                    </p>
                  </div>

                  <div className="bg-[#141824] p-3 rounded-lg border border-slate-800 flex items-start gap-3">
                    <span className="flex-shrink-0 flex items-center justify-center w-5 h-5 rounded-full bg-cyan-950 text-cyan-400 font-bold text-xs">
                      3
                    </span>
                    <p className="text-xs leading-relaxed text-slate-300">
                      Confirm installation to launch Phantom Chat in an isolated, distraction-free app window.
                    </p>
                  </div>
                </div>
              )}

              <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg text-[11px] text-slate-400 leading-relaxed">
                <span className="font-semibold text-slate-300 block mb-0.5">Sandbox note:</span>
                If viewing inside an embedded preview frame or web sandbox, browsers block direct installation dialogs. Please visit <strong className="text-slate-200">phantomchat.space</strong> directly in your browser.
              </div>
            </div>

            {/* Footer */}
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPwaGuide(false)}
                className="py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Close Guide
              </button>
          </div>
        </div>
      </div>,
      document.body
    )}

      {/* 6-Digit Browser Sync Modal */}
      <AgeGateModal
        isOpen={showAgeGate}
        onSelectClearance={handleClearanceSelection}
        onCancel={() => {
          setShowAgeGate(false);
          if (!clearance && route === "gate") navigateTo("landing");
        }}
      />

      {isPairingModalOpen && (
        <PairingModal
          isOpen={isPairingModalOpen}
          onClose={closePairingModal}
          initialMode={pairingMode}
          onPairSuccess={(syncedDeviceId) => {
            safeStorage.setItem("phantom_device_id", syncedDeviceId);
            safeStorage.setItem("phantom_is_synced", "true");
            safeStorage.setItem("phantom_synced_device_id", syncedDeviceId);
            safeStorage.setItem("deviceId", syncedDeviceId);
            safeStorage.setItem("phantom_device_dna", syncedDeviceId);
            safeStorage.setItem("isDeviceIdLocked", "true");
            setMyDna(syncedDeviceId);
            updateDeviceId(syncedDeviceId);

            // Trigger a re-fetch of the Pro status from Firebase/Cloudflare KV to immediately reflect active Pro clearance
            window.dispatchEvent(
              new CustomEvent("phantom_pro_updated", {
                detail: { deviceId: syncedDeviceId, isProRefresh: true },
              })
            );

            // Trigger a global state refresh so the active device ID updates across the UI without requiring a hard refresh
            window.dispatchEvent(
              new CustomEvent("phantom_device_synced", {
                detail: { deviceId: syncedDeviceId, isDeviceIdLocked: true },
              })
            );
            window.dispatchEvent(
              new CustomEvent("phantom_device_updated", {
                detail: { deviceId: syncedDeviceId },
              })
            );
          }}
        />
      )}

      {/* Smooth Floating Cyberpunk Toasts */}
      {copiedDeviceIdToast && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 cyber-toast px-6 py-3 border-2 border-[#00FFFF] bg-black text-[#00FFFF] font-mono font-black text-xs sm:text-sm tracking-[0.2em] rounded-md shadow-[0_0_25px_rgba(0,255,255,0.6)] flex items-center space-x-2 animate-in fade-in select-none">
          <span className="shrink-0 text-[#00FFFF]">⚡</span>
          <span>DEVICE ID COPIED TO CLIPBOARD!</span>
        </div>
      )}
      {copiedCode && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 cyber-toast px-6 py-3 border-2 border-dashed border-[#00FFFF] bg-black text-[#00FFFF] font-mono font-black text-xs sm:text-sm tracking-[0.2em] rounded-md shadow-[0_0_25px_rgba(0,255,255,0.6)] flex items-center space-x-2">
          <span className="shrink-0 text-[#00FFFF]">⚡</span>
          <span>PORT CODE COPIED</span>
        </div>
      )}
      {copiedLink && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 cyber-toast px-6 py-3 border-2 border-dashed border-[#FF00FF] bg-black text-[#FF00FF] font-mono font-black text-xs sm:text-sm tracking-[0.2em] rounded-md shadow-[0_0_25px_rgba(255,0,255,0.6)] flex items-center space-x-2">
          <span className="shrink-0 text-[#FF00FF]">✨</span>
          <span>LINK COPIED</span>
        </div>
      )}
      {copiedText && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 cyber-toast px-6 py-3 border-2 border-[#00FFFF] bg-black text-[#00FFFF] font-mono font-black text-xs sm:text-sm tracking-[0.2em] rounded-md shadow-[0_0_25px_rgba(0,255,255,0.6)] flex items-center space-x-2">
          <span className="shrink-0 text-[#00FFFF]">⚡</span>
          <span>TEXT COPIED</span>
        </div>
      )}
        </div>
      </div>
    </>
  );
}

// Exportable trigger for external or custom integration
export function triggerParticleRipple(event?: any) {
  window.triggerParticleRipple?.(event);
}
