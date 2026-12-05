import {
  ref,
  push,
  set,
  update,
  remove,
  onValue,
  get,
  DataSnapshot,
  Unsubscribe,
} from "firebase/database";
import { db } from "./firebaseConfig";

export { db };

function sanitizeRtdbPayload<T extends Record<string, any>>(obj: T): Record<string, any> {
  if (!obj || typeof obj !== "object") return {};
  const cleaned: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      cleaned[key] = sanitizeRtdbPayload(val);
    } else {
      cleaned[key] = val;
    }
  }
  return cleaned;
}

export function normalizeRoomCode(roomCode: string): string {
  const raw = String(roomCode || "").trim();
  if (!raw) return "GLOBAL";
  return raw.toLowerCase() === "global-lobby" ? "global-lobby" : raw.toUpperCase();
}

export function normalizeDeviceId(deviceId: string): string {
  return String(deviceId || "")
    .trim()
    .toUpperCase()
    .replace(/[.#$[\]/]/g, "_");
}

// Track active listeners per room to prevent duplicate listeners
const activeRoomListeners = new Map<string, Unsubscribe>();
const activeConfigListeners = new Map<string, Unsubscribe>();

/**
 * Pushes a new message object to Firebase Realtime Database immediately
 * (for the RTDB real-time listener path), and writes to the server API
 * fire-and-forget (for the Cloudflare SSE path). The Firebase write is
 * never blocked on the API response, so RTDB listeners receive messages
 * within milliseconds regardless of API latency.
 */
export async function sendRoomMessage(
  roomCode: string,
  payload: Record<string, any>
): Promise<string | null> {
  const cleanRoom = normalizeRoomCode(roomCode);
  const msgId = payload.id || `msg_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

  const cleanPayload = {
    ...payload,
    id: msgId,
    roomCode: cleanRoom,
    timestamp: Number(payload.timestamp || Date.now()),
  };

  // 1. Fire-and-forget: server API (Cloudflare Pages Function → ROOM_KV/D1 → SSE stream)
  // Do NOT await — this must not block the Firebase write below.
  fetch(`/api/rooms/messages/${encodeURIComponent(cleanRoom)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cleanPayload),
  }).catch((apiErr) => {
    console.warn("[RealtimeDB] sendRoomMessage API fire-and-forget error:", apiErr);
  });

  // 2. Immediate: Firebase Realtime Database (RTDB onValue listener path)
  // This write happens immediately, independently of the API call above.
  try {
    const messagesRef = ref(db, `rooms/${cleanRoom}/messages`);
    const newMsgRef = push(messagesRef);
    const rtdbPayload = sanitizeRtdbPayload({
      ...cleanPayload,
      rtdbKey: newMsgRef.key,
    });
    await set(newMsgRef, rtdbPayload);
    return msgId;
  } catch (err) {
    console.warn("[RealtimeDB] sendRoomMessage Firebase RTDB error:", err);
    return null;
  }
}

/**
 * Attaches an `onValue` listener to `rooms/${roomCode}/messages` and passes the
 * sorted array of deduplicated messages to `callback`. Cleans up any existing listener first.
 */
