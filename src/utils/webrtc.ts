// WebRTC Peer-to-Peer DataChannel Manager for Direct STUN-Only File Transfers
// Includes Firebase RTDB signaling, ICE candidate queuing, 64KB/256KB flow control,
// and a 6-second NAT traversal timeout with graceful fallback.

import {
  ref,
  push,
  set,
  remove,
  onChildAdded,
  DataSnapshot,
} from "firebase/database";
import { db } from "./firebaseConfig";

export interface P2PFileMetadata {
  type?: "file-meta" | "file-header";
  fileId?: string;
  fileName: string;
  name?: string;
  fileSize: number;
  size?: number;
  fileType: string;
  mimeType?: string;
  totalChunks: number;
}

export interface P2PFileOffer {
  type: "file-offer";
  transferId: string;
  senderName: string;
  fileName: string;
  fileSize: number;
  fileType: string;
}

export interface P2PFileResponse {
  type: "file-response";
  transferId: string;
  accepted: boolean;
}

export interface P2PFileCancel {
  type: "transfer-cancel";
  reason?: string;
}

export type SignalHandler = (signal: {
  type: "offer" | "answer" | "candidate";
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  senderDna?: string;
  recipientDna?: string;
}) => void | Promise<void>;

export interface RtdbP2PSignal {
  id: string;
  rtdbKey: string;
  transferId?: string;
  senderDna: string;
  recipientDna: string;
  type: "offer" | "answer" | "candidate";
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  createdAt?: number;
}

// STEP 1: Free public STUN servers across multiple ports (including port 443 for firewall traversal)
export const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:stun.nextcloud.com:443" },
  ],
  iceCandidatePoolSize: 4,
};

export const rtcConfig: RTCConfiguration = ICE_SERVERS;

// STEP 3: Chunking & DataChannel flow-control thresholds
export const CHUNK_SIZE = 16384; // 16 KB
export const BUFFERED_AMOUNT_LOW_THRESHOLD = 65536; // 64 KB
export const MAX_BUFFERED_AMOUNT = 262144; // 256 KB
export const HIGH_WATERMARK = MAX_BUFFERED_AMOUNT;

// STEP 4: 6-second connection timeout & NAT fallback message
export const P2P_CONNECTION_TIMEOUT_MS = 6000;
export const P2P_NAT_BLOCKED_MESSAGE =
  "[P2P DIRECT ROUTE BLOCKED BY NETWORK NAT — TRY WI-FI OR SEND AS COMPRESSED IMAGE]";

const SIGNAL_TTL_MS = 60 * 1000;

function normalizeRoomCode(roomCode: string): string {
  const raw = String(roomCode || "").trim();
  if (!raw) return "GLOBAL";
  return raw.toLowerCase() === "global-lobby" ? "global-lobby" : raw.toUpperCase();
}

