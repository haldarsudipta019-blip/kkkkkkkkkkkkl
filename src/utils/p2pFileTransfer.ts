import { deriveRoomKey, normalizeHashKey } from "./crypto";

const SIGNAL_BASE_URL =
  (import.meta.env.VITE_SIGNAL_URL as string | undefined) ||
  "https://phantom-signal.haldarsudipta0195.workers.dev";

const STUN_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
];

export const CHUNK_SIZE = 64 * 1024;
export const BUFFERED_AMOUNT_LOW_THRESHOLD = 256 * 1024;
export const MAX_BUFFERED_AMOUNT = 256 * 1024;
export const SIGNAL_POLL_INTERVAL_MS = 1000;
export const SIGNAL_POLL_ATTEMPTS = 45;
export const ICE_GATHER_TIMEOUT_MS = 2000;
export const DATA_CHANNEL_TIMEOUT_MS = 5000;
export const TURN_FILE_SIZE_LIMIT = 50 * 1024 * 1024;
export const NULLSTATE_CHUNK_IV_LENGTH = 12;
export const NULLSTATE_GCM_TAG_LENGTH = 16;
export const P2P_NAT_BLOCKED_MESSAGE =
  "Unable to establish a secure file-transfer connection. Please retry or use room media sharing.";
export const NULLSTATE_DECRYPTION_FAILED_MESSAGE =
  "NullState decryption failed: invalid room key or corrupted chunk.";

export interface P2PFileOffer {
  type: "file-offer";
  transferId: string;
  senderName: string;
  fileName: string;
  fileSize: number;
  fileType: string;
}

export interface P2PTransferCallbacks {
  onProgress?: (percent: number) => void;
  onError?: (message: string) => void;
  onFileComplete?: (file: File, blobUrl: string) => void;
  onFileOffer?: (offer: P2PFileOffer) => void;
  onChannelOpen?: () => void;
  onTransferComplete?: () => void;
}

export interface P2PTransferConfig extends P2PTransferCallbacks {
  encryptChunk?: (plain: ArrayBuffer) => Promise<ArrayBuffer>;
  decryptChunk?: (cipher: ArrayBuffer) => Promise<ArrayBuffer>;
}

export interface P2PTransferSession {
  readonly transferId: string;
  readonly usedTurn: boolean;
  waitForOpen(timeoutMs?: number): Promise<void>;
  requestFilePermission(offer: Omit<P2PFileOffer, "type">): Promise<boolean>;
  sendFileResponse(transferId: string, accepted: boolean): void;
  sendFile(file: File, onProgress?: (percent: number) => void): Promise<void>;
  cancelTransfer(reason?: string): void;
  close(): void;
}

interface SignalEnvelope {
  offer: string | null;
  answer: string | null;
}

interface FileMetadata {
  name: string;
  size: number;
  mime: string;
  totalChunks: number;
  usedTurn: boolean;
}

interface NullStateChunkCrypto {
  encryptChunk: (plain: ArrayBuffer) => Promise<ArrayBuffer>;
  decryptChunk: (cipher: ArrayBuffer) => Promise<ArrayBuffer>;
}

function signalUrl(transferId: string): string {
  return `${SIGNAL_BASE_URL.replace(/\/$/, "")}/signal?room=${encodeURIComponent(transferId)}`;
}

async function fetchSignal(transferId: string): Promise<SignalEnvelope> {
  const response = await fetch(signalUrl(transferId), { cache: "no-store" });
  if (!response.ok) throw new Error(`Signaling service returned HTTP ${response.status}.`);
  const value = await response.json();
  return {
    offer: typeof value?.offer === "string" ? value.offer : null,
    answer: typeof value?.answer === "string" ? value.answer : null,
  };
}

async function postSignal(
  transferId: string,
  type: "offer" | "answer",
  payload: RTCSessionDescriptionInit
): Promise<void> {
  const response = await fetch(signalUrl(transferId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, payload }),
  });
  if (!response.ok) throw new Error(`Unable to publish signaling ${type} (HTTP ${response.status}).`);
}

async function purgeSignal(transferId: string): Promise<void> {
  try {
    await fetch(signalUrl(transferId), { method: "DELETE", keepalive: true });
  } catch {
    // The peer may have purged the ephemeral row first.
  }
}

