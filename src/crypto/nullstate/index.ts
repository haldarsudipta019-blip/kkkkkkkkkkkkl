/**
 * NullState Protocol v1 — Public API
 *
 * Browser-compatible implementation of the NullState Protocol v1.
 * All exports are browser-safe (Web Crypto API only, no Node.js dependencies).
 */

export {
  PROTOCOL,
  CURVE,
  CURVE_NODE_NAME,
  SIGNATURE_ALGORITHM,
  RSA_MODULUS_BITS,
  RSA_PUBLIC_EXPONENT,
  HASH,
  HMAC,
  KEY_LEN,
  NONCE_LEN,
  TAG_LEN,
  MAX_SKIP,
  MAX_MESSAGE_NUMBER,
  SUITE_TEXT,
  SUITE_FILE,
  MAX_PACKET_SIZE,
  LABEL_ROOT,
  LABEL_CHAIN_A_TO_B,
  LABEL_CHAIN_B_TO_A,
  LABEL_OUTER_A_TO_B,
  LABEL_OUTER_B_TO_A,
  LABEL_MESSAGE_KEY,
  LABEL_NEXT_CHAIN,
  LABEL_OUTER_MAC,
  LABEL_DH_RATCHET,
  AAD_TEXT,
  AAD_FILE,
} from './constants';

export {
  toBytes,
  toBase64url,
  fromBase64url,
  toHex,
  fromHex,
  constantTimeEqual,
  concatBuffers,
  wipe,
  writeUInt64BE,
  readUInt64BE,
} from './helpers';

export {
  generateDeviceKeyPair,
  signDevice,
  verifyDeviceSignature,
  generateEphemeralPair,
  computeECDH,
  exportRawPublicKey,
  wipeKey,
} from './keys';

export {
  hkdf,
  deriveInitialState,
  deriveMessageMaterial,
  deriveNextChainKey,
  deriveDHRatchet,
} from './keys-derivation';

export {
  buildHandshakeTranscript,
  initiateHandshake,
  completeInitiatorHandshake,
  completeResponderHandshake,
  type HandshakeResult,
  type PendingHandshake,
} from './handshake';

export {
  encodeHeader,
  parseHeader,
  serializeWirePacket,
  deserializeWirePacket,
  buildAAD,
  buildOuterMacInput,
  validatePacket,
  wipePacket,
  type NullStateHeader,
  type NullStatePacket,
  type NullStateWirePacket,
} from './packet';

export {
  createSession,
  advanceSendChain,
  advanceReceiveChain,
  storeSkippedKey,
  consumeSkippedKey,
  closeSession,
  isSessionClosed,
  type SessionState,
} from './session';

export {
  encryptPacket,
  decryptPacket,
} from './protocol';

export {
  rotateDHRatchetPair,
} from './ratchet';
