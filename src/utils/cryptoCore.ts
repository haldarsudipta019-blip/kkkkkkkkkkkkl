// ============================================================================
// CryptoCore — Browser build of your custom 4-Phase Encryption Architecture
//
// Adapted from CryptoCore.js (Node) to Web Crypto API for PhantomChat.
// Phases:
//   1. Handshake: ECDH key exchange + RSA-4096 device signatures
//   2. Tunnel:    HMAC-SHA256 packet authentication
//   3. Hybrid:    ChaCha20-Poly1305 (text) / AES-256-GCM (files)
//   4. Mutation:  Signal-style Double Ratchet (HKDF) per-message key rotation
// ============================================================================

export const ECDH_CURVE = "prime256v1";
export const RSA_MODULUS_BITS = 4096;
export const RSA_PUBLIC_EXPONENT = 65537;
export const HKDF_DIGEST = "SHA-256";
export const HMAC_DIGEST = "SHA-256";
export const RATCHET_KEY_LEN = 32;
export const MESSAGE_NUM_LEN = 8;
export const CHACHA_NONCE_LEN = 12;
export const GCM_IV_LEN = 12;
export const GCM_TAG_LEN = 16;

export const ROOT_INFO = new TextEncoder().encode("4-phase-root-key");
export const CHAIN_A_TO_B_INFO = new TextEncoder().encode("4-phase-chain-A-to-B");
export const CHAIN_B_TO_A_INFO = new TextEncoder().encode("4-phase-chain-B-to-A");
export const MESSAGE_KEY_INFO = new TextEncoder().encode("4-phase-message-key");
export const ROOT_RATCHET_INFO = new TextEncoder().encode("4-phase-root-ratchet");
export const AAD_TEXT = new TextEncoder().encode("4-phase-text");
export const AAD_FILE = new TextEncoder().encode("4-phase-file");

// ---------- Primitive helpers ----------

function ab2hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hex2ab(hex: string): Uint8Array {
  const len = hex.length;
  const arr = new Uint8Array(len / 2);
  for (let i = 0; i < len; i += 2) {
    arr[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return arr;
}

export function str2ab(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

export function ab2str(buf: ArrayBuffer | Uint8Array): string {
  return new TextDecoder().decode(buf);
}

export async function randomBytes(n: number): Promise<Uint8Array> {
  const arr = new Uint8Array(n);
  crypto.getRandomValues(arr);
  return arr;
}

export async function sha256(data: Uint8Array | string): Promise<Uint8Array> {
  const buf = typeof data === "string" ? str2ab(data) : data;
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return new Uint8Array(hash);
}

export async function hkdfExtract(salt: Uint8Array, ikm: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    salt,
    { name: "HMAC", hash: HKDF_DIGEST },
    false,
    ["sign"]
  );
}

export async function hkdfExpand(
  prkKey: CryptoKey,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const derivations: Uint8Array[] = [];
  let counter = 1;
  let t = new Uint8Array(0);
  while (derivations.length * 32 < length) {
    const hmac = await crypto.subtle.sign(
      { name: "HMAC" },
      prkKey,
      concatBuffers(t, info, new Uint8Array([counter]))
    );
    t = new Uint8Array(hmac);
    derivations.push(t);
    counter += 1;
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const d of derivations) {
    out.set(d, offset);
    offset += d.length;
    if (offset >= length) break;
  }
  return out.slice(0, length);
}

export async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const prkKey = await hkdfExtract(salt, ikm);
  return hkdfExpand(prkKey, info, length);
}

export function concatBuffers(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function uint64BE(num: number): Uint8Array {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  const high = Math.floor(num / 0x100000000);
  const low = num >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);
  return new Uint8Array(buf);
}

export function readUint64BE(buf: Uint8Array): number {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const high = view.getUint32(0, false);
  const low = view.getUint32(4, false);
  return high * 0x100000000 + low;
}

export function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// ---------- Phase 1: Handshake ----------

export interface DeviceKeys {
  devicePublicKeyDer: Uint8Array;
  devicePrivateKey: CryptoKey;
}

export interface CryptoSession {
  role: "A" | "B";
  rootKey: Uint8Array;
  sendingChainKey: Uint8Array;
  receivingChainKey: Uint8Array;
  messageNumber: number;
  previousRootKey: Uint8Array | null;
  dhRatchetPrivate: CryptoKey;
  dhRatchetPublic: Uint8Array;
  remoteDHRatchetPublic: Uint8Array;
  skippedMessageKeys: Map<number, { key: Uint8Array; chainKey: Uint8Array }>;
  devicePublicKeyDer: Uint8Array;
  devicePrivateKey: CryptoKey;
  peerDevicePublicKeyDer: Uint8Array;
}

export function createClient(name: string): { name: string } & DeviceKeys {
  throw new Error(
    "createClient is async; use createClientAsync instead (RSA-4096 keygen is async in browser)"
  );
}

export async function createClientAsync(name: string): Promise<{
  name: string;
  devicePublicKeyDer: Uint8Array;
  devicePrivateKey: CryptoKey;
}> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: RSA_MODULUS_BITS,
      publicExponent: new Uint8Array([RSA_PUBLIC_EXPONENT]),
      hash: HKDF_DIGEST,
    },
    true,
    ["sign", "verify"]
  );

  const spki = await crypto.subtle.exportKey("spki", keyPair.publicKey);
  return {
    name,
    devicePublicKeyDer: new Uint8Array(spki),
    devicePrivateKey: keyPair.privateKey,
  };
}