async function getTurnIceServers(): Promise<RTCIceServer[]> {
  const response = await fetch(`${SIGNAL_BASE_URL.replace(/\/$/, "")}/turn-credentials`, { cache: "no-store" });
  if (!response.ok) throw new Error(`TURN credential service returned HTTP ${response.status}.`);
  const value = await response.json();
  if (!Array.isArray(value?.iceServers)) throw new Error("TURN credential response was invalid.");
  return value.iceServers as RTCIceServer[];
}

function parseDescription(value: string | null): RTCSessionDescriptionInit | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed.type === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function roomCodeFromTransferId(transferId: string): string {
  return transferId.startsWith("p2p_") ? transferId.slice(4) : transferId;
}

function concatBuffers(first: Uint8Array, second: Uint8Array): ArrayBuffer {
  const combined = new Uint8Array(first.byteLength + second.byteLength);
  combined.set(first, 0);
  combined.set(second, first.byteLength);
  return combined.buffer;
}

async function createNullStateChunkCrypto(transferId: string): Promise<NullStateChunkCrypto> {
  const roomCode = roomCodeFromTransferId(transferId);
  const secretKey = typeof window === "undefined" ? "" : normalizeHashKey(window.location.hash);
  if (!roomCode || !secretKey) {
    throw new Error(NULLSTATE_DECRYPTION_FAILED_MESSAGE);
  }

  const derived = await deriveRoomKey(roomCode, secretKey);
  const rawKey = derived.rootKey.slice().buffer;
  const key = await crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );

  return {
    async encryptChunk(plain: ArrayBuffer): Promise<ArrayBuffer> {
      const iv = crypto.getRandomValues(new Uint8Array(NULLSTATE_CHUNK_IV_LENGTH));
      const ciphertext = new Uint8Array(
        await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain)
      );
      return concatBuffers(iv, ciphertext);
    },
    async decryptChunk(cipher: ArrayBuffer): Promise<ArrayBuffer> {
      if (cipher.byteLength < NULLSTATE_CHUNK_IV_LENGTH + NULLSTATE_GCM_TAG_LENGTH) {
        throw new Error(NULLSTATE_DECRYPTION_FAILED_MESSAGE);
      }
      const bytes = new Uint8Array(cipher);
      const iv = bytes.slice(0, NULLSTATE_CHUNK_IV_LENGTH);
      const ciphertext = bytes.slice(NULLSTATE_CHUNK_IV_LENGTH);
      try {
        return await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
      } catch {
        throw new Error(NULLSTATE_DECRYPTION_FAILED_MESSAGE);
      }
    },
  };
}

async function waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener("icegatheringstatechange", onStateChange);
      clearTimeout(timer);
      resolve();
    };
    const onStateChange = () => {
      if (pc.iceGatheringState === "complete") finish();
    };
    const timer = setTimeout(finish, ICE_GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", onStateChange);
  });
}

async function pollForDescription(
  transferId: string,
  key: "offer" | "answer",
  attempts = SIGNAL_POLL_ATTEMPTS
): Promise<RTCSessionDescriptionInit> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const signal = await fetchSignal(transferId);
    const description = parseDescription(signal[key]);
    if (description) return description;
    await sleep(SIGNAL_POLL_INTERVAL_MS);
  }
  throw new Error("Peer signaling timed out. Please retry the transfer.");
}

async function pollForOffer(transferId: string): Promise<RTCSessionDescriptionInit> {
  const attempts = 60;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const signal = await fetchSignal(transferId);
    const offer = parseDescription(signal.offer);
    if (offer) return offer;
    await sleep(500);
  }
  throw new Error("Peer signaling timed out while waiting for the sender offer. Please retry the transfer.");
}

function closeQuietly(channel: RTCDataChannel | null, pc: RTCPeerConnection | null): void {
  try {
    channel?.close();
  } catch {}
  try {
    pc?.close();
  } catch {}
}

