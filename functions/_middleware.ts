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

interface SocialPreview {
  image: string;
  width: number;
  height: number;
  alt: string;
  title: string;
  description: string;
}

const LANDING_SOCIAL_PREVIEW: SocialPreview = {
  image: "/preview/landing-page.png?v=2",
  width: 1200,
  height: 675,
  alt: "Phantom Chat instant anonymous rooms that self-destruct",
  title: "Phantom Chat // Identity-Less Ephemeral Messaging Terminal",
  description: "Phantom Chat is a free account-free ephemeral messaging terminal. No accounts, no phone numbers, and no advertising profile required.",
};

const SOCIAL_PREVIEWS: Record<string, SocialPreview> = {
  terminal: { image: "/preview/terminal.png", width: 1200, height: 630, alt: "Phantom Chat secure ephemeral terminal", title: "Secure Terminal Room // Phantom Chat", description: "Create or join encrypted temporary chat rooms with browser-side cryptography, ephemeral room design, and no account requirement on Phantom Chat." },
  inbox: { image: "/preview/inbox.png", width: 1200, height: 630, alt: "Phantom Chat Transmission Inbox", title: "Secure Transmission Inbox // Phantom Chat", description: "Encrypted peer-to-peer transmission inbox and handshake requests." },
  ideas: { image: "/preview/ideas.png", width: 1200, height: 630, alt: "Phantom Chat Ideas and Proposals", title: "Ideas Board & Protocol Council // Phantom Chat", description: "Anonymous community proposal board and feature-priority voting council." },
  contacts: { image: "/preview/contacts.png", width: 1200, height: 630, alt: "Phantom Chat Verified Contacts", title: "Secure Contacts & Peer Handshakes // Phantom Chat", description: "Manage verified peer handshakes and direct secure room connections." },
  faq: { image: "/preview/faq.png", width: 1200, height: 630, alt: "Phantom Chat Frequently Asked Questions", title: "Frequently Asked Questions // Phantom Chat", description: "Learn how Phantom Chat provides free ephemeral messaging, Device ID pairing, safety controls, and privacy information without accounts." },
  trust: { image: "/preview/trust.png", width: 1200, height: 630, alt: "Phantom Chat Protocol and Security Transparency", title: "Protocol & Security Transparency // Phantom Chat", description: "Ephemeral room architecture, browser-side cryptography, safety controls, and public security information." },
  privacy: { image: "/preview/privacy.png", width: 1200, height: 630, alt: "Phantom Chat Privacy Notice", title: "Privacy Notice // Phantom Chat", description: "Privacy information for Phantom Chat, the free ephemeral messaging service." },
  terms: { image: "/preview/terms.png", width: 1200, height: 630, alt: "Phantom Chat Terms of Service", title: "Terms of Service // Phantom Chat", description: "Terms of service for Phantom Chat, the free ephemeral messaging service." },
  safety: { image: "/preview/safety.png", width: 1200, height: 630, alt: "Phantom Chat Safety and Child Protection", title: "Safety & Child Protection // Phantom Chat", description: "Safety and child-protection information for Phantom Chat." },
  security: { image: "/preview/security.png", width: 1200, height: 630, alt: "Phantom Chat Security Overview", title: "Security Overview // Phantom Chat", description: "Browser-side security architecture and operational security information for Phantom Chat." },
  cookies: { image: "/preview/cookies.png", width: 1200, height: 630, alt: "Phantom Chat Cookies and Local Storage", title: "Cookies & Local Storage // Phantom Chat", description: "Information about browser storage and cookies used by Phantom Chat." },
  accessibility: { image: "/preview/accessibility.png", width: 1200, height: 630, alt: "Phantom Chat Accessibility Statement", title: "Accessibility Statement // Phantom Chat", description: "Accessibility information for Phantom Chat." },
  sync: { image: "/preview/sync-browser.png", width: 1200, height: 630, alt: "Phantom Chat Browser Sync Device Pairing", title: "Browser Sync // Phantom Chat", description: "Pair Phantom Chat across browsers with a temporary six-digit device code." },
  globallobby: { image: "/preview/global-lobby.png", width: 1200, height: 630, alt: "Phantom Chat Global Lobby", title: "Global Lobby // Phantom Chat", description: "Join the age-gated Phantom Chat global lobby for temporary, account-free community conversations." },
};