function normalizeDeviceId(deviceId: string): string {
  return String(deviceId || "")
    .trim()
    .toUpperCase()
    .replace(/[.#$[\]/]/g, "_");
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const cleaned: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

/**
 * Pushes a WebRTC P2P signaling message (offer, answer, or candidate) to
 * Firebase Realtime Database at `rooms/{roomCode}/p2pSignals`.
 */
export async function sendRtdbP2PSignal(
  roomCode: string,
  recipientId: string,
  signalPayload: Record<string, any>
): Promise<{ success: boolean; id?: string; error?: string }> {
  const cleanRoom = normalizeRoomCode(roomCode);
  const cleanRecipient = normalizeDeviceId(recipientId || "PEER");
  const cleanSender = normalizeDeviceId(signalPayload.senderDna || "");
  if (!cleanRoom) {
    return { success: false, error: "Invalid room code" };
  }

  const signalType = signalPayload.type || signalPayload.signalType || "";
  const isOffer = signalType === "offer" && signalPayload.sdp;
  const isAnswer = signalType === "answer" && signalPayload.sdp;
  const isCandidate = signalType === "candidate" && signalPayload.candidate;

  if (!isOffer && !isAnswer && !isCandidate) {
    return {
      success: false,
      error: "Invalid signaling payload: must include offer/answer/candidate with SDP or ICE candidate.",
    };
  }

  const bodyStr = JSON.stringify(signalPayload).toLowerCase();
  if (
    bodyStr.includes("filebytes") ||
    bodyStr.includes("fileurl") ||
    bodyStr.includes("mediaurl") ||
    bodyStr.includes("data:")
  ) {
    return {
      success: false,
      error: "File contents and media URLs are disallowed in P2P signaling channel.",
    };
  }

  const transferId =
    signalPayload.transferId ||
    signalPayload.sessionId ||
    `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const signalId = `sig_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const now = Date.now();
  const expiresAt = now + SIGNAL_TTL_MS;

  const signalData = stripUndefined({
    id: signalId,
    roomCode: cleanRoom,
    transferId,
    senderDna: cleanSender,
    recipientDna: cleanRecipient,
    signalType,
    payload:
      signalType === "candidate"
        ? { candidate: signalPayload.candidate }
        : { sdp: signalPayload.sdp },
    createdAt: now,
    expiresAt,
    processed: false,
  });

  try {
    const signalsRef = ref(db, `rooms/${cleanRoom}/p2pSignals`);
    const newSignalRef = push(signalsRef);
    await set(newSignalRef, signalData);
    return { success: true, id: newSignalRef.key || signalId };
  } catch (err: any) {
    const errorMsg = err?.message || "Failed to store signaling message.";
    console.warn("[P2P Signaling] sendRtdbP2PSignal error:", errorMsg);
    return { success: false, error: errorMsg };
  }
}

/**
 * Subscribes in real time via Firebase RTDB `onChildAdded` at `rooms/{roomCode}/p2pSignals`.
 * Delivers offers, answers, and all ICE candidates without KV polling or transferId collisions.
 */
export function subscribeRtdbP2PSignals(
  roomCode: string,
  myId: string,
  callback: (signals: RtdbP2PSignal[]) => void
): () => void {
  const cleanRoom = normalizeRoomCode(roomCode);
  const cleanMyId = normalizeDeviceId(myId);
  if (!cleanRoom || !cleanMyId) return () => {};

  let isActive = true;
  const processedSignalKeys = new Set<string>();
  const signalsRef = ref(db, `rooms/${cleanRoom}/p2pSignals`);

  const unsubscribe = onChildAdded(
    signalsRef,
    (snapshot: DataSnapshot) => {
      if (!isActive) return;
      const val = snapshot.val();
      if (!val || typeof val !== "object") return;

      if (val.expiresAt && Date.now() > val.expiresAt) return;
      if (val.processed === true) return;

      const senderUpper = normalizeDeviceId(val.senderDna || "");
      if (senderUpper && senderUpper === cleanMyId) return;

      const recipientUpper = normalizeDeviceId(val.recipientDna || "");
      if (
        recipientUpper &&
        recipientUpper !== "PEER" &&
        recipientUpper !== "ALL" &&
        recipientUpper !== cleanMyId
      ) {
        return;
      }

      const rtdbKey = snapshot.key || val.id;
      const signalId = val.id || rtdbKey;
      if (!rtdbKey || !signalId) return;
      if (processedSignalKeys.has(rtdbKey)) return;
      processedSignalKeys.add(rtdbKey);

      let parsedPayload: any = {};
      if (typeof val.payload === "string") {
        try {
          parsedPayload = JSON.parse(val.payload);
        } catch {
          parsedPayload = {};
        }
      } else if (val.payload && typeof val.payload === "object") {
        parsedPayload = val.payload;
      }

      const signalType = val.signalType || val.type;
      if (signalType !== "offer" && signalType !== "answer" && signalType !== "candidate") {
        return;
      }

      callback([
        {
          id: signalId,
          rtdbKey,
          transferId: val.transferId,
          senderDna: senderUpper,
          recipientDna: recipientUpper,
          type: signalType,
          sdp: parsedPayload.sdp || val.sdp || undefined,
          candidate: parsedPayload.candidate || val.candidate || undefined,
          createdAt: val.createdAt,
        },
      ]);
    },
    (err) => {
      console.warn("[P2P Signaling] Firebase listener error:", err?.message || err);
    }
  );

  return () => {
    isActive = false;
    try {
      unsubscribe();
    } catch {}
    processedSignalKeys.clear();
  };
}

/**
 * Deletes an individual handled signal node from `rooms/{roomCode}/p2pSignals/{rtdbKey}`.
 */
export async function clearRtdbP2PSignal(roomCode: string, rtdbKey: string): Promise<void> {
  try {
    const cleanRoom = normalizeRoomCode(roomCode);
    if (!cleanRoom || !rtdbKey) return;
    await remove(ref(db, `rooms/${cleanRoom}/p2pSignals/${rtdbKey}`));
  } catch (err) {
    console.warn("[P2P Signaling] clearRtdbP2PSignal error:", err);
  }
}

/**
 * Auto-cleanup: deletes the entire `rooms/{roomCode}/p2pSignals` node
 * once the RTCDataChannel reaches `open` state or when the room closes.
 */
export async function cleanupRtdbP2PSignals(roomCode: string): Promise<void> {
  try {
    const cleanRoom = normalizeRoomCode(roomCode);
    if (!cleanRoom || cleanRoom === "global-lobby") return;
    await remove(ref(db, `rooms/${cleanRoom}/p2pSignals`));
  } catch (err) {
    console.warn("[P2P Signaling] cleanupRtdbP2PSignals error:", err);
  }
}

export class P2PTransferManager {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private onSignal?: SignalHandler;
  private onProgress?: (percent: number) => void;
  private onFileComplete?: (file: File, blobUrl: string) => void;
  private onFileOffer?: (offer: P2PFileOffer) => void;
  private onError?: (errMessage: string) => void;
  private onChannelOpen?: () => void;

  // Map of transferId -> resolver for sender waiting on Peer B's ACCEPT/DECLINE
  private offerResponseResolvers = new Map<string, (accepted: boolean) => void>();

  // ICE Candidate Queue: holds remote candidates arriving before remoteDescription is set
  private pendingCandidates: RTCIceCandidateInit[] = [];

  // 6-second connection timeout tracking
  private connectionTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private iceConnected = false;
  private isClosed = false;
  private natFailureTriggered = false;
  private openWaiters = new Set<{
    resolve: () => void;
    reject: (err: Error) => void;
  }>();

  // Receiver buffer state
  private fileMetadata: P2PFileMetadata | null = null;
  private receivedBuffers: ArrayBuffer[] = [];
  private receivedSize = 0;
  private receivedCount = 0;

  constructor() {
    this.pc = new RTCPeerConnection(ICE_SERVERS);
  }

  private clearConnectionTimeout(): void {
    if (this.connectionTimeoutId !== null) {
      clearTimeout(this.connectionTimeoutId);
      this.connectionTimeoutId = null;
    }
  }

  private startConnectionTimeout(timeoutMs = P2P_CONNECTION_TIMEOUT_MS): void {
    this.clearConnectionTimeout();
    this.connectionTimeoutId = setTimeout(() => {
      if (this.isClosed) return;
      const state = this.pc?.iceConnectionState;
      const isConnected = state === "connected" || state === "completed" || this.iceConnected;
      if (!isConnected) {
        this.handleNatBlockedFailure();
      }
    }, timeoutMs);
  }

  private handleNatBlockedFailure(): void {
    if (this.natFailureTriggered || this.isClosed) return;
    this.natFailureTriggered = true;
    this.clearConnectionTimeout();

    const err = new Error(P2P_NAT_BLOCKED_MESSAGE);
    const waiters = Array.from(this.openWaiters);
    this.openWaiters.clear();
    for (const w of waiters) {
      w.reject(err);
    }

    this.close();
    this.onError?.(P2P_NAT_BLOCKED_MESSAGE);
  }

  private setupDataChannel(channel: RTCDataChannel, role: "sender" | "receiver"): void {
    this.dc = channel;
    this.dc.binaryType = "arraybuffer";
    // STEP 3: 64 KB low-water threshold for bufferedamountlow backpressure control
    this.dc.bufferedAmountLowThreshold = BUFFERED_AMOUNT_LOW_THRESHOLD;

    this.dc.onopen = () => {
      console.log(`[P2P WebRTC] Data channel OPENED (${role})`);
      this.iceConnected = true;
      this.clearConnectionTimeout();
      this.onChannelOpen?.();

      const waiters = Array.from(this.openWaiters);
      this.openWaiters.clear();
      for (const w of waiters) {
        w.resolve();
      }
    };

    this.dc.onmessage = (e) => {
      if (role === "sender") {
        this.handleSenderIncomingData(e.data);
      } else {
        this.handleIncomingData(e.data);
      }
    };

    this.dc.onclose = () => {
      console.log(`[P2P WebRTC] Data channel CLOSED (${role})`);
      if (
        !this.isClosed &&
        this.receivedSize > 0 &&
        this.fileMetadata &&
        this.receivedSize < this.fileMetadata.fileSize
      ) {
        this.onError?.("P2P DataChannel closed before file transfer completed.");
      }
    };

    this.dc.onerror = (err) => {
      console.error(`[P2P WebRTC] Data channel ERROR (${role}):`, err);
      if (!this.isClosed && !this.natFailureTriggered) {
        this.onError?.("P2P DataChannel transmission error.");
      }
    };
  }

  private bindPeerConnectionEvents(role: "Sender" | "Receiver"): void {
    if (!this.pc) return;

    this.pc.onicecandidate = async (event) => {
      if (event.candidate && this.onSignal) {
        try {
          await this.onSignal({
            type: "candidate",
            candidate: {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid ?? null,
              sdpMLineIndex: event.candidate.sdpMLineIndex ?? null,
              usernameFragment: event.candidate.usernameFragment ?? null,
            },
          });
        } catch (err: any) {
          console.warn(`[P2P WebRTC] Failed to send ICE candidate (${role}):`, err);
          if (!this.isClosed) {
            this.onError?.(err?.message || "Signaling failure: unable to deliver ICE candidate.");
          }
        }
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      const state = this.pc?.iceConnectionState;
      console.log(`[P2P WebRTC] ICE connection state (${role}):`, state);

      if (state === "connected" || state === "completed") {
        this.iceConnected = true;
        this.clearConnectionTimeout();
      } else if (state === "failed") {
        this.handleNatBlockedFailure();
      } else if (state === "disconnected" && !this.isClosed && !this.natFailureTriggered) {
        this.onError?.("WebRTC peer connection disconnected.");
      }
    };

    this.pc.onconnectionstatechange = () => {
      const state = this.pc?.connectionState;
      console.log(`[P2P WebRTC] Peer connection state (${role}):`, state);
      if (state === "connected") {
        this.iceConnected = true;
        this.clearConnectionTimeout();
      } else if (state === "failed") {
        this.handleNatBlockedFailure();
      } else if (state === "disconnected" && !this.isClosed && !this.natFailureTriggered) {
        this.onError?.("Peer connection failed. Direct link could not be maintained.");
      }
    };
  }

  /**
   * Sender side initialization: creates DataChannel, starts 6-second ICE timeout, and creates SDP offer
   */
  public async initSender(
    onSignal: SignalHandler,
    onProgress?: (percent: number) => void,
    onError?: (errMessage: string) => void,
    onChannelOpen?: () => void
  ): Promise<void> {
    this.onSignal = onSignal;
    this.onProgress = onProgress;
    this.onError = onError;
    this.onChannelOpen = onChannelOpen;

    if (!this.pc || this.isClosed) return;

    this.bindPeerConnectionEvents("Sender");
    this.startConnectionTimeout(P2P_CONNECTION_TIMEOUT_MS);

    const dataChannel = this.pc.createDataChannel("fileTransfer", {
      ordered: true,
    });
    this.setupDataChannel(dataChannel, "sender");

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);

    await this.onSignal?.({
      type: "offer",
      sdp: {
        type: offer.type,
        sdp: offer.sdp,
      },
    });
  }

  /**
   * Receiver side initialization: accepts offer, drains ICE queue, creates SDP answer, listens to DataChannel
   */
  public async initReceiver(
    offer: RTCSessionDescriptionInit,
    onSignal: SignalHandler,
    onFileComplete: (file: File, blobUrl: string) => void,
    onProgress?: (percent: number) => void,
    onFileOffer?: (fileOffer: P2PFileOffer) => void,
    onError?: (errMessage: string) => void,
    onChannelOpen?: () => void
  ): Promise<void> {
    this.onSignal = onSignal;
    this.onProgress = onProgress;
    this.onFileComplete = onFileComplete;
    this.onFileOffer = onFileOffer;
    this.onError = onError;
    this.onChannelOpen = onChannelOpen;

    if (!this.pc || this.isClosed) return;

    this.bindPeerConnectionEvents("Receiver");
    this.startConnectionTimeout(P2P_CONNECTION_TIMEOUT_MS);

    this.pc.ondatachannel = (event) => {
      this.setupDataChannel(event.channel, "receiver");
    };

    await this.pc.setRemoteDescription(new RTCSessionDescription(offer));
    await this.drainPendingCandidates();

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);

    if (this.onSignal) {
      try {
        await this.onSignal({
          type: "answer",
          sdp: {
            type: answer.type,
            sdp: answer.sdp,
          },
        });
      } catch (err: any) {
        console.error("[P2P WebRTC] Failed to send answer signal:", err);
        this.onError?.(err?.message || "Failed to deliver signaling answer to peer.");
      }
    }
  }

  /**
   * Processes incoming signals (Answer SDPs or ICE candidates).
   * Queues ICE candidates if remoteDescription is not yet applied.
   */
  public async handleSignal(signal: {
    type: "offer" | "answer" | "candidate";
    sdp?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
  }): Promise<void> {
    if (!this.pc || this.isClosed) return;

    try {
      if (signal.type === "answer" && signal.sdp) {
        if (this.pc.signalingState !== "stable") {
          await this.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await this.drainPendingCandidates();
        }
      } else if (signal.type === "candidate" && signal.candidate) {
        if (this.pc.remoteDescription && this.pc.remoteDescription.type) {
          await this.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else {
          this.pendingCandidates.push(signal.candidate);
        }
      }
    } catch (err) {
      console.warn("[P2P WebRTC] handleSignal error:", err);
    }
  }

  private async drainPendingCandidates(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription || this.isClosed) return;
    while (this.pendingCandidates.length > 0) {
      const candidate = this.pendingCandidates.shift();
      if (candidate) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (e) {
          console.warn("[P2P WebRTC] Failed to add queued ICE candidate:", e);
        }
      }
    }
  }

  /**
   * Waits until the RTCDataChannel is open (bounded by the 6-second NAT timeout)
   */
  public async waitForOpen(timeoutMs = P2P_CONNECTION_TIMEOUT_MS): Promise<void> {
    if (this.isClosed || this.natFailureTriggered) {
      throw new Error(P2P_NAT_BLOCKED_MESSAGE);
    }
    if (this.dc && this.dc.readyState === "open") return;
    if (!this.dc) throw new Error("No DataChannel initialized");

    await new Promise<void>((resolve, reject) => {
      const waiter = {
        resolve: () => {
          clearTimeout(timer);
          this.openWaiters.delete(waiter);
          resolve();
        },
        reject: (err: Error) => {
          clearTimeout(timer);
          this.openWaiters.delete(waiter);
          reject(err);
        },
      };

      const timer = setTimeout(() => {
        this.openWaiters.delete(waiter);
        this.handleNatBlockedFailure();
        reject(new Error(P2P_NAT_BLOCKED_MESSAGE));
      }, timeoutMs);

      this.openWaiters.add(waiter);
    });
  }

  /**
   * Step 1 (Sender): Send lightweight file-offer over DataChannel and wait for Receiver ACCEPT/DECLINE response
   */
  public async requestFilePermission(offer: {
    transferId: string;
    senderName: string;
    fileName: string;
    fileSize: number;
    fileType: string;
  }): Promise<boolean> {
    await this.waitForOpen(P2P_CONNECTION_TIMEOUT_MS);

    if (!this.dc || this.dc.readyState !== "open") {
      throw new Error("P2P DataChannel is not open");
    }

    const offerPacket: P2PFileOffer = {
      type: "file-offer",
      transferId: offer.transferId,
      senderName: offer.senderName || "OPERATIVE",
      fileName: offer.fileName,
      fileSize: offer.fileSize,
      fileType: offer.fileType || "application/octet-stream",
    };

    return new Promise<boolean>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.offerResponseResolvers.delete(offer.transferId);
        reject(new Error("Peer did not respond to file offer in time"));
      }, 60000);

      this.offerResponseResolvers.set(offer.transferId, (accepted: boolean) => {
        clearTimeout(timeout);
        this.offerResponseResolvers.delete(offer.transferId);
        resolve(accepted);
      });

      try {
        this.dc!.send(JSON.stringify(offerPacket));
      } catch (err) {
        clearTimeout(timeout);
        this.offerResponseResolvers.delete(offer.transferId);
        reject(err);
      }
    });
  }

  /**
   * Step 2 (Receiver): Send ACCEPT or DECLINE response back to Sender over DataChannel
   */
  public sendFileResponse(transferId: string, accepted: boolean): void {
    if (!this.dc || this.dc.readyState !== "open") return;
    const responsePacket: P2PFileResponse = {
      type: "file-response",
      transferId,
      accepted,
    };
    try {
      this.dc.send(JSON.stringify(responsePacket));
    } catch (err) {
      console.warn("[P2P WebRTC] Failed to send file-response:", err);
    }
  }

  /**
   * Handles incoming DataChannel messages on the Sender side (`file-response` / `transfer-cancel`)
   */
  private handleSenderIncomingData(data: string | ArrayBuffer): void {
    if (typeof data !== "string") return;
    try {
      const parsed = JSON.parse(data);
      if (parsed && parsed.type === "transfer-cancel") {
        const reason = parsed.reason || "P2P transfer was cancelled by peer.";
        this.onError?.(reason);
        this.close();
        return;
      }
      if (parsed && parsed.type === "file-response" && parsed.transferId) {
        const resolver = this.offerResponseResolvers.get(parsed.transferId);
        if (resolver) {
          resolver(Boolean(parsed.accepted));
        }
      }
    } catch (err) {
      console.warn("[P2P WebRTC] Failed to parse sender incoming message:", err);
    }
  }

  /**
   * Verifies that the selected WebRTC candidate pair is direct (host, srflx, prflx)
   * and not relayed through a TURN server.
   */
  public async verifyDirectConnectivity(): Promise<{ isDirect: boolean; details: string }> {
    if (!this.pc) return { isDirect: false, details: "No peer connection" };
    try {
      const stats = await this.pc.getStats();
      let selectedPair: any = null;

      stats.forEach((report) => {
        if (report.type === "candidate-pair") {
          if (report.selected || report.nominated || report.state === "succeeded") {
            selectedPair = report;
          }
        }
      });

      if (!selectedPair) {
        stats.forEach((report) => {
          if (report.type === "transport" && report.selectedCandidatePairId) {
            selectedPair = stats.get(report.selectedCandidatePairId);
          }
        });
      }

      if (!selectedPair) {
        return { isDirect: true, details: "Direct P2P Link Active" };
      }

      const localCand = selectedPair.localCandidateId ? stats.get(selectedPair.localCandidateId) : null;
      const remoteCand = selectedPair.remoteCandidateId ? stats.get(selectedPair.remoteCandidateId) : null;

      const localType = localCand?.candidateType || selectedPair.localCandidateType;
      const remoteType = remoteCand?.candidateType || selectedPair.remoteCandidateType;

      if (localType === "relay" || remoteType === "relay") {
        return {
          isDirect: false,
          details: "Relayed connection detected (TURN). Direct WebRTC link required.",
        };
      }

      return {
        isDirect: true,
        details: `Direct P2P (${localType || "direct"}-${remoteType || "direct"})`,
      };
    } catch (e: any) {
      console.warn("[P2P WebRTC] verifyDirectConnectivity error:", e);
      return { isDirect: true, details: "Direct P2P Link" };
    }
  }

  /**
   * Awaits the RTCDataChannel `bufferedamountlow` event so the SCTP send buffer never overflows.
   */
  private waitForBufferLow(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const dc = this.dc;
      if (!dc || dc.readyState !== "open") {
        reject(new Error("P2P connection closed or interrupted during transfer"));
        return;
      }
      if (dc.bufferedAmount <= BUFFERED_AMOUNT_LOW_THRESHOLD) {
        resolve();
        return;
      }

      const cleanup = () => {
        dc.removeEventListener("bufferedamountlow", onBufferedAmountLow);
        dc.removeEventListener("close", onChannelClose);
      };

      const onBufferedAmountLow = () => {
        cleanup();
        resolve();
      };

      const onChannelClose = () => {
        cleanup();
        reject(new Error("P2P connection closed while draining send buffer"));
      };

      dc.addEventListener("bufferedamountlow", onBufferedAmountLow);
      dc.addEventListener("close", onChannelClose);

      // Guard against race if buffer drained to <= threshold between check and listener registration
      if (dc.bufferedAmount <= BUFFERED_AMOUNT_LOW_THRESHOLD) {
        cleanup();
        resolve();
      }
    });
  }

  /**
   * Step 3 (Sender): Flow-controlled chunked streaming over RTCDataChannel.
   * Sends JSON `file-meta` header followed by 16 KB ArrayBuffer chunks with 64KB/256KB backpressure.
   */
  public async sendFile(
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<void> {
    await this.waitForOpen(P2P_CONNECTION_TIMEOUT_MS);

    if (!this.dc || this.dc.readyState !== "open") {
      throw new Error("P2P DataChannel is not open");
    }

    this.dc.bufferedAmountLowThreshold = BUFFERED_AMOUNT_LOW_THRESHOLD;

    const directCheck = await this.verifyDirectConnectivity();
    if (!directCheck.isDirect) {
      throw new Error("Direct P2P link could not be established (relayed connections disallowed).");
    }

    const fileId = `file_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const mimeType = file.type || "application/octet-stream";

    // Handle 0-byte file edge case cleanly
    if (file.size === 0) {
      const metadataHeader = {
        type: "file-meta",
        fileId,
        name: file.name,
        size: 0,
        mimeType,
        totalChunks: 0,
      };
      this.dc.send(JSON.stringify(metadataHeader));
      this.dc.send(
        JSON.stringify({
          type: "file-complete",
          fileId,
          name: file.name,
          size: 0,
          mimeType,
        })
      );
      onProgress?.(100);
      this.onProgress?.(100);
      return;
    }

    const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));

    // 1. Send lightweight JSON metadata header first
    const metadataHeader = {
      type: "file-meta",
      fileId,
      name: file.name,
      size: file.size,
      mimeType,
      totalChunks,
    };
    this.dc.send(JSON.stringify(metadataHeader));

    // 2. Async send loop: slice 16 KB ArrayBuffer chunks with 256 KB backpressure pause
    let offset = 0;
    let sentChunks = 0;

    while (offset < file.size) {
      if (!this.dc || this.dc.readyState !== "open") {
        throw new Error("P2P connection closed or interrupted during transfer");
      }

      if (this.dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
        await this.waitForBufferLow();
        continue;
      }

      const nextOffset = Math.min(offset + CHUNK_SIZE, file.size);
      const chunk: ArrayBuffer = await file.slice(offset, nextOffset).arrayBuffer();

      this.dc.send(chunk);
      offset = nextOffset;
      sentChunks++;

      const percent = Math.min(100, Math.round((sentChunks / totalChunks) * 100));
      onProgress?.(percent);
      this.onProgress?.(percent);
    }

    // Wait for bufferedAmount to drain before signaling completion
    if (this.dc && this.dc.readyState === "open" && this.dc.bufferedAmount > BUFFERED_AMOUNT_LOW_THRESHOLD) {
      await this.waitForBufferLow().catch(() => {});
    }

    let drainWait = 0;
    while (this.dc && this.dc.readyState === "open" && this.dc.bufferedAmount > 0 && drainWait < 200) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      drainWait++;
    }

    if (this.dc && this.dc.readyState === "open") {
      this.dc.send(
        JSON.stringify({
          type: "file-complete",
          fileId,
          name: file.name,
          size: file.size,
          mimeType,
        })
      );
    }

    console.log("[P2P WebRTC] File transfer complete (Sender):", file.name, `${sentChunks} chunks sent`);
  }

  private finalizeReceivedFile(): void {
    if (!this.fileMetadata) return;

    const mimeType = this.fileMetadata.mimeType || this.fileMetadata.fileType || "application/octet-stream";
    const fileName = this.fileMetadata.name || this.fileMetadata.fileName || "shared_file";
    const declaredSize = this.fileMetadata.size ?? this.fileMetadata.fileSize ?? 0;

    // Handle 0-byte file edge case
    if (declaredSize === 0) {
      const emptyBlob = new Blob([], { type: mimeType });
      const blobUrl = URL.createObjectURL(emptyBlob);
      const emptyFile = new File([emptyBlob], fileName, {
        type: mimeType,
        lastModified: Date.now(),
      });
      this.onProgress?.(100);
      this.onFileComplete?.(emptyFile, blobUrl);
      this.receivedBuffers = [];
      this.fileMetadata = null;
      this.receivedSize = 0;
      this.receivedCount = 0;
      return;
    }

    if (this.receivedBuffers.length === 0) {
      console.warn("[P2P WebRTC] finalizeReceivedFile called with empty buffers for non-zero file");
      return;
    }

    if (this.receivedSize < declaredSize) {
      console.error(
        `[P2P WebRTC] Transfer incomplete. Expected ${declaredSize} bytes, got ${this.receivedSize} bytes.`
      );
      this.onError?.(`Received incomplete file (${this.receivedSize}/${declaredSize} bytes). Transfer aborted.`);
      this.close();
      return;
    }

    // Reassemble binary ArrayBuffer chunks into a downloadable Blob URL in receiver's RAM
    const blob = new Blob(this.receivedBuffers, { type: mimeType });
    const blobUrl = URL.createObjectURL(blob);
    const file = new File([blob], fileName, {
      type: mimeType,
      lastModified: Date.now(),
    });

    console.log("[P2P WebRTC] File transfer complete (Receiver):", file.name, `(${file.size} bytes)`);
    this.onProgress?.(100);
    this.onFileComplete?.(file, blobUrl);

    // Clear chunk buffer references immediately
    this.receivedBuffers = [];
    this.fileMetadata = null;
    this.receivedSize = 0;
    this.receivedCount = 0;
  }

  /**
   * Receiver side: Processes incoming data packets (`file-offer`, `file-meta`, `file-header`, or ArrayBuffer chunks)
   */
  private handleIncomingData(data: string | ArrayBuffer | Blob | ArrayBufferView): void {
    if (typeof data === "string") {
      try {
        const parsed = JSON.parse(data);

        if (parsed.type === "transfer-cancel") {
          const reason = parsed.reason || "P2P transfer was cancelled by peer.";
          this.onError?.(reason);
          this.close();
          return;
        }

        if (parsed.type === "file-complete") {
          this.finalizeReceivedFile();
          return;
        }

        if (parsed.type === "file-offer") {
          const name = parsed.fileName || parsed.name || "shared_file";
          const size = Number(parsed.fileSize || parsed.size || 0);
          const mimeType = parsed.fileType || parsed.mimeType || "application/octet-stream";
          const totalChunks = Math.max(1, Math.ceil(size / CHUNK_SIZE));

          this.fileMetadata = {
            type: "file-meta",
            fileName: name,
            name,
            fileSize: size,
            size,
            fileType: mimeType,
            mimeType,
            totalChunks,
          };
          this.receivedBuffers = [];
          this.receivedSize = 0;
          this.receivedCount = 0;

          this.onFileOffer?.({
            type: "file-offer",
            transferId: parsed.transferId || `tx_${Date.now()}`,
            senderName: parsed.senderName || "OPERATIVE",
            fileName: name,
            fileSize: size,
            fileType: mimeType,
          });
          return;
        }

        // Handle `file-meta` (or legacy `file-header`) right before binary chunks stream
        if (parsed.type === "file-meta" || parsed.type === "file-header" || parsed.name || parsed.fileName) {
          const name = parsed.name || parsed.fileName || "shared_file";
          const size = Number(parsed.size ?? parsed.fileSize ?? 0);
          const mimeType = parsed.mimeType || parsed.fileType || "application/octet-stream";
          const totalChunks = Number(parsed.totalChunks ?? (size > 0 ? Math.ceil(size / CHUNK_SIZE) : 0));

          this.fileMetadata = {
            type: "file-meta",
            fileId: parsed.fileId,
            fileName: name,
            name,
            fileSize: size,
            size,
            fileType: mimeType,
            mimeType,
            totalChunks,
          };

          this.receivedBuffers = [];
          this.receivedSize = 0;
          this.receivedCount = 0;
          this.onProgress?.(0);
          console.log("[P2P WebRTC] File metadata received:", this.fileMetadata);
        }
      } catch (err) {
        console.warn("[P2P WebRTC] Failed to parse file metadata header:", err);
      }
      return;
    }

    if (typeof Blob !== "undefined" && data instanceof Blob) {
      data.arrayBuffer().then((buf) => this.handleIncomingData(buf)).catch(() => {});
      return;
    }

    let arrayBuf: ArrayBuffer | null = null;
    if (data instanceof ArrayBuffer) {
      arrayBuf = data;
    } else if (ArrayBuffer.isView(data)) {
      arrayBuf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    }

    if (arrayBuf && this.fileMetadata) {
      this.receivedBuffers.push(arrayBuf);
      this.receivedSize += arrayBuf.byteLength;
      this.receivedCount++;

      const targetSize = this.fileMetadata.fileSize || 1;
      const targetChunks = this.fileMetadata.totalChunks || Math.ceil(targetSize / CHUNK_SIZE) || 1;

      const percent = Math.min(
        100,
        Math.round(
          Math.max(
            (this.receivedSize / targetSize) * 100,
            (this.receivedCount / targetChunks) * 100
          )
        )
      );
      this.onProgress?.(percent);

      const isComplete =
        (this.fileMetadata.totalChunks > 0 && this.receivedCount >= this.fileMetadata.totalChunks) ||
        (this.fileMetadata.fileSize > 0 && this.receivedSize >= this.fileMetadata.fileSize);

      if (isComplete) {
        this.finalizeReceivedFile();
      }
    }
  }

  /**
   * Cancels transfer and notifies peer before closing
   */
  public cancelTransfer(reason = "P2P transfer was cancelled by peer."): void {
    if (this.dc && this.dc.readyState === "open") {
      try {
        this.dc.send(JSON.stringify({ type: "transfer-cancel", reason }));
      } catch {}
    }
    this.close();
  }

  /**
   * Closes data channel and peer connection cleanly
   */
  public close(): void {
    this.isClosed = true;
    this.clearConnectionTimeout();
    try {
      const waiters = Array.from(this.openWaiters);
      this.openWaiters.clear();
      for (const w of waiters) {
        w.reject(new Error("P2P connection closed"));
      }
      this.offerResponseResolvers.forEach((resolve) => resolve(false));
      this.offerResponseResolvers.clear();
      this.pendingCandidates = [];
      this.receivedBuffers = [];
      if (this.dc) {
        this.dc.close();
        this.dc = null;
      }
      if (this.pc) {
        this.pc.close();
        this.pc = null;
      }
    } catch {}
  }
}
