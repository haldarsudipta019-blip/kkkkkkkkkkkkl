/**
 * NullState Protocol v1 — Double Ratchet (DH Ratchet)
 *
 * Performs a DH ratchet rotation between two peers to achieve forward secrecy
 * and self-healing properties.
 */

import {
  generateEphemeralPair,
  computeECDH,
  exportRawPublicKey,
} from './keys';
import {
  deriveDHRatchet,
} from './keys-derivation';
import { wipe } from './helpers';

/** Perform a full DH ratchet rotation between sender and responder sessions */
export async function rotateDHRatchetPair(
  senderSession: any,
  responderSession: any
): Promise<{
  newRoot: Uint8Array;
  senderPublicKey: Uint8Array;
  responderPublicKey: Uint8Array;
}> {
  if (senderSession.role === responderSession.role) {
    throw new Error('Ratchet peers must have opposite roles');
  }
  if (senderSession.sessionId !== responderSession.sessionId) {
    throw new Error('Ratchet session mismatch');
  }

  // Generate new DH ephemeral pairs for both sides
  const senderPair = await generateEphemeralPair();
  const responderPair = await generateEphemeralPair();

  // Sender computes DH: senderPrivate x responderPublic
  const senderDhSecret = await computeECDH(senderPair.privateKey, responderPair.publicKey);

  // Derive new keys from sender's perspective
  const senderSessionIdBytes = senderSession.sessionId ? new TextEncoder().encode(senderSession.sessionId) : new Uint8Array(0);
  const senderDerived = await deriveDHRatchet(
    senderSession.rootKey,
    senderDhSecret,
    senderSessionIdBytes,
    senderSession.role as 'A' | 'B'
  );

  // Responder computes DH: responderPrivate x senderPublic (same shared secret)
  const responderDhSecret = await computeECDH(responderPair.privateKey, senderPair.publicKey);

  // Verify both computed the same DH secret
  if (senderDhSecret.length !== responderDhSecret.length) {
    throw new Error('DH ratchet shared secret length mismatch');
  }
  let match = true;
  for (let i = 0; i < senderDhSecret.length; i++) {
    if (senderDhSecret[i] !== responderDhSecret[i]) {
      match = false;
      break;
    }
  }
  if (!match) {
    throw new Error('DH ratchet root mismatch');
  }

  // Responder derives same keys
  const responderSessionIdBytes = responderSession.sessionId ? new TextEncoder().encode(responderSession.sessionId) : new Uint8Array(0);
  const responderDerived = await deriveDHRatchet(
    responderSession.rootKey,
    responderDhSecret,
    responderSessionIdBytes,
    responderSession.role as 'A' | 'B'
  );

  // Verify root keys match
  if (senderDerived.newRoot.length !== responderDerived.newRoot.length) {
    throw new Error('DH ratchet root mismatch');
  }
  match = true;
  for (let i = 0; i < senderDerived.newRoot.length; i++) {
    if (senderDerived.newRoot[i] !== responderDerived.newRoot[i]) {
      match = false;
      break;
    }
  }
  if (!match) {
    throw new Error('DH ratchet root mismatch');
  }

  // Update sender session
  wipe(senderSession.rootKey);
  wipe(senderSession.sendChain);
  wipe(senderSession.receiveChain);
  wipe(senderSession.sendOuter);
  wipe(senderSession.receiveOuter);

  senderSession.rootKey = senderDerived.newRoot;
  senderSession.sendChain = senderDerived.sendChain;
  senderSession.receiveChain = senderDerived.receiveChain;
  senderSession.sendOuter = senderDerived.sendOuter;
  senderSession.receiveOuter = senderDerived.receiveOuter;
  senderSession.sendNumber = 0n;
  senderSession.receiveNumber = 0n;
  senderSession.ratchetEpoch += 1;

  // Clear sender skipped keys
  for (const entry of senderSession.skippedMessageKeys.values()) {
    wipe(entry.messageKey);
    wipe(entry.outerKey);
    wipe(entry.chainKey);
  }
  senderSession.skippedMessageKeys.clear();

  // Update responder session
  wipe(responderSession.rootKey);
  wipe(responderSession.sendChain);
  wipe(responderSession.receiveChain);
  wipe(responderSession.sendOuter);
  wipe(responderSession.receiveOuter);

  responderSession.rootKey = responderDerived.newRoot;
  responderSession.sendChain = responderDerived.sendChain;
  responderSession.receiveChain = responderDerived.receiveChain;
  responderSession.sendOuter = responderDerived.sendOuter;
  responderSession.receiveOuter = responderDerived.receiveOuter;
  responderSession.sendNumber = 0n;
  responderSession.receiveNumber = 0n;
  responderSession.ratchetEpoch += 1;

  // Clear responder skipped keys
  for (const entry of responderSession.skippedMessageKeys.values()) {
    wipe(entry.messageKey);
    wipe(entry.outerKey);
    wipe(entry.chainKey);
  }
  responderSession.skippedMessageKeys.clear();

  return {
    newRoot: senderDerived.newRoot,
    senderPublicKey: senderPair.publicKey,
    responderPublicKey: responderPair.publicKey,
  };
}


