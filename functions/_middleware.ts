export interface Env {
  DB: D1Database;
  ROOM_KV: KVNamespace;
  PUSHER_APP_ID?: string;
  PUSHER_KEY?: string;
  PUSHER_SECRET?: string;
  PUSHER_CLUSTER?: string;
  adminSecretPassword?: string;
  ADMIN_ALLOWLIST?: string;
}

const DEFAULT_ADMIN_ALLOWLIST = [
  "haldarsudipta019@gmail.com",
  "admin-root",
  "ADMIN_MASTER_UID_001",
  "OPERATOR_ADMIN_SYS",
];

export function getAllowedAdmins(env?: Partial<Env>): Set<string> {
  const set = new Set<string>(DEFAULT_ADMIN_ALLOWLIST);
  if (env?.ADMIN_ALLOWLIST) {
    env.ADMIN_ALLOWLIST.split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => set.add(s));
  }
  return set;
}

export function getAdminSecret(env?: Partial<Env>): string | null {
  const secret = env?.adminSecretPassword || "";
  return secret.trim() ? secret.trim() : null;
}

export function getSigningSecret(env?: Partial<Env>): string | null {
  const secret = env?.adminSecretPassword || "";
  return secret.trim() ? secret.trim() : null;
}

interface ParticipantTokenEnv {
  PARTICIPANT_TOKEN_SECRET?: string;
}

interface ParticipantTokenPayload {
  roomCode: string;
  participantDna: string;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
}