function getSocialPreview(url: URL): SocialPreview {
  const path = url.pathname.toLowerCase();
  const firstLabel = url.hostname.toLowerCase().split(":")[0].split(".")[0];
  const hostAlias = firstLabel === "friends" ? "contacts" : firstLabel;
  if (path.startsWith("/room/")) {
    return { ...LANDING_SOCIAL_PREVIEW, image: "/preview/room-link-preview.png", width: 1200, height: 630, alt: "You are invited to a private Phantom Chat room", title: "Private Room Invitation // Phantom Chat", description: "You have been invited to a private, ephemeral Phantom Chat room." };
  }
  if (hostAlias === "browser-sync" || hostAlias === "sync") return SOCIAL_PREVIEWS.sync;
  if (hostAlias === "globallobby" || hostAlias === "global-lobby") return SOCIAL_PREVIEWS.globallobby;
  if (SOCIAL_PREVIEWS[hostAlias]) return SOCIAL_PREVIEWS[hostAlias];
  if (path === "/terminal") return SOCIAL_PREVIEWS.terminal;
  if (path === "/globallobby" || path === "/global-lobby") return SOCIAL_PREVIEWS.globallobby;
  if (path === "/trust" || path.startsWith("/trust/")) return SOCIAL_PREVIEWS.trust;
  if (path === "/inbox") return SOCIAL_PREVIEWS.inbox;
  if (path === "/ideas" || path === "/games") return SOCIAL_PREVIEWS.ideas;
  if (path === "/friends" || path === "/contacts") return SOCIAL_PREVIEWS.contacts;
  if (path === "/faq") return SOCIAL_PREVIEWS.faq;
  if (path === "/sync-browser" || path === "/browser-sync") return SOCIAL_PREVIEWS.sync;
  if (["privacy", "terms", "safety", "security", "cookies", "accessibility"].some((kind) => path === `/${kind}`)) return SOCIAL_PREVIEWS[path.slice(1)];
  if (path === "/acceptable-use") return SOCIAL_PREVIEWS.safety;
  return LANDING_SOCIAL_PREVIEW;
}

function replaceMeta(html: string, selector: RegExp, value: string): string {
  return html.replace(selector, `$1${value}$2`);
}

async function rewriteSocialMetadata(response: Response, url: URL): Promise<Response> {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) return response;
  const preview = getSocialPreview(url);
  const imageUrl = new URL(preview.image, url.origin).href;
  const pageUrl = `${url.origin}${url.pathname}`;
  let html = await response.text();
  html = replaceMeta(html, /(<title>)[^<]*(<\/title>)/i, preview.title);
  html = replaceMeta(html, /(<meta name="title" content=")[^"]*("\s*\/?>)/i, preview.title);
  html = replaceMeta(html, /(<meta name="description" content=")[^"]*("\s*\/?>)/i, preview.description);
  html = replaceMeta(html, /(<link rel="canonical" href=")[^"]*("\s*\/?>)/i, pageUrl);
  html = replaceMeta(html, /(<meta property="og:url" content=")[^"]*("\s*\/?>)/i, pageUrl);
  html = replaceMeta(html, /(<meta property="og:title" content=")[^"]*("\s*\/?>)/i, preview.title);
  html = replaceMeta(html, /(<meta property="og:description" content=")[^"]*("\s*\/?>)/i, preview.description);
  html = replaceMeta(html, /(<meta property="og:image" content=")[^"]*("\s*\/?>)/i, imageUrl);
  html = replaceMeta(html, /(<meta property="og:image:secure_url" content=")[^"]*("\s*\/?>)/i, imageUrl);
  html = replaceMeta(html, /(<meta property="og:image:width" content=")[^"]*("\s*\/?>)/i, String(preview.width));
  html = replaceMeta(html, /(<meta property="og:image:height" content=")[^"]*("\s*\/?>)/i, String(preview.height));
  html = replaceMeta(html, /(<meta property="og:image:alt" content=")[^"]*("\s*\/?>)/i, preview.alt);
  html = replaceMeta(html, /(<meta name="twitter:url" content=")[^"]*("\s*\/?>)/i, pageUrl);
  html = replaceMeta(html, /(<meta name="twitter:title" content=")[^"]*("\s*\/?>)/i, preview.title);
  html = replaceMeta(html, /(<meta name="twitter:description" content=")[^"]*("\s*\/?>)/i, preview.description);
  html = replaceMeta(html, /(<meta name="twitter:image" content=")[^"]*("\s*\/?>)/i, imageUrl);
  html = replaceMeta(html, /(<meta name="twitter:image:alt" content=")[^"]*("\s*\/?>)/i, preview.alt);
  const headers = new Headers(response.headers);
  headers.set("content-type", "text/html; charset=UTF-8");
  headers.set("Vary", "Host");
  return new Response(html, { status: response.status, statusText: response.statusText, headers });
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

    return rewriteSocialMetadata(await context.next(), url);
  },
];