export function subscribeToRoomMessages(
  roomCode: string,
  callback: (messages: any[]) => void
): () => void {
  const cleanRoom = normalizeRoomCode(roomCode);
  
  // Clean up any existing listener on this roomCode to prevent duplicate listeners
  if (activeRoomListeners.has(cleanRoom)) {
    try {
      activeRoomListeners.get(cleanRoom)?.();
      activeRoomListeners.delete(cleanRoom);
    } catch {}
  }

  const messagesRef = ref(db, `rooms/${cleanRoom}/messages`);

  const unsubscribe = onValue(
    messagesRef,
    (snapshot: DataSnapshot) => {
      const val = snapshot.val();
      if (!val || typeof val !== "object") {
        callback([]);
        return;
      }

      // Deduplicate by message id
      const byId = new Map<string, any>();
      for (const [key, item] of Object.entries(val) as [string, any][]) {
        if (!item) continue;
        const msgId = item.id || key;
        byId.set(msgId, {
          ...item,
          id: msgId,
          rtdbKey: key,
          roomCode: cleanRoom,
          nickname: item.nickname || item.alias || "GHOST",
          senderDna: item.senderDna || "OPERATIVE",
          type: item.type || "text",
          text: item.text || "",
          mediaUrl: item.mediaUrl || item.fileUrl || "",
          fileUrl: item.fileUrl || item.mediaUrl || "",
          timestamp: Number(item.timestamp || Date.now()),
        });
      }

      const list = Array.from(byId.values());
      list.sort((a, b) => a.timestamp - b.timestamp);
      callback(list);
    },
    (err) => {
      console.warn("[RealtimeDB] subscribeToRoomMessages listener error:", err);
    }
  );

  activeRoomListeners.set(cleanRoom, unsubscribe);

  // Fallback poll: fetch messages from the canonical server API every 3s.
  // This ensures messages written via the server API (ROOM_KV/D1 in production)
  // are delivered even if the Firebase RTDB listener is delayed or silent.
  let isUnsubscribed = false;
  const pollInterval = setInterval(async () => {
    if (isUnsubscribed) return;
    try {
      const res = await fetch(`/api/rooms/messages/${encodeURIComponent(cleanRoom)}`);
      if (res.ok) {
        const apiMessages = await res.json();
        if (Array.isArray(apiMessages) && apiMessages.length > 0) {
          const normalized = apiMessages.map((m: any) => ({
            ...m,
            id: m.id || `msg_${Date.now()}_${Math.random()}`,
            roomCode: cleanRoom,
            nickname: m.nickname || "GHOST",
            senderDna: m.senderDna || "OPERATIVE",
            type: m.type || "text",
            text: m.text || "",
            mediaUrl: m.mediaUrl || m.fileUrl || "",
            fileUrl: m.fileUrl || m.mediaUrl || "",
            timestamp: Number(m.timestamp || Date.now()),
          }));
          callback(normalized);
        }
      }
    } catch {
      // silent: Firebase RTDB listener is the primary path
    }
  }, 500);

  return () => {
    isUnsubscribed = true;
    clearInterval(pollInterval);
    try {
      unsubscribe();
      activeRoomListeners.delete(cleanRoom);
    } catch {}
  };
}

export interface RtdbRoomConfig {
  createdAt: number;
  timerSeconds: number;
  timerDuration?: number;
  duration?: number;
  createdByPro?: boolean;
  maxPeers?: number;
  creatorDna?: string;
  roomType?: string;
  status?: string;
  roomCode?: string;
  roomCreatedAt?: number;
  roomEndsAt?: number;
  isLocked?: boolean;
  activeParticipants?: string[];
}

function normalizeParticipantsList(list?: any[], creatorDna?: string): string[] {
  const set = new Set<string>();
  if (Array.isArray(list)) {
    for (const item of list) {
      const clean = normalizeDeviceId(String(item || ""));
      if (clean) set.add(clean);
    }
  }
  if (creatorDna) {
    const cleanCreator = normalizeDeviceId(creatorDna);
    if (cleanCreator && set.size === 0) {
      set.add(cleanCreator);
    }
  }
  return Array.from(set);
}

/**
 * Saves or updates room configuration metadata in `rooms/${roomCode}/config`.
 */
export async function setRoomConfigInRtdb(
  roomCode: string,
  config: RtdbRoomConfig
): Promise<void> {
  try {
    const cleanRoom = normalizeRoomCode(roomCode);
    const configRef = ref(db, `rooms/${cleanRoom}/config`);
    const duration = Number(config.timerDuration ?? config.duration ?? config.timerSeconds ?? 120);
    const createdAt = Number(config.createdAt || config.roomCreatedAt || Date.now());
    const activeParticipants = normalizeParticipantsList(config.activeParticipants, config.creatorDna);
    const maxPeers = Number(config.maxPeers) || (config.roomType === "group" ? 999999 : 2);
    const isPrivate = maxPeers === 2 && config.roomType !== "group";
    const isLocked = Boolean(config.isLocked ?? false) || (isPrivate && activeParticipants.length >= 2);
    await set(configRef, sanitizeRtdbPayload({
      ...config,
      roomCode: cleanRoom,
      createdAt,
      roomCreatedAt: createdAt,
      timerSeconds: duration,
      timerDuration: duration,
      duration,
      createdByPro: Boolean(config.createdByPro),
      maxPeers,
      creatorDna: config.creatorDna || "OPERATIVE",
      roomType: config.roomType || "private",
      status: config.status || "ACTIVE",
      isLocked,
      activeParticipants,
      roomEndsAt: duration > 0 ? createdAt + duration * 1000 : 0,
      updatedAt: Date.now(),
    }));
  } catch (err) {
    console.warn("[RealtimeDB] setRoomConfigInRtdb error:", err);
  }
}