class TransferSession implements P2PTransferSession {
  public readonly transferId: string;
  public readonly usedTurn: boolean;
  private pc: RTCPeerConnection;
  private channel: RTCDataChannel | null = null;
  private readonly callbacks: P2PTransferConfig;
  private readonly isSender: boolean;
  private closed = false;
  private openPromise: Promise<void> | null = null;
  private readonly offerResolvers = new Map<string, (accepted: boolean) => void>();
  private metadata: FileMetadata | null = null;
  private receivedBuffers: ArrayBuffer[] = [];
  private receivedBytes = 0;
  private receivedChunks = 0;
  private receiveQueue: Promise<void> = Promise.resolve();
  private fileAckResolver: (() => void) | null = null;
  private fileAckRejecter: ((error: Error) => void) | null = null;
  private fileAckFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private channelOpened = false;
  private streamingStarted = false;
  private receiveCompletionStarted = false;

  constructor(
    transferId: string,
    pc: RTCPeerConnection,
    isSender: boolean,
    usedTurn: boolean,
    callbacks: P2PTransferConfig
  ) {
    this.transferId = transferId;
    this.pc = pc;
    this.isSender = isSender;
    this.usedTurn = usedTurn;
    this.callbacks = callbacks;
    this.pc.oniceconnectionstatechange = () => {
      const state = this.pc.iceConnectionState;
      if (state === "connected" || state === "completed") {
        void purgeSignal(this.transferId);
      } else if ((state === "disconnected" || state === "failed" || state === "closed") && !this.closed) {
        this.reportError(P2P_NAT_BLOCKED_MESSAGE, true);
      }
    };
    this.pc.onconnectionstatechange = () => {
      const state = this.pc.connectionState;
      if ((state === "disconnected" || state === "failed" || state === "closed") && !this.closed) {
        this.reportError(P2P_NAT_BLOCKED_MESSAGE, true);
      }
    };
  }

  private reportError(message: string, connectionFailure = false): void {
    if (this.closed) return;
    if (connectionFailure && (this.channelOpened || this.streamingStarted)) {
      this.callbacks.onError?.("P2P file transfer connection closed before completion.");
      return;
    }
    this.callbacks.onError?.(message);
  }

  attachChannel(channel: RTCDataChannel): void {
    this.channel = channel;
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = BUFFERED_AMOUNT_LOW_THRESHOLD;
    channel.onopen = () => {
      this.channelOpened = true;
      this.callbacks.onChannelOpen?.();
    };
    channel.onerror = () => this.reportError("P2P data channel transmission error.", true);
    channel.onclose = () => {
      if (this.fileAckRejecter) {
        this.fileAckRejecter(new Error("P2P data channel closed before the receiver acknowledged completion."));
        this.fileAckResolver = null;
        this.fileAckRejecter = null;
      }
      if (!this.closed && this.metadata && this.receivedBytes < this.metadata.size) {
        this.reportError("P2P data channel closed before file transfer completed.");
      } else if (!this.closed && this.streamingStarted) {
        this.reportError("P2P data channel closed before file transfer completed.");
      }
    };
    channel.onmessage = (event) => {
      if (typeof event.data === "string") {
        void this.handleMessage(event.data);
        return;
      }
      this.receiveQueue = this.receiveQueue.then(() => this.handleMessage(event.data));
      void this.receiveQueue.catch(() => undefined);
    };
  }

