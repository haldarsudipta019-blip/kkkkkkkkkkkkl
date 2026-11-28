/**
 * NullState Protocol v1 — Packet Format
 *
 * Versioned authenticated packet:
 *   header (JSON, canonical): { version, sessionId, direction, messageNumber,
 *                               ratchetEpoch, cipherSuite, contentType }
 *   nonce (12 bytes)
 *   ciphertext (variable)
 *   tag (16 bytes)
 *   outerMac (32 bytes, HMAC-SHA256 over header||nonce||ciphertext||tag)
 *
 * All routing metadata is authenticated via AEAD AAD + outer MAC.
 */

import {
  PROTOCOL,
  SUITE_TEXT,
  SUITE_FILE,
  TAG_LEN,
  NONCE_LEN,
  MAX_PACKET_SIZE,
} from './constants';
import { toBytes, fromBase64url, toBase64url, concatBuffers, wipe } from './helpers';

export interface NullStateHeader {
  version: string;
  sessionId: string;
  direction: string;
  messageNumber: string;
  ratchetEpoch: number;
  cipherSuite: string;
  contentType: string;
  dhRatchetPubKey?: string;
}

export interface NullStatePacket {
  header: NullStateHeader;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  tag: Uint8Array;
  outerMac: Uint8Array;
}

export interface NullStateWirePacket {
  header: NullStateHeader;
  nonce: string; // base64url
  ciphertext: string; // base64url
  tag: string; // base64url
  outerMac: string; // base64url
}

/** Canonical JSON encoding for header (stable key order, no whitespace) */
export function encodeHeader(header: NullStateHeader): Uint8Array {
  const obj = {
    version: header.version,
    sessionId: header.sessionId,
    direction: header.direction,
    messageNumber: header.messageNumber,
    ratchetEpoch: header.ratchetEpoch,
    cipherSuite: header.cipherSuite,
    contentType: header.contentType,
  };
  return new TextEncoder().encode(JSON.stringify(obj));
}

/** Parse canonical JSON header back to object */
export function parseHeader(jsonStr: string): NullStateHeader {
  const obj = JSON.parse(jsonStr);
  return {
    version: String(obj.version),
    sessionId: String(obj.sessionId),
    direction: String(obj.direction),
    messageNumber: String(obj.messageNumber),
    ratchetEpoch: Number(obj.ratchetEpoch),
    cipherSuite: String(obj.cipherSuite),
    contentType: String(obj.contentType),
  };
}

/** Serialize a NullStatePacket to a wire-format object (base64url fields) */
export function serializeWirePacket(packet: NullStatePacket): NullStateWirePacket {
  return {
    header: packet.header,
    nonce: toBase64url(packet.nonce),
    ciphertext: toBase64url(packet.ciphertext),
    tag: toBase64url(packet.tag),
    outerMac: toBase64url(packet.outerMac),
  };
}

/** Deserialize a wire-format packet */
export function deserializeWirePacket(wire: NullStateWirePacket): NullStatePacket {
  return {
    header: wire.header,
    nonce: fromBase64url(wire.nonce),
    ciphertext: fromBase64url(wire.ciphertext),
    tag: fromBase64url(wire.tag),
    outerMac: fromBase64url(wire.outerMac),
  };
}

/** Build the AEAD associated data from the canonical header */
export function buildAAD(header: NullStateHeader): Uint8Array {
  return encodeHeader(header);
}

/** Build the outer MAC input: header || nonce || ciphertext || tag */
export function buildOuterMacInput(
  header: NullStateHeader,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
  tag: Uint8Array
): Uint8Array {
  return concatBuffers(encodeHeader(header), nonce, ciphertext, tag);
}

/** Validate packet structure and field constraints */
export function validatePacket(packet: NullStatePacket): { valid: boolean; error?: string } {
  const { header } = packet;

  if (!header) {
    return { valid: false, error: 'Missing header' };
  }
  if (header.version !== PROTOCOL) {
    return { valid: false, error: `Unsupported protocol version: ${header.version}` };
  }
  if (!header.sessionId || typeof header.sessionId !== 'string') {
    return { valid: false, error: 'Missing or invalid sessionId' };
  }
  if (!header.direction || (header.direction !== 'A->B' && header.direction !== 'B->A')) {
    return { valid: false, error: 'Missing or invalid direction' };
  }
  // messageNumber must be a non-negative integer string
  if (!/^\d+$/.test(header.messageNumber)) {
    return { valid: false, error: 'Invalid messageNumber' };
  }
  const msgNum = BigInt(header.messageNumber);
  if (msgNum < 0n) {
    return { valid: false, error: 'messageNumber out of range' };
  }
  if (header.cipherSuite !== SUITE_TEXT && header.cipherSuite !== SUITE_FILE) {
    return { valid: false, error: `Unsupported cipher suite: ${header.cipherSuite}` };
  }
  if (!header.contentType || typeof header.contentType !== 'string') {
    return { valid: false, error: 'Missing contentType' };
  }
  if (typeof header.ratchetEpoch !== 'number' || header.ratchetEpoch < 0) {
    return { valid: false, error: 'Invalid ratchetEpoch' };
  }

  if (packet.nonce.length !== NONCE_LEN) {
    return { valid: false, error: `Invalid nonce length: ${packet.nonce.length}` };
  }
  if (packet.tag.length !== TAG_LEN) {
    return { valid: false, error: `Invalid tag length: ${packet.tag.length}` };
  }
  if (packet.outerMac.length !== 32) {
    return { valid: false, error: `Invalid outerMac length: ${packet.outerMac.length}` };
  }

  const totalSize =
    encodeHeader(header).length +
    packet.nonce.length +
    packet.ciphertext.length +
    packet.tag.length +
    packet.outerMac.length;
  if (totalSize > MAX_PACKET_SIZE) {
    return { valid: false, error: `Packet exceeds max size: ${totalSize}` };
  }

  return { valid: true };
}

/** Best-effort wipe of packet key material */
export function wipePacket(packet: NullStatePacket): void {
  wipe(packet.nonce);
  wipe(packet.ciphertext);
  wipe(packet.tag);
  wipe(packet.outerMac);
}
