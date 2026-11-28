/**
 * NullState Protocol v1 — Packet Encrypt/Decrypt
 *
 * Encrypts and decrypts authenticated packets using per-message derived keys,
 * AEAD (ChaCha20-Poly1305 for text, AES-256-GCM for files), and an outer
 * HMAC-SHA256 MAC over all routing metadata.
 */

import {
  SUITE_TEXT,
  SUITE_FILE,
  TAG_LEN,
  NONCE_LEN,
} from './constants';
import {
  deriveMessageMaterial,
  deriveNextChainKey,
} from './keys-derivation';
import {
  buildAAD,
  buildOuterMacInput,
  validatePacket,
  serializeWirePacket,
  deserializeWirePacket,
  NullStatePacket,
  NullStateHeader,
} from './packet';
import { wipe, constantTimeEqual, toBytes, concatBuffers, toBase64url } from './helpers';

/** Import key for AEAD operations */
async function importAeadKey(
  keyMaterial: Uint8Array,
  suite: string
): Promise<CryptoKey> {
  const algorithm = suite === SUITE_FILE ? 'AES-GCM' : 'CHACHA20-POLY1305';
  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: algorithm, length: suite === SUITE_FILE ? 256 : undefined },
    false,
    ['encrypt', 'decrypt']
  );
}

/** Compute outer HMAC-SHA256 */
async function computeOuterMac(
  outerKey: Uint8Array,
  data: Uint8Array
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    toBytes(outerKey),
    { name: 'HMAC', hash: { name: 'SHA-256' } },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, toBytes(data));
  return new Uint8Array(sig);
}

/** Verify outer HMAC-SHA256 in constant time */
async function verifyOuterMac(
  outerKey: Uint8Array,
  data: Uint8Array,
  expected: Uint8Array
): Promise<boolean> {
  const actual = await computeOuterMac(outerKey, data);
  return constantTimeEqual(actual, expected);
}

/** Encrypt a plaintext into a NullStatePacket */
export async function encryptPacket(
  session: any,
  plaintext: string | Uint8Array,
  options?: {
    isFile?: boolean;
    contentType?: string;
    dhRatchetPubKey?: Uint8Array;
  }
): Promise<{ packet: NullStatePacket; wirePacket: any }> {
  const isFile = options?.isFile === true;
  const suite = isFile ? SUITE_FILE : SUITE_TEXT;
  const contentType = options?.contentType || (isFile ? 'application/octet-stream' : 'text/plain; charset=utf-8');

  const data = typeof plaintext === 'string' ? new TextEncoder().encode(plaintext) : new Uint8Array(plaintext);

  const messageNumber = session.sendNumber;
  const direction = session.role === 'A' ? 'A->B' : 'B->A';
  const isChainA = direction === 'A->B';
  const activeChain = isChainA ? (session.chainA || session.sendChain) : (session.chainB || session.sendChain);

  // Derive per-message key material from active directional chain
  const material = await deriveMessageMaterial(
    activeChain,
    messageNumber,
    suite,
    direction
  );

  const header: NullStateHeader = {
    version: 'NullState/1',
    sessionId: session.sessionId,
    direction,
    messageNumber: String(messageNumber),
    ratchetEpoch: session.ratchetEpoch,
    cipherSuite: suite,
    contentType,
    dhRatchetPubKey: options?.dhRatchetPubKey ? toBase64url(options.dhRatchetPubKey) : undefined,
  };

  const aad = buildAAD(header);
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN));

  // AEAD encrypt
  const aeadKey = await importAeadKey(material.messageKey, suite);
  const cipherWithTag = await crypto.subtle.encrypt(
    { name: suite === SUITE_FILE ? 'AES-GCM' : 'CHACHA20-POLY1305', iv: nonce, additionalData: aad },
    aeadKey,
    data
  );
  const full = new Uint8Array(cipherWithTag);
  const ciphertext = full.slice(0, full.length - TAG_LEN);
  const tag = full.slice(full.length - TAG_LEN);

  // Outer MAC over header||nonce||ciphertext||tag
  const outerInput = buildOuterMacInput(header, nonce, ciphertext, tag);
  const outerMac = await computeOuterMac(material.outerKey, outerInput);

  const packet: NullStatePacket = {
    header,
    nonce,
    ciphertext,
    tag,
    outerMac,
  };

  // Advance directional chain
  if (isChainA && session.chainA) {
    session.chainA = material.nextChainKey;
    session.chainANumber = (session.chainANumber || 0n) + 1n;
  } else if (!isChainA && session.chainB) {
    session.chainB = material.nextChainKey;
    session.chainBNumber = (session.chainBNumber || 0n) + 1n;
  }
  session.sendChain = material.nextChainKey;
  session.sendNumber += 1n;

  // Wipe ephemeral key material
  wipe(material.messageKey);
  wipe(material.outerKey);

  const wirePacket = serializeWirePacket(packet);
  return { packet, wirePacket };
}

