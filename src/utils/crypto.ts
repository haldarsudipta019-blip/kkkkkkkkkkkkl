/**
 * Phantom Chat — Browser-Native Web Crypto & NullState Room Key Derivation
 *
 * Security model:
 * - Room secret (256-bit) is generated purely client-side via `crypto.getRandomValues`
 *   and stored strictly in the URL `#` fragment (`/room/${roomCode}#${secretKey}`).
 * - URL fragments are never sent in HTTP requests to Cloudflare or Firebase servers.
 * - NullState root & chain keys are deterministically derived via HKDF-SHA256 from
 *   the combination of the URL `#` secret key and the room code.
 */

export interface DerivedNullStateRoomKey {
  roomCode: string;
  rootKey: Uint8Array;
  sessionId: string;
  chainAtoB: Uint8Array;
  chainBtoA: Uint8Array;
  outerAtoB: Uint8Array;
  outerBtoA: Uint8Array;
}

export function toBase64url(arr: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < arr.length; i++) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64url(str: string): Uint8Array {
  let base64 = str.trim().replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

/**
 * Generates a cryptographically random 256-bit room secret encoded as URL-safe Base64.
 */
export function generateRoomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return toBase64url(bytes);
}

/**
 * Strips leading `#` from window.location.hash and filters out non-secret app hashes.
 */
export function normalizeHashKey(rawHash: string): string {
  const cleaned = String(rawHash || "").replace(/^#/, "").trim();
  if (!cleaned || cleaned.startsWith("room=") || cleaned === "v8x-99a2-tr") {
    return "";
  }
  return cleaned;
}

/**
 * Extracts a secret key (and optional room code) from a pasted secret key or full invite URL.
 */
export function extractSecretFromInput(rawInput: string): {
  secretKey: string;
  roomCode?: string;
} {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) {
    return { secretKey: "" };
  }

  let roomCode: string | undefined;
  let secretKey = trimmed;

  const roomMatch = trimmed.match(/\/room\/([0-9a-zA-Z]+)/i);
  if (roomMatch && roomMatch[1]) {
    roomCode = roomMatch[1].toUpperCase();
  }

  const hashIdx = trimmed.indexOf("#");
  if (hashIdx !== -1) {
    secretKey = normalizeHashKey(trimmed.slice(hashIdx));
  } else if (trimmed.includes("/room/") || /^https?:\/\//i.test(trimmed)) {
    // Full link without a hash fragment contains no secret key
    secretKey = "";
  } else {
    secretKey = normalizeHashKey(trimmed);
  }

  return { secretKey, roomCode };
}

function concatUint8(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

async function hkdfDeriveBytes(
  ikm: Uint8Array,
  salt: Uint8Array,
  infoLabel: string,
  byteLength: number = 32
): Promise<Uint8Array> {
  const rawKey = await crypto.subtle.importKey(
    "raw",
    ikm,
    "HKDF",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: new TextEncoder().encode(infoLabel),
    },
    rawKey,
    byteLength * 8
  );
  return new Uint8Array(bits);
}

/**
 * Derives the NullState root key, session ID, and directional chain/outer keys
 * deterministically from the URL `#` fragment `secretKey` combined with `roomCode`.
 */
export async function deriveRoomKey(
  roomCode: string,
  secretKey: string
): Promise<DerivedNullStateRoomKey> {
  const normalizedCode = String(roomCode || "").trim();
  const cleanCode =
    normalizedCode.toLowerCase() === "global-lobby"
      ? "global-lobby"
      : normalizedCode.toUpperCase();
  const cleanSecret = normalizeHashKey(secretKey);

  if (!cleanCode) {
    throw new Error("Room code is required for NullState key derivation.");
  }
  if (!cleanSecret) {
    throw new Error("URL # secret key is required for NullState key derivation.");
  }

  let secretBytes: Uint8Array;
  try {
    const decoded = fromBase64url(cleanSecret);
    secretBytes = decoded.length >= 16 ? decoded : new TextEncoder().encode(cleanSecret);
  } catch {
    secretBytes = new TextEncoder().encode(cleanSecret);
  }

  const encoder = new TextEncoder();
  const codeBytes = encoder.encode(cleanCode);
  const ikm = concatUint8(secretBytes, encoder.encode(":"), codeBytes);
  const saltDigest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`NullState/1:room-salt:${cleanCode}`)
  );
  const salt = new Uint8Array(saltDigest);

  const rootKey = await hkdfDeriveBytes(
    ikm,
    salt,
    `NullState/1:room-root:${cleanCode}`,
    32
  );
  const sessionIdBytes = await hkdfDeriveBytes(
    ikm,
    salt,
    `NullState/1:session-id:${cleanCode}`,
    16
  );
  const chainAtoB = await hkdfDeriveBytes(
    rootKey,
    salt,
    `NullState/1:chain-a-to-b:${cleanCode}`,
    32
  );
  const chainBtoA = await hkdfDeriveBytes(
    rootKey,
    salt,
    `NullState/1:chain-b-to-a:${cleanCode}`,
    32
  );
  const outerAtoB = await hkdfDeriveBytes(
    rootKey,
    salt,
    `NullState/1:outer-a-to-b:${cleanCode}`,
    32
  );
  const outerBtoA = await hkdfDeriveBytes(
    rootKey,
    salt,
    `NullState/1:outer-b-to-a:${cleanCode}`,
    32
  );

  return {
    roomCode: cleanCode,
    rootKey,
    sessionId: `ns_${toBase64url(sessionIdBytes)}`,
    chainAtoB,
    chainBtoA,
    outerAtoB,
    outerBtoA,
  };
}