/**
 * Fetches room configuration once from Firebase Realtime Database.
 */
export async function getRoomConfigFromRtdb(
  roomCode: string
): Promise<RtdbRoomConfig | null> {
  try {
    const cleanRoom = normalizeRoomCode(roomCode);
    const configRef = ref(db, `rooms/${cleanRoom}/config`);
    const snap = await get(configRef);
    const val = snap.val();
    if (!val || typeof val !== "object") return null;
    const duration = Number(val.timerDuration ?? val.duration ?? val.timerSeconds ?? 120);
    const createdAt = Number(val.createdAt || val.roomCreatedAt || Date.now());
    const activeParticipants = normalizeParticipantsList(val.activeParticipants, val.creatorDna);
    return {
      createdAt,
      roomCreatedAt: createdAt,
      timerSeconds: duration,
      timerDuration: duration,
      duration,
      createdByPro: Boolean(val.createdByPro),
      maxPeers: Number(val.maxPeers) || (val.roomType === "group" ? 999999 : 2),
      creatorDna: val.creatorDna,
      roomType: val.roomType,
      status: val.status,
      isLocked: Boolean(val.isLocked ?? false),
      activeParticipants,
      roomEndsAt: val.roomEndsAt ?? (duration > 0 ? createdAt + duration * 1000 : 0),
    };
  } catch (err) {
    console.warn("[RealtimeDB] getRoomConfigFromRtdb error:", err);
    return null;
  }
}

/**
 * Subscribes to room configuration changes in real time.
 */
export function subscribeToRoomConfig(
  roomCode: string,
  callback: (config: RtdbRoomConfig | null) => void
): () => void {
  const cleanRoom = normalizeRoomCode(roomCode);

  if (activeConfigListeners.has(cleanRoom)) {
    try {
      activeConfigListeners.get(cleanRoom)?.();
      activeConfigListeners.delete(cleanRoom);
    } catch {}
  }

  const configRef = ref(db, `rooms/${cleanRoom}/config`);
  const unsubscribe = onValue(
    configRef,
    (snapshot: DataSnapshot) => {
      const val = snapshot.val();
      if (!val || typeof val !== "object") {
        callback(null);
        return;
      }
      const duration = Number(val.timerDuration ?? val.duration ?? val.timerSeconds ?? 120);
      const createdAt = Number(val.createdAt || val.roomCreatedAt || Date.now());
      const activeParticipants = normalizeParticipantsList(val.activeParticipants, val.creatorDna);
      callback({
        createdAt,
        roomCreatedAt: createdAt,
        timerSeconds: duration,
        timerDuration: duration,
        duration,
        createdByPro: Boolean(val.createdByPro),
        maxPeers: Number(val.maxPeers) || (val.roomType === "group" ? 999999 : 2),
        creatorDna: val.creatorDna,
        roomType: val.roomType,
        status: val.status,
        isLocked: Boolean(val.isLocked ?? false),
        activeParticipants,
        roomEndsAt: val.roomEndsAt ?? (duration > 0 ? createdAt + duration * 1000 : 0),
      });
    },
    (err) => {
      console.warn("[RealtimeDB] subscribeToRoomConfig error:", err);
    }
  );

  activeConfigListeners.set(cleanRoom, unsubscribe);

  return () => {
    try {
      unsubscribe();
      activeConfigListeners.delete(cleanRoom);
    } catch {}
  };
}

/**
 * Toggles `isLocked` on `rooms/${roomCode}/config` in real time.
 */
export async function toggleRoomLockInRtdb(
  roomCode: string,
  isLocked: boolean
): Promise<boolean> {
  try {
    const cleanRoom = normalizeRoomCode(roomCode);
    const configRef = ref(db, `rooms/${cleanRoom}/config`);
    await update(configRef, {
      isLocked: Boolean(isLocked),
      updatedAt: Date.now(),
    });
    return true;
  } catch (err) {
    console.warn("[RealtimeDB] toggleRoomLockInRtdb error:", err);
    return false;
  }
}

/**
 * Entry enforcement gate & participant registration on `rooms/${roomCode}/config`.
 * - Rejects entry if `config.isLocked === true` and `deviceDna` is not already in `activeParticipants`.
 * - Automatically locks private (`maxPeers === 2`) rooms as soon as 2 participants are present.
 */