  async waitForOpen(timeoutMs = DATA_CHANNEL_TIMEOUT_MS): Promise<void> {
    if (this.channel?.readyState === "open") return;
    if (!this.openPromise) {
      this.openPromise = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(P2P_NAT_BLOCKED_MESSAGE)), timeoutMs);
        const check = () => {
          if (this.channel?.readyState === "open") {
            clearTimeout(timer);
            resolve();
          } else if (!this.closed) {
            setTimeout(check, 50);
          } else {
            clearTimeout(timer);
            reject(new Error("P2P data channel closed before opening."));
          }
        };
        check();
      });
    }
    await this.openPromise;
  }

  async requestFilePermission(offer: Omit<P2PFileOffer, "type">): Promise<boolean> {
    await this.waitForOpen();
    return new Promise<boolean>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.offerResolvers.delete(offer.transferId);
        reject(new Error("Peer did not respond to the file offer in time."));
      }, 60_000);
      this.offerResolvers.set(offer.transferId, (accepted) => {
        clearTimeout(timer);
        resolve(accepted);
      });
      this.channel?.send(JSON.stringify({ type: "file-offer", ...offer }));
    });
  }

  sendFileResponse(transferId: string, accepted: boolean): void {
    if (this.channel?.readyState !== "open") return;
    this.channel.send(JSON.stringify({ type: "file-response", transferId, accepted }));
  }

  private waitForBufferLow(): Promise<void> {
    const channel = this.channel;
    if (!channel || channel.readyState !== "open") return Promise.reject(new Error("P2P data channel closed."));
    if (channel.bufferedAmount <= MAX_BUFFERED_AMOUNT) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        channel.removeEventListener("bufferedamountlow", onLow);
        channel.removeEventListener("close", onClose);
      };
      const onLow = () => {
        cleanup();
        resolve();
      };
      const onClose = () => {
        cleanup();
        reject(new Error("P2P data channel closed while draining its send buffer."));
      };
      channel.addEventListener("bufferedamountlow", onLow);
      channel.addEventListener("close", onClose);
      if (channel.bufferedAmount <= MAX_BUFFERED_AMOUNT) onLow();
    });
  }

  async sendFile(file: File, onProgress?: (percent: number) => void): Promise<void> {
    await this.waitForOpen();
    this.streamingStarted = true;
    if (this.usedTurn && file.size > TURN_FILE_SIZE_LIMIT) {
      throw new Error("Strict NAT/VPN detected: relayed transfers are capped at 50 MB.");
    }
    const channel = this.channel;
    if (!channel || channel.readyState !== "open") throw new Error("P2P data channel is not open.");
    const totalChunks = file.size === 0 ? 0 : Math.ceil(file.size / CHUNK_SIZE);
    channel.send(JSON.stringify({
      type: "file-meta",
      name: file.name,
      size: file.size,
      mime: file.type || "application/octet-stream",
      totalChunks,
      usedTurn: this.usedTurn,
    }));
    let offset = 0;
    let chunkIndex = 0;
    while (offset < file.size) {
      await this.waitForBufferLow();
      const plain = await file.slice(offset, Math.min(offset + CHUNK_SIZE, file.size)).arrayBuffer();
      const payload = this.callbacks.encryptChunk ? await this.callbacks.encryptChunk(plain) : plain;
      channel.send(payload);
      offset += plain.byteLength;
      chunkIndex += 1;
      const progress = Math.min(100, Math.round((chunkIndex / Math.max(1, totalChunks)) * 100));
      onProgress?.(progress);
      this.callbacks.onProgress?.(progress);
    }
    while (channel.bufferedAmount > 0) await sleep(25);
    if (channel.readyState === "open") channel.send(JSON.stringify({ type: "file-eof" }));
    await this.waitForFileAck();
    this.callbacks.onTransferComplete?.();
    this.close();
  }

  private waitForFileAck(): Promise<void> {
    const channel = this.channel;
    if (!channel || channel.readyState !== "open") return Promise.reject(new Error("P2P data channel is not open."));
    return new Promise<void>((resolve, reject) => {
      const finish = () => {
        if (this.fileAckFallbackTimer) clearTimeout(this.fileAckFallbackTimer);
        this.fileAckFallbackTimer = null;
        this.fileAckResolver = null;
        this.fileAckRejecter = null;
        resolve();
      };
      const beginFallback = () => {
        if (!this.fileAckFallbackTimer) this.fileAckFallbackTimer = setTimeout(finish, 5000);
      };
      const waitForBuffer = () => {
        if (channel.readyState !== "open") {
          reject(new Error("P2P data channel closed before the receiver acknowledged completion."));
        } else if (channel.bufferedAmount === 0) {
          beginFallback();
        } else {
          setTimeout(waitForBuffer, 25);
        }
      };
      this.fileAckResolver = finish;
      this.fileAckRejecter = reject;
      waitForBuffer();
    });
  }

  private async handleMessage(data: unknown): Promise<void> {
    if (typeof data === "string") {
      let packet: any;
      try {
        packet = JSON.parse(data);
      } catch {
        return;
      }
      if (packet.type === "file-response" && this.isSender) {
        const resolver = this.offerResolvers.get(packet.transferId);
        if (resolver) {
          this.offerResolvers.delete(packet.transferId);
          resolver(Boolean(packet.accepted));
        }
        return;
      }
      if (packet.type === "file-ack" && this.isSender) {
        this.fileAckResolver?.();
        return;
      }
      if (packet.type === "transfer-cancel") {
        this.callbacks.onError?.(packet.reason || "P2P transfer was cancelled by the peer.");
        this.close();
        return;
      }
      if (packet.type === "file-offer" && !this.isSender) {
        this.callbacks.onFileOffer?.(packet as P2PFileOffer);
        return;
      }
      if (packet.type === "file-meta" && !this.isSender) {
        this.metadata = {
          name: String(packet.name || "shared_file"),
          size: Number(packet.size || 0),
          mime: String(packet.mime || "application/octet-stream"),
          totalChunks: Number(packet.totalChunks || 0),
          usedTurn: Boolean(packet.usedTurn),
        };
        this.receivedBuffers = [];
        this.receivedBytes = 0;
        this.receivedChunks = 0;
        this.receiveCompletionStarted = false;
        this.streamingStarted = true;
        this.callbacks.onProgress?.(0);
        return;
      }
      if (packet.type === "file-eof" && !this.isSender) {
        await this.receiveQueue;
        this.finalizeReceivedFile();
      }
      return;
    }
    if (this.isSender || !this.metadata) return;
    let buffer: ArrayBuffer;
    if (data instanceof ArrayBuffer) buffer = data;
    else if (ArrayBuffer.isView(data)) buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    else if (typeof Blob !== "undefined" && data instanceof Blob) buffer = await data.arrayBuffer();
    else return;
    let plain: ArrayBuffer;
    try {
      plain = this.callbacks.decryptChunk ? await this.callbacks.decryptChunk(buffer) : buffer;
    } catch {
      this.reportError(NULLSTATE_DECRYPTION_FAILED_MESSAGE);
      this.close();
      return;
    }
    this.receivedBuffers.push(plain);
    this.receivedBytes += plain.byteLength;
    this.receivedChunks += 1;
    const progress = Math.min(
      99,
      Math.round(Math.max(
        (this.receivedBytes / Math.max(1, this.metadata.size)) * 100,
        (this.receivedChunks / Math.max(1, this.metadata.totalChunks)) * 100
      ))
    );
    this.callbacks.onProgress?.(progress);
    if (this.receivedBytes >= this.metadata.size) this.finalizeReceivedFile();
  }

  private finalizeReceivedFile(): void {
    if (!this.metadata) return;
    if (this.receiveCompletionStarted) return;
    if (this.receivedBytes !== this.metadata.size) {
      this.reportError(`Received incomplete file (${this.receivedBytes}/${this.metadata.size} bytes).`);
      this.close();
      return;
    }
    this.receiveCompletionStarted = true;
    const blob = new Blob(this.receivedBuffers, { type: this.metadata.mime });
    const url = URL.createObjectURL(blob);
    const file = new File([blob], this.metadata.name, { type: this.metadata.mime, lastModified: Date.now() });
    this.callbacks.onTransferComplete?.();
    this.callbacks.onProgress?.(100);
    this.callbacks.onFileComplete?.(file, url);
    if (this.channel?.readyState === "open") {
      try {
        this.channel.send(JSON.stringify({ type: "file-ack" }));
      } catch {}
    }
    this.receivedBuffers = [];
    this.metadata = null;
    this.receivedBytes = 0;
    this.receivedChunks = 0;
    setTimeout(() => this.close(), 250);
  }

  cancelTransfer(reason = "P2P transfer was cancelled."): void {
    if (this.channel?.readyState === "open") {
      try {
        this.channel.send(JSON.stringify({ type: "transfer-cancel", reason }));
      } catch {}
    }
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const resolve of this.offerResolvers.values()) resolve(false);
    this.offerResolvers.clear();
    if (this.fileAckFallbackTimer) clearTimeout(this.fileAckFallbackTimer);
    this.fileAckFallbackTimer = null;
    this.fileAckRejecter = null;
    this.fileAckResolver = null;
    this.receivedBuffers = [];
    this.metadata = null;
    closeQuietly(this.channel, this.pc);
    this.channel = null;
    void purgeSignal(this.transferId);
  }
}

