// ============================================================================
// CustomCrypto — Simple wrapper around your 4-phase CryptoCore
//
// Provides the same function signatures as the old src/utils/crypto.ts
// (deriveRoomKey, encryptPayload, decryptPayload) but uses your custom
// 4-phase encryption (HKDF key derivation + AES-256-GCM / ChaCha20-Poly1305)
// instead of the previous PBKDF2 + AES-GCM scheme.
// ============================================================================

import {
  hkdf,
  str2ab,
  ab2str,
  randomBytes,
  AAD_TEXT,
  AAD_FILE,
  RATCHET_KEY_LEN,
  GCM_IV_LEN,
  GCM_TAG_LEN,
  CHACHA_NONCE_LEN,
  concatBuffers,
  uint64BE,
  readUint64BE,
} from "./cryptoCore";

// ---------- Room key derivation (replaces deriveRoomKey) ----------

const ROOM_KEY_INFO = new TextEncoder().encode("phantom-room-key-v1");
const roomSessionCache = new Map<string, {
  rootKey: Uint8Array;
  chainKey: Uint8Array;
  messageNumber: number;
}>();

async function getRoomSession(roomId: string) {
  if (roomSessionCache.has(roomId)) {
    return roomSessionCache.get(roomId)!;
  }
  const rootKey = await hkdf(
    new Uint8Array(0),
    str2ab(roomId),
    ROOM_KEY_INFO,
    RATCHET_KEY_LEN
  );
  const chainKey = await hkdf(
    rootKey,
    str2ab(roomId),
    new TextEncoder().encode("phantom-chain-v1"),
    RATCHET_KEY_LEN
  );
  const session = { rootKey, chainKey, messageNumber: 0 };
  roomSessionCache.set(roomId, session);
  return session;
}

/**
 * Derive a room encryption key from a room ID.
 * Returns an opaque object used by encryptPayload/decryptPayload.
 */
export type RoomKey = {
  rootKey: Uint8Array;
  chainKey: Uint8Array;
  messageNumber: number;
};

export async function deriveRoomKey(roomId: string): Promise<RoomKey> {
  return getRoomSession(roomId);
}

// ---------- Encrypt / Decrypt (replaces encryptPayload / decryptPayload) ----------

function base64ToUint8(base64: string): Uint8Array {
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

function uint8ToBase64(arr: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

/**
 * Encrypt plaintext (string) using the custom 4-phase hybrid crypto.
 * Returns { ciphertext: string (base64), iv: string (base64), isEncrypted: true }.
 */
export async function encryptPayload(
  plaintext: string,
  key: { rootKey: Uint8Array; chainKey: Uint8Array; messageNumber: number }
): Promise<{ ciphertext: string; iv: string; isEncrypted: boolean }> {
  const session: any = key;
  const data = str2ab(plaintext);

  // Derive per-message key from chain (forward secrecy)
  const messageKey = await hkdf(
    session.chainKey,
    new Uint8Array(0),
    new TextEncoder().encode("4-phase-message-key"),
    RATCHET_KEY_LEN
  );
  const nextChainKey = await hkdf(
    session.chainKey,
    messageKey,
    new TextEncoder().encode("4-phase-message-key"),
    RATCHET_KEY_LEN
  );
  const nonce = await randomBytes(CHACHA_NONCE_LEN);

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    messageKey,
    { name: "CHACHA20-POLY1305" },
    false,
    ["encrypt"]
  );
  const enc = await crypto.subtle.encrypt(
    { name: "CHACHA20-POLY1305", iv: nonce, additionalData: AAD_TEXT },
    cryptoKey,
    data
  );
  const encArr = new Uint8Array(enc);
  const ciphertext = encArr.slice(0, encArr.length - GCM_TAG_LEN);
  const tag = encArr.slice(encArr.length - GCM_TAG_LEN);

  // Rotate chain key
  session.chainKey = nextChainKey;
  session.messageNumber += 1;

  // Wire format: [messageNumber:8][nonce:12][ciphertext][tag:16]
  const wire = concatBuffers(
    uint64BE(session.messageNumber - 1),
    nonce,
    ciphertext,
    tag
  );

  return {
    ciphertext: uint8ToBase64(wire),
    iv: uint8ToBase64(nonce),
    isEncrypted: true,
  };
}

/**
 * Decrypt ciphertext (string, base64) using the custom 4-phase hybrid crypto.
 * Returns plaintext string.
 */
export async function decryptPayload(
  ciphertextBase64: string,
  ivBase64: string,
  key: { rootKey: Uint8Array; chainKey: Uint8Array; messageNumber: number }
): Promise<string> {
  const session: any = key;
  const wire = base64ToUint8(ciphertextBase64);

  const messageNumber = readUint64BE(wire.subarray(0, 8));
  const nonce = wire.subarray(8, 8 + CHACHA_NONCE_LEN);
  const tag = wire.subarray(wire.length - GCM_TAG_LEN);
  const ciphertext = wire.subarray(8 + CHACHA_NONCE_LEN, wire.length - GCM_TAG_LEN);

  // Derive message key by advancing chain to messageNumber
  let chainKey = session.chainKey;
  // Note: in this simple wrapper, we derive keys sequentially.
  // For out-of-order messages this is approximate; the full double-ratchet
  // in cryptoCore.ts handles skipped-message keys properly.
  let derivedKey: Uint8Array | null = null;
  for (let i = session.messageNumber; i <= messageNumber; i += 1) {
    derivedKey = await hkdf(
      chainKey,
      new Uint8Array(0),
      new TextEncoder().encode("4-phase-message-key"),
      RATCHET_KEY_LEN
    );
    if (i === messageNumber) break;
    chainKey = await hkdf(
      chainKey,
      derivedKey,
      new TextEncoder().encode("4-phase-message-key"),
      RATCHET_KEY_LEN
    );
  }
  const messageKey = derivedKey!;

  const ciphertextWithTag = concatBuffers(ciphertext, tag);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    messageKey,
    { name: "CHACHA20-POLY1305" },
    false,
    ["decrypt"]
  );
  const dec = await crypto.subtle.decrypt(
    { name: "CHACHA20-POLY1305", iv: nonce, additionalData: AAD_TEXT },
    cryptoKey,
    ciphertextWithTag
  );

  // Advance session state
  session.chainKey = await hkdf(
    chainKey,
    messageKey,
    new TextEncoder().encode("4-phase-message-key"),
    RATCHET_KEY_LEN
  );
  session.messageNumber = messageNumber + 1;

  return ab2str(new Uint8Array(dec));
}

