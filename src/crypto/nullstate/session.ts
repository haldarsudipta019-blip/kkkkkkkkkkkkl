/**
 * NullState Protocol v1 — Session State
 *
 * Per-direction session state: chain keys, outer MAC keys, message numbers,
 * skipped-message keys for out-of-order delivery, and ratchet epoch.
 */

import { MAX_SKIP, KEY_LEN } from './constants';
import { wipe } from './helpers';

export interface SessionState {
  role: 'A' | 'B';
  sessionId: string;
  rootKey: Uint8Array;
  sendChain: Uint8Array;
  receiveChain: Uint8Array;
  chainA: Uint8Array;
  chainB: Uint8Array;
  chainANumber: bigint;
  chainBNumber: bigint;
  sendOuter: Uint8Array;
  receiveOuter: Uint8Array;
  sendNumber: bigint;
  receiveNumber: bigint;
  skippedMessageKeys: Map<string, { messageKey: Uint8Array; outerKey: Uint8Array; chainKey: Uint8Array }>;
  maxSkip: number;
  ratchetEpoch: number;
  closed: boolean;
  peerDevicePublicKeyDer: Uint8Array;
  devicePublicKeyDer: Uint8Array;
  // DH ratchet state
  dhRatchetPrivate: CryptoKey;
  dhRatchetPublic: Uint8Array;
  remoteDHRatchetPublic: Uint8Array;
}

/** Create a new session state after handshake */
export function createSession(
  role: 'A' | 'B',
  sessionId: string,
  derived: {
    root: Uint8Array;
    sendChain: Uint8Array;
    receiveChain: Uint8Array;
    sendOuter: Uint8Array;
    receiveOuter: Uint8Array;
    chainA?: Uint8Array;
    chainB?: Uint8Array;
  },
  peerDevicePublicKeyDer: Uint8Array,
  devicePublicKeyDer: Uint8Array,
  dhRatchetPrivate: CryptoKey,
  dhRatchetPublic: Uint8Array,
  remoteDHRatchetPublic: Uint8Array
): SessionState {
  const chainA = derived.chainA
    ? new Uint8Array(derived.chainA)
    : new Uint8Array(role === 'A' ? derived.sendChain : derived.receiveChain);
  const chainB = derived.chainB
    ? new Uint8Array(derived.chainB)
    : new Uint8Array(role === 'A' ? derived.receiveChain : derived.sendChain);

  return {
    role,
    sessionId,
    rootKey: new Uint8Array(derived.root),
    sendChain: new Uint8Array(derived.sendChain),
    receiveChain: new Uint8Array(derived.receiveChain),
    chainA,
    chainB,
    chainANumber: 0n,
    chainBNumber: 0n,
    sendOuter: new Uint8Array(derived.sendOuter),
    receiveOuter: new Uint8Array(derived.receiveOuter),
    sendNumber: 0n,
    receiveNumber: 0n,
    skippedMessageKeys: new Map(),
    maxSkip: MAX_SKIP,
    ratchetEpoch: 0,
    closed: false,
    peerDevicePublicKeyDer: new Uint8Array(peerDevicePublicKeyDer),
    devicePublicKeyDer: new Uint8Array(devicePublicKeyDer),
    dhRatchetPrivate,
    dhRatchetPublic,
    remoteDHRatchetPublic,
  };
}

/** Advance sending chain after successful encryption */
export function advanceSendChain(session: SessionState): void {
  session.sendNumber += 1n;
}

/** Advance receiving chain after successful decryption */
export function advanceReceiveChain(session: SessionState): void {
  session.receiveNumber += 1n;
}

/** Store a skipped message key for out-of-order delivery */
export function storeSkippedKey(
  session: SessionState,
  number: bigint,
  material: { messageKey: Uint8Array; outerKey: Uint8Array; chainKey: Uint8Array }
): void {
  if (session.skippedMessageKeys.size >= session.maxSkip) {
    const firstKey = session.skippedMessageKeys.keys().next().value;
    if (firstKey !== undefined) {
      const evicted = session.skippedMessageKeys.get(firstKey);
      if (evicted) {
        wipe(evicted.messageKey);
        wipe(evicted.outerKey);
        wipe(evicted.chainKey);
      }
      session.skippedMessageKeys.delete(firstKey);
    }
  }
  session.skippedMessageKeys.set(number.toString(), {
    messageKey: new Uint8Array(material.messageKey),
    outerKey: new Uint8Array(material.outerKey),
    chainKey: new Uint8Array(material.chainKey),
  });
}

/** Retrieve and remove a skipped message key */
export function consumeSkippedKey(
  session: SessionState,
  number: bigint
): { messageKey: Uint8Array; outerKey: Uint8Array; chainKey: Uint8Array } | undefined {
  const entry = session.skippedMessageKeys.get(number.toString());
  if (entry) {
    session.skippedMessageKeys.delete(number.toString());
  }
  return entry;
}

/** Close a session and wipe all key material */
export function closeSession(session: SessionState): void {
  wipe(session.rootKey);
  wipe(session.sendChain);
  wipe(session.receiveChain);
  wipe(session.chainA);
  wipe(session.chainB);
  wipe(session.sendOuter);
  wipe(session.receiveOuter);
  wipe(session.peerDevicePublicKeyDer);
  wipe(session.devicePublicKeyDer);
  wipe(session.dhRatchetPublic);
  wipe(session.remoteDHRatchetPublic);

  for (const entry of session.skippedMessageKeys.values()) {
    wipe(entry.messageKey);
    wipe(entry.outerKey);
    wipe(entry.chainKey);
  }
  session.skippedMessageKeys.clear();
  session.closed = true;
}

/** Check if session is closed */
export function isSessionClosed(session: SessionState): boolean {
  return session.closed;
}

/** Destroy a NullState session completely: wipe keys + run cleanup callbacks */
export function destroyNullStateSession(
  session: SessionState,
  opts?: {
    closeEventSource?: () => void;
    removeFirebaseListeners?: () => void;
    clearRoomCache?: () => void;
    revokeObjectUrls?: () => void;
  }
): void {
  session.closed = true;

  wipe(session.rootKey);
  wipe(session.sendChain);
  wipe(session.receiveChain);
  wipe(session.sendOuter);
  wipe(session.receiveOuter);
  wipe(session.peerDevicePublicKeyDer);
  wipe(session.devicePublicKeyDer);
  wipe(session.dhRatchetPublic);
  wipe(session.remoteDHRatchetPublic);

  for (const entry of session.skippedMessageKeys.values()) {
    wipe(entry.messageKey);
    wipe(entry.outerKey);
    wipe(entry.chainKey);
  }
  session.skippedMessageKeys.clear();

  opts?.closeEventSource?.();
  opts?.removeFirebaseListeners?.();
  opts?.clearRoomCache?.();
  opts?.revokeObjectUrls?.();
}