async function signDevice(
  publicKeyDer: Uint8Array,
  privateKey: CryptoKey
): Promise<Uint8Array> {
  const sig = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5", saltLength: 32 },
    privateKey,
    publicKeyDer
  );
  return new Uint8Array(sig);
}

async function verifyDeviceSignature(
  publicKeyDer: Uint8Array,
  signature: Uint8Array,
  claimedPublicKeyDer: Uint8Array
): Promise<boolean> {
  const pubKey = await crypto.subtle.importKey(
    "spki",
    publicKeyDer,
    { name: "RSASSA-PKCS1-v1_5", hash: HKDF_DIGEST },
    true,
    ["verify"]
  );
  return crypto.subtle.verify(
    { name: "RSASSA-PKCS1-v1_5", saltLength: 32 },
    pubKey,
    signature,
    claimedPublicKeyDer
  );
}

async function generateDHRatchetPair(): Promise<{
  privateKey: CryptoKey;
  publicKey: Uint8Array;
}> {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    ["deriveBits"]
  );
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  return { privateKey: pair.privateKey, publicKey: new Uint8Array(raw) };
}

async function deriveRootAndChains(
  rootKey: Uint8Array,
  dhSecret: Uint8Array
): Promise<{
  newRootKey: Uint8Array;
  chainAtoB: Uint8Array;
  chainBtoA: Uint8Array;
}> {
  const rootInput = concatBuffers(rootKey, dhSecret);
  const newRootKey = await hkdf(new Uint8Array(0), rootInput, ROOT_RATCHET_INFO, RATCHET_KEY_LEN);
  const chainAtoB = await hkdf(newRootKey, dhSecret, CHAIN_A_TO_B_INFO, RATCHET_KEY_LEN);
  const chainBtoA = await hkdf(newRootKey, dhSecret, CHAIN_B_TO_A_INFO, RATCHET_KEY_LEN);
  return { newRootKey, chainAtoB, chainBtoA };
}

