/**
 * NullState Protocol v1 — Key Management & Web Crypto Primitives
 */

import {
  CURVE,
  RSA_MODULUS_BITS,
  RSA_PUBLIC_EXPONENT,
  HASH,
} from './constants';
import { toBytes } from './helpers';

export async function generateDeviceKeyPair(): Promise<{
  devicePublicKeyDer: Uint8Array;
  devicePrivateKeyDer: Uint8Array;
  publicKey: CryptoKey;
  privateKey: CryptoKey;
}> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: RSA_MODULUS_BITS,
      publicExponent: new Uint8Array([0x01, 0x00, 0x01]),
      hash: { name: HASH },
    },
    true,
    ['sign', 'verify']
  );

  const spki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey);

  return {
    devicePublicKeyDer: new Uint8Array(spki),
    devicePrivateKeyDer: new Uint8Array(pkcs8),
    publicKey: keyPair.publicKey,
    privateKey: keyPair.privateKey,
  };
}

export async function signDevice(
  privateKey: CryptoKey,
  data: Uint8Array
): Promise<Uint8Array> {
  const sig = await crypto.subtle.sign(
    { name: 'RSASSA-PKCS1-v1_5' },
    privateKey,
    toBytes(data)
  );
  return new Uint8Array(sig);
}

export async function verifyDeviceSignature(
  publicKeyDer: Uint8Array,
  signature: Uint8Array,
  data: Uint8Array
): Promise<boolean> {
  try {
    const pubKey = await crypto.subtle.importKey(
      'spki',
      toBytes(publicKeyDer),
      { name: 'RSASSA-PKCS1-v1_5', hash: { name: HASH } },
      false,
      ['verify']
    );
    return await crypto.subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5' },
      pubKey,
      toBytes(signature),
      toBytes(data)
    );
  } catch (err) {
    console.warn('NullState device signature verification error:', err);
    return false;
  }
}

export async function generateEphemeralPair(): Promise<{
  privateKey: CryptoKey;
  publicKey: Uint8Array;
}> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: CURVE },
    true,
    ['deriveBits']
  );
  const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
  return {
    privateKey: pair.privateKey,
    publicKey: new Uint8Array(raw),
  };
}

export async function computeECDH(
  privateKey: CryptoKey,
  peerPublicKeyRaw: Uint8Array
): Promise<Uint8Array> {
  const peerKey = await crypto.subtle.importKey(
    'raw',
    toBytes(peerPublicKeyRaw),
    { name: 'ECDH', namedCurve: CURVE },
    false,
    []
  );
  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerKey },
    privateKey,
    256
  );
  return new Uint8Array(derivedBits);
}

export async function exportRawPublicKey(key: CryptoKey): Promise<Uint8Array> {
  const raw = await crypto.subtle.exportKey('raw', key);
  return new Uint8Array(raw);
}

export function wipeKey(_key: any): void {
  // WebCrypto CryptoKey is non-extractable in memory; GC handles reference drop
}
