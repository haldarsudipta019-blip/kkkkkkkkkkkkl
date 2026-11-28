/**
 * NullState Protocol v1 — Constants
 */

export const PROTOCOL = 'NullState/1';
export const CURVE = 'P-256';
export const CURVE_NODE_NAME = 'prime256v1';
export const SIGNATURE_ALGORITHM = 'RSASSA-PKCS1-v1_5';
export const RSA_MODULUS_BITS = 2048;
export const RSA_PUBLIC_EXPONENT = 65537;
export const HASH = 'SHA-256';
export const HMAC = 'HMAC';
export const KEY_LEN = 32;
export const NONCE_LEN = 12;
export const TAG_LEN = 16;
export const MAX_SKIP = 1000;
export const MAX_MESSAGE_NUMBER = 1000000;
export const SUITE_TEXT = 'ChaCha20-Poly1305';
export const SUITE_FILE = 'AES-256-GCM';
export const MAX_PACKET_SIZE = 16 * 1024 * 1024; // 16MB

export const LABEL_ROOT = 'NullState-v1-root';
export const LABEL_CHAIN_A_TO_B = 'NullState-v1-chain-A-to-B';
export const LABEL_CHAIN_B_TO_A = 'NullState-v1-chain-B-to-A';
export const LABEL_OUTER_A_TO_B = 'NullState-v1-outer-A-to-B';
export const LABEL_OUTER_B_TO_A = 'NullState-v1-outer-B-to-A';
export const LABEL_MESSAGE_KEY = 'NullState-v1-message-key';
export const LABEL_NEXT_CHAIN = 'NullState-v1-next-chain';
export const LABEL_OUTER_MAC = 'NullState-v1-outer-mac';
export const LABEL_DH_RATCHET = 'NullState-v1-dh-ratchet';

export const AAD_TEXT = new TextEncoder().encode('NullState/1:text');
export const AAD_FILE = new TextEncoder().encode('NullState/1:file');
