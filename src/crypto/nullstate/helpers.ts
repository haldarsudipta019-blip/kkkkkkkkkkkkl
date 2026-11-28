/**
 * NullState Protocol v1 — Helpers & Encoding Utilities
 */

export function toBytes(val: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (val instanceof Uint8Array) return val;
  if (typeof val === 'string') return new TextEncoder().encode(val);
  return new Uint8Array(val);
}

export function toBase64url(arr: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < arr.length; i++) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(str: string): Uint8Array {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) {
    base64 += '=';
  }
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

export function toHex(arr: Uint8Array): string {
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  const arr = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    arr[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return arr;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function concatBuffers(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + (a ? a.length : 0), 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    if (!a) continue;
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

export function wipe(arr: Uint8Array | undefined | null): void {
  if (!arr) return;
  try {
    arr.fill(0);
  } catch {}
}

export function writeUInt64BE(num: bigint | number): Uint8Array {
  const n = typeof num === 'bigint' ? num : BigInt(num);
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  const high = Number((n >> 32n) & 0xffffffffn);
  const low = Number(n & 0xffffffffn);
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);
  return new Uint8Array(buf);
}

export function readUInt64BE(buf: Uint8Array): bigint {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const high = BigInt(view.getUint32(0, false));
  const low = BigInt(view.getUint32(4, false));
  return (high << 32n) | low;
}