export async function registerParticipantAndCheckLockInRtdb(
  roomCode: string,
  deviceDna: string,
  fallbackMeta?: Partial<RtdbRoomConfig>
): Promise<{
  allowed: boolean;
  isLocked: boolean;
  activeParticipants: string[];
  config: RtdbRoomConfig | null;
  reason?: string;
}> {
  const cleanRoom = normalizeRoomCode(roomCode);
  const cleanDna = normalizeDeviceId(deviceDna);
  if (!cleanRoom || !cleanDna) {
    return {
      allowed: false,
      isLocked: false,
      activeParticipants: [],
      config: null,
      reason: "Invalid room or device identifier.",
    };
  }

  try {
    const existing = await getRoomConfigFromRtdb(cleanRoom);
    if (existing) {
      const currentParticipants = normalizeParticipantsList(
        existing.activeParticipants,
        existing.creatorDna
      );
      const isAlreadyParticipant = currentParticipants.includes(cleanDna);

      if (existing.isLocked === true && !isAlreadyParticipant) {
        return {
          allowed: false,
          isLocked: true,
          activeParticipants: currentParticipants,
          config: existing,
          reason: "[ ACCESS DENIED // ROOM LOCKED BY HOST ]",
        };
      }

      const maxPeers =
        Number(existing.maxPeers) ||
        (existing.roomType === "group" ? 999999 : 2);
      const isPrivateRoom = maxPeers === 2 && existing.roomType !== "group";

      // Also block a 3rd participant from squeezing into a full 2-peer room before lock propagated
      if (isPrivateRoom && !isAlreadyParticipant && currentParticipants.length >= 2) {
        await update(ref(db, `rooms/${cleanRoom}/config`), {
          isLocked: true,
          updatedAt: Date.now(),
        }).catch(() => {});
        return {
          allowed: false,
          isLocked: true,
          activeParticipants: currentParticipants,
          config: { ...existing, isLocked: true },
          reason: "[ ACCESS DENIED // ROOM LOCKED BY HOST ]",
        };
      }

      const updatedParticipants = isAlreadyParticipant
        ? currentParticipants
        : [...currentParticipants, cleanDna];

      const shouldAutoLock = isPrivateRoom && updatedParticipants.length >= 2;
      const nextLocked = Boolean(existing.isLocked) || shouldAutoLock;

      if (!isAlreadyParticipant || nextLocked !== Boolean(existing.isLocked)) {
        await update(ref(db, `rooms/${cleanRoom}/config`), {
          activeParticipants: updatedParticipants,
          isLocked: nextLocked,
          updatedAt: Date.now(),
        });
      }

      return {
        allowed: true,
        isLocked: nextLocked,
        activeParticipants: updatedParticipants,
        config: {
          ...existing,
          isLocked: nextLocked,
          activeParticipants: updatedParticipants,
        },
      };
    }

    // No RTDB config existed yet (create fallback config record)
    const fallbackMaxPeers =
      Number(fallbackMeta?.maxPeers) ||
      (fallbackMeta?.roomType === "group" ? 999999 : 2);
    const isPrivate = fallbackMaxPeers === 2 && fallbackMeta?.roomType !== "group";
    const initialParticipants = normalizeParticipantsList(
      [fallbackMeta?.creatorDna, cleanDna].filter(Boolean),
      fallbackMeta?.creatorDna
    );
    const initialLocked = Boolean(fallbackMeta?.isLocked ?? false) || (isPrivate && initialParticipants.length >= 2);
    const createdAt = Number(fallbackMeta?.createdAt || fallbackMeta?.roomCreatedAt || Date.now());
    const duration = Number(fallbackMeta?.timerDuration ?? fallbackMeta?.duration ?? fallbackMeta?.timerSeconds ?? 120);

    const nextConfig: RtdbRoomConfig = {
      createdAt,
      roomCreatedAt: createdAt,
      timerSeconds: duration,
      timerDuration: duration,
      duration,
      createdByPro: Boolean(fallbackMeta?.createdByPro),
      maxPeers: fallbackMaxPeers,
      creatorDna: fallbackMeta?.creatorDna || cleanDna,
      roomType: fallbackMeta?.roomType || "private",
      status: fallbackMeta?.status || "ACTIVE",
      isLocked: initialLocked,
      activeParticipants: initialParticipants,
      roomEndsAt: duration > 0 ? createdAt + duration * 1000 : 0,
    };
    await setRoomConfigInRtdb(cleanRoom, nextConfig);

    return {
      allowed: true,
      isLocked: initialLocked,
      activeParticipants: initialParticipants,
      config: nextConfig,
    };
  } catch (err) {
    console.warn("[RealtimeDB] registerParticipantAndCheckLockInRtdb error:", err);
    return {
      allowed: true,
      isLocked: false,
      activeParticipants: [cleanDna],
      config: null,
    };
  }
}