export async function performHandshake(
  clientA: { devicePublicKeyDer: Uint8Array; devicePrivateKey: CryptoKey },
  clientB: { devicePublicKeyDer: Uint8Array; devicePrivateKey: CryptoKey }
): Promise<{ sessionA: CryptoSession; sessionB: CryptoSession; sharedSecret: Uint8Array }> {
  const ecdhA = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    ["deriveBits"]
  );
  const ecdhB = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    ["deriveBits"]
  );

  const rawA = await crypto.subtle.exportKey("raw", ecdhA.publicKey);
  const rawB = await crypto.subtle.exportKey("raw", ecdhB.publicKey);
  const pubA = new Uint8Array(rawA);
  const pubB = new Uint8Array(rawB);

  const sigA = await signDevice(pubA, clientA.devicePrivateKey);
  const sigB = await signDevice(pubB, clientB.devicePrivateKey);

  const validA = await verifyDeviceSignature(
    clientA.devicePublicKeyDer, sigA, pubA
  );
  const validB = await verifyDeviceSignature(
    clientB.devicePublicKeyDer, sigB, pubB
  );
  if (!validA || !validB) {
    throw new Error("Handshake failed: RSA device signature verification rejected");
  }

  const secretA = await crypto.subtle.deriveBits(
    { name: "ECDH", public: ecdhB.publicKey },
    ecdhA.privateKey,
    256
  );
  const secretB = await crypto.subtle.deriveBits(
    { name: "ECDH", public: ecdhA.publicKey },
    ecdhB.privateKey,
    256
  );
  const sharedSecret = new Uint8Array(secretA);
  if (!uint8ArraysEqual(sharedSecret, new Uint8Array(secretB))) {
    throw new Error("Handshake failed: ECDH shared secrets do not match");
  }

  const rootKey = await hkdf(new Uint8Array(0), sharedSecret, ROOT_INFO, RATCHET_KEY_LEN);
  const chainAtoB = await hkdf(rootKey, sharedSecret, CHAIN_A_TO_B_INFO, RATCHET_KEY_LEN);
  const chainBtoA = await hkdf(rootKey, sharedSecret, CHAIN_B_TO_A_INFO, RATCHET_KEY_LEN);

  const dhRatchetA = await generateDHRatchetPair();
  const dhRatchetB = await generateDHRatchetPair();

  const sessionA: CryptoSession = {
    role: "A",
    rootKey,
    sendingChainKey: chainAtoB,
    receivingChainKey: chainBtoA,
    messageNumber: 0,
    previousRootKey: null,
    dhRatchetPrivate: dhRatchetA.privateKey,
    dhRatchetPublic: dhRatchetA.publicKey,
    remoteDHRatchetPublic: dhRatchetB.publicKey,
    skippedMessageKeys: new Map(),
    devicePublicKeyDer: clientA.devicePublicKeyDer,
    devicePrivateKey: clientA.devicePrivateKey,
    peerDevicePublicKeyDer: clientB.devicePublicKeyDer,
  };

  const sessionB: CryptoSession = {
    role: "B",
    rootKey,
    sendingChainKey: chainBtoA,
    receivingChainKey: chainAtoB,
    messageNumber: 0,
    previousRootKey: null,
    dhRatchetPrivate: dhRatchetB.privateKey,
    dhRatchetPublic: dhRatchetB.publicKey,
    remoteDHRatchetPublic: dhRatchetA.publicKey,
    skippedMessageKeys: new Map(),
    devicePublicKeyDer: clientB.devicePublicKeyDer,
    devicePrivateKey: clientB.devicePrivateKey,
    peerDevicePublicKeyDer: clientA.devicePublicKeyDer,
  };

  return { sessionA, sessionB, sharedSecret };
}

// ---------- Phase 2: Tunnel ----------

export interface TunnelPacket {
  header: Uint8Array;
  payload: Uint8Array;
  mac: Uint8Array;
}

export async function buildTunnelPacket(
  session: CryptoSession,
  payload: Uint8Array,
  sequenceNumber: number
): Promise<TunnelPacket> {
  const header = uint64BE(sequenceNumber);
  const key = await crypto.subtle.importKey(
    "raw",
    session.rootKey,
    { name: "HMAC", hash: HMAC_DIGEST },
    false,
    ["sign"]
  );
  const macBuf = await crypto.subtle.sign(
    { name: "HMAC" },
    key,
    concatBuffers(header, payload)
  );
  return { header, payload, mac: new Uint8Array(macBuf) };
}