async function createPeerConnection(iceServers: RTCIceServer[]): Promise<RTCPeerConnection> {
  return new RTCPeerConnection({ iceServers });
}

async function createSenderAttempt(
  transferId: string,
  iceServers: RTCIceServer[],
  callbacks: P2PTransferConfig
): Promise<TransferSession> {
  const pc = await createPeerConnection(iceServers);
  const session = new TransferSession(transferId, pc, true, iceServers.length > STUN_SERVERS.length, callbacks);
  try {
    session.attachChannel(pc.createDataChannel("phantom-p2p-file", { ordered: true }));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc);
    await postSignal(transferId, "offer", pc.localDescription || offer);
    const answer = await pollForDescription(transferId, "answer");
    await pc.setRemoteDescription(answer);
    await session.waitForOpen();
    return session;
  } catch (error) {
    session.close();
    throw error;
  }
}

export async function createSenderTransfer(
  transferId: string,
  callbacks: P2PTransferConfig = {}
): Promise<P2PTransferSession> {
  let isCompleted = false;
  const nullStateCrypto = await createNullStateChunkCrypto(transferId);
  const transferCallbacks: P2PTransferConfig = {
    ...callbacks,
    ...nullStateCrypto,
    onError: (message) => {
      if (!isCompleted) callbacks.onError?.(message);
    },
    onTransferComplete: () => {
      isCompleted = true;
      callbacks.onTransferComplete?.();
    },
  };
  try {
    return await createSenderAttempt(transferId, STUN_SERVERS, transferCallbacks);
  } catch (firstError) {
    await purgeSignal(transferId);
    let turnServers: RTCIceServer[];
    try {
      turnServers = await getTurnIceServers();
    } catch {
      throw firstError;
    }
    return createSenderAttempt(transferId, [...STUN_SERVERS, ...turnServers], transferCallbacks);
  }
}