/**
 * Deletes a single message from `rooms/${roomCode}/messages`.
 */
export async function deleteRoomMessageFromRtdb(
  roomCode: string,
  messageId: string
): Promise<void> {
  try {
    const cleanRoom = normalizeRoomCode(roomCode);
    const messagesRef = ref(db, `rooms/${cleanRoom}/messages`);
    const snap = await get(messagesRef);
    const val = snap.val();
    if (!val || typeof val !== "object") return;

    for (const [key, item] of Object.entries(val) as [string, any][]) {
      if (key === messageId || item?.id === messageId) {
        await remove(ref(db, `rooms/${cleanRoom}/messages/${key}`));
      }
    }
  } catch (err) {
    console.warn("[RealtimeDB] deleteRoomMessageFromRtdb error:", err);
  }
}

/**
 * Clears the entire room payload at `rooms/${roomCode}` when countdown timer reaches zero.
 */
export async function clearRoomPayload(roomCode: string): Promise<void> {
  try {
    const cleanRoom = normalizeRoomCode(roomCode);
    if (!cleanRoom || cleanRoom === "global-lobby") return;
    await remove(ref(db, `rooms/${cleanRoom}`));
  } catch (err) {
    console.warn("[RealtimeDB] clearRoomPayload error:", err);
  }
}

/**
 * Subscribes to all active rooms in Realtime Database (for Vault-X & live metrics).
 */
export function subscribeToAllRooms(
  callback: (rooms: any[]) => void
): () => void {
  const roomsRef = ref(db, "rooms");
  const unsubscribe = onValue(
    roomsRef,
    (snapshot: DataSnapshot) => {
      const val = snapshot.val();
      if (!val || typeof val !== "object") {
        callback([]);
        return;
      }
      const roomsList = Object.entries(val)
        .filter(([key]) => key !== "global-lobby")
        .map(([roomCode, data]: [string, any]) => {
          const config = data?.config || {};
          const msgCount = data?.messages ? Object.keys(data.messages).length : 0;
          return {
            roomCode,
            createdAt: Number(config.createdAt || Date.now()),
            timerSeconds: Number(config.timerSeconds ?? 120),
            creatorDna: config.creatorDna || "OPERATIVE",
            roomType: config.roomType || "private",
            messageCount: msgCount,
            status: config.status || "ACTIVE",
          };
        });
      callback(roomsList);
    },
    (err) => {
      console.warn("[RealtimeDB] subscribeToAllRooms error:", err);
    }
  );
  return () => {
    try {
      unsubscribe();
    } catch {}
  };
}

/**
 * Pushes a transmission message, room invite, or handshake request to `transmissions/${targetDeviceId}`.
 */
export async function sendTransmission(
  targetDeviceId: string,
  payload: Record<string, any>
): Promise<string | null> {
  try {
    const cleanTarget = normalizeDeviceId(targetDeviceId);
    if (!cleanTarget) return null;

    const transmissionsRef = ref(db, `transmissions/${cleanTarget}`);
    const newTxRef = push(transmissionsRef);
    const txId = payload.id || newTxRef.key || `msg_${Date.now()}`;
    const cleanPayload = sanitizeRtdbPayload({
      ...payload,
      id: txId,
      rtdbKey: newTxRef.key,
      recipient_dna: cleanTarget,
      toDna: cleanTarget,
      timestamp: payload.timestamp || payload.created_at || Date.now(),
      created_at: payload.created_at || payload.timestamp || Date.now(),
    });

    await set(newTxRef, cleanPayload);
    return newTxRef.key;
  } catch (err) {
    console.warn("[RealtimeDB] sendTransmission error:", err);
    return null;
  }
}

/**
 * Subscribes in real time to `transmissions/${deviceId}` and passes the list of transmissions to `callback`.
 */