export async function verifyTunnelPacket(
  session: CryptoSession,
  packet: TunnelPacket
): Promise<{ sequenceNumber: number; payload: Uint8Array }> {
  const key = await crypto.subtle.importKey(
    "raw",
    session.rootKey,
    { name: "HMAC", hash: HMAC_DIGEST },
    false,
    ["verify"]
  );
  const expected = await crypto.subtle.sign(
    { name: "HMAC" },
    key,
    concatBuffers(packet.header, packet.payload)
  );
  if (!timingSafeEqual(packet.mac, new Uint8Array(expected))) {
    throw new Error("Tunnel packet authentication failed: HMAC mismatch");
  }
  return { sequenceNumber: readUint64BE(packet.header), payload: packet.payload };
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

// ---------- Phase 3: Hybrid Payload ----------

export interface PayloadEnvelope {
  messageNumber: number;
  isFile: boolean;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  tag: Uint8Array;
  aad: Uint8Array;
}

export async function encryptPayload(
  session: CryptoSession,
  data: Uint8Array,
  isFile: boolean
): Promise<PayloadEnvelope> {
  const messageNumber = session.messageNumber;

  const messageKey = await hkdf(
    session.sendingChainKey,
    new Uint8Array(0),
    MESSAGE_KEY_INFO,
    RATCHET_KEY_LEN
  );
  const nextChainKey = await hkdf(
    session.sendingChainKey,
    messageKey,
    MESSAGE_KEY_INFO,
    RATCHET_KEY_LEN
  );
  const nonce = await randomBytes(isFile ? GCM_IV_LEN : CHACHA_NONCE_LEN);
  const headerAad = isFile ? AAD_FILE : AAD_TEXT;

  let ciphertext: Uint8Array;
  let tag: Uint8Array;

  if (isFile) {
    const key = await crypto.subtle.importKey(
      "raw",
      messageKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"]
    );
    const enc = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: headerAad },
      key,
      data
    );
    // Web Crypto returns ciphertext||tag concatenated
    const encArr = new Uint8Array(enc);
    ciphertext = encArr.slice(0, encArr.length - GCM_TAG_LEN);
    tag = encArr.slice(encArr.length - GCM_TAG_LEN);
  } else {
    const key = await crypto.subtle.importKey(
      "raw",
      messageKey,
      { name: "CHACHA20-POLY1305" },
      false,
      ["encrypt"]
    );
    const enc = await crypto.subtle.encrypt(
      { name: "CHACHA20-POLY1305", iv: nonce, additionalData: headerAad },
      key,
      data
    );
    const encArr = new Uint8Array(enc);
    ciphertext = encArr.slice(0, encArr.length - GCM_TAG_LEN);
    tag = encArr.slice(encArr.length - GCM_TAG_LEN);
  }

  // Permanent chain-key rotation (forward secrecy)
  session.sendingChainKey = nextChainKey;
  session.messageNumber += 1;

  return { messageNumber, isFile, nonce, ciphertext, tag, aad: headerAad };
}

export async function decryptPayload(
  session: CryptoSession,
  envelope: PayloadEnvelope
): Promise<{ plaintext: Uint8Array; messageNumber: number }> {
  const { messageNumber, isFile, nonce, ciphertext, tag, aad } = envelope;

  let messageKey: Uint8Array;

  const skippedKey = session.skippedMessageKeys.get(messageNumber);
  if (skippedKey) {
    messageKey = skippedKey.key;
    session.skippedMessageKeys.delete(messageNumber);
  } else if (messageNumber >= session.messageNumber) {
    let chainKey = session.receivingChainKey;
    for (let i = session.messageNumber; i < messageNumber; i += 1) {
      const mk = await hkdf(chainKey, new Uint8Array(0), MESSAGE_KEY_INFO, RATCHET_KEY_LEN);
      const nck = await hkdf(chainKey, mk, MESSAGE_KEY_INFO, RATCHET_KEY_LEN);
      if (i + 1 < messageNumber) {
        session.skippedMessageKeys.set(i + 1, { key: mk, chainKey: nck });
      }
      chainKey = nck;
    }
    messageKey = await hkdf(
      chainKey,
      new Uint8Array(0),
      MESSAGE_KEY_INFO,
      RATCHET_KEY_LEN
    );
    const nextChainKey = await hkdf(
      chainKey,
      messageKey,
      MESSAGE_KEY_INFO,
      RATCHET_KEY_LEN
    );
    session.receivingChainKey = nextChainKey;
    session.messageNumber = messageNumber + 1;
  } else {
    throw new Error("Decrypt failed: replayed or unknown message number");
  }

  let plaintext: Uint8Array;
  const key = await crypto.subtle.importKey(
    "raw",
    messageKey,
    isFile ? { name: "AES-GCM", length: 256 } : { name: "CHACHA20-POLY1305" },
    false,
    ["decrypt"]
  );

  // For AES-GCM, Web Crypto expects ciphertext||tag concatenated
  const ciphertextWithTag = isFile
    ? concatBuffers(ciphertext, tag)
    : concatBuffers(ciphertext, tag);

  const dec = await crypto.subtle.decrypt(
    { name: isFile ? "AES-GCM" : "CHACHA20-POLY1305", iv: nonce, additionalData: aad },
    key,
    ciphertextWithTag
  );
  plaintext = new Uint8Array(dec);

  return { plaintext, messageNumber };
}

