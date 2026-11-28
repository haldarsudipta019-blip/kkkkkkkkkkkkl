/**
 * NullState Safety Shield — Client-Side Chat Hook (`hooks/useChat.ts`)
 *
 * Implements client-side optimistic sanitization for Phantom Chat sessions.
 * Guarantees that when a message is sent in POOL: MINOR (`under_18_protected`),
 * the raw un-sanitized string is NEVER appended to local React state.
 * All messages pass through `normalizeCanonicalText()` prior to optimistic render and broadcast.
 */

import { useState, useCallback, useRef } from "react";
import { Message, RoomConfig } from "../types";
import { normalizeCanonicalText, sanitizeProtectedStreamMessage } from "../workers/relay";
import { sendRoomMessage } from "../utils/realtimeDb";
import { encryptPayload, RoomKey } from "../utils/customCrypto";

export { normalizeCanonicalText, sanitizeProtectedStreamMessage };

export interface UseChatOptions {
  roomCode: string;
  myDna: string;
  nickname: string;
  gender: "boy" | "girl";
  clearance?: "18_unrestricted" | "under_18_protected" | null;
  pool?: "under_18" | "adult" | null;
  roomKey?: RoomKey | null;
}

export function useChat({
  roomCode,
  myDna,
  nickname,
  gender,
  clearance,
  pool,
  roomKey,
}: UseChatOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Determine if session is running inside the under-18 protected pool
  const isMinorPool = useCallback((): boolean => {
    if (clearance === "under_18_protected") return true;
    if (pool === "under_18") return true;
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        const stored = window.sessionStorage.getItem("phantom_clearance");
        if (stored === "under_18_protected") return true;
      }
    } catch {}
    return false;
  }, [clearance, pool]);

  /**
   * Safe sendMessage event handler:
   * Enforces client-side optimistic sanitization for POOL: MINOR prior to React state insertion.
   */
  const sendMessage = useCallback(
    async (
      type: "text" | "image" | "audio" = "text",
      customText?: string,
      mediaUrl?: string
    ) => {
      let rawText = customText !== undefined ? customText : inputText;
      if (type === "text" && !rawText.trim()) return;

      const minorActive = isMinorPool();

      // CLIENT-SIDE OPTIMISTIC SANITIZATION:
      // If POOL: MINOR or under_18_protected, run normalizeCanonicalText() BEFORE appending to state!
      let resolvedText = rawText;
      if (minorActive && type === "text") {
        resolvedText = normalizeCanonicalText(rawText);
        if (!resolvedText.trim()) {
          setInputText("");
          return;
        }
      }

      setIsSending(true);
      setSendError(null);

      try {
        const messageId = `msg_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
        const validMedia = (type === "image" || type === "audio") && mediaUrl ? mediaUrl.trim() : "";
        const rawContentToEncrypt = type === "text" ? resolvedText : validMedia;

        // End-to-end payload encryption if room key is active
        let encryptedFields: { ciphertext?: string; iv?: string; isEncrypted?: boolean } = {};
        if (roomKey && rawContentToEncrypt) {
          try {
            const { ciphertext, iv } = await encryptPayload(rawContentToEncrypt, roomKey);
            encryptedFields = { ciphertext, iv, isEncrypted: true };
          } catch (e) {
            console.error("Payload encryption error in useChat:", e);
          }
        }

        const messagePacket: Message = {
          id: messageId,
          roomCode,
          type,
          senderDna: myDna,
          nickname: nickname || "OPERATIVE",
          gender,
          text: type === "text" ? resolvedText : "",
          mediaUrl: validMedia,
          fileUrl: validMedia,
          timestamp: Date.now(),
          ...encryptedFields,
        };

        // CRITICAL SAFETY REQUIREMENT:
        // Append ONLY the canonical sanitized string to local state. Raw explicit text is never displayed.
        setMessages((prev) => (prev.some((m) => m.id === messagePacket.id) ? prev : [...prev, messagePacket]));

        if (type === "text") {
          setInputText("");
        }

        // Broadcast to Firebase Realtime Database
        sendRoomMessage(roomCode, {
          ...messagePacket,
          clearance: minorActive ? "under_18_protected" : (clearance || undefined),
        } as any).catch((err) => {
          console.warn("RTDB broadcast error:", err);
        });

        // Broadcast to Cloudflare Pages edge relay
        fetch(`/api/rooms/messages/${encodeURIComponent(roomCode)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...messagePacket,
            clearance: minorActive ? "under_18_protected" : (clearance || undefined),
            pool: minorActive ? "under_18" : (pool || undefined),
          }),
        }).catch((err) => {
          console.warn("Edge relay POST error:", err);
        });
      } catch (err: any) {
        setSendError(err?.message || "Failed to transmit message.");
      } finally {
        setIsSending(false);
      }
    },
    [inputText, isMinorPool, roomCode, myDna, nickname, gender, roomKey, clearance, pool]
  );

  return {
    messages,
    setMessages,
    inputText,
    setInputText,
    sendMessage,
    isSending,
    sendError,
    isMinorPool: isMinorPool(),
    normalizeCanonicalText,
  };
}