async function createReceiverAttempt(
  transferId: string,
  offer: RTCSessionDescriptionInit,
  iceServers: RTCIceServer[],
  callbacks: P2PTransferConfig
): Promise<TransferSession> {
  const pc = await createPeerConnection(iceServers);
  const session = new TransferSession(transferId, pc, false, iceServers.length > STUN_SERVERS.length, callbacks);
  const channelPromise = new Promise<RTCDataChannel>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Data channel open timed out")), 10_000);
    pc.ondatachannel = (event) => {
      clearTimeout(timer);
      resolve(event.channel);
    };
  });
  try {
    await pc.setRemoteDescription(offer);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc);
    await postSignal(transferId, "answer", pc.localDescription || answer);
    const channel = await Promise.race([
      channelPromise,
      new Promise<RTCDataChannel>((_, reject) => {
        setTimeout(() => reject(new Error(P2P_NAT_BLOCKED_MESSAGE)), DATA_CHANNEL_TIMEOUT_MS);
      }),
    ]);
    session.attachChannel(channel);
    await session.waitForOpen();
    return session;
  } catch (error) {
    session.close();
    throw error;
  }
}

export async function acceptReceiverTransfer(
  transferId: string,
  callbacks: P2PTransferConfig = {},
  offer?: RTCSessionDescriptionInit
): Promise<P2PTransferSession> {
  let isCompleted = false;
  const nullStateCrypto = await createNullStateChunkCrypto(transferId);
  const transferCallbacks: P2PTransferConfig = {
    ...callbacks,
    ...nullStateCrypto,
    onError: (message) => {
      if (!isCompleted) callbacks.onError?.(message);
    },
    onTransferComplete: () => {
      isCompleted = true;
      callbacks.onTransferComplete?.();
    },
  };
  const incomingOffer = offer || (await pollForOffer(transferId));
  try {
    return await createReceiverAttempt(transferId, incomingOffer, STUN_SERVERS, transferCallbacks);
  } catch (firstError) {
    await purgeSignal(transferId);
    const turnServers = await getTurnIceServers();
    return createReceiverAttempt(transferId, incomingOffer, [...STUN_SERVERS, ...turnServers], transferCallbacks).catch(() => {
      throw firstError;
    });
  }
}
