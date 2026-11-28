/**
 * NullState Safety Shield — Layer 2: Cloudflare Worker Ephemeral TLS + Canvas Security Engine
 *
 * Computes:
 *   FingerprintHash = SHA-256(cf.bot_management.ja4 + ":" + WebGLCanvasHash)
 *
 * Queries Cloudflare KV:
 *   Key: `iso_ban:<FingerprintHash>`
 *
 * If quarantined, immediately returns HTTP 429 Protocol Suspended or drops into honeypot loop.
 */

export interface SecurityCheckRequest {
  webglCanvasHash: string;
  clientDna?: string;
  sessionId?: string;
}

export interface SecurityCheckResult {
  allowed: boolean;
  fingerprintHash: string;
  status: "AUTHORIZED" | "QUARANTINED" | "HONEYPOT";
  reason?: string;
  remainingTtlSeconds?: number;
}

/**
 * SHA-256 helper for Cloudflare Worker environment
 */
export async function sha256Worker(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  const arr = Array.from(new Uint8Array(hash));
  return arr.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Extracts JA4 or TLS telemetry from Cloudflare request
 */
export function extractJa4FromRequest(request: Request): string {
  const cf = (request as any).cf;
  if (cf?.bot_management?.ja4) {
    return String(cf.bot_management.ja4);
  }
  
  // Fallback to TLS cipher/protocol header or user-agent telemetry hash
  const tlsVersion = cf?.tlsVersion || "TLSv1.3";
  const tlsCipher = cf?.tlsCipher || "AEAD";
  const clientUa = request.headers.get("user-agent") || "unknown_ua";
  const clientAccept = request.headers.get("accept-language") || "en";
  return `fallback_ja4:${tlsVersion}:${tlsCipher}:${clientUa.slice(0, 32)}:${clientAccept.slice(0, 8)}`;
}

/**
 * Evaluates whether a request's composite fingerprint is currently quarantined in Cloudflare KV
 */
export async function evaluateSecurityQuarantine(
  request: Request,
  webglCanvasHash: string,
  kvNamespace?: any
): Promise<SecurityCheckResult> {
  const ja4 = extractJa4FromRequest(request);
  const compositeInput = `${ja4}:${webglCanvasHash || "missing_canvas"}`;
  const fingerprintHash = await sha256Worker(compositeInput);

  if (!kvNamespace) {
    return {
      allowed: true,
      fingerprintHash,
      status: "AUTHORIZED",
    };
  }

  const banKey = `iso_ban:${fingerprintHash}`;
  try {
    const isBanned = await kvNamespace.get(banKey);
    if (isBanned) {
      return {
        allowed: false,
        fingerprintHash,
        status: "QUARANTINED",
        reason: "429 Protocol Suspended: Temporary safety quarantine active.",
        remainingTtlSeconds: 900,
      };
    }
  } catch (kvErr) {
    console.warn("[KV Security Check Warning]", kvErr);
  }

  return {
    allowed: true,
    fingerprintHash,
    status: "AUTHORIZED",
  };
}