function encodeTokenPart(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeTokenPart(value: string): string {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return atob(padded);
}

async function signParticipantToken(payloadB64: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createParticipantToken(
  env: ParticipantTokenEnv,
  roomCode: string,
  participantDna: string,
  ttlMs = 30 * 60 * 1000
): Promise<string> {
  const secret = String(env.PARTICIPANT_TOKEN_SECRET || "").trim();
  if (!secret) throw new Error("Missing PARTICIPANT_TOKEN_SECRET environment variable.");
  const random = new Uint8Array(16);
  crypto.getRandomValues(random);
  const nonce = Array.from(random).map((b) => b.toString(16).padStart(2, "0")).join("");
  const now = Date.now();
  const payload: ParticipantTokenPayload = {
    roomCode: String(roomCode).trim().toUpperCase(),
    participantDna: String(participantDna).trim().toUpperCase(),
    issuedAt: now,
    expiresAt: now + ttlMs,
    nonce,
  };
  const payloadB64 = encodeTokenPart(JSON.stringify(payload));
  return `${payloadB64}.${await signParticipantToken(payloadB64, secret)}`;
}

export async function verifyParticipantToken(
  env: ParticipantTokenEnv,
  token: string | null | undefined,
  roomCode: string,
  participantDna?: string
): Promise<ParticipantTokenPayload | null> {
  const secret = String(env.PARTICIPANT_TOKEN_SECRET || "").trim();
  if (!secret || !token) return null;
  const parts = String(token).split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = await signParticipantToken(parts[0], secret);
  if (!timingSafeEqualStrings(expected, parts[1])) return null;
  try {
    const payload = JSON.parse(decodeTokenPart(parts[0])) as ParticipantTokenPayload;
    const expectedRoom = String(roomCode).trim().toUpperCase();
    const expectedDna = participantDna ? String(participantDna).trim().toUpperCase() : "";
    if (!payload || payload.roomCode !== expectedRoom || payload.expiresAt <= Date.now()) return null;
    if (expectedDna && payload.participantDna !== expectedDna) return null;
    return payload;
  } catch {
    return null;
  }
}

export function getParticipantToken(request: Request): string | null {
  const authorization = request.headers.get("Authorization") || "";
  if (authorization.toLowerCase().startsWith("bearer ")) return authorization.slice(7).trim();
  return request.headers.get("X-Participant-Token") || new URL(request.url).searchParams.get("participantToken");
}

export function parseCookies(cookieHeader?: string | null): Record<string, string> {
  const list: Record<string, string> = {};
  if (!cookieHeader) return list;
  cookieHeader.split(";").forEach((cookie) => {
    const parts = cookie.split("=");
    const key = parts.shift()?.trim();
    if (key) {
      try {
        list[key] = decodeURIComponent(parts.join("="));
      } catch {
        list[key] = parts.join("=");
      }
    }
  });
  return list;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

async function computeHmacHex(message: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface AdminSessionPayload {
  adminId: string;
  role: "admin";
  createdAt: number;
  expiresAt: number;
  nonce: string;
}

export async function createSignedAdminToken(
  adminId: string,
  secret: string,
  ttlMs = 24 * 60 * 60 * 1000
): Promise<string> {
  const now = Date.now();
  const randomBytes = new Uint8Array(16);
  crypto.getRandomValues(randomBytes);
  const nonce = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const payload: AdminSessionPayload = {
    adminId,
    role: "admin",
    createdAt: now,
    expiresAt: now + ttlMs,
    nonce,
  };
  const payloadB64 = btoa(JSON.stringify(payload))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const sigHex = await computeHmacHex(payloadB64, secret);
  return `${payloadB64}.${sigHex}`;
}

export async function verifySignedAdminToken(
  token: string,
  env?: Partial<Env>
): Promise<AdminSessionPayload | null> {
  const secret = getSigningSecret(env);
  if (!secret || !token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigHex] = parts;
  if (!payloadB64 || !sigHex) return null;

  const expectedSig = await computeHmacHex(payloadB64, secret);
  if (!timingSafeEqualStrings(expectedSig, sigHex)) return null;

  try {
    const base64 = payloadB64.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "===".slice((base64.length + 3) % 4);
    const decoded = JSON.parse(atob(padded)) as AdminSessionPayload;
    if (
      !decoded ||
      decoded.role !== "admin" ||
      typeof decoded.adminId !== "string" ||
      typeof decoded.expiresAt !== "number" ||
      decoded.expiresAt <= Date.now()
    ) {
      return null;
    }
    const allowed = getAllowedAdmins(env);
    if (!allowed.has(decoded.adminId)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function verifyAdminRequest(
  request: Request,
  env?: Partial<Env>
): Promise<{ authenticated: boolean; adminId?: string; token?: string; error?: string }> {
  const cookies = parseCookies(request.headers.get("cookie"));
  const token =
    cookies["phantom_admin_session"] ||
    request.headers.get("x-admin-token") ||
    "";

  if (!token) {
    return {
      authenticated: false,
      error: "Unauthorized: Admin authentication required.",
    };
  }

  if (env?.ROOM_KV && typeof env.ROOM_KV.get === "function") {
    try {
      const revoked = await env.ROOM_KV.get(`admin_revoked_${token}`);
      if (revoked) {
        return {
          authenticated: false,
          error: "Unauthorized: Admin session has been logged out.",
        };
      }
    } catch {}
  }

  const verified = await verifySignedAdminToken(token, env);
  if (!verified) {
    return {
      authenticated: false,
      error: "Unauthorized: Invalid or expired admin session.",
    };
  }

  return {
    authenticated: true,
    adminId: verified.adminId,
    token,
  };
}

export function normalizeAndValidateDna(rawDna: unknown): string | null {
  if (typeof rawDna !== "string") return null;
  const clean = rawDna.trim().toUpperCase();
  if (!clean || clean.length < 3 || clean.length > 32) return null;
  if (!/^[A-Z0-9-]+$/.test(clean)) return null;
  return clean;
}

export interface ParsedProDuration {
  valid: boolean;
  msToAdd: number;
  label: string;
  isPermanent: boolean;
  normalizedKey: "1m" | "3m" | "1y" | "forever" | "";
}

export function parseProDuration(durationInput: unknown): ParsedProDuration {
  const raw = String(durationInput ?? "").trim().toLowerCase();
  const dayMs = 24 * 60 * 60 * 1000;

  if (raw === "1m" || raw === "1 month" || raw === "1month") {
    return {
      valid: true,
      msToAdd: 30 * dayMs,
      label: "1 Month",
      isPermanent: false,
      normalizedKey: "1m",
    };
  }
  if (raw === "3m" || raw === "3 months" || raw === "3months") {
    return {
      valid: true,
      msToAdd: 90 * dayMs,
      label: "3 Months",
      isPermanent: false,
      normalizedKey: "3m",
    };
  }
  if (raw === "1y" || raw === "1 year" || raw === "1year" || raw === "12m") {
    return {
      valid: true,
      msToAdd: 365 * dayMs,
      label: "1 Year",
      isPermanent: false,
      normalizedKey: "1y",
    };
  }
  if (raw === "forever" || raw === "lifetime" || raw === "permanent") {
    return {
      valid: true,
      msToAdd: 100 * 365 * dayMs,
      label: "Permanent / Lifetime",
      isPermanent: true,
      normalizedKey: "forever",
    };
  }

  return {
    valid: false,
    msToAdd: 0,
    label: "",
    isPermanent: false,
    normalizedKey: "",
  };
}

export function calculateAdditiveProExpiry(
  currentRank: string | null | undefined,
  currentTier: string | null | undefined,
  currentExpiresAt: number | null | undefined,
  msToAdd: number,
  isPermanent: boolean,
  now = Date.now()
): number {
  const isProRole =
    currentRank === "PHANTOM PRO ELITE" || currentTier === "PRO";
  const rawExp = Number(currentExpiresAt || 0);
  const isCurrentlyActive = isProRole && (rawExp > now || rawExp === 0);

  if (isCurrentlyActive) {
    const lifetimeMs = 100 * 365 * 24 * 60 * 60 * 1000;
    const effectiveCurrentExpiry = rawExp === 0 ? now + lifetimeMs : rawExp;
    const baseTime = Math.max(now, effectiveCurrentExpiry);
    return Math.max(effectiveCurrentExpiry, baseTime + msToAdd);
  }

  return now + msToAdd;
}

export async function ensureDevicesTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS devices (
        dna TEXT PRIMARY KEY,
        tier TEXT,
        clearance_rank TEXT,
        access_expires_at INTEGER,
        grantedAt INTEGER
      )`
    )
    .run();
}

export const onRequest: PagesFunction<Env>[] = [
  async (context: any) => {
    const { request, env } = context;
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      const deviceDna = request.headers.get("X-Device-DNA") || "UNKNOWN-DNA";
      const pusherClusterHeader = request.headers.get("X-Pusher-Cluster");

      const newHeaders = new Headers(request.headers);
      newHeaders.set("X-Verified-Device-DNA", deviceDna);

      context.data = context.data || {};
      context.data.deviceDna = deviceDna;
      context.data.pusher = {
        appId: env.PUSHER_APP_ID,
        key: env.PUSHER_KEY,
        secret: env.PUSHER_SECRET,
        cluster: pusherClusterHeader || env.PUSHER_CLUSTER || "ap1",
      };

      const newRequest = new Request(request, {
        headers: newHeaders,
      });

      const response = await context.next(newRequest);
      const contentType = response.headers.get("content-type") || "";

      // Add NullState protocol header to all API responses
      const headers = new Headers(response.headers);
      headers.set("X-NullState-Protocol", "1");

      // Never allow /api/* requests to fall through to the SPA's index.html response
      if (contentType.includes("text/html")) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `API endpoint not found: ${url.pathname}`,
          }),
          {
            status: 404,
            headers: {
              "Content-Type": "application/json",
              "Access-Control-Allow-Origin": "*",
              "X-NullState-Protocol": "1",
            },
          }
        );
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return context.next();
  },
];