// ---------- File / media encryption ----------

/**
 * Encrypt a file's bytes (Uint8Array) using AES-256-GCM.
 * Returns base64-encoded wire format.
 */
export async function encryptFileBytes(
  data: Uint8Array,
  key: { rootKey: Uint8Array; chainKey: Uint8Array; messageNumber: number }
): Promise<{ ciphertext: string; iv: string; isEncrypted: boolean }> {
  const session: any = key;
  const messageKey = await hkdf(
    session.chainKey,
    new Uint8Array(0),
    new TextEncoder().encode("4-phase-message-key"),
    RATCHET_KEY_LEN
  );
  const nextChainKey = await hkdf(
    session.chainKey,
    messageKey,
    new TextEncoder().encode("4-phase-message-key"),
    RATCHET_KEY_LEN
  );
  const nonce = await randomBytes(GCM_IV_LEN);

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    messageKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );
  const enc = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: AAD_FILE },
    cryptoKey,
    data
  );
  const encArr = new Uint8Array(enc);
  const ciphertext = encArr.slice(0, encArr.length - GCM_TAG_LEN);
  const tag = encArr.slice(encArr.length - GCM_TAG_LEN);

  session.chainKey = nextChainKey;
  session.messageNumber += 1;

  const wire = concatBuffers(
    uint64BE(session.messageNumber - 1),
    nonce,
    ciphertext,
    tag
  );

  return {
    ciphertext: uint8ToBase64(wire),
    iv: uint8ToBase64(nonce),
    isEncrypted: true,
  };
}

/**
 * Decrypt file bytes.
 */
export async function decryptFileBytes(
  ciphertextBase64: string,
  ivBase64: string,
  key: { rootKey: Uint8Array; chainKey: Uint8Array; messageNumber: number }
): Promise<Uint8Array> {
  const session: any = key;
  const wire = base64ToUint8(ciphertextBase64);

  const messageNumber = readUint64BE(wire.subarray(0, 8));
  const nonce = wire.subarray(8, 8 + GCM_IV_LEN);
  const tag = wire.subarray(wire.length - GCM_TAG_LEN);
  const ciphertext = wire.subarray(8 + GCM_IV_LEN, wire.length - GCM_TAG_LEN);

  let chainKey = session.chainKey;
  let derivedKey: Uint8Array | null = null;
  for (let i = session.messageNumber; i <= messageNumber; i += 1) {
    derivedKey = await hkdf(
      chainKey,
      new Uint8Array(0),
      new TextEncoder().encode("4-phase-message-key"),
      RATCHET_KEY_LEN
    );
    if (i === messageNumber) break;
    chainKey = await hkdf(
      chainKey,
      derivedKey,
      new TextEncoder().encode("4-phase-message-key"),
      RATCHET_KEY_LEN
    );
  }
  const messageKey = derivedKey!;

  const ciphertextWithTag = concatBuffers(ciphertext, tag);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    messageKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
  const dec = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, additionalData: AAD_FILE },
    cryptoKey,
    ciphertextWithTag
  );

  session.chainKey = await hkdf(
    chainKey,
    messageKey,
    new TextEncoder().encode("4-phase-message-key"),
    RATCHET_KEY_LEN
  );
  session.messageNumber = messageNumber + 1;

  return new Uint8Array(dec);
}
