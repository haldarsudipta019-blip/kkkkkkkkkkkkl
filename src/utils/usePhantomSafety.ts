import { useState, useEffect, useCallback } from "react";
import { PhantomClearance } from "../components/AgeGateModal";
import { getEphemeralCanvasFingerprint } from "./fingerprint";
import { INTENT_TAGS, tagsToBitmask, bitmaskToTags } from "../services/matchmaker";
import { executeOneTapReport, ReportPayload, ReportResult } from "../services/reporting";
import { sanitizeProtectedStreamMessage, normalizeCanonicalText } from "../workers/relay";

export { normalizeCanonicalText, sanitizeProtectedStreamMessage };

const CLEARANCE_STORAGE_KEY = "phantom_clearance";

export function usePhantomSafety() {
  // 1. Layer 1 Clearance State (stored in volatile sessionStorage ONLY)
  const [clearance, setClearanceState] = useState<PhantomClearance | null>(() => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        const stored = window.sessionStorage.getItem(CLEARANCE_STORAGE_KEY);
        if (stored === "18_unrestricted" || stored === "under_18_protected") {
          return stored;
        }
      }
    } catch {}
    return null;
  });

  const [isAgeGateOpen, setIsAgeGateOpen] = useState(false);
  const [canvasFingerprint, setCanvasFingerprint] = useState<string>("");
  const [selectedTags, setSelectedTags] = useState<string[]>(["#dev", "#casual"]);
  const [activeBitmask, setActiveBitmask] = useState<number>(() => tagsToBitmask(["#dev", "#casual"]));
  const [isQuarantined, setIsQuarantined] = useState(false);

  // Initialize Layer 2 canvas telemetry hash on mount
  useEffect(() => {
    getEphemeralCanvasFingerprint()
      .then((hash) => {
        setCanvasFingerprint(hash);
      })
      .catch(() => {});
  }, []);

  // Set clearance handler (strictly in sessionStorage)
  const setClearance = useCallback((tier: PhantomClearance) => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.setItem(CLEARANCE_STORAGE_KEY, tier);
      }
    } catch {}
    setClearanceState(tier);
    setIsAgeGateOpen(false);
  }, []);

  const openAgeGate = useCallback(() => {
    setIsAgeGateOpen(true);
  }, []);

  const closeAgeGate = useCallback(() => {
    setIsAgeGateOpen(false);
  }, []);

  // Reset clearance (e.g., if user wants to switch pool)
  const resetClearance = useCallback(() => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.removeItem(CLEARANCE_STORAGE_KEY);
      }
    } catch {}
    setClearanceState(null);
    setIsAgeGateOpen(true);
  }, []);

  // Layer 3 Bitmask tag toggling
  const toggleIntentTag = useCallback((tagLabel: string) => {
    setSelectedTags((prev) => {
      const exists = prev.includes(tagLabel);
      const updated = exists ? prev.filter((t) => t !== tagLabel) : [...prev, tagLabel];
      // Keep at least one tag or default to casual
      const finalTags = updated.length > 0 ? updated : ["#casual"];
      setActiveBitmask(tagsToBitmask(finalTags));
      return finalTags;
    });
  }, []);

  // Layer 5: Report & Isolate Peer
  const reportPeer = useCallback(async (payload: ReportPayload): Promise<ReportResult> => {
    return executeOneTapReport({
      ...payload,
      targetFingerprint: payload.targetFingerprint || canvasFingerprint,
    });
  }, [canvasFingerprint]);

  // Layer 4: Client-side sanitizer preview for under-18
  const sanitizeOutgoing = useCallback((text: string) => {
    if (clearance === "under_18_protected") {
      return sanitizeProtectedStreamMessage(text);
    }
    return {
      originalText: text,
      sanitizedText: text,
      isModified: false,
      blockedUrlsCount: 0,
      blockedContactsCount: 0,
      violationFlags: [],
    };
  }, [clearance]);

  return {
    clearance,
    isAgeGateOpen,
    isUnder18: clearance === "under_18_protected",
    isAdult: clearance === "18_unrestricted",
    hasClearance: clearance !== null,
    canvasFingerprint,
    selectedTags,
    activeBitmask,
    availableIntentTags: INTENT_TAGS,
    isQuarantined,
    setClearance,
    openAgeGate,
    closeAgeGate,
    resetClearance,
    toggleIntentTag,
    reportPeer,
    sanitizeOutgoing,
    normalizeCanonicalText,
  };
}