/** Decrypt a NullStatePacket and return plaintext */
export async function decryptPacket(
  session: any,
  wirePacket: any
): Promise<{ plaintext: Uint8Array; header: NullStateHeader; isFile: boolean; messageNumber: bigint }> {
  const packet = deserializeWirePacket(wirePacket);

  // Validate packet structure
  const validation = validatePacket(packet);
  if (!validation.valid) {
    throw new Error(`Packet validation failed: ${validation.error}`);
  }

  const { header } = packet;

  // Verify session binding
  if (header.sessionId !== session.sessionId) {
    throw new Error('Session ID mismatch');
  }

  // Verify cipher suite
  if (header.cipherSuite !== SUITE_TEXT && header.cipherSuite !== SUITE_FILE) {
    throw new Error(`Unsupported cipher suite: ${header.cipherSuite}`);
  }

  const direction = header.direction || (session.role === 'A' ? 'B->A' : 'A->B');
  const number = BigInt(header.messageNumber);

  // Select target chain for this direction (A->B uses chainA, B->A uses chainB)
  const isChainA = direction === 'A->B';
  let currentChain = isChainA
    ? (session.chainA || session.receiveChain)
    : (session.chainB || session.receiveChain);
  let currentNumber = isChainA
    ? (session.chainANumber !== undefined ? session.chainANumber : session.receiveNumber)
    : (session.chainBNumber !== undefined ? session.chainBNumber : session.receiveNumber);

  const skippedKey = `${direction}:${number.toString()}`;
  const skipped = session.skippedMessageKeys.get(skippedKey) || session.skippedMessageKeys.get(number.toString());

  // Derive or retrieve message key material
  let material: { messageKey: Uint8Array; outerKey: Uint8Array; nextChainKey?: Uint8Array };

  if (skipped) {
    material = {
      messageKey: new Uint8Array(skipped.messageKey),
      outerKey: new Uint8Array(skipped.outerKey),
    };
    session.skippedMessageKeys.delete(skippedKey);
    session.skippedMessageKeys.delete(number.toString());
  } else if (number >= currentNumber) {
    // Derive forward chain keys up to target message number
    let chainKey = new Uint8Array(currentChain);
    for (let n = currentNumber; n < number; n += 1n) {
      const mk = await deriveMessageMaterial(chainKey, n, header.cipherSuite, direction);
      const nck = await deriveNextChainKey(chainKey, header.cipherSuite, direction, n);
      if (n + 1n < number) {
        session.skippedMessageKeys.set(`${direction}:${n.toString()}`, {
          messageKey: mk.messageKey,
          outerKey: mk.outerKey,
          chainKey: nck,
        });
      }
      chainKey = nck;
    }
    material = await deriveMessageMaterial(chainKey, number, header.cipherSuite, direction);
    const nextChainKey = await deriveNextChainKey(chainKey, header.cipherSuite, direction, number);

    if (isChainA && session.chainA) {
      session.chainA = nextChainKey;
      session.chainANumber = number + 1n;
    } else if (!isChainA && session.chainB) {
      session.chainB = nextChainKey;
      session.chainBNumber = number + 1n;
    }
    session.receiveChain = nextChainKey;
    session.receiveNumber = number + 1n;
  } else {
    // Out of order or re-derivation attempt
    material = await deriveMessageMaterial(currentChain, number, header.cipherSuite, direction);
  }

  // Verify outer MAC BEFORE AEAD decryption
  const outerInput = buildOuterMacInput(header, packet.nonce, packet.ciphertext, packet.tag);
  const macValid = await verifyOuterMac(material.outerKey, outerInput, packet.outerMac);
  if (!macValid) {
    wipe(material.messageKey);
    wipe(material.outerKey);
    throw new Error('Outer packet authentication failed');
  }

  // AEAD decrypt
  const aad = buildAAD(header);
  const cipherWithTag = concatBuffers(packet.ciphertext, packet.tag);
  const aeadKey = await crypto.subtle.importKey(
    'raw',
    material.messageKey,
    { name: header.cipherSuite === SUITE_FILE ? 'AES-GCM' : 'CHACHA20-POLY1305', length: header.cipherSuite === SUITE_FILE ? 256 : undefined },
    false,
    ['decrypt']
  );
  let plaintext: Uint8Array;
  try {
    const dec = await crypto.subtle.decrypt(
      { name: header.cipherSuite === SUITE_FILE ? 'AES-GCM' : 'CHACHA20-POLY1305', iv: packet.nonce, additionalData: aad },
      aeadKey,
      cipherWithTag
    );
    plaintext = new Uint8Array(dec);
  } catch (err) {
    wipe(material.messageKey);
    wipe(material.outerKey);
    throw new Error(`AEAD authentication failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Wipe ephemeral key material
  wipe(material.messageKey);
  wipe(material.outerKey);

  return {
    plaintext,
    header,
    isFile: header.cipherSuite === SUITE_FILE,
    messageNumber: number,
  };
}