// ---------- Phase 4: Mutation / Double Ratchet ----------

export async function ratchetDHSenderStep(session: CryptoSession): Promise<Uint8Array> {
  const newPair = await generateDHRatchetPair();
  const privateKeyRaw = new Uint8Array(
    await crypto.subtle.exportKey("raw", newPair.privateKey)
  );
  const ecdhKey = await crypto.subtle.importKey(
    "raw",
    privateKeyRaw,
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    ["deriveBits"]
  );
  const remotePub = await crypto.subtle.importKey(
    "raw",
    session.remoteDHRatchetPublic,
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    []
  );
  const dhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: remotePub }, ecdhKey, 256)
  );

  const derived = await deriveRootAndChains(session.rootKey, dhSecret);

  session.previousRootKey = session.rootKey;
  session.rootKey = derived.newRootKey;
  if (session.role === "A") {
    session.sendingChainKey = derived.chainAtoB;
    session.receivingChainKey = derived.chainBtoA;
  } else {
    session.sendingChainKey = derived.chainBtoA;
    session.receivingChainKey = derived.chainAtoB;
  }
  session.messageNumber = 0;
  session.dhRatchetPrivate = newPair.privateKey;
  session.dhRatchetPublic = newPair.publicKey;
  session.remoteDHRatchetPublic = newPair.publicKey;
  session.skippedMessageKeys.clear();

  return newPair.publicKey;
}

export async function ratchetDHReceiverStep(
  session: CryptoSession,
  senderNewDHPublicKey: Uint8Array
): Promise<void> {
  const privateKeyRaw = new Uint8Array(
    await crypto.subtle.exportKey("raw", session.dhRatchetPrivate)
  );
  const ecdhKey = await crypto.subtle.importKey(
    "raw",
    privateKeyRaw,
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    ["deriveBits"]
  );
  const remotePub = await crypto.subtle.importKey(
    "raw",
    senderNewDHPublicKey,
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    []
  );
  const dhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: remotePub }, ecdhKey, 256)
  );

  const derived = await deriveRootAndChains(session.rootKey, dhSecret);

  session.rootKey = derived.newRootKey;
  if (session.role === "A") {
    session.sendingChainKey = derived.chainAtoB;
    session.receivingChainKey = derived.chainBtoA;
  } else {
    session.sendingChainKey = derived.chainBtoA;
    session.receivingChainKey = derived.chainAtoB;
  }
  session.messageNumber = 0;
  session.remoteDHRatchetPublic = senderNewDHPublicKey;
  session.skippedMessageKeys.clear();
}

// ---------- Serialization helpers ----------

export function serializeEnvelope(envelope: PayloadEnvelope): Uint8Array {
  const messageNumBuf = uint64BE(envelope.messageNumber);
  return concatBuffers(
    messageNumBuf,
    envelope.nonce,
    envelope.ciphertext,
    envelope.tag
  );
}

export function deserializeEnvelope(buffer: Uint8Array): PayloadEnvelope {
  const messageNumber = readUint64BE(buffer.subarray(0, MESSAGE_NUM_LEN));
  const nonce = buffer.subarray(MESSAGE_NUM_LEN, MESSAGE_NUM_LEN + GCM_IV_LEN);
  const tag = buffer.subarray(buffer.length - GCM_TAG_LEN);
  const ciphertext = buffer.subarray(
    MESSAGE_NUM_LEN + GCM_IV_LEN,
    buffer.length - GCM_TAG_LEN
  );
  return {
    messageNumber,
    isFile: true,
    nonce,
    ciphertext,
    tag,
    aad: AAD_FILE,
  };
}
