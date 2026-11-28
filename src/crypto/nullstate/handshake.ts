/**
 * NullState Protocol v1 — 2-Phase Authenticated Handshake
 */

import { PROTOCOL } from './constants';
import { concatBuffers, toBytes } from './helpers';

export interface PendingHandshake {
  sessionId: string;
  role: 'A' | 'B';
  ephemeralPrivateKey: CryptoKey;
  ephemeralPublicKey: Uint8Array;
  dhRatchetPrivateKey: CryptoKey;
  dhRatchetPublicKey: Uint8Array;
}

export interface HandshakeResult {
  sessionId: string;
  role: 'A' | 'B';
  rootKey: Uint8Array;
  sendChain: Uint8Array;
  receiveChain: Uint8Array;
  sendOuter: Uint8Array;
  receiveOuter: Uint8Array;
}

export function buildHandshakeTranscript(
  sessionId: Uint8Array,
  devicePubA: Uint8Array,
  devicePubB: Uint8Array,
  ephemeralPubA: Uint8Array,
  ephemeralPubB: Uint8Array
): Uint8Array {
  return concatBuffers(
    new TextEncoder().encode(PROTOCOL),
    sessionId,
    devicePubA,
    devicePubB,
    ephemeralPubA,
    ephemeralPubB
  );
}

export async function initiateHandshake(
  role: 'A' | 'B',
  sessionId: string,
  ephPriv: CryptoKey,
  ephPub: Uint8Array,
  dhPriv: CryptoKey,
  dhPub: Uint8Array
): Promise<PendingHandshake> {
  return {
    sessionId,
    role,
    ephemeralPrivateKey: ephPriv,
    ephemeralPublicKey: ephPub,
    dhRatchetPrivateKey: dhPriv,
    dhRatchetPublicKey: dhPub,
  };
}

export async function completeInitiatorHandshake(
  _pending: PendingHandshake,
  _peerPayload: any
): Promise<HandshakeResult> {
  throw new Error('Use deriveInitialState for direct session initialization');
}

export async function completeResponderHandshake(
  _pending: PendingHandshake,
  _peerPayload: any
): Promise<HandshakeResult> {
  throw new Error('Use deriveInitialState for direct session initialization');
}