export function subscribeToTransmissions(
  deviceId: string,
  callback: (items: any[]) => void
): () => void {
  const cleanDevice = normalizeDeviceId(deviceId);
  if (!cleanDevice) return () => {};

  const txRef = ref(db, `transmissions/${cleanDevice}`);
  const unsubscribe = onValue(
    txRef,
    (snapshot: DataSnapshot) => {
      const val = snapshot.val();
      if (!val || typeof val !== "object") {
        callback([]);
        return;
      }

      const items = Object.entries(val).map(([key, item]: [string, any]) => ({
        ...item,
        id: item?.id || key,
        rtdbKey: key,
        fromDna: (item?.fromDna || item?.sender_dna || "UNKNOWN").toUpperCase(),
        sender_dna: (item?.sender_dna || item?.fromDna || "UNKNOWN").toUpperCase(),
        toDna: cleanDevice,
        recipient_dna: cleanDevice,
        timestamp: Number(item?.timestamp || item?.created_at || Date.now()),
      }));

      items.sort((a, b) => b.timestamp - a.timestamp);
      callback(items);
    },
    (err) => {
      console.warn("[RealtimeDB] subscribeToTransmissions error:", err);
    }
  );

  return () => {
    try {
      unsubscribe();
    } catch {}
  };
}

/**
 * Removes a transmission item from `transmissions/${deviceId}`.
 */
export async function removeTransmissionFromRtdb(
  deviceId: string,
  itemId: string
): Promise<void> {
  try {
    const cleanDevice = normalizeDeviceId(deviceId);
    if (!cleanDevice || !itemId) return;

    const txRef = ref(db, `transmissions/${cleanDevice}`);
    const snap = await get(txRef);
    const val = snap.val();
    if (!val || typeof val !== "object") return;

    for (const [key, item] of Object.entries(val) as [string, any][]) {
      if (
        key === itemId ||
        item?.id === itemId ||
        item?.friendRequestId === itemId ||
        `hs_${item?.friendRequestId}` === itemId
      ) {
        await remove(ref(db, `transmissions/${cleanDevice}/${key}`));
      }
    }
  } catch (err) {
    console.warn("[RealtimeDB] removeTransmissionFromRtdb error:", err);
  }
}

/**
 * Subscribes in real time to the PRO license of a specific device DNA.
 */
export function subscribeToProLicense(
  targetDna: string,
  callback: (proData: { isPro: boolean; expiry?: number; expiresAt?: number; clearanceRank?: string } | null) => void
): () => void {
  const cleanDna = normalizeDeviceId(targetDna);
  if (!cleanDna) return () => {};

  const proRef = ref(db, `licenses/pro/${cleanDna}`);
  const unsubscribe = onValue(
    proRef,
    (snapshot: DataSnapshot) => {
      const val = snapshot.val();
      if (!val || typeof val !== "object") {
        callback(null);
        return;
      }

      const now = Date.now();
      const expiry = Number(val.expiry || val.expiresAt || 0);
      const isUnexpired = expiry === 0 || expiry > now;

      if (val.isPro && isUnexpired) {
        callback({
          isPro: true,
          expiry,
          expiresAt: expiry,
          clearanceRank: val.clearanceRank || "PHANTOM PRO ELITE",
        });
      } else {
        callback({ isPro: false });
      }
    },
    (err) => {
      console.warn("[RealtimeDB] subscribeToProLicense listener error:", err);
    }
  );

  return () => {
    try {
      unsubscribe();
    } catch {}
  };
}

/**
 * Subscribes to all PRO licenses in Firebase Realtime Database (for Operator Console).
 */
export function subscribeToAllProLicenses(
  callback: (pros: Array<{ dna: string; expiry: number; expiresAt: number; grantedAt: number; permanent?: boolean }>) => void
): () => void {
  const prosRef = ref(db, "licenses/pro");
  const unsubscribe = onValue(
    prosRef,
    (snapshot: DataSnapshot) => {
      const val = snapshot.val();
      if (!val || typeof val !== "object") {
        callback([]);
        return;
      }

      const list = Object.entries(val).map(([dna, item]: [string, any]) => ({
        dna: item?.dna || dna,
        expiry: Number(item?.expiry || item?.expiresAt || 0),
        expiresAt: Number(item?.expiresAt || item?.expiry || 0),
        grantedAt: Number(item?.grantedAt || Date.now()),
        permanent: !item?.expiry || item?.expiry > Date.now() + 50 * 365 * 24 * 60 * 60 * 1000,
      }));

      callback(list);
    },
    (err) => {
      console.warn("[RealtimeDB] subscribeToAllProLicenses listener error:", err);
    }
  );

  return () => {
    try {
      unsubscribe();
    } catch {}
  };
}
