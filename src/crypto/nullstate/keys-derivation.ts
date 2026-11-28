/**
 * NullState Protocol v1 — HKDF Key Derivation Pipeline
 */

import {
  KEY_LEN,
  LABEL_ROOT,
  LABEL_CHAIN_A_TO_B,
  LABEL_CHAIN_B_TO_A,
  LABEL_OUTER_A_TO_B,
  LABEL_OUTER_B_TO_A,
  LABEL_MESSAGE_KEY,
  LABEL_NEXT_CHAIN,
  LABEL_OUTER_MAC,
  LABEL_DH_RATCHET,
} from './constants';
import { toBytes, concatBuffers, writeUInt64BE } from './helpers';

export async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number = KEY_LEN
): Promise<Uint8Array> {
  const actualSalt = salt && salt.length > 0 ? salt : new Uint8Array(32);
  const saltKey = await crypto.subtle.importKey(
    'raw',
    actualSalt,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const prk = await crypto.subtle.sign('HMAC', saltKey, ikm);
  const prkKey = await crypto.subtle.importKey(
    'raw',
    prk,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const derivations: Uint8Array[] = [];
  let counter = 1;
  let t = new Uint8Array(0);

  while (derivations.reduce((sum, d) => sum + d.length, 0) < length) {
    const hmac = await crypto.subtle.sign(
      'HMAC',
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
    out.set(d.slice(0, Math.min(d.length, length - offset)), offset);
    offset += d.length;
    if (offset >= length) break;
  }
  return out;
}

export async function deriveInitialState(
  sharedSecret: Uint8Array,
  role: 'A' | 'B',
  transcriptHash: Uint8Array
): Promise<{
  root: Uint8Array;
  sendChain: Uint8Array;
  receiveChain: Uint8Array;
  sendOuter: Uint8Array;
  receiveOuter: Uint8Array;
}> {
  const root = await hkdf(
    transcriptHash,
    sharedSecret,
    new TextEncoder().encode(LABEL_ROOT),
    KEY_LEN
  );
  const chainA = await hkdf(
    root,
    sharedSecret,
    new TextEncoder().encode(LABEL_CHAIN_A_TO_B),
    KEY_LEN
  );
  const chainB = await hkdf(
    root,
    sharedSecret,
    new TextEncoder().encode(LABEL_CHAIN_B_TO_A),
    KEY_LEN
  );
  const outerA = await hkdf(
    root,
    sharedSecret,
    new TextEncoder().encode(LABEL_OUTER_A_TO_B),
    KEY_LEN
  );
  const outerB = await hkdf(
    root,
    sharedSecret,
    new TextEncoder().encode(LABEL_OUTER_B_TO_A),
    KEY_LEN
  );

  return {
    root,
    sendChain: role === 'A' ? chainA : chainB,
    receiveChain: role === 'A' ? chainB : chainA,
    sendOuter: role === 'A' ? outerA : outerB,
    receiveOuter: role === 'A' ? outerB : outerA,
  };
}

export async function deriveMessageMaterial(
  chainKey: Uint8Array,
  messageNumber: bigint,
  suite: string,
  direction: string
): Promise<{
  messageKey: Uint8Array;
  outerKey: Uint8Array;
  nextChainKey: Uint8Array;
}> {
  const numBuf = writeUInt64BE(messageNumber);
  const suiteBytes = new TextEncoder().encode(`${suite}:${direction}`);

  const messageKey = await hkdf(
    chainKey,
    numBuf,
    concatBuffers(new TextEncoder().encode(LABEL_MESSAGE_KEY), suiteBytes),
    KEY_LEN
  );

  const outerKey = await hkdf(
    chainKey,
    messageKey,
    concatBuffers(new TextEncoder().encode(LABEL_OUTER_MAC), numBuf),
    KEY_LEN
  );

  const nextChainKey = await hkdf(
    chainKey,
    messageKey,
    new TextEncoder().encode(LABEL_NEXT_CHAIN),
    KEY_LEN
  );

  return { messageKey, outerKey, nextChainKey };
}

export async function deriveNextChainKey(
  chainKey: Uint8Array,
  suite: string,
  direction: string,
  messageNumber: bigint
): Promise<Uint8Array> {
  const mat = await deriveMessageMaterial(chainKey, messageNumber, suite, direction);
  return mat.nextChainKey;
}

export async function deriveDHRatchet(
  rootKey: Uint8Array,
  dhSecret: Uint8Array,
  sessionIdBytes: Uint8Array,
  role: 'A' | 'B'
): Promise<{
  newRoot: Uint8Array;
  sendChain: Uint8Array;
  receiveChain: Uint8Array;
  sendOuter: Uint8Array;
  receiveOuter: Uint8Array;
}> {
  const input = concatBuffers(rootKey, dhSecret, sessionIdBytes);
  const newRoot = await hkdf(
    rootKey,
    input,
    new TextEncoder().encode(LABEL_DH_RATCHET),
    KEY_LEN
  );

  const chainA = await hkdf(
    newRoot,
    dhSecret,
    new TextEncoder().encode(LABEL_CHAIN_A_TO_B),
    KEY_LEN
  );
  const chainB = await hkdf(
    newRoot,
    dhSecret,
    new TextEncoder().encode(LABEL_CHAIN_B_TO_A),
    KEY_LEN
  );
  const outerA = await hkdf(
    newRoot,
    dhSecret,
    new TextEncoder().encode(LABEL_OUTER_A_TO_B),
    KEY_LEN
  );
  const outerB = await hkdf(
    newRoot,
    dhSecret,
    new TextEncoder().encode(LABEL_OUTER_B_TO_A),
    KEY_LEN
  );

  return {
    newRoot,
    sendChain: role === 'A' ? chainA : chainB,
    receiveChain: role === 'A' ? chainB : chainA,
    sendOuter: role === 'A' ? outerA : outerB,
    receiveOuter: role === 'A' ? outerB : outerA,
  };
}
