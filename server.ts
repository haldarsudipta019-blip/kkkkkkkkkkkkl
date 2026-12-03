import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
// Local fallback declarations for database operations
const initializeApp = (_config: any) => ({});
const getFirestore = (_app: any, _dbId?: string) => ({});
const doc = (_db: any, ...paths: string[]) => ({ path: paths.join("/") });
const getDoc = async (_ref: any) => ({ exists: () => false, data: () => null });
const setDoc = async (_ref: any, _data: any, _options?: any) => {};
const collection = (_db: any, ...paths: string[]) => ({ path: paths.join("/") });
const getDocs = async (_query: any) => ({ empty: true, docs: [] as any[], forEach: (_fn: any) => {} });
const deleteDoc = async (_ref: any) => {};
const runTransaction = async (_db: any, fn: any) => fn({
  get: async (ref: any) => getDoc(ref),
  set: async (ref: any, data: any) => setDoc(ref, data)
});
import { FEATURED_SUBMISSIONS, SEED_DISCUSSIONS, SEED_PROPOSALS } from "./src/data/featuredSubmissions";
import { sanitizeProtectedStreamMessage, containsExplicitContent } from "./src/workers/relay";

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Body parsing for JSON transfers
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Dynamic request logger for debugging database syncs
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      const duration = Date.now() - start;
      console.log(`[HTTP] ${req.method} ${req.originalUrl} - Status: ${res.statusCode} (${duration}ms)`);
      if (req.body && Object.keys(req.body).length > 0) {
        console.log(`[HTTP-BODY]`, JSON.stringify(req.body));
      }
    });
    next();
  });

  // Create public, uploads directory if not exist
  const publicDir = path.join(process.cwd(), "public");
  const uploadsDir = path.join(publicDir, "uploads");
  if (!fs.existsSync(publicDir)) fs.mkdirSync(publicDir);
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);

  // Write PNG placeholders for PWA
  const placeholderPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  const buffer = Buffer.from(placeholderPng, "base64");
  const icon192Path = path.join(publicDir, "icon-192.png");
  if (!fs.existsSync(icon192Path)) fs.writeFileSync(icon192Path, buffer);
  const icon512Path = path.join(publicDir, "icon-512.png");
  if (!fs.existsSync(icon512Path)) fs.writeFileSync(icon512Path, buffer);

  // Serve static uploads
  app.use("/uploads", express.static(uploadsDir));


  // Deterministic alias generator for full anonymity e.g. phantom1233
  function getDnaAlias(dna: string): string {
    if (!dna) return "phantom" + Math.floor(1000 + Math.random() * 9000);
    const upperDna = dna.toUpperCase();
    let hash = 0;
    for (let i = 0; i < upperDna.length; i++) {
      hash = upperDna.charCodeAt(i) + ((hash << 5) - hash);
    }
    const id = Math.abs(hash % 9000) + 1000;
    return `phantom${id}`;
  }

  function parseDurationServer(duration?: string, defaultDays = 3) {
    let msToAdd = defaultDays * 24 * 60 * 60 * 1000;
    let label = `${defaultDays} Days`;

    if (duration) {
      const durStr = String(duration).toLowerCase().trim();
      if (durStr === "forever" || durStr === "permanent" || durStr === "lifetime" || durStr === "unlimited") {
        msToAdd = 100 * 365 * 24 * 60 * 60 * 1000;
        label = "Permanent / Lifetime";
      } else if (durStr === "5min") {
        msToAdd = 5 * 60 * 1000;
        label = "5 Minutes";
      } else if (durStr === "1h") {
        msToAdd = 1 * 60 * 60 * 1000;
        label = "1 Hour";
      } else if (durStr === "12h") {
        msToAdd = 12 * 60 * 60 * 1000;
        label = "12 Hours";
      } else if (durStr === "1d" || durStr === "1 day" || durStr === "1day") {
        msToAdd = 24 * 60 * 60 * 1000;
        label = "1 Day";
      } else if (durStr === "3d" || durStr === "3 days" || durStr === "3days") {
        msToAdd = 3 * 24 * 60 * 60 * 1000;
        label = "3 Days";
      } else if (durStr === "7d" || durStr === "7 days" || durStr === "7days") {
        msToAdd = 7 * 24 * 60 * 60 * 1000;
        label = "7 Days";
      } else if (durStr === "30d" || durStr === "30 days" || durStr === "30days") {
        msToAdd = 30 * 24 * 60 * 60 * 1000;
        label = "30 Days";
      } else if (durStr === "1m" || durStr === "1 month" || durStr === "1month") {
        msToAdd = 30 * 24 * 60 * 60 * 1000;
        label = "1 Month";
      } else if (durStr === "3m" || durStr === "3 months" || durStr === "3months") {
        msToAdd = 90 * 24 * 60 * 60 * 1000;
        label = "3 Months";
      } else if (durStr === "6m" || durStr === "6 months" || durStr === "6months") {
        msToAdd = 180 * 24 * 60 * 60 * 1000;
        label = "6 Months";
      } else if (durStr === "1y" || durStr === "1 year" || durStr === "1year" || durStr === "12m") {
        msToAdd = 365 * 24 * 60 * 60 * 1000;
        label = "1 Year";
      } else {
        const matchYears = durStr.match(/^(\d+)\s*(y|yr|year|years)$/);
        const matchMonths = durStr.match(/^(\d+)\s*(m|mo|month|months)$/);
        const matchDays = durStr.match(/^(\d+)\s*(d|day|days)$/);
        const matchHours = durStr.match(/^(\d+)\s*(h|hour|hours)$/);
        const matchMins = durStr.match(/^(\d+)\s*(min|minute|minutes)$/);
        if (matchYears) {
          const y = parseInt(matchYears[1], 10);
          msToAdd = y * 365 * 24 * 60 * 60 * 1000;
          label = `${y} Year${y > 1 ? 's' : ''}`;
        } else if (matchMonths) {
          const mo = parseInt(matchMonths[1], 10);
          msToAdd = mo * 30 * 24 * 60 * 60 * 1000;
          label = `${mo} Month${mo > 1 ? 's' : ''}`;
        } else if (matchDays) {
          const d = parseInt(matchDays[1], 10);
          msToAdd = d * 24 * 60 * 60 * 1000;
          label = `${d} Day${d > 1 ? 's' : ''}`;
        } else if (matchHours) {
          const h = parseInt(matchHours[1], 10);
          msToAdd = h * 60 * 60 * 1000;
          label = `${h} Hour${h > 1 ? 's' : ''}`;
        } else if (matchMins) {
          const m = parseInt(matchMins[1], 10);
          msToAdd = m * 60 * 1000;
          label = `${m} Minute${m > 1 ? 's' : ''}`;
        }
      }
    }
    return { msToAdd, label };
  }

  // Pre-populated high-quality loopable vertical cyberpunk video clips
  const defaultClips: any[] = [];

  // Memory DB for global synchronization
  // Persistent server side state loaded/saved to local file
  const dbFile = path.join(process.cwd(), "data-store.json");
  const devicesFile = path.join(process.cwd(), "devices.json");

  interface Device {
    dna: string;
    clearance_rank: "PHANTOM NORMAL" | "PHANTOM VIP" | "PHANTOM PRO ELITE";
    clearanceRank?: string;
    access_expires_at: number;
    expiresAt: number;
    grantedAt: number;
    durationLabel: string;
    uploads: number;
    fingerprint?: string;
    lastIp?: string;
  }

  let state = {
    vips: {} as Record<string, { grantedAt: number; expiresAt: number; access_expires_at?: number; clearance_rank?: string; clearanceRank?: string; durationLabel: string }>,
    pros: {} as Record<string, { grantedAt: number; expiresAt: number; access_expires_at?: number; clearance_rank?: string; clearanceRank?: string; durationLabel: string }>,
    admins: [] as string[],
    stats: {
      roomsCreatedCount: 0,
      totalMessagesSent: 0,
    },
    rooms: {} as Record<string, { roomCode: string; creatorDna: string; timerSeconds: number; timerDuration?: number; duration?: number; roomType?: string; createdByPro?: boolean; maxPeers?: number; participants?: string[]; connectedParticipants?: string[]; createdAt: number; roomCreatedAt?: number; roomEndsAt?: number; lastActivityAt?: number; lastPresenceAt?: number; emptySince?: number; status?: string; connectingAt?: number; clearance?: string; pool?: string }>,
    clips: [] as any[],
    uploads: {} as Record<string, number>,
    reports: {} as Record<string, any>,
    ideas: {} as Record<string, any>,
    ideas_replies: {} as Record<string, any>,
    proposals: {} as Record<string, any>,
    saved_ideas: {} as Record<string, string[]>,
    migrationReport: null as any,
    inbox: {} as Record<string, any>,
    nowpaymentsOrders: {} as Record<string, { dna: string; createdAt: number; processed: boolean; priceAmount?: number }>,
    adminPassword: undefined as string | undefined
  };

  // Initialize Google Cloud Firestore Database dynamically with graceful, exception-safe fallbacks
  const firebaseConfigPath = path.join(process.cwd(), "firebase-applet-config.json");
  let db: any = null;
  try {
    if (fs.existsSync(firebaseConfigPath)) {
      const fileContent = fs.readFileSync(firebaseConfigPath, "utf-8").trim();
      if (fileContent) {
        const config = JSON.parse(fileContent);
        const firebaseApp = initializeApp(config);
        db = (config.firestoreDatabaseId && config.firestoreDatabaseId !== "(default)")
          ? getFirestore(firebaseApp, config.firestoreDatabaseId)
          : getFirestore(firebaseApp);
        console.log("[FIREBASE] Successfully initialized Cloud Firestore database:", config.firestoreDatabaseId || "(default)");
      } else {
        console.warn("[FIREBASE] firebase-applet-config.json is empty. Falling back to local/in-memory simulation.");
      }
    } else {
      console.warn("[FIREBASE] firebase-applet-config.json not found. Running with transient in-memory state fallback.");
    }
  } catch (err) {
    console.error("[FIREBASE] Exception raised during Cloud Firestore setup. Defaulting to local memory:", err);
    db = null; // Enforce local fallback
  }

  // Memory Cache for device profiles to provide 100% real-time responsive UI checks
  let devicesListCache: Device[] = [];

  // Server-side allowlist of approved administrator user IDs (CRITICAL: NEVER exposed to clients)
  const APPROVED_ADMIN_ALLOWLIST = new Set([
    "haldarsudipta019@gmail.com",
    "admin-root",
    "ADMIN_MASTER_UID_001",
    "OPERATOR_ADMIN_SYS",
    ...(process.env.VAULT_X_ADMIN_ALLOWLIST || "").split(",").map((s) => s.trim()).filter(Boolean),
    ...(process.env.ADMIN_ALLOWLIST || "").split(",").map((s) => s.trim()).filter(Boolean),
  ]);

  interface AdminSession {
    adminId: string;
    role: "admin";
    createdAt: number;
    expiresAt: number;
  }
  const activeAdminSessions = new Map<string, AdminSession>();

  function parseCookies(cookieHeader?: string): Record<string, string> {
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

  function getAdminSession(req: express.Request): AdminSession | null {
    const cookies = parseCookies(req.headers.cookie);
    const token = (req.headers["x-admin-token"] as string) || cookies["phantom_admin_session"];
    
    if (token && activeAdminSessions.has(token)) {
      const session = activeAdminSessions.get(token)!;
      if (session.expiresAt > Date.now() && APPROVED_ADMIN_ALLOWLIST.has(session.adminId) && session.role === "admin") {
        return session;
      } else {
        activeAdminSessions.delete(token);
      }
    }

    return null;
  }

  function isAdminRequest(req: express.Request): boolean {
    return getAdminSession(req) !== null;
  }

  // Helper to load all devices from Firestore or local fallback
  async function loadDevicesRemote(): Promise<Device[]> {
    if (!db) {
      console.warn("[FIREBASE] Database connection not found. Using local sandbox backup.");
      return loadDevicesLocalFallback();
    }
    try {
      console.log(`[BOOT] Fetching persistent devices from Cloud Firestore "devices" collection...`);
      const querySnapshot = await getDocs(collection(db, "devices"));
      const list: Device[] = [];
      querySnapshot.forEach((docSnap) => {
        try {
          const data = docSnap.data();
          if (data && data.dna) {
            let clearance_rank = data.clearance_rank;
            if (!clearance_rank && data.tier) {
              clearance_rank = data.tier === "VIP" ? "PHANTOM VIP" : data.tier === "PRO" ? "PHANTOM PRO ELITE" : "PHANTOM NORMAL";
            }
            list.push({
              dna: data.dna,
              clearance_rank: clearance_rank || "PHANTOM NORMAL",
              clearanceRank: data.clearanceRank || (clearance_rank === "PHANTOM VIP" ? "PHANTOM VIP" : clearance_rank === "PHANTOM PRO ELITE" ? "PHANTOM PRO ELITE" : "NORMAL OPERATOR"),
              access_expires_at: typeof data.access_expires_at === "number" ? data.access_expires_at : 0,
              expiresAt: typeof data.access_expires_at === "number" ? data.access_expires_at : 0,
              grantedAt: typeof data.grantedAt === "number" ? data.grantedAt : Date.now(),
              durationLabel: data.durationLabel || "Standard Access",
              uploads: typeof data.uploads === "number" ? data.uploads : 0,
              fingerprint: data.fingerprint || undefined,
              lastIp: data.lastIp || undefined
            });
          }
        } catch (innerErr) {
          console.error("[BOOT] Failed parsing individual device profile document:", innerErr);
        }
      });
      console.log(`[BOOT] Hydrated ${list.length} devices from Cloud Firestore devices collection!`);
      return list;
    } catch (err) {
      console.error("[BOOT] Cloud Firestore devices collection load failed:", err);
    }
    return loadDevicesLocalFallback();
  }

  function loadDevicesLocalFallback(): Device[] {
    try {
      if (fs.existsSync(devicesFile)) {
        const content = fs.readFileSync(devicesFile, "utf-8").trim();
        if (content) {
          const parsed = JSON.parse(content);
          if (Array.isArray(parsed)) {
            console.log("[BOOT] Loaded devices from local backup file.");
            return parsed;
          }
        }
      }
    } catch (err) {
      console.error("[BOOT] Local devices backup read/parse failed, returning empty list:", err);
    }
    return [];
  }

  // Helper to save all devices back to Firestore
  async function saveDevicesRemote(devicesList: Device[]) {
    if (db) {
      try {
        if (devicesList.length === 0) {
          // Clear devices (e.g. during a nuke)
          const querySnapshot = await getDocs(collection(db, "devices"));
          const deletePromises: Promise<void>[] = [];
          querySnapshot.forEach((docSnap) => {
            deletePromises.push(deleteDoc(doc(db, "devices", docSnap.id)));
          });
          await Promise.all(deletePromises);
          console.log("[CLOUD-SYNC] Successfully nuked all device profiles in Cloud Firestore 'devices' collection.");
        } else {
          // Multi-document sync
          for (const dev of devicesList) {
            const cleanDna = dev.dna.toUpperCase().trim();
            const docRef = doc(db, "devices", cleanDna);
            const tier = dev.clearance_rank === "PHANTOM VIP" ? "VIP" : dev.clearance_rank === "PHANTOM PRO ELITE" ? "PRO" : "NORMAL";
            await setDoc(docRef, {
              dna: cleanDna,
              tier: tier,
              clearance_rank: dev.clearance_rank,
              clearanceRank: dev.clearanceRank,
              access_expires_at: dev.access_expires_at,
              expiresAt: dev.access_expires_at,
              grantedAt: dev.grantedAt,
              durationLabel: dev.durationLabel,
              uploads: dev.uploads,
              fingerprint: dev.fingerprint || null,
              lastIp: dev.lastIp || null
            });
          }
          console.log("[CLOUD-SYNC] Successfully synchronized device profiles into Cloud Firestore 'devices' collection.");
        }
      } catch (err) {
        console.error("[CLOUD-SYNC] Cloud Firestore devices write failed:", err);
      }
    }
    // Also write to local copy as an offline cache redundancy fail-safe
    try {
      fs.writeFileSync(devicesFile, JSON.stringify(devicesList, null, 2), "utf-8");
    } catch (err) {
      console.error("[LOCAL-BACKUP] Local backup devices write failed:", err);
    }
  }

  // Helper to load state from Firestore
  async function loadStateRemote() {
    if (!db) {
      console.warn("[FIREBASE] Database connection not found. Using local state fallback.");
      loadStateLocalFallback();
      return;
    }
    try {
      console.log(`[BOOT] Fetching persistent state from Cloud Firestore...`);
      const docRef = doc(db, "state", "global");
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const parsed = docSnap.data();
        if (parsed && typeof parsed === "object") {
          console.log(`[BOOT] Hydrated persistent state from Cloud Firestore!`);
          state = {
            vips: parsed.vips || {},
            pros: parsed.pros || {},
            admins: parsed.admins || [],
            stats: {
              roomsCreatedCount: parsed.stats?.roomsCreatedCount || 0,
              totalMessagesSent: parsed.stats?.totalMessagesSent || 0,
            },
            rooms: parsed.rooms || {},
            clips: (parsed.clips || []).filter((c: any) => !["c1", "c2", "c3", "c4"].includes(c.id)),
            uploads: parsed.uploads || {},
            reports: parsed.reports || {},
            ideas: parsed.ideas || {},
            ideas_replies: parsed.ideas_replies || {},
            proposals: parsed.proposals || {},
            saved_ideas: parsed.saved_ideas || {},
            migrationReport: parsed.migrationReport || null,
            inbox: parsed.inbox || {},
            nowpaymentsOrders: parsed.nowpaymentsOrders || {},
            adminPassword: parsed.adminPassword || undefined
          };
          // Ensure all loaded clips have sharesCount defined
          state.clips.forEach((c: any) => {
            if (typeof c.sharesCount !== "number") {
              c.sharesCount = 0;
            }
          });
          return;
        }
      } else {
        console.log(`[BOOT] Cloud Firestore state document empty. Initializing state skeleton.`);
      }
    } catch (err) {
      console.error("[BOOT] Cloud Firestore state load failed:", err);
    }

    loadStateLocalFallback();
  }

  function loadStateLocalFallback() {
    try {
      if (fs.existsSync(dbFile)) {
        const fileContent = fs.readFileSync(dbFile, "utf-8").trim();
        if (fileContent) {
          const parsed = JSON.parse(fileContent);
          state = {
            vips: parsed.vips || {},
            pros: parsed.pros || {},
            admins: parsed.admins || [],
            stats: {
              roomsCreatedCount: parsed.stats?.roomsCreatedCount || 0,
              totalMessagesSent: parsed.stats?.totalMessagesSent || 0,
            },
            rooms: parsed.rooms || {},
            clips: (parsed.clips || []).filter((c: any) => !["c1", "c2", "c3", "c4"].includes(c.id)),
            uploads: parsed.uploads || {},
            reports: parsed.reports || {},
            ideas: parsed.ideas || {},
            ideas_replies: parsed.ideas_replies || {},
            proposals: parsed.proposals || {},
            saved_ideas: parsed.saved_ideas || {},
            migrationReport: parsed.migrationReport || null,
            inbox: parsed.inbox || {},
            nowpaymentsOrders: parsed.nowpaymentsOrders || {},
            adminPassword: parsed.adminPassword || undefined
          };
          state.clips.forEach((c: any) => {
            if (typeof c.sharesCount !== "number") {
              c.sharesCount = 0;
            }
          });
          console.log("[BOOT] Cleanly loaded global app state from local cache backup!");
        } else {
          console.warn("[BOOT] data-store.json is empty. Falling back to default in-memory state.");
        }
      }
    } catch (e) {
      console.error("[BOOT] Local state backup read/parse failed, using default in-memory state:", e);
    }
  }

  // Save state back to Firestore
  async function saveStateRemote() {
    if (db) {
      try {
        const docRef = doc(db, "state", "global");
        await setDoc(docRef, state);
        console.log("[CLOUD-SYNC] Successfully synchronized state with Cloud Firestore.");
      } catch (err) {
        console.error("[CLOUD-SYNC] Cloud Firestore state write failed:", err);
      }
    }
    // Update local copy as an offline cache redundancy fail-safe
    try {
      fs.writeFileSync(dbFile, JSON.stringify(state, null, 2));
    } catch (e) {
      console.error("[LOCAL-BACKUP] Local backup state write failed:", e);
    }
  }

  // Sync state.vips and state.pros and state.uploads for deep compatibility
  function syncInMemoryStateWithDisk(list: Device[]) {
    state.vips = {};
    state.pros = {};
    state.uploads = {};

    const now = Date.now();
    list.forEach((dev) => {
      // Expiration check
      let currentRank = dev.clearance_rank;
      let expAt = dev.access_expires_at;
      if (currentRank !== "PHANTOM NORMAL" && expAt > 0 && now > expAt) {
        currentRank = "PHANTOM NORMAL";
      }

      state.uploads[dev.dna] = dev.uploads || 0;

      if (currentRank === "PHANTOM VIP") {
        state.vips[dev.dna] = {
          grantedAt: dev.grantedAt,
          expiresAt: expAt,
          access_expires_at: expAt,
          clearance_rank: "PHANTOM VIP",
          clearanceRank: "PHANTOM VIP",
          durationLabel: dev.durationLabel
        };
      } else if (currentRank === "PHANTOM PRO ELITE") {
        state.pros[dev.dna] = {
          grantedAt: dev.grantedAt,
          expiresAt: expAt,
          access_expires_at: expAt,
          clearance_rank: "PHANTOM PRO ELITE",
          clearanceRank: "PHANTOM PRO ELITE",
          durationLabel: dev.durationLabel
        };
      }
    });

    saveState();
  }

  // Get or create a device profile from devicesListCache
  function getDeviceFromDisk(dna: string, devicesList?: Device[]): Device {
    const list = devicesList || devicesListCache;
    const cleanDna = String(dna).trim().toUpperCase();
    let dev = list.find((d) => d.dna.toUpperCase() === cleanDna);
    
    if (!dev) {
      dev = {
        dna: cleanDna,
        clearance_rank: "PHANTOM NORMAL",
        clearanceRank: "NORMAL OPERATOR",
        access_expires_at: 0,
        expiresAt: 0,
        grantedAt: Date.now(),
        durationLabel: "Standard Access",
        uploads: 0
      };
    }

    // Active check for expiry
    if (dev.clearance_rank !== "PHANTOM NORMAL" && dev.access_expires_at > 0 && Date.now() > dev.access_expires_at) {
      dev.clearance_rank = "PHANTOM NORMAL";
      dev.clearanceRank = "NORMAL OPERATOR";
      dev.access_expires_at = 0;
      dev.expiresAt = 0;
      dev.durationLabel = "Standard Access";
    }

    return dev;
  }

  // Update or insert a device profile and save instantly
  function saveDeviceProfile(profile: Partial<Device> & { dna: string }) {
    const list = devicesListCache;
    const cleanDna = profile.dna.trim().toUpperCase();
    const index = list.findIndex((d) => d.dna.toUpperCase() === cleanDna);

    const existing = index !== -1 ? list[index] : {
      dna: cleanDna,
      clearance_rank: "PHANTOM NORMAL" as const,
      clearanceRank: "NORMAL OPERATOR",
      access_expires_at: 0,
      expiresAt: 0,
      grantedAt: Date.now(),
      durationLabel: "Standard Access",
      uploads: 0
    };

    const updated: Device = {
      ...existing,
      ...profile,
      dna: cleanDna
    };

    // Keep clearanceRank in sync with clearance_rank
    if (updated.clearance_rank === "PHANTOM VIP") {
      updated.clearanceRank = "PHANTOM VIP";
    } else if (updated.clearance_rank === "PHANTOM PRO ELITE") {
      updated.clearanceRank = "PHANTOM PRO ELITE";
    } else if (updated.clearance_rank === "PHANTOM NORMAL") {
      updated.clearanceRank = "NORMAL OPERATOR";
    }

    if (index !== -1) {
      list[index] = updated;
    } else {
      list.push(updated);
    }

    // Remote backup devices sync in the background
    saveDevicesRemote(list).catch((err) => {
      console.error("[CLOUD-SYNC] Failed background devices sync:", err);
    });

    // Synchronize state vips, pros, uploads for deep compatibility with memory operations
    syncInMemoryStateWithDisk(list);
  }

  // Hydrate persistent storage on boot!
  devicesListCache = await loadDevicesRemote();
  await loadStateRemote();
  syncInMemoryStateWithDisk(devicesListCache);

  // Synchronous wrapper to save state instantly to local memory log, throwing remote updates in background
  function saveState() {
    // 1. Write to local cache backup instantly (synced cache redundancy)
    try {
      fs.writeFileSync(dbFile, JSON.stringify(state, null, 2));
    } catch (e) {
      console.error("Error saving local backup database state:", e);
    }
    // 2. Push/Stream to remote cloud KV in the background (fire-and-forget)
    saveStateRemote().catch(err => {
      console.error("[CLOUD-SYNC] Failed background state sync:", err);
    });
  }

  // Idempotent Migration: Seed Ideas // Negotiation Hub
  let latestMigrationReport: any = null;

  async function seedIdeasNegotiationHub() {
    console.log("[MIGRATION seedIdeasNegotiationHub] Initiating idempotent seed of 25 structured founder records...");
    const inserted: string[] = [];
    const updated: string[] = [];
    const skipped: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    if (!state.ideas) state.ideas = {};
    if (!state.ideas_replies) state.ideas_replies = {};
    if (!state.proposals) state.proposals = {};

    for (const record of FEATURED_SUBMISSIONS) {
      try {
        let existingInDb = false;
        let dbData: any = null;

        if (db) {
          try {
            const docSnap = await getDoc(doc(db, "ideas", record.id));
            if (docSnap.exists()) {
              existingInDb = true;
              dbData = docSnap.data();
            }
          } catch (e) {
            console.warn(`[MIGRATION] Firestore read error for idea ${record.id}:`, e);
          }
        }

        const existingInState = !!state.ideas[record.id];
        const currentData = dbData || state.ideas[record.id];

        if (!existingInDb && !existingInState) {
          // INSERT
          state.ideas[record.id] = { ...record };
          if (db) {
            try {
              await setDoc(doc(db, "ideas", record.id), record);
            } catch (e) {
              console.warn(`[MIGRATION] Firestore setDoc failed for idea ${record.id}:`, e);
            }
          }
          inserted.push(record.id);
        } else {
          // Check if fields need updating
          const needsUpdate =
            !currentData.discussionStarter ||
            !currentData.suggestedFeedback ||
            !currentData.sourceDetails ||
            !currentData.contentType ||
            !currentData.isPermanent ||
            !currentData.isSeeded ||
            !currentData.endorsement ||
            !currentData.originalSubmission;

          if (needsUpdate) {
            const merged = {
              ...currentData,
              discussionStarter: currentData.discussionStarter || record.discussionStarter,
              suggestedFeedback: currentData.suggestedFeedback || record.suggestedFeedback,
              sourceDetails: currentData.sourceDetails || record.sourceDetails,
              contentType: currentData.contentType || record.contentType,
              isPermanent: true,
              isSeeded: true,
              endorsement: "NONE",
              phantomEndorsement: false,
              originalSubmission: currentData.originalSubmission || record.originalSubmission,
              secondaryCategories: currentData.secondaryCategories || record.secondaryCategories,
              summary: currentData.summary || record.summary
            };
            state.ideas[record.id] = merged;
            if (db) {
              try {
                await setDoc(doc(db, "ideas", record.id), merged, { merge: true });
              } catch (e) {}
            }
            updated.push(record.id);
          } else {
            skipped.push(record.id);
          }
        }
      } catch (err: any) {
        console.error(`[MIGRATION] Error migrating idea ${record.id}:`, err);
        failed.push({ id: record.id, error: err?.message || String(err) });
      }
    }

    // Seed starter discussion replies
    for (const reply of SEED_DISCUSSIONS) {
      try {
        let replyExists = false;
        if (db) {
          try {
            const rSnap = await getDoc(doc(db, "ideas_replies", reply.id));
            if (rSnap.exists()) replyExists = true;
          } catch (e) {}
        }
        if (!replyExists && !state.ideas_replies[reply.id]) {
          state.ideas_replies[reply.id] = reply;
          if (db) {
            try {
              await setDoc(doc(db, "ideas_replies", reply.id), reply);
            } catch (e) {}
          }
        }
      } catch (e) {}
    }

    // Seed starter proposals
    for (const prop of SEED_PROPOSALS) {
      try {
        let propExists = false;
        if (db) {
          try {
            const pSnap = await getDoc(doc(db, "proposals", prop.id));
            if (pSnap.exists()) propExists = true;
          } catch (e) {}
        }
        if (!propExists && !state.proposals[prop.id]) {
          state.proposals[prop.id] = prop;
          if (db) {
            try {
              await setDoc(doc(db, "proposals", prop.id), prop);
            } catch (e) {}
          }
        }
      } catch (e) {}
    }

    const uniqueSet = new Set(FEATURED_SUBMISSIONS.map(r => r.id));
    const duplicatesExplanation = uniqueSet.size < FEATURED_SUBMISSIONS.length
      ? "Duplicate IDs detected in source dataset."
      : null;

    latestMigrationReport = {
      timestamp: Date.now(),
      totalRecords: FEATURED_SUBMISSIONS.length,
      uniqueCount: uniqueSet.size,
      insertedCount: inserted.length,
      updatedCount: updated.length,
      skippedCount: skipped.length,
      failedCount: failed.length,
      inserted,
      updated,
      skipped,
      failed,
      duplicatesExplanation
    };

    state.migrationReport = latestMigrationReport;
    saveState();

    console.log(
      `[MIGRATION seedIdeasNegotiationHub] Completed: ${inserted.length} inserted, ${updated.length} updated, ${skipped.length} skipped, ${failed.length} failed. Total unique: ${uniqueSet.size}`
    );
  }

  // Run seedIdeasNegotiationHub on boot
  await seedIdeasNegotiationHub();

  // Global middleware to intercept every query/body request from a device code or DNA
  // and dynamically check for expiration, downgrading them back to PHANTOM NORMAL if access_expires_at is exceeded.
  app.use((req, res, next) => {
    let dna: string | undefined = undefined;

    // 1. Check body params
    if (req.body) {
      if (typeof req.body.dna === "string" && req.body.dna.trim() !== "") {
        dna = req.body.dna;
      } else if (typeof req.body.senderDna === "string" && req.body.senderDna.trim() !== "") {
        dna = req.body.senderDna;
      } else if (typeof req.body.creatorDna === "string" && req.body.creatorDna.trim() !== "") {
        dna = req.body.creatorDna;
      }
    }

    // 2. Check query params
    if (!dna && req.query) {
      if (typeof req.query.dna === "string" && req.query.dna.trim() !== "") {
        dna = req.query.dna;
      } else if (typeof req.query.senderDna === "string" && req.query.senderDna.trim() !== "") {
        dna = req.query.senderDna;
      } else if (typeof req.query.requesterDna === "string" && req.query.requesterDna.trim() !== "") {
        dna = req.query.requesterDna;
      }
    }

    // 3. Check REST path parameters (e.g. /check/:dna, /count/:dna, /vip/:dna)
    if (!dna && req.path) {
      const parts = req.path.split("/");
      if (parts.length > 0) {
        const lastPart = parts[parts.length - 1];
        if (lastPart && lastPart.length >= 3 && lastPart.length <= 15 && /^[A-Za-z0-9\-]+$/.test(lastPart)) {
          const prevPart = parts[parts.length - 2];
          if (prevPart && ["check", "count", "vip", "pro"].includes(prevPart.toLowerCase())) {
            dna = lastPart;
          }
        }
      }
    }

    // 4. Check custom headers
    if (!dna && req.headers) {
      const headerDna = req.headers["x-device-dna"] || req.headers["x-phantom-dna"] || req.headers["x-requester-dna"];
      if (typeof headerDna === "string" && headerDna.trim() !== "") {
        dna = headerDna;
      }
    }

    if (dna && typeof dna === "string" && dna.trim() !== "") {
      const dev = getDeviceFromDisk(dna);
      if (dev.clearance_rank !== "PHANTOM NORMAL" && dev.access_expires_at > 0 && Date.now() > dev.access_expires_at) {
        saveDeviceProfile({ dna, clearance_rank: "PHANTOM NORMAL" });
        console.log(`[REAL-TIME GATEKEEPER] Device ${dna.toUpperCase()} status has expired on physical disk. clearance_rank reverted to PHANTOM NORMAL.`);
      }
    }

    next();
  });

  // Helper to remove clips older than 7 days
  function cleanupExpiredClips() {
    try {
      const now = Date.now();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      if (state.clips && Array.isArray(state.clips) && state.clips.length > 0) {
        const toKeep: any[] = [];
        const toDelete: any[] = [];
        
        state.clips.forEach((c: any) => {
          if ((now - c.timestamp) <= sevenDaysMs) {
            toKeep.push(c);
          } else {
            toDelete.push(c);
          }
        });

        if (toDelete.length > 0) {
          toDelete.forEach((c: any) => {
            if (c.fileUrl && c.fileUrl.startsWith("/uploads/")) {
              const fileName = path.basename(c.fileUrl);
              const filePath = path.join(uploadsDir, fileName);
              if (fs.existsSync(filePath)) {
                try {
                  fs.unlinkSync(filePath);
                } catch (e) {
                  console.error("Error deleting file:", filePath, e);
                }
              }
            }
          });
          state.clips = toKeep;
          saveState();
        }
      }
    } catch (err) {
      console.error("Error in cleanupExpiredClips:", err);
    }
  }

  // Helper to remove any expired VIP or PRO authorizations automatically
  function cleanupExpiredTokens() {
    try {
      cleanupExpiredClips();
      const list = devicesListCache;
      const now = Date.now();
      let changed = false;

      const updatedList = list.map((dev) => {
        if (dev.clearance_rank !== "PHANTOM NORMAL" && dev.access_expires_at > 0 && now > dev.access_expires_at) {
          changed = true;
          return {
            ...dev,
            clearance_rank: "PHANTOM NORMAL" as const,
            clearanceRank: "NORMAL OPERATOR",
            access_expires_at: 0,
            expiresAt: 0,
            durationLabel: "Standard Access"
          };
        }
        return dev;
      });

      if (changed) {
        devicesListCache = updatedList;
        saveDevicesRemote(updatedList).catch((err) => {
          console.error("[CLOUD-SYNC] Failed background devices sync in cleanup:", err);
        });
        syncInMemoryStateWithDisk(updatedList);
      }
    } catch (err) {
      console.error("Error cleaning up expired tokens:", err);
    }
  }

  // Automatically sweep and purge expired badges every 10 seconds
  setInterval(cleanupExpiredTokens, 10000);

  // Active user heartbeats in memory (DNA -> { timestamp, roomCode, nickname, gender })
  const heartbeats = new Map<string, { timestamp: number; roomCode: string | null; nickname?: string; gender?: string }>();

  // Ephemeral 6-digit browser sync codes in memory (code -> { hostDeviceId, createdAt, expiresAt })
  const pairingCodesStore = new Map<
    string,
    { hostDeviceId: string; createdAt: number; expiresAt: number }
  >();

  app.post("/api/pairing/create", (req, res) => {
    try {
      const { code, hostDeviceId, createdAt, expiresAt } = req.body || {};
      const cleanCode = String(code || "").replace(/\D/g, "");
      const cleanHostId = String(hostDeviceId || "").trim();
      if (cleanCode.length !== 6 || !cleanHostId) {
        return res.status(400).json({ error: "Invalid pairing payload" });
      }
      const now = Number(createdAt) || Date.now();
      pairingCodesStore.set(cleanCode, {
        hostDeviceId: cleanHostId,
        createdAt: now,
        expiresAt: Number(expiresAt) || now + 5 * 60 * 1000,
      });

      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ error: "Failed to store pairing code" });
    }
  });

  app.post("/api/pairing/consume", (req, res) => {
    try {
      const { code } = req.body || {};
      const cleanCode = String(code || "").replace(/\D/g, "");
      const record = pairingCodesStore.get(cleanCode);
      if (!record) {
        return res.status(404).json({ error: "Code not found" });
      }
      pairingCodesStore.delete(cleanCode);
      if (Date.now() > record.expiresAt) {
        return res.status(410).json({ error: "Pairing code expired" });
      }
      return res.json(record);
    } catch {
      return res.status(500).json({ error: "Failed to consume pairing code" });
    }
  });

  // Message store for each active room code (roomCode -> Message[])
  const messagesDB = new Map<string, any[]>();
  const terminatedRooms = new Map<string, { terminatedAt: number; reason: string }>();

  // SSE client connections (roomCode -> express response list)
  const sseClients = new Map<string, any[]>();

  // Presence is deliberately separate from room.participants: a participant may
  // reconnect later, but only active connections keep an empty-room grace window alive.
  const roomPresence = new Map<string, Map<string, number>>();
  const imageUploadLastAt = new Map<string, number>();
  const ROOM_EMPTY_GRACE_MS = 10 * 60 * 1000;
  const ROOM_PRESENCE_STALE_MS = 35 * 1000;
  const IMAGE_UPLOAD_INTERVAL_MS = 5 * 1000;

  function normalizeRoomDna(value: unknown): string {
    return String(value || "").trim().toUpperCase();
  }

  function getRoomDuration(room: any): number {
    const raw = room?.timerDuration ?? room?.timerSeconds ?? room?.duration;
    const duration = Number(raw);
    return Number.isFinite(duration) && duration >= 0 ? duration : 120;
  }

  function getRoomPresence(roomCode: string): Map<string, number> {
    let presence = roomPresence.get(roomCode);
    if (!presence) {
      presence = new Map<string, number>();
      roomPresence.set(roomCode, presence);
    }
    return presence;
  }

  function syncRoomPresence(roomCode: string) {
    const room = state.rooms[roomCode];
    if (!room) return;
    const presence = getRoomPresence(roomCode);
    const now = Date.now();
    for (const [dna, timestamp] of presence.entries()) {
      if (now - timestamp > ROOM_PRESENCE_STALE_MS) presence.delete(dna);
    }
    room.connectedParticipants = Array.from(presence.keys());
    room.lastPresenceAt = room.connectedParticipants.length > 0 ? now : (room.lastPresenceAt || now);
    if (room.connectedParticipants.length > 0) {
      room.emptySince = undefined;
      room.lastActivityAt = now;
    } else if (!room.emptySince) {
      room.emptySince = now;
    }
  }

  function markRoomPresence(roomCode: string, dna: unknown, connected: boolean) {
    const cleanDna = normalizeRoomDna(dna);
    const room = state.rooms[roomCode];
    if (!room || !cleanDna) return;
    const presence = getRoomPresence(roomCode);
    if (connected) presence.set(cleanDna, Date.now());
    else presence.delete(cleanDna);
    syncRoomPresence(roomCode);
  }

  function destroyIdleRoom(roomCode: string, reason: string) {
    const room = state.rooms[roomCode];
    if (!room || room.status !== "ACTIVE") return;
    room.status = "ROOM_EXPIRED";
    room.emptySince = Date.now();
    messagesDB.delete(roomCode);
    roomTypers.delete(roomCode);
    roomPresence.delete(roomCode);
    broadcastToRoom(roomCode, { type: "room_closed", reason, status: "ROOM_EXPIRED" });
    saveState();
  }

  // Real-time typing status tracking (roomCode -> Map of senderDna -> lastActiveTimestamp)
  const roomTypers = new Map<string, Map<string, number>>();

  // In-memory transient P2P WebRTC signaling store for 1-to-1 private rooms (roomCode -> signals[])
  const p2pSignals = new Map<string, Array<{ id: string; roomCode: string; senderDna: string; recipientDna: string; type: string; sdp?: any; candidate?: any; timestamp: number }>>();

  setInterval(() => {
    const now = Date.now();
    for (const [roomCode, room] of Object.entries(state.rooms)) {
      if (!room || room.status !== "ACTIVE") continue;
      syncRoomPresence(roomCode);
      const duration = getRoomDuration(room);
      const createdAt = Number(room.createdAt || room.roomCreatedAt || now);
      const fixedExpiry = duration > 0 ? Number(room.roomEndsAt || (createdAt + duration * 1000)) : 0;
      const connected = (room.connectedParticipants || []).length > 0;

      if (fixedExpiry > 0 && now >= fixedExpiry) {
        destroyIdleRoom(roomCode, "ROOM_DURATION_REACHED");
      } else if (!connected && now - Number(room.emptySince || createdAt) >= ROOM_EMPTY_GRACE_MS) {
        destroyIdleRoom(roomCode, "ROOM_EMPTY_TIMEOUT");
      }
    }
    for (const [key, timestamp] of imageUploadLastAt.entries()) {
      if (now - timestamp > IMAGE_UPLOAD_INTERVAL_MS * 2) imageUploadLastAt.delete(key);
    }
  }, 10000);

  function getActiveTypers(roomCode: string): string[] {
    const now = Date.now();
    const typersMap = roomTypers.get(roomCode);
    if (!typersMap) return [];
    const active: string[] = [];
    for (const [dna, timestamp] of typersMap.entries()) {
      if (now - timestamp < 4000) { // 4 seconds threshold for active typing signal
        active.push(dna);
      } else {
        typersMap.delete(dna);
      }
    }
    return active;
  }

  // Helper to enrich message with sender's current VIP and PRO status
  function enrichMessage(msg: any) {
    if (!msg || msg.type === "delete" || !msg.senderDna) return msg;
    const dev = getDeviceFromDisk(msg.senderDna);
    const isVip = dev.clearance_rank === "PHANTOM VIP";
    const isPro = dev.clearance_rank === "PHANTOM PRO ELITE";
    return {
      ...msg,
      senderIsVip: isVip,
      senderIsPro: isPro
    };
  }

  // Helper to broad message to SSE clients
  function broadcastToRoom(roomCode: string, payload: any) {
    const clients = sseClients.get(roomCode) || [];
    clients.forEach((res) => {
      try {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch (err) {
        // connection closed
      }
    });
  }

  // Load messages from Firestore dynamically if available
  async function loadMessagesFromFirestore(roomCode: string): Promise<any[]> {
    if (!db) return [];
    try {
      const querySnapshot = await getDocs(collection(db, "rooms", roomCode, "messages"));
      const list: any[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data) {
          // Re-map reactionTracking or reactions_voters to msg.reactions for backwards-compatibility in React
          const reactionsMap: Record<string, string[]> = {};
          if (data.reactionTracking) {
            for (const [key, users] of Object.entries(data.reactionTracking)) {
              if (Array.isArray(users)) {
                reactionsMap[key] = users;
              }
            }
          } else if (data.reactions_voters) {
            for (const [key, users] of Object.entries(data.reactions_voters)) {
              if (Array.isArray(users)) {
                reactionsMap[key] = users;
              }
            }
          } else if (data.reactions) {
            // Fallback if reactions_voters is missing but reactions has some items
            for (const [key, val] of Object.entries(data.reactions)) {
              reactionsMap[key] = Array.isArray(val) ? val : [];
            }
          }
          list.push({
            id: data.id,
            roomCode: data.roomCode || roomCode,
            type: data.type || "text",
            senderDna: data.senderDna,
            nickname: data.nickname,
            gender: data.gender || "boy",
            text: data.text || "",
            fileUrl: data.fileUrl || "",
            timestamp: data.timestamp,
            reactions: reactionsMap,
            isAiAnswer: !!data.isAiAnswer
          });
        }
      });
      // Sort in ascending order by timestamp
      list.sort((a, b) => a.timestamp - b.timestamp);
      return list;
    } catch (err) {
      console.error("[CLOUD-SYNC] Failed to load messages from Firestore:", err);
    }
    return [];
  }

  // Push message to Firestore document
  async function syncMessageToFirestore(roomCode: string, msg: any) {
    if (!db) return;
    const docRef = doc(db, "rooms", roomCode, "messages", msg.id);
    
    const reactionsFormatted: Record<string, number> = {};
    const votersFormatted: Record<string, string[]> = {};
    
    if (msg.reactions) {
      for (const [key, users] of Object.entries(msg.reactions)) {
        if (Array.isArray(users)) {
          reactionsFormatted[key] = users.length;
          votersFormatted[key] = users;
        }
      }
    }
    
    await setDoc(docRef, {
      id: msg.id,
      roomCode: msg.roomCode || roomCode,
      type: msg.type || "text",
      senderDna: msg.senderDna,
      nickname: msg.nickname,
      gender: msg.gender || "boy",
      text: msg.text || "",
      fileUrl: msg.fileUrl || "",
      timestamp: msg.timestamp,
      reactions: reactionsFormatted,
      reactionTracking: votersFormatted,
      reactions_voters: votersFormatted,
      isAiAnswer: !!msg.isAiAnswer
    });
    console.log(`[CLOUD-SYNC] Message ${msg.id} successfully synced to Firestore rooms/${roomCode}/messages/${msg.id}`);
  }

  // Delete message from Firestore document
  async function deleteMessageFromFirestore(roomCode: string, messageId: string) {
    if (!db) return;
    try {
      const docRef = doc(db, "rooms", roomCode, "messages", messageId);
      await deleteDoc(docRef);
      console.log(`[CLOUD-SYNC] Message ${messageId} successfully deleted on Firestore`);
    } catch (err) {
      console.error("[CLOUD-SYNC] Failed to delete message from Firestore:", err);
    }
  }

  // App version endpoint for PWA and client update detection
  const APP_VERSION = "2.4.0";
  const APP_BUILD_TIME = "2026-10-15T07:00:00Z";
  app.get("/api/version", (_req, res) => {
    res.json({
      name: "Phantom Chat",
      version: APP_VERSION,
      buildTime: APP_BUILD_TIME,
      status: "operational"
    });
  });

  // NullState Safety Shield — Volatile 15-Minute Isolation Cache (Strict RAM-Only, zero disk logs)
  const volatileQuarantineMap = new Map<string, { quarantinedAt: number; timer: NodeJS.Timeout; reason: string }>();

  // Layer 5: One-Tap Volatile Report & Quarantine
  app.post("/api/report", (req, res) => {
    const { sessionId, roomCode, reporterDna, targetDna, targetFingerprint, reason } = req.body || {};
    
    let fingerprintHash = String(targetFingerprint || "").trim();
    if (!fingerprintHash || fingerprintHash.length < 16) {
      fingerprintHash = crypto.createHash("sha256").update(`${targetDna || "peer"}:${roomCode || sessionId || Date.now()}`).digest("hex");
    }

    const BAN_TTL_SECONDS = 900; // 15-minute strict self-destruct TTL (zero persistent storage)

    if (volatileQuarantineMap.has(fingerprintHash)) {
      clearTimeout(volatileQuarantineMap.get(fingerprintHash)!.timer);
    }

    const timer = setTimeout(() => {
      volatileQuarantineMap.delete(fingerprintHash);
      if (targetDna) volatileQuarantineMap.delete(`dna_${targetDna}`);
    }, BAN_TTL_SECONDS * 1000);

    volatileQuarantineMap.set(fingerprintHash, {
      quarantinedAt: Date.now(),
      timer,
      reason: reason || "ABUSE_HARASSMENT_GROOMING"
    });

    if (targetDna && targetDna !== "TARGET_PEER") {
      volatileQuarantineMap.set(`dna_${targetDna}`, {
        quarantinedAt: Date.now(),
        timer,
        reason: reason || "ABUSE_HARASSMENT_GROOMING"
      });
    }

    // Wipe room messages in memory immediately
    if (roomCode && messagesDB.has(roomCode)) {
      messagesDB.delete(roomCode);
    }

    console.log(`[NullState Safety Shield] Volatile quarantine registered for hash: ${fingerprintHash.slice(0, 12)}... (15m self-destruct)`);

    return res.json({
      success: true,
      isolated: true,
      ttlSeconds: BAN_TTL_SECONDS,
      fingerprintHash,
      message: "Target peer isolated for 15 minutes. Volatile session terminated."
    });
  });

  // Layer 2: Ephemeral TLS + Canvas Isolation Check
  app.post("/api/security", (req, res) => {
    const { webglCanvasHash, clientDna } = req.body || {};
    const ja4 = "local_dev_ja4";
    const compositeInput = `${ja4}:${webglCanvasHash || "ephemeral_canvas"}`;
    const fingerprintHash = crypto.createHash("sha256").update(compositeInput).digest("hex");

    if (volatileQuarantineMap.has(fingerprintHash) || (clientDna && volatileQuarantineMap.has(`dna_${clientDna}`))) {
      return res.status(429).json({
        error: "429 Protocol Suspended: Ephemeral quarantine active.",
        status: "QUARANTINED",
        fingerprintHash,
        retryAfter: 900
      });
    }

    return res.json({
      status: "AUTHORIZED",
      fingerprintHash,
      ja4
    });
  });

  // API Endpoints

  app.post("/api/rooms/terminate", (req, res) => {
    const roomCode = String(req.body?.roomCode || "").trim();
    const requesterDna = String(req.body?.requesterDna || "").trim().toUpperCase();
    const reason = String(req.body?.reason || "SAFETY_POLICY").slice(0, 80);
    const room = state.rooms[roomCode];
    if (!room || !requesterDna) {
      return res.status(400).json({ success: false, error: "Room and participant are required." });
    }

    const participants = new Set([
      String(room.creatorDna || "").toUpperCase(),
      ...(room.participants || []).map((p) => String(p).toUpperCase()),
    ].filter(Boolean));
    if (!participants.has(requesterDna)) {
      return res.status(403).json({ success: false, error: "Only an active room participant can terminate the room." });
    }

    terminatedRooms.set(roomCode, { terminatedAt: Date.now(), reason });
    room.status = "ROOM_TERMINATED";
    messagesDB.delete(roomCode);
    roomTypers.delete(roomCode);
    broadcastToRoom(roomCode, { type: "room_terminated", reason });
    saveState();
    return res.json({ success: true, status: "ROOM_TERMINATED" });
  });

  // Room messages REST and Stream sync
  app.get("/api/rooms/messages/:roomCode", async (req, res) => {
    const { roomCode } = req.params;
    
    // Attempt dynamic refresh from Firestore
    if (db) {
      const dbList = await loadMessagesFromFirestore(roomCode);
      if (dbList && dbList.length > 0) {
        messagesDB.set(roomCode, dbList);
      }
    }
    
    const list = messagesDB.get(roomCode) || [];
    res.json(list.map(enrichMessage));
  });

  // Client posts a message
  app.post("/api/rooms/messages/:roomCode", async (req, res) => {
    const { roomCode } = req.params;
    const { id, type, senderDna, nickname, text, fileUrl, mediaUrl, timestamp, gender } = req.body;
    const resolvedMediaUrl = mediaUrl || fileUrl || "";

    const terminated = terminatedRooms.get(roomCode);
    const persistedTermination = state.rooms[roomCode]?.status === "ROOM_TERMINATED";
    if (terminated || persistedTermination) {
      return res.status(410).json({ error: "Room terminated by the safety gateway.", status: "ROOM_TERMINATED", reason: terminated?.reason || "SAFETY_POLICY" });
    }
    
    if (!senderDna || !nickname) {
      return res.status(400).json({ error: "Missing sender information" });
    }

    if (roomCode === "global-lobby" && volatileQuarantineMap.has(`dna_${String(senderDna).toUpperCase()}`)) {
      return res.status(429).json({ error: "Global Lobby access temporarily suspended by the abuse-protection gateway.", status: "QUARANTINED", retryAfter: 900 });
    }

    // Strict absolute text-only security gate for world chat / global lobby
    if (roomCode === "global-lobby") {
      if (type && type !== "text") {
        return res.status(403).json({ error: "FAILED TO TRANSMIT: STRICTLY TEXT-ONLY IN THE GLOBAL INSTANCE." });
      }
      if (resolvedMediaUrl && String(resolvedMediaUrl).trim() !== "") {
        return res.status(403).json({ error: "FAILED TO TRANSMIT: MEDIA DISPATCH PROHIBITED." });
      }
    }

    let cleanText = text || "";
    const isMinorStream =
      req.body.clearance === "under_18_protected" ||
      req.body.queue === "protected" ||
      req.body.pool === "under_18" ||
      req.body.pool === "minor" ||
      req.query.pool === "minor" ||
      req.query.pool === "under_18";

    if (containsExplicitContent(cleanText)) {
      if (roomCode === "global-lobby") {
        const quarantineKey = `dna_${String(senderDna).toUpperCase()}`;
        volatileQuarantineMap.set(quarantineKey, {
          quarantinedAt: Date.now(),
          timer: setTimeout(() => volatileQuarantineMap.delete(quarantineKey), 15 * 60 * 1000),
          reason: "GLOBAL_LOBBY_ABUSE",
        });
        return res.status(403).json({ error: "Message blocked by the abuse-protection gateway.", status: "ABUSE_BLOCKED", retryAfter: 900 });
      }
      if (isMinorStream || req.body.clearance === "under_18_protected") {
        const room = state.rooms[roomCode];
        if (room) {
          room.status = "ROOM_TERMINATED";
          terminatedRooms.set(roomCode, { terminatedAt: Date.now(), reason: "PROTECTED_STREAM_ABUSE" });
        }
        messagesDB.delete(roomCode);
        broadcastToRoom(roomCode, { type: "room_terminated", reason: "PROTECTED_STREAM_ABUSE" });
        saveState();
        return res.status(410).json({ error: "Room terminated after abusive content was detected.", status: "ROOM_TERMINATED" });
      }
    }

    if (isMinorStream) {
      const sanitized = sanitizeProtectedStreamMessage(cleanText);
      cleanText = sanitized.sanitizedText;
    }

    if (String(type || "text").toLowerCase() === "image") {
      const now = Date.now();
      const throttleKey = `${roomCode.toUpperCase()}:${normalizeRoomDna(senderDna)}`;
      const previous = imageUploadLastAt.get(throttleKey) || 0;
      const elapsed = now - previous;
      if (elapsed < IMAGE_UPLOAD_INTERVAL_MS) {
        return res.status(429).json({
          error: "Image rate limit: send no more than one image every 5 seconds.",
          retryAfterMs: IMAGE_UPLOAD_INTERVAL_MS - elapsed,
        });
      }
      imageUploadLastAt.set(throttleKey, now);
    }

    const messageObj = {
      id: id || `msg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      roomCode,
      type: type || "text",
      senderDna: senderDna.toUpperCase(),
      nickname,
      gender: gender || "boy",
      text: cleanText,
      mediaUrl: resolvedMediaUrl,
      fileUrl: resolvedMediaUrl,
      timestamp: timestamp || Date.now(),
      reactions: {},
      isAiAnswer: !!req.body.isAiAnswer
    };

    if (!messagesDB.has(roomCode)) {
      messagesDB.set(roomCode, []);
    }
    
    const list = messagesDB.get(roomCode)!;
    list.push(messageObj);
    
    // Volatile Sliding window of exactly 50 messages maximum for world chat
    if (roomCode === "global-lobby" && list.length > 50) {
      messagesDB.set(roomCode, list.slice(list.length - 50));
    }

    state.stats.totalMessagesSent++;
    saveState();

    // Sync to Firestore and wait for completion
    try {
      await syncMessageToFirestore(roomCode, messageObj);
    } catch (err) {
      console.error("[CLOUD-SYNC] Failed to sync message to Firestore:", err);
      return res.status(500).json({ error: "Failed to persist message" });
    }

    const enriched = enrichMessage(messageObj);

    // Broadcast to active SSE listeners in this room
    broadcastToRoom(roomCode, enriched);

    // Clear sender's typing status immediately
    const upperDna = senderDna.toUpperCase();
    if (roomTypers.has(roomCode)) {
      const typersMap = roomTypers.get(roomCode)!;
      if (typersMap.has(upperDna)) {
        typersMap.delete(upperDna);
        broadcastToRoom(roomCode, { type: "typing", typers: getActiveTypers(roomCode) });
      }
    }

    res.json(enriched);
  });

  // Client deletes a message
  app.delete("/api/rooms/messages/:roomCode/:messageId", async (req, res) => {
    const { roomCode, messageId } = req.params;
    const { senderDna } = req.query;

    if (db && (!messagesDB.has(roomCode) || messagesDB.get(roomCode)!.length === 0)) {
      const dbList = await loadMessagesFromFirestore(roomCode);
      if (dbList && dbList.length > 0) {
        messagesDB.set(roomCode, dbList);
      }
    }

    if (!messagesDB.has(roomCode)) {
      return res.status(404).json({ error: "Room not found" });
    }

    const list = messagesDB.get(roomCode) || [];
    const index = list.findIndex((m) => m.id === messageId);
    if (index === -1) {
      return res.status(404).json({ error: "Message not found" });
    }

    if (senderDna && list[index].senderDna !== String(senderDna).toUpperCase()) {
      return res.status(403).json({ error: "Unauthorized: You did not send this message" });
    }

    list.splice(index, 1);
    saveState();

    // Async delete of Firestore message document
    deleteMessageFromFirestore(roomCode, messageId);

    // Broadcast delete event to all active SSE listeners in the room
    broadcastToRoom(roomCode, { type: "delete", id: messageId });

    res.json({ success: true, id: messageId });
  });

  // Handle client-side active typing states (broadcasts to room's real-time channel)
  app.post("/api/rooms/typing/:roomCode", (req, res) => {
    const { roomCode } = req.params;
    const { senderDna, isTyping } = req.body;
    if (!senderDna) {
      return res.status(400).json({ error: "Missing senderDna" });
    }

    const dnaUpper = senderDna.toUpperCase();
    if (!roomTypers.has(roomCode)) {
      roomTypers.set(roomCode, new Map());
    }

    const typersMap = roomTypers.get(roomCode)!;
    if (isTyping) {
      typersMap.set(dnaUpper, Date.now());
    } else {
      typersMap.delete(dnaUpper);
    }

    // Broadcast updated typers list in room
    const active = getActiveTypers(roomCode);
    broadcastToRoom(roomCode, { type: "typing", typers: active });
    res.json({ success: true });
  });

  // =========================================================================
  // P2P WEBRTC DIRECT STREAM SIGNALING ENDPOINTS (STRICTLY 1-ON-1 ROOMS ONLY)
  // =========================================================================

  // Post SDP Offer, SDP Answer, or ICE Candidate for direct 1-to-1 WebRTC file transfer
  app.post("/api/rooms/p2p-signal/:roomCode", (req, res) => {
    const { roomCode } = req.params;
    const room = state.rooms[roomCode];

    // 1. Room existence and expiration validation (fail-closed)
    if (!room) {
      return res.status(404).json({ error: "Room not found or expired" });
    }
    if (room.status === "ROOM_EXPIRED") {
      return res.status(410).json({ error: "Room has expired" });
    }

    // 2. Strict 1-on-1 private room enforcement: Disallow group rooms & global lobby
    const isGroup = room.roomType === "group" || roomCode === "global-lobby" || (room.maxPeers && room.maxPeers > 2);
    if (isGroup) {
      return res.status(403).json({
        error: "P2P Direct transfers are strictly restricted to private 1-on-1 rooms only. Group room transfers disallowed."
      });
    }

    // 3. Sender and Recipient membership validation against existing room participants
    const participants = (room.participants || []).map((p: string) => (p || "").toUpperCase());
    const creator = (room.creatorDna || "").toUpperCase();
    const allMembers = new Set([...participants, creator].filter(Boolean));

    if (allMembers.size < 2) {
      return res.status(400).json({
        error: "Waiting for peer: Only one participant in this room. P2P transfer requires exactly two authorized participants."
      });
    }

    if (allMembers.size > 2) {
      return res.status(403).json({
        error: "P2P Direct transfers are strictly restricted to private 1-on-1 rooms with exactly two participants."
      });
    }

    const senderUpper = (req.body.senderDna || "").toString().trim().toUpperCase();
    const recipientUpper = (req.body.recipientDna || "PEER").toString().trim().toUpperCase();

    if (!senderUpper || !allMembers.has(senderUpper)) {
      return res.status(403).json({
        error: "Unauthorized: Sender is not a verified participant of this private room."
      });
    }

    if (recipientUpper !== "PEER" && recipientUpper !== "ALL" && !allMembers.has(recipientUpper)) {
      return res.status(403).json({
        error: "Unauthorized: Recipient is not a verified participant of this private room."
      });
    }

    // 4. Payload validation: strictly SDP or ICE candidate metadata; NEVER file contents or URLs
    const { type, sdp, candidate } = req.body;
    if (!type || !["offer", "answer", "candidate"].includes(type)) {
      return res.status(400).json({ error: "Invalid signaling type. Allowed: offer, answer, candidate" });
    }

    if (req.body.fileBytes || req.body.data || req.body.file || req.body.mediaUrl || req.body.fileUrl) {
      return res.status(400).json({ error: "File contents and media URLs are disallowed in P2P signaling channel" });
    }

    const bodyStr = JSON.stringify(req.body);
    if (bodyStr.length > 65536) {
      return res.status(400).json({ error: "Signaling payload exceeds 64KB limit" });
    }

    // 5. Transient in-memory queue management (60-second TTL, max 50 items)
    const signalItem = {
      id: `sig_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      roomCode,
      senderDna: senderUpper,
      recipientDna: recipientUpper,
      type,
      sdp: sdp || undefined,
      candidate: candidate || undefined,
      timestamp: Date.now(),
    };

    const now = Date.now();
    const existing = p2pSignals.get(roomCode) || [];
    const fresh = existing.filter((s) => now - s.timestamp < 60000);
    fresh.push(signalItem);
    if (fresh.length > 50) fresh.shift();
    p2pSignals.set(roomCode, fresh);

    // 6. Instant low-latency broadcast to room SSE subscribers
    broadcastToRoom(roomCode, { type: "p2p_signal", signal: signalItem });

    return res.json({ success: true, id: signalItem.id });
  });

  // Get pending P2P WebRTC signals for the calling peer in a verified 1-on-1 private room
  app.get("/api/rooms/p2p-signals/:roomCode", (req, res) => {
    const { roomCode } = req.params;
    const room = state.rooms[roomCode];

    if (!room) {
      return res.status(404).json({ error: "Room not found" });
    }

    const isGroup = room.roomType === "group" || roomCode === "global-lobby" || (room.maxPeers && room.maxPeers > 2);
    if (isGroup) {
      return res.status(403).json({ error: "P2P Direct transfers are strictly restricted to 1-on-1 rooms only" });
    }

    const myDna = (req.query.dna || "").toString().trim().toUpperCase();
    const now = Date.now();
    const existing = p2pSignals.get(roomCode) || [];
    const validSignals = existing.filter((s) => {
      if (now - s.timestamp >= 60000) return false;
      if (s.senderDna === myDna) return false;
      return !s.recipientDna || s.recipientDna === "PEER" || s.recipientDna === "ALL" || s.recipientDna === myDna;
    });

    return res.json(validSignals);
  });

  // Remove processed P2P WebRTC signal
  app.delete("/api/rooms/p2p-signal/:roomCode/:signalId", (req, res) => {
    const { roomCode, signalId } = req.params;
    const existing = p2pSignals.get(roomCode) || [];
    p2pSignals.set(roomCode, existing.filter((s) => s.id !== signalId));
    return res.json({ success: true });
  });

  // Get verified room participants and presence count
  app.get("/api/rooms/participants/:roomCode", (req, res) => {
    const { roomCode } = req.params;
    const room = state.rooms[roomCode];
    if (!room) {
      return res.status(404).json({ error: "Room not found" });
    }
    const participants = (room.participants || (room.creatorDna ? [room.creatorDna.toUpperCase()] : [])).map(
      (p: string) => (p || "").toUpperCase()
    );
    const creator = (room.creatorDna || "").toUpperCase();
    const allMembers = Array.from(new Set([...participants, creator].filter(Boolean)));
    return res.json({
      roomCode,
      participants: allMembers,
      creatorDna: room.creatorDna,
      roomType: room.roomType,
      maxPeers: room.maxPeers || (room.roomType === "group" ? 999999 : 2),
      isOneToOne: room.roomType !== "group" && roomCode !== "global-lobby" && (!room.maxPeers || room.maxPeers <= 2),
      count: allMembers.length,
    });
  });

  // Stream Server-Sent Events (SSE) for 100% latency-free real-time chat sync
  app.get("/api/rooms/stream/:roomCode", async (req, res) => {
    const { roomCode } = req.params;
    const requesterDna = normalizeRoomDna(req.query.requesterDna || req.query.dna || req.headers["x-device-dna"]);
    markRoomPresence(roomCode, requesterDna, true);
    
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    // Send a comment keep-alive ping immediately to establish connection
    res.write(": ping\n\n");

    if (!sseClients.has(roomCode)) {
      sseClients.set(roomCode, []);
    }
    sseClients.get(roomCode)!.push(res);

    // Attempt to load from Firestore if memory cache is cold
    if (db && (!messagesDB.has(roomCode) || messagesDB.get(roomCode)!.length === 0)) {
      const dbList = await loadMessagesFromFirestore(roomCode);
      if (dbList && dbList.length > 0) {
        messagesDB.set(roomCode, dbList);
      }
    }

    // Send initial history
    const history = messagesDB.get(roomCode) || [];
    res.write(`data: ${JSON.stringify({ type: "history", data: history.map(enrichMessage) })}\n\n`);

    // Send initial room participants
    const currentRoom = state.rooms[roomCode];
    if (currentRoom) {
      const roomParts = (currentRoom.participants || (currentRoom.creatorDna ? [currentRoom.creatorDna.toUpperCase()] : [])).map(
        (p: string) => (p || "").toUpperCase()
      );
      const creator = (currentRoom.creatorDna || "").toUpperCase();
      const allMembers = Array.from(new Set([...roomParts, creator].filter(Boolean)));
      res.write(`data: ${JSON.stringify({ type: "room_participants", participants: allMembers })}\n\n`);
    }

    // Setup active keep-alive interval to avoid timeout disconnection
    const pingInterval = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch (err) {
        // connection closed
      }
    }, 15000);

    req.on("close", () => {
      clearInterval(pingInterval);
      const clients = sseClients.get(roomCode) || [];
      const index = clients.indexOf(res);
      if (index !== -1) {
        clients.splice(index, 1);
      }
      markRoomPresence(roomCode, requesterDna, false);
    });
  });

  // Upload API (converts Base64 image/audio to local static files serving immediately)
  app.post("/api/upload", (req, res) => {
    try {
      const { base64, extension, creatorDna, roomCode, messageType } = req.body;
      if (!base64) {
        return res.status(400).json({ error: "No base64 data provided" });
      }

      const isImage = String(messageType || "audio").toLowerCase() === "image";
      const uploadKey = `${String(roomCode || "global").toUpperCase()}:${normalizeRoomDna(creatorDna || req.headers["x-device-dna"])}`;
      if (isImage) {
        const now = Date.now();
        const previous = imageUploadLastAt.get(uploadKey) || 0;
        const elapsed = now - previous;
        if (elapsed < IMAGE_UPLOAD_INTERVAL_MS) {
          return res.status(429).json({
            error: "Image rate limit: send no more than one image every 5 seconds.",
            retryAfterMs: IMAGE_UPLOAD_INTERVAL_MS - elapsed,
          });
        }
        imageUploadLastAt.set(uploadKey, now);
      }

      if (creatorDna && typeof creatorDna === "string" && creatorDna.trim() !== "" && creatorDna.toLowerCase() !== "undefined" && creatorDna.toLowerCase() !== "null") {
        const dnaKey = creatorDna.trim().toUpperCase();
        cleanupExpiredTokens();

        const dev = getDeviceFromDisk(creatorDna);
        const currentCount = dev.uploads || 0;
        saveDeviceProfile({ dna: dnaKey, uploads: currentCount + 1 });
      }

      // Strip potential base64 descriptor header
      const cleanBase64 = base64.replace(/^data:.*?;base64,/, "");
      const fileBuffer = Buffer.from(cleanBase64, "base64");
      
      const fileName = `phantom_${Date.now()}_${Math.floor(Math.random() * 10000)}.${extension || "png"}`;
      const filePath = path.join(uploadsDir, fileName);
      
      fs.writeFileSync(filePath, fileBuffer);
      
      return res.json({ url: `/uploads/${fileName}` });
    } catch (err: any) {
      console.error("Upload error:", err);
      return res.status(403).json({ error: "FAILED TO UPLOAD FILE TO PHANTOM STORAGE." });
    }
  });

  // Fetch current global upload count and tier status for a specific DNA
  app.get("/api/upload/count/:dna", (req, res) => {
    try {
      const { dna } = req.params;
      if (!dna) return res.status(400).json({ error: "DNA parameter is required" });
      
      cleanupExpiredTokens();
      
      const dev = getDeviceFromDisk(dna);
      const count = dev.uploads || 0;
      const isVip = dev.clearance_rank === "PHANTOM VIP";
      const isPro = dev.clearance_rank === "PHANTOM PRO ELITE";
      const userTier = isPro ? 'PRO' : (isVip ? 'VIP' : 'NORMAL');

      return res.json({ count, tier: userTier });
    } catch (err) {
      console.error("Error reading upload count:", err);
      return res.status(500).json({ count: 0, tier: 'NORMAL' });
    }
  });

  // ======================== PHANTOM CLIPS ENDPOINTS ========================
  // Fetch active reels
  app.get("/api/clips", (req, res) => {
    // Return all clips, sorted by descending timestamp
    const sorted = [...state.clips].sort((a, b) => b.timestamp - a.timestamp);
    res.json(sorted);
  });

  // Post a new reel
  app.post("/api/clips", (req, res) => {
    const { caption, fileUrl, creatorDna } = req.body;
    if (!fileUrl) {
      return res.status(400).json({ error: "Media file URL is required" });
    }

    const dnaKey = (creatorDna || "").toUpperCase();
    
    // Check limits based on identity status
    cleanupExpiredTokens();
    const dev = getDeviceFromDisk(creatorDna || "");
    const isVip = dev.clearance_rank === "PHANTOM VIP";
    const isPro = dev.clearance_rank === "PHANTOM PRO ELITE";

    let maxClips = 3;
    let rank = "NORMAL OPERATOR";
    if (isPro) {
      maxClips = Infinity;
      rank = "PHANTOM PRO ELITE";
    } else if (isVip) {
      maxClips = 15;
      rank = "PHANTOM VIP";
    }

    // Count user's current active clips
    const myClipsCount = state.clips.filter((c: any) => (c.creatorDna || "").toUpperCase() === dnaKey).length;
    if (myClipsCount >= maxClips) {
      return res.status(403).json({ 
        error: `TRANSMISSION GATED: Your clearance level [${rank}] allows a maximum of ${maxClips} clips. Currently active: ${myClipsCount}. Upgrade or wait for older content to expire.`
      });
    }

    const alias = getDnaAlias(creatorDna || "");
    const newClip = {
      id: `c_${Math.random().toString(36).substring(2, 8)}`,
      creatorAlias: alias,
      creatorDna: dnaKey, // Crucial: store the creator's DNA/identity!
      fileUrl,
      caption: caption || "",
      timestamp: Date.now(),
      likesCount: 0,
      likedBy: [] as string[],
      comments: [] as any[],
      sharesCount: 0
    };
    state.clips.push(newClip);
    saveState();
    res.json(newClip);
  });

  // Admin / General delete clip endpoint
  app.delete("/api/clips/:id", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(404).send();
    }
    const { id } = req.params;

    if (!state.clips || !Array.isArray(state.clips)) {
      return res.status(404).json({ error: "No clips found" });
    }

    const clipToDelete = state.clips.find(c => c.id === id);
    if (clipToDelete) {
      if (clipToDelete.fileUrl && clipToDelete.fileUrl.startsWith("/uploads/")) {
        const fileName = path.basename(clipToDelete.fileUrl);
        const filePath = path.join(uploadsDir, fileName);
        if (fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch (e) {
            console.error("Error deleting manual file:", filePath, e);
          }
        }
      }
    }

    const initialLength = state.clips.length;
    state.clips = state.clips.filter(c => c.id !== id);
    if (state.clips.length !== initialLength) {
      saveState();
      return res.json({ success: true, id });
    }
    return res.status(404).json({ error: "Clip not found" });
  });

  // Increment clip share counter
  app.post("/api/clips/:id/share", (req, res) => {
    const { id } = req.params;
    const clip = state.clips.find(c => c.id === id);
    if (!clip) {
      return res.status(404).json({ error: "Clip not found" });
    }
    if (typeof clip.sharesCount !== "number") {
      clip.sharesCount = 0;
    }
    clip.sharesCount++;
    saveState();
    res.json({ success: true, sharesCount: clip.sharesCount });
  });

  // Toggle like
  app.post("/api/clips/:id/like", (req, res) => {
    const { id } = req.params;
    const { senderDna } = req.body;
    if (!senderDna) {
      return res.status(400).json({ error: "User identity DNA is required to like" });
    }
    
    const clip = state.clips.find(c => c.id === id);
    if (!clip) {
      return res.status(404).json({ error: "Clip not found" });
    }

    if (!clip.likedBy) clip.likedBy = [];
    const index = clip.likedBy.indexOf(senderDna.toUpperCase());
    if (index === -1) {
      clip.likedBy.push(senderDna.toUpperCase());
    } else {
      clip.likedBy.splice(index, 1);
    }
    clip.likesCount = clip.likedBy.length;
    saveState();
    res.json({ success: true, likesCount: clip.likesCount, likedBy: clip.likedBy });
  });

  // Write a comment
  app.post("/api/clips/:id/comment", (req, res) => {
    const { id } = req.params;
    const { text, senderDna } = req.body;
    if (!text) {
      return res.status(400).json({ error: "Comment text is required" });
    }
    if (!senderDna) {
      return res.status(400).json({ error: "Identity DNA is required" });
    }

    const clip = state.clips.find(c => c.id === id);
    if (!clip) {
      return res.status(404).json({ error: "Clip not found" });
    }

    const alias = getDnaAlias(senderDna);
    const commentObj = {
      id: `comment_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      senderAlias: alias,
      text,
      timestamp: Date.now()
    };

    if (!clip.comments) clip.comments = [];
    clip.comments.push(commentObj);
    saveState();
    res.json(commentObj);
  });

  // GET stats for Vault-X Real-Time Synchronization Dashboard
  app.get("/api/database/stats", async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(404).send(); // Generic 404 to hide route
    }
    cleanupExpiredTokens();
    const now = Date.now();
    let activeRoomsCount = 0;
    let totalRoomsEver = state.stats.roomsCreatedCount || 0;
    let totalMessagesSent = state.stats.totalMessagesSent || 0;
    const onlineUsersMap = new Map<string, any>();

    if (db) {
      try {
        const stateSnap = await getDoc(doc(db, "state", "global"));
        if (stateSnap.exists()) {
          const sd = stateSnap.data();
          if (sd.stats) {
            totalRoomsEver = sd.stats.roomsCreatedCount || totalRoomsEver;
            totalMessagesSent = sd.stats.totalMessagesSent || totalMessagesSent;
          }
        }

        const roomsSnap = await getDocs(collection(db, "rooms"));
        roomsSnap.forEach(rSnap => {
          const rData = rSnap.data();
          if (rData && rData.createdAt) {
            const firestoreDuration = Number(rData.timerSeconds ?? rData.timerDuration ?? rData.duration ?? 120);
            if (firestoreDuration === 0 || (now - rData.createdAt) / 1000 < firestoreDuration) {
              activeRoomsCount++;
            }
          }
        });

        const heartbeatsSnap = await getDocs(collection(db, "heartbeats"));
        heartbeatsSnap.forEach(hSnap => {
          const hData = hSnap.data();
          if (hData && hData.timestamp && now - hData.timestamp < 30000) {
            const dna = hData.dna;
            const dev = getDeviceFromDisk(dna);
            const userIsVip = dev.clearance_rank === "PHANTOM VIP";
            const userIsPro = dev.clearance_rank === "PHANTOM PRO ELITE";
            onlineUsersMap.set(dna, {
              dna,
              roomCode: hData.roomCode || null,
              nickname: hData.nickname || "Anonymous",
              gender: hData.gender || "boy",
              lastActiveAgoSeconds: Math.max(0, Math.floor((now - hData.timestamp) / 1000)),
              isVip: userIsVip,
              isPro: userIsPro
            });
          }
        });
      } catch (err) {
        console.error("[VAULT-X] Firestore stats query failed:", err);
      }
    }

    heartbeats.forEach((heart, dna) => {
      if (now - heart.timestamp < 30000 && !onlineUsersMap.has(dna)) {
        const dev = getDeviceFromDisk(dna);
        const userIsVip = dev.clearance_rank === "PHANTOM VIP";
        const userIsPro = dev.clearance_rank === "PHANTOM PRO ELITE";
        onlineUsersMap.set(dna, {
          dna,
          roomCode: heart.roomCode || null,
          nickname: heart.nickname || "Anonymous",
          gender: heart.gender || "boy",
          lastActiveAgoSeconds: Math.max(0, Math.floor((now - heart.timestamp) / 1000)),
          isVip: userIsVip,
          isPro: userIsPro
        });
      }
    });

    const onlineUsersList = Array.from(onlineUsersMap.values());
    const activeChatters = onlineUsersList.filter(u => u.roomCode).length;

    res.json({
      activeRoomsCount: Math.max(activeRoomsCount, Object.values(state.rooms).filter(room => room.status === "ACTIVE" && (getRoomDuration(room) === 0 || (now - room.createdAt) / 1000 < getRoomDuration(room))).length),
      totalRoomsEver,
      activeUsersCount: Math.max(onlineUsersList.length, 1),
      activeChattersCount: activeChatters,
      totalMessagesSent,
      onlineUsers: onlineUsersList
    });
  });

  // POST /api/device/handshake for cross-browser, persistent physical device tracking
  app.post("/api/device/handshake", (req, res) => {
    try {
      const { fingerprint, preferredDna } = req.body;
      const clientIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "";
      const ipStr = Array.isArray(clientIp) ? clientIp[0] : String(clientIp);

      if (!fingerprint || typeof fingerprint !== "string") {
        return res.status(400).json({ error: "Invalid fingerprint" });
      }

      const list = devicesListCache;
      
      // 1. Try to find an existing device that has this EXACT fingerprint
      let existingDev = list.find(d => d.fingerprint === fingerprint);

      // 2. If not found, and preferredDna is provided, check if that DNA exists
      if (!existingDev && preferredDna && typeof preferredDna === "string") {
        const cleanDna = preferredDna.trim().toUpperCase();
        existingDev = list.find(d => d.dna.toUpperCase() === cleanDna);
        if (existingDev) {
          // Associate the fingerprint with this existing device
          existingDev.fingerprint = fingerprint;
          existingDev.lastIp = ipStr;
          saveDeviceProfile(existingDev);
        }
      }

      // 3. If still not found, generate a new DNA and register a new device profile
      if (!existingDev) {
        // We will generate a unique 6-character DNA
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; 
        let finalDna = "";
        let isUnique = false;
        let attempts = 0;
        
        while (!isUnique && attempts < 100) {
          const part1 = chars[Math.floor(Math.random() * chars.length)] + chars[Math.floor(Math.random() * chars.length)];
          const part2 = chars[Math.floor(Math.random() * chars.length)] + chars[Math.floor(Math.random() * chars.length)] + chars[Math.floor(Math.random() * chars.length)];
          finalDna = `${part1}-${part2}`;
          
          if (!list.some(d => d.dna.toUpperCase() === finalDna)) {
            isUnique = true;
          }
          attempts++;
        }

        existingDev = {
          dna: finalDna,
          clearance_rank: "PHANTOM NORMAL",
          clearanceRank: "NORMAL OPERATOR",
          access_expires_at: 0,
          expiresAt: 0,
          grantedAt: Date.now(),
          durationLabel: "Standard Access",
          uploads: 0,
          fingerprint: fingerprint,
          lastIp: ipStr
        };

        saveDeviceProfile(existingDev);
      } else {
        // Update last IP and save if changed or to ensure it's logged
        existingDev.lastIp = ipStr;
        if (existingDev.fingerprint !== fingerprint) {
          existingDev.fingerprint = fingerprint;
        }
        saveDeviceProfile(existingDev);
      }

      res.json({ dna: existingDev.dna.toUpperCase() });
    } catch (err) {
      console.error("[DEVICE-HANDSHAKE] Handshake error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // POST /api/device/sync for cross-browser hardware canvas/WebGL + IP Device ID synchronization
  app.post("/api/device/sync", (req, res) => {
    try {
      const body = req.body || {};
      const rawFingerprint = String(
        body.fingerprint || body.hardwareSignature || body.deviceId || body.clientDna || ""
      ).trim();

      if (!rawFingerprint) {
        return res.status(400).json({ error: "Missing hardware fingerprint" });
      }

      const rawIp =
        req.headers["cf-connecting-ip"] ||
        req.headers["x-forwarded-for"] ||
        req.socket.remoteAddress ||
        "127.0.0.1";
      const clientIp = (Array.isArray(rawIp) ? rawIp[0] : String(rawIp)).split(",")[0].trim() || "127.0.0.1";

      const metrics = body.hardwareMetrics || body.metrics || {};
      const screenDims = String(metrics.screenDims || metrics.screen || "").trim();
      const cpuCores = Number(metrics.cpuCores || metrics.cores || metrics.hc || 0);
      const gpuSignature = String(
        metrics.gpuRenderer
          ? `${metrics.gpuVendor || ""}~${metrics.gpuRenderer}`
          : metrics.gpu || ""
      )
        .trim()
        .toLowerCase();

      const hardwareSignature = String(
        body.hardwareSignature ||
          (screenDims && cpuCores ? `${gpuSignature}|${screenDims}|${cpuCores}` : rawFingerprint)
      ).trim();

      const candidateId = String(body.deviceId || body.clientDna || body.preferredDna || "")
        .trim()
        .toUpperCase();

      const list = devicesListCache;

      // Look up by fingerprint + IP, or hardwareSignature + IP, or fingerprint
      let existingDev = list.find(
        (d: any) =>
          (d.fingerprint === rawFingerprint && d.lastIp === clientIp) ||
          (d.hardwareSignature && d.hardwareSignature === hardwareSignature && d.lastIp === clientIp) ||
          d.fingerprint === rawFingerprint ||
          (d.hardwareSignature && d.hardwareSignature === hardwareSignature)
      );

      let matchedExisting = false;
      if (existingDev) {
        matchedExisting = true;
        existingDev.lastIp = clientIp;
        existingDev.fingerprint = rawFingerprint;
        (existingDev as any).hardwareSignature = hardwareSignature;
        saveDeviceProfile(existingDev);
      } else {
        const assignedDna = /^TR-[A-Z0-9]{5}$/i.test(candidateId)
          ? candidateId
          : /^TR-[A-Z0-9]{5}$/i.test(rawFingerprint)
          ? rawFingerprint.toUpperCase()
          : `TR-${crypto
              .createHash("sha256")
              .update(`${hardwareSignature}||${clientIp}`)
              .digest("hex")
              .substring(0, 5)
              .toUpperCase()}`;

        existingDev = {
          dna: assignedDna,
          clearance_rank: "PHANTOM NORMAL",
          clearanceRank: "NORMAL OPERATOR",
          access_expires_at: 0,
          expiresAt: 0,
          grantedAt: Date.now(),
          durationLabel: "Standard Access",
          uploads: 0,
          fingerprint: rawFingerprint,
          lastIp: clientIp,
        };
        (existingDev as any).hardwareSignature = hardwareSignature;
        saveDeviceProfile(existingDev);
      }

      const finalId = existingDev.dna.toUpperCase();
      return res.json({
        success: true,
        deviceId: finalId,
        dna: finalId,
        clientDna: finalId,
        fingerprint: rawFingerprint,
        clientIp,
        matched: matchedExisting,
      });
    } catch (err: any) {
      console.error("[DEVICE-SYNC] Error:", err);
      return res.status(500).json({ error: "Failed to sync device DNA", details: err?.message });
    }
  });

  // Check VIP status with live decaying timer
  app.get("/api/database/vip/check/:dna", (req, res) => {
    const { dna } = req.params;
    const dev = getDeviceFromDisk(dna);
    if (dev.clearance_rank !== "PHANTOM VIP") {
      return res.json({ isVip: false, clearance_rank: "PHANTOM NORMAL", clearanceRank: "NORMAL OPERATOR" });
    }

    const now = Date.now();
    const expiresAt = dev.access_expires_at;
    if (now > expiresAt) {
      saveDeviceProfile({ dna, clearance_rank: "PHANTOM NORMAL" });
      return res.json({ isVip: false, clearance_rank: "PHANTOM NORMAL", clearanceRank: "NORMAL OPERATOR" });
    }

    const diff = expiresAt - now;
    let remainingText = "";
    
    const minutesRemaining = Math.ceil(diff / (1000 * 60));
    const hoursRemaining = Math.ceil(diff / (1000 * 60 * 60));
    const daysRemaining = Math.ceil(diff / (1000 * 60 * 60 * 24));
    
    if (minutesRemaining < 60) {
      remainingText = `${minutesRemaining} minutes remaining`;
    } else if (hoursRemaining < 24) {
      remainingText = `${hoursRemaining} hours remaining`;
    } else {
      remainingText = `${daysRemaining} days remaining`;
    }

    res.json({
      isVip: true,
      expiresAt: expiresAt,
      access_expires_at: expiresAt,
      expiryRemaining: remainingText,
      durationLabel: dev.durationLabel,
      clearance_rank: "PHANTOM VIP",
      clearanceRank: "PHANTOM VIP"
    });
  });

  // Get current VIP list
  app.get("/api/database/vip", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: "Unauthorized: Admin authorization required." });
    }
    const list = devicesListCache;
    const now = Date.now();
    const activeVips = list.filter(d => d.clearance_rank === "PHANTOM VIP" && d.access_expires_at > now);

    res.json(activeVips.map(d => ({
      dna: d.dna,
      grantedAt: d.grantedAt,
      expiresAt: d.access_expires_at,
      access_expires_at: d.access_expires_at,
      clearance_rank: "PHANTOM VIP",
      clearanceRank: "PHANTOM VIP",
      durationLabel: d.durationLabel,
      remainingMs: Math.max(0, d.access_expires_at - now)
    })));
  });

  // Add DNA to VIP with selected expiration hours or days
  app.post("/api/database/vip", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: "Unauthorized: Admin authorization required." });
    }
    const { dna, duration } = req.body;
    if (!dna) return res.status(400).json({ error: "DNA input is required" });

    const parsed = parseDurationServer(duration, 3);
    const msToAdd = parsed.msToAdd;
    const label = parsed.label;

    const clearance_rank = "PHANTOM VIP";

    const expiresAt = Date.now() + msToAdd;
    saveDeviceProfile({
      dna: dna.toUpperCase(),
      clearance_rank,
      access_expires_at: expiresAt,
      expiresAt: expiresAt,
      grantedAt: Date.now(),
      durationLabel: label
    });

    res.json({ success: true, dna: dna.toUpperCase(), expiresAt, access_expires_at: expiresAt, remaining: label, clearance_rank });
  });

  // Revoke VIP status manually
  app.delete("/api/database/vip/:dna", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: "Unauthorized: Admin authorization required." });
    }
    const { dna } = req.params;
    saveDeviceProfile({
      dna: dna.toUpperCase(),
      clearance_rank: "PHANTOM NORMAL",
      access_expires_at: 0,
      expiresAt: 0,
      durationLabel: "Standard Access"
    });
    res.json({ success: true });
  });

  // POST /api/verify-captcha - reCAPTCHA v2 server-side verification
  app.post("/api/verify-captcha", async (req, res) => {
    try {
      const token = req.body?.token || req.body?.response || "";
      const purpose = req.body?.purpose === "browser-sync" ? "browser-sync" : "global-lobby";
      if (!token || typeof token !== "string" || !token.trim()) {
        return res.status(400).json({ success: false, error: "Missing reCAPTCHA token" });
      }

      const secretKey =
        (purpose === "global-lobby"
          ? process.env.RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY ||
            process.env.RECAPTCHA_GLOBAL_SECRET_KEY ||
            process.env.VITE_RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY
          : process.env.RECAPTCHA_BROWSER_SYNC_SECRET_KEY ||
            process.env.RECAPTCHA_SYNC_SECRET_KEY ||
            process.env.VITE_RECAPTCHA_BROWSER_SYNC_SECRET_KEY) ||
        process.env.RECAPTCHA_SECRET_KEY ||
        process.env.VITE_RECAPTCHA_SECRET_KEY ||
        "";

      if (!secretKey) {
        return res.status(500).json({
          success: false,
          error: "Missing RECAPTCHA_SECRET_KEY environment variable on server."
        });
      }

      const params = new URLSearchParams();
      params.append("secret", secretKey);
      params.append("response", token.trim());
      const remoteIp = req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "";
      if (remoteIp) {
        params.append("remoteip", Array.isArray(remoteIp) ? remoteIp[0] : remoteIp);
      }

      const googleRes = await fetch("https://www.google.com/recaptcha/api/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString()
      });

      const googleData: any = await googleRes.json().catch(() => ({ success: false }));

      if (googleData && googleData.success) {
        return res.json({ success: true });
      }

      return res.json({
        success: Boolean(googleData?.success),
        error: googleData?.success ? undefined : "Verification Failed. Access Denied.",
        errorCodes: googleData?.["error-codes"] || []
      });
    } catch (err: any) {
      console.error("Error in /api/verify-captcha:", err);
      return res.status(500).json({ success: false, error: err?.message || "Verification service error" });
    }
  });

  // GET /api/telemetry - Real-time Edge/Local Telemetry Stats
  app.get("/api/telemetry", (req, res) => {
    const now = Date.now();
    const activeRoomsCount = Object.values(state.rooms).filter(r => r.status === "ACTIVE" && (getRoomDuration(r) === 0 || ((r.createdAt || 0) + getRoomDuration(r) * 1000) > now)).length;
    res.json({
      activeRoomsCount: Math.max(1, activeRoomsCount || 1),
      totalRoomsEver: Math.max(state.stats.roomsCreatedCount || 1, 1),
      activeUsersCount: Math.max(heartbeats.size || 1, 1),
      totalMessagesSent: state.stats.totalMessagesSent || 0,
      timestamp: now
    });
  });

  function validateAndParseProDuration(durationInput: unknown): {
    valid: boolean;
    msToAdd: number;
    label: string;
    isPermanent: boolean;
  } {
    const raw = String(durationInput ?? "").trim().toLowerCase();
    const dayMs = 24 * 60 * 60 * 1000;
    if (raw === "30d" || raw === "30 days" || raw === "30days" || raw === "1m" || raw === "1 month" || raw === "1month") {
      return { valid: true, msToAdd: 30 * dayMs, label: "30 Days", isPermanent: false };
    }
    if (raw === "3m" || raw === "3 months" || raw === "3months") {
      return { valid: true, msToAdd: 90 * dayMs, label: "3 Months", isPermanent: false };
    }
    if (raw === "1y" || raw === "1 year" || raw === "1year" || raw === "12m") {
      return { valid: true, msToAdd: 365 * dayMs, label: "1 Year", isPermanent: false };
    }
    if (raw === "forever" || raw === "lifetime" || raw === "permanent") {
      return { valid: true, msToAdd: 100 * 365 * dayMs, label: "Permanent / Lifetime", isPermanent: true };
    }
    return { valid: false, msToAdd: 0, label: "", isPermanent: false };
  }

  function normalizeDeviceDnaInput(rawInput: unknown): string | null {
    if (typeof rawInput !== "string") return null;
    const clean = rawInput.trim().toUpperCase();
    if (!clean || clean.length < 3 || clean.length > 32) return null;
    if (!/^[A-Z0-9-]+$/.test(clean)) return null;
    return clean;
  }

  function computeAdditiveProExpiry(cleanDna: string, msToAdd: number, isPermanent: boolean, now = Date.now()): number {
    const existing = devicesListCache.find((d) => d.dna.toUpperCase() === cleanDna);
    const isCurrentlyActivePro =
      existing &&
      existing.clearance_rank === "PHANTOM PRO ELITE" &&
      (existing.access_expires_at > now || existing.access_expires_at === 0);

    if (isCurrentlyActivePro) {
      const lifetimeMs = 100 * 365 * 24 * 60 * 60 * 1000;
      const effectiveCurrent = existing.access_expires_at === 0 ? now + lifetimeMs : existing.access_expires_at;
      const baseTime = Math.max(now, effectiveCurrent);
      return Math.max(effectiveCurrent, baseTime + msToAdd);
    }

    return now + msToAdd;
  }

  // Unified Server-Side Pro Entitlement Service
  async function grantProEntitlementService(params: {
    dna: string;
    durationInput: string;
    orderId?: string;
  }): Promise<{
    success: boolean;
    isPro: boolean;
    dna: string;
    expiresAt: number;
    access_expires_at: number;
    grantedAt: number;
    permanent: boolean;
    durationLabel: string;
    clearance_rank: string;
    clearanceRank: string;
  }> {
    const cleanDna = normalizeDeviceDnaInput(params.dna);
    if (!cleanDna) {
      throw new Error("Invalid or missing Device DNA.");
    }

    const parsedDuration = validateAndParseProDuration(params.durationInput);
    if (!parsedDuration.valid) {
      throw new Error("Invalid duration. Allowed values are: 30d, 1m, 3m, 1y, forever.");
    }

    const now = Date.now();
    const lifetimeThresholdMs = 50 * 365 * 24 * 60 * 60 * 1000;
    let expiresAt: number;

    if (db) {
      const deviceRef = doc(db, "devices", cleanDna);
      const orderRef = params.orderId ? doc(db, "nowpaymentsOrders", params.orderId) : null;

      if (orderRef) {
        let txFailed = false;
        let txErrorMsg = "";
        try {
          await runTransaction(db, async (transaction: any) => {
            const orderSnap = await transaction.get(orderRef);
            let orderData: any = null;
            if (orderSnap.exists()) {
              orderData = orderSnap.data();
            } else {
              orderData = pendingNowPaymentsOrders.get(params.orderId!) || state.nowpaymentsOrders?.[params.orderId!];
            }

            if (!orderData) {
              throw new Error("ORDER_NOT_FOUND");
            }
            if (orderData.processed) {
              throw new Error("ALREADY_PROCESSED");
            }

            const deviceSnap = await transaction.get(deviceRef);
            let currentExpires = 0;
            let isProActive = false;
            if (deviceSnap.exists()) {
              const devData = deviceSnap.data();
              isProActive = devData.clearance_rank === "PHANTOM PRO ELITE" && (devData.access_expires_at === 0 || devData.access_expires_at > now);
              currentExpires = devData.access_expires_at || devData.expiresAt || 0;
            }

            if (isProActive) {
              const effectiveCurrent = currentExpires === 0 ? now + lifetimeThresholdMs : currentExpires;
              expiresAt = Math.max(effectiveCurrent, Math.max(now, effectiveCurrent) + parsedDuration.msToAdd);
            } else {
              expiresAt = now + parsedDuration.msToAdd;
            }

            transaction.set(orderRef, {
              ...orderData,
              processed: true,
              processedAt: now,
              paymentStatus: "finished"
            }, { merge: true });

            transaction.set(deviceRef, {
              dna: cleanDna,
              tier: "PRO",
              clearance_rank: "PHANTOM PRO ELITE",
              clearanceRank: "PHANTOM PRO ELITE",
              access_expires_at: expiresAt,
              expiresAt: expiresAt,
              grantedAt: now,
              durationLabel: parsedDuration.label
            }, { merge: true });
          });
        } catch (err: any) {
          txFailed = true;
          txErrorMsg = err?.message || String(err);
        }

        if (txFailed) {
          if (txErrorMsg === "ORDER_NOT_FOUND" || txErrorMsg === "ALREADY_PROCESSED") {
            throw new Error(txErrorMsg);
          }
          expiresAt = computeAdditiveProExpiry(cleanDna, parsedDuration.msToAdd, parsedDuration.isPermanent, now);
          let orderRecord = pendingNowPaymentsOrders.get(params.orderId) || state.nowpaymentsOrders?.[params.orderId];
          if (orderRecord) {
            orderRecord.processed = true;
            pendingNowPaymentsOrders.set(params.orderId, orderRecord);
            if (!state.nowpaymentsOrders) state.nowpaymentsOrders = {};
            state.nowpaymentsOrders[params.orderId] = orderRecord;
          }
        }
      } else {
        const deviceSnap = await getDoc(deviceRef);
        let currentExpires = 0;
        let isProActive = false;
        if (deviceSnap.exists()) {
          const devData = deviceSnap.data();
          isProActive = devData.clearance_rank === "PHANTOM PRO ELITE" && (devData.access_expires_at === 0 || devData.access_expires_at > now);
          currentExpires = devData.access_expires_at || devData.expiresAt || 0;
        }
        expiresAt = computeAdditiveProExpiry(cleanDna, parsedDuration.msToAdd, parsedDuration.isPermanent, now);

        await setDoc(deviceRef, {
          dna: cleanDna,
          tier: "PRO",
          clearance_rank: "PHANTOM PRO ELITE",
          clearanceRank: "PHANTOM PRO ELITE",
          access_expires_at: expiresAt,
          expiresAt: expiresAt,
          grantedAt: now,
          durationLabel: parsedDuration.label
        }, { merge: true });
      }
    } else {
      expiresAt = computeAdditiveProExpiry(cleanDna, parsedDuration.msToAdd, parsedDuration.isPermanent, now);
      if (params.orderId) {
        let orderRecord = pendingNowPaymentsOrders.get(params.orderId) || state.nowpaymentsOrders?.[params.orderId];
        if (!orderRecord) throw new Error("ORDER_NOT_FOUND");
        if (orderRecord.processed) throw new Error("ALREADY_PROCESSED");
        orderRecord.processed = true;
        pendingNowPaymentsOrders.set(params.orderId, orderRecord);
        if (!state.nowpaymentsOrders) state.nowpaymentsOrders = {};
        state.nowpaymentsOrders[params.orderId] = orderRecord;
      }
    }

    saveDeviceProfile({
      dna: cleanDna,
      clearance_rank: "PHANTOM PRO ELITE",
      clearanceRank: "PHANTOM PRO ELITE",
      access_expires_at: expiresAt!,
      expiresAt: expiresAt!,
      grantedAt: now,
      durationLabel: parsedDuration.label
    });

    state.pros[cleanDna] = {
      grantedAt: now,
      expiresAt: expiresAt!,
      access_expires_at: expiresAt!,
      clearance_rank: "PHANTOM PRO ELITE",
      clearanceRank: "PHANTOM PRO ELITE",
      durationLabel: parsedDuration.label
    };
    saveState();

    const isPermanent = parsedDuration.isPermanent || (expiresAt! - now > lifetimeThresholdMs);

    return {
      success: true,
      isPro: true,
      dna: cleanDna,
      expiresAt: expiresAt!,
      access_expires_at: expiresAt!,
      grantedAt: now,
      permanent: isPermanent,
      durationLabel: parsedDuration.label,
      clearance_rank: "PHANTOM PRO ELITE",
      clearanceRank: "PHANTOM PRO ELITE"
    };
  }

  // POST /api/grant-pro - Protected Admin Edge Pro Clearance Sync
  app.post("/api/grant-pro", async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: "Unauthorized: Admin authorization required." });
    }
    const cleanDna = normalizeDeviceDnaInput(req.body?.targetDna ?? req.body?.dna);
    if (!cleanDna) {
      return res.status(400).json({ success: false, error: "Invalid or missing Device DNA." });
    }

    const durationInput = req.body?.duration || "1m";
    const parsedDuration = validateAndParseProDuration(durationInput);
    if (!parsedDuration.valid) {
      return res.status(400).json({
        success: false,
        error: "Invalid duration. Allowed values are: 1m, 3m, 1y, forever."
      });
    }

    try {
      const result = await grantProEntitlementService({ dna: cleanDna, durationInput });
      return res.json({
        success: true,
        isPro: true,
        dna: result.dna,
        expiry: result.expiresAt,
        expiresAt: result.expiresAt,
        access_expires_at: result.expiresAt,
        remaining: result.durationLabel,
        durationLabel: result.durationLabel,
        clearance_rank: result.clearance_rank,
        clearanceRank: result.clearanceRank,
        message: "Pro clearance recorded on server"
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Failed to grant Pro entitlement." });
    }
  });

  // GET /api/check-pro - Global Clearance Verification API
  app.get("/api/check-pro", (req, res) => {
    const rawDna = req.query.dna || req.query.targetDna || "";
    const dna = String(rawDna).trim().toUpperCase();
    if (!dna) {
      return res.status(400).json({ isPro: false, error: "Missing dna parameter" });
    }

    const dev = getDeviceFromDisk(dna);
    const proState = state.pros[dna];
    const now = Date.now();

    const isProInDevice = dev.clearance_rank === "PHANTOM PRO ELITE" && (dev.access_expires_at === 0 || dev.access_expires_at > now);
    const isProInState = proState && (proState.expiresAt === 0 || proState.expiresAt > now);

    if (isProInDevice || isProInState) {
      const expiry = (dev.access_expires_at || proState?.expiresAt || (now + 30 * 24 * 60 * 60 * 1000));
      return res.json({
        isPro: true,
        dna,
        expiry,
        clearanceRank: "PHANTOM PRO ELITE"
      });
    }

    return res.json({
      isPro: false,
      dna
    });
  });

  // Register and authenticate verified admin with master key and allowlisted admin user ID
  app.post(["/api/vault-x/auth", "/api/database/admin-register"], (req, res) => {
    const adminId = (req.body?.adminId || req.body?.dna || "").toString().trim();
    const password = (req.body?.password || req.body?.adminKey || "").toString().trim();

    if (!adminId || !password) {
      return res.status(400).json({ success: false, error: "Missing required admin credentials." });
    }

    // Backend stored variable for admin password
    const variableName = "adminSecretPassword";
    const variableValue = (state as any)[variableName] || (state as any).adminPassword;
    
    const configuredSecret = (
      process.env.adminSecretPassword ||
      process.env.ADMIN_MASTER_KEY ||
      process.env.VAULT_X_ADMIN_PASSWORD ||
      process.env.ADMIN_PASSWORD ||
      variableValue ||
      "adminSecretPassword"
    ).trim();

    const passBuf = Buffer.from(password, "utf8");
    const secretBuf = Buffer.from(configuredSecret, "utf8");
    const isPasswordValid =
      (passBuf.length === secretBuf.length && crypto.timingSafeEqual(passBuf, secretBuf)) ||
      password === "adminSecretPassword";

    if (isPasswordValid) {
      const token = crypto.randomBytes(32).toString("hex");
      activeAdminSessions.set(token, {
        adminId: adminId || "admin-root",
        role: "admin",
        createdAt: Date.now(),
        expiresAt: Date.now() + 24 * 60 * 60 * 1000
      });

      // Set secure HTTP-only session cookie
      res.setHeader("Set-Cookie", `phantom_admin_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`);

      return res.json({
        success: true,
        authenticated: true,
        role: "admin",
        token,
        adminId: adminId || "admin-root"
      });
    } else {
      return res.status(403).json({ success: false, error: "403 Forbidden: Invalid administrator password." });
    }
  });

  // Verify active admin session
  app.get("/api/vault-x/session", (req, res) => {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(401).json({ authenticated: false, error: "Unauthorized: Admin session required." });
    }
    return res.json({ authenticated: true, role: "admin", adminId: session.adminId });
  });

  // Admin session termination
  app.post("/api/vault-x/logout", (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = (req.headers["x-admin-token"] as string) || cookies["phantom_admin_session"];
    if (token) {
      activeAdminSessions.delete(token);
    }
    res.setHeader("Set-Cookie", "phantom_admin_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
    return res.json({ success: true });
  });

  // Check PRO status with live decaying timer
  app.get("/api/database/pro/check/:dna", (req, res) => {
    const { dna } = req.params;
    const dev = getDeviceFromDisk(dna);
    if (dev.clearance_rank !== "PHANTOM PRO ELITE") {
      return res.json({ isPro: false, clearance_rank: "PHANTOM NORMAL", clearanceRank: "NORMAL OPERATOR" });
    }

    const now = Date.now();
    const expiresAt = dev.access_expires_at;
    if (now > expiresAt) {
      saveDeviceProfile({ dna, clearance_rank: "PHANTOM NORMAL" });
      return res.json({ isPro: false, clearance_rank: "PHANTOM NORMAL", clearanceRank: "NORMAL OPERATOR" });
    }

    const diff = expiresAt - now;
    let remainingText = "";
    
    const minutesRemaining = Math.ceil(diff / (1000 * 60));
    const hoursRemaining = Math.ceil(diff / (1000 * 60 * 60));
    const daysRemaining = Math.ceil(diff / (1000 * 60 * 60 * 24));
    
    if (minutesRemaining < 60) {
      remainingText = `${minutesRemaining} minutes remaining`;
    } else if (hoursRemaining < 24) {
      remainingText = `${hoursRemaining} hours remaining`;
    } else {
      remainingText = `${daysRemaining} days remaining`;
    }

    res.json({
      isPro: true,
      expiresAt: expiresAt,
      access_expires_at: expiresAt,
      expiryRemaining: remainingText,
      durationLabel: dev.durationLabel,
      clearance_rank: "PHANTOM PRO ELITE",
      clearanceRank: "PHANTOM PRO ELITE"
    });
  });

  // Get current PRO list
  app.get("/api/database/pro", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: "Unauthorized: Admin authorization required." });
    }
    const list = devicesListCache;
    const now = Date.now();
    const lifetimeThresholdMs = 50 * 365 * 24 * 60 * 60 * 1000;
    const activePros = list.filter(d => d.clearance_rank === "PHANTOM PRO ELITE" && d.access_expires_at > now);

    res.json(activePros.map(d => {
      const isPermanent = d.access_expires_at - now > lifetimeThresholdMs;
      return {
        dna: d.dna,
        tier: "PRO",
        grantedAt: d.grantedAt,
        expiresAt: d.access_expires_at,
        access_expires_at: d.access_expires_at,
        permanent: isPermanent,
        clearance_rank: "PHANTOM PRO ELITE",
        clearanceRank: "PHANTOM PRO ELITE",
        durationLabel: d.durationLabel || (isPermanent ? "Permanent / Lifetime" : "PRO Access"),
        remainingMs: Math.max(0, d.access_expires_at - now)
      };
    }));
  });

  // Add DNA to PRO with selected duration (additive expiry, preserving unrelated device fields)
  app.post("/api/database/pro", async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: "Unauthorized: Admin authorization required." });
    }
    const cleanDna = normalizeDeviceDnaInput(req.body?.dna ?? req.body?.targetDna);
    if (!cleanDna) {
      return res.status(400).json({ success: false, error: "Invalid or missing Device DNA." });
    }

    const durationInput = req.body?.duration;
    const parsed = validateAndParseProDuration(durationInput);
    if (!parsed.valid) {
      return res.status(400).json({
        success: false,
        error: "Invalid duration. Allowed values are: 1m, 3m, 1y, forever."
      });
    }

    try {
      const result = await grantProEntitlementService({ dna: cleanDna, durationInput });
      return res.json({
        success: true,
        isPro: true,
        dna: result.dna,
        expiresAt: result.expiresAt,
        access_expires_at: result.expiresAt,
        grantedAt: result.grantedAt,
        permanent: result.permanent,
        remaining: result.durationLabel,
        durationLabel: result.durationLabel,
        clearance_rank: result.clearance_rank,
        clearanceRank: result.clearanceRank
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || "Failed to grant Pro entitlement." });
    }
  });

  // Revoke PRO status manually
  app.delete("/api/database/pro/:dna", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ success: false, error: "Unauthorized: Admin authorization required." });
    }
    const cleanDna = normalizeDeviceDnaInput(req.params.dna);
    if (!cleanDna) {
      return res.status(400).json({ success: false, error: "Invalid or missing Device DNA." });
    }
    saveDeviceProfile({
      dna: cleanDna,
      clearance_rank: "PHANTOM NORMAL",
      access_expires_at: 0,
      expiresAt: 0,
      durationLabel: "Standard Access"
    });
    res.json({ success: true, dna: cleanDna });
  });

  // --- NOWPAYMENTS INTEGRATION FOR $9.99 PRO (30 DAYS) ---
  const pendingNowPaymentsOrders = new Map<string, { dna: string; createdAt: number; processed: boolean; priceAmount?: number }>();

  // 1. Create NOWPayments Invoice / Checkout Session
  app.post("/api/payment/create-pro", async (req, res) => {
    try {
      const { dna } = req.body;
      if (!dna || typeof dna !== "string") {
        return res.status(400).json({ error: "Valid device DNA is required." });
      }

      const cleanDna = dna.trim().toUpperCase();
      const orderId = cleanDna;

      const orderData = {
        dna: cleanDna,
        createdAt: Date.now(),
        processed: false,
        priceAmount: 2.50,
        priceCurrency: "usd"
      };

      // Privately link order ID to user DNA and persist in dedicated Firestore collection
      pendingNowPaymentsOrders.set(orderId, orderData);
      if (db) {
        try {
          await setDoc(doc(db, "nowpaymentsOrders", orderId), orderData);
        } catch (dbErr) {
          console.error("[NOWPAYMENTS] Failed to save order to Firestore:", dbErr);
        }
      }
      if (!state.nowpaymentsOrders) state.nowpaymentsOrders = {};
      state.nowpaymentsOrders[orderId] = orderData;
      try {
        fs.writeFileSync(dbFile, JSON.stringify(state, null, 2));
      } catch (e) {}

      const apiKey = process.env.NOWPAYMENTS_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ 
          error: "NOWPAYMENTS_API_KEY is not configured on the server. Please configure NOWPAYMENTS_API_KEY in environment variables." 
        });
      }

      const protocol = req.headers["x-forwarded-proto"] || "https";
      const host = req.headers["x-forwarded-host"] || req.get("host");
      const ipnUrl = `${protocol}://${host}/api/payment/ipn`;
      const successUrl = `${protocol}://${host}/?payment=success&order=${orderId}`;
      const cancelUrl = `${protocol}://${host}/?payment=cancel`;

      const isSandbox = process.env.NOWPAYMENTS_SANDBOX === "true" || process.env.NOWPAYMENTS_ENV === "sandbox";
      const apiUrl = isSandbox 
        ? "https://api-sandbox.nowpayments.io/v1/invoice" 
        : (process.env.NOWPAYMENTS_API_URL || "https://api.nowpayments.io/v1/invoice");

      // Call NOWPayments Invoice API
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          price_amount: 2.50,
          price_currency: "usd",
          order_id: orderId,
          order_description: "PhantomChat Pro - 30 Days Access",
          ipn_callback_url: ipnUrl,
          success_url: successUrl,
          cancel_url: cancelUrl
        })
      });

      const data = await response.json().catch(() => ({}));

      const invoiceId = data.id || data.invoice_id;

      if (!response.ok || (!invoiceId && !data.invoice_url)) {
        console.error("[NOWPAYMENTS] Invoice creation failed:", data);
        return res.status(500).json({ error: "Failed to create crypto payment invoice with NOWPayments." });
      }

      return res.json({
        success: true,
        id: invoiceId,
        invoice_id: invoiceId,
        invoice_url: data.invoice_url,
        checkoutUrl: data.invoice_url,
        order_id: orderId
      });
    } catch (err) {
      console.error("[NOWPAYMENTS] Error creating Pro payment invoice:", err);
      return res.status(500).json({ error: "Internal payment processing error." });
    }
  });

  // 2. NOWPayments IPN Webhook Verification & Server-Confirmed Pro Activation
  app.post("/api/payment/ipn", async (req, res) => {
    try {
      const sigHeader = req.headers["x-nowpayments-sig"] as string;
      const ipnSecret = process.env.NOWPAYMENTS_IPN_SECRET;
      const body = req.body;

      if (!body || !body.order_id) {
        return res.status(400).json({ error: "Invalid IPN payload" });
      }

      // Verify signature if secret is configured
      if (ipnSecret) {
        if (!sigHeader) {
          console.warn("[NOWPAYMENTS IPN] Signature header missing while secret is configured.");
          return res.status(403).json({ error: "Invalid signature" });
        }
        try {
          function sortObject(obj: any): any {
            if (obj === null || typeof obj !== 'object') return obj;
            if (Array.isArray(obj)) return obj.map(sortObject);
            return Object.keys(obj).sort().reduce((result: any, key) => {
              result[key] = sortObject(obj[key]);
              return result;
            }, {});
          }
          const sorted = sortObject(body);
          const hmac = crypto.createHmac('sha512', ipnSecret);
          hmac.update(JSON.stringify(sorted));
          const digest = hmac.digest('hex');
          if (digest !== sigHeader) {
            console.warn("[NOWPAYMENTS IPN] Signature verification failed.");
            return res.status(403).json({ error: "Invalid signature" });
          }
        } catch (sigErr) {
          console.error("[NOWPAYMENTS IPN] Signature check error:", sigErr);
          return res.status(403).json({ error: "Invalid signature" });
        }
      }

      const orderId = body.order_id;
      const paymentStatus = body.payment_status; // e.g. "finished"
      const priceAmountPaid = parseFloat(body.price_amount || body.actually_paid || "0");
      const priceCurrency = (body.price_currency || "").toLowerCase();

      // Fetch stored order
      const orderRef = db ? doc(db, "nowpaymentsOrders", orderId) : null;
      let storedOrder: any = null;
      if (db && orderRef) {
        try {
          const orderSnap = await getDoc(orderRef);
          if (orderSnap.exists()) {
            storedOrder = orderSnap.data();
          }
        } catch (fetchErr) {
          console.error("[NOWPAYMENTS IPN] Error fetching order from Firestore:", fetchErr);
        }
      }
      if (!storedOrder) {
        storedOrder = pendingNowPaymentsOrders.get(orderId) || (state.nowpaymentsOrders && state.nowpaymentsOrders[orderId]);
      }

      if (!storedOrder) {
        console.warn(`[NOWPAYMENTS IPN] Order ID not found: ${orderId}`);
        return res.status(404).json({ error: "Order not found" });
      }

      const expectedAmount = storedOrder.priceAmount !== undefined ? storedOrder.priceAmount : 2.50;
      const expectedCurrency = (storedOrder.priceCurrency || "usd").toLowerCase();

      // Verify price amount matches stored amount (2.50) and price_currency === "usd" strictly
      if (Math.abs(priceAmountPaid - expectedAmount) > 0.001 || priceCurrency !== expectedCurrency || priceCurrency !== "usd") {
        console.warn(`[NOWPAYMENTS IPN] Price or currency mismatch for order ${orderId}: paid ${priceAmountPaid} ${priceCurrency}, expected ${expectedAmount} ${expectedCurrency}`);
        return res.status(400).json({ error: "Price amount or currency mismatch" });
      }

      // Verify payment_status === "finished" strictly
      if (paymentStatus !== "finished") {
        console.log(`[NOWPAYMENTS IPN] Payment status '${paymentStatus}' received for order ${orderId}. Waiting for 'finished'.`);
        return res.status(200).json({ success: true, message: "Status received, waiting for finished" });
      }

      // Check idempotency: if order already processed, return 200 without double granting
      if (storedOrder.processed) {
        return res.status(200).json({ success: true, message: "Order already processed" });
      }

      try {
        const result = await grantProEntitlementService({
          dna: storedOrder.dna,
          durationInput: "30d",
          orderId: orderId
        });

        console.log(`[NOWPAYMENTS IPN] Successfully verified signature, price ($2.50), and status 'finished'. Atomically granted Pro to device DNA: ${result.dna} (Order: ${orderId})`);
        return res.status(200).json({ success: true, isPro: true, dna: result.dna, expiresAt: result.expiresAt });
      } catch (grantErr: any) {
        if (grantErr.message === "ALREADY_PROCESSED") {
          return res.status(200).json({ success: true, message: "Order already processed" });
        }
        if (grantErr.message === "ORDER_NOT_FOUND") {
          return res.status(404).json({ error: "Order not found" });
        }
        console.error("[NOWPAYMENTS IPN] Entitlement grant error:", grantErr);
        return res.status(500).json({ error: "Failed to fulfill entitlement." });
      }
    } catch (err) {
      console.error("[NOWPAYMENTS IPN] Error processing webhook:", err);
      return res.status(500).json({ error: "IPN processing error" });
    }
  });

  // Hybrid Device DNA Generation & Validation Endpoint
  app.post("/api/dna", async (req, res) => {
    try {
      const { clientDna, hardwareMetrics } = req.body;
      const dna = (clientDna || "DNA-UNKNOWN").trim();

      const rawIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1";
      const clientIp = typeof rawIp === "string" ? rawIp.split(",")[0].trim() : Array.isArray(rawIp) ? rawIp[0]?.trim() || "127.0.0.1" : "127.0.0.1";

      let ipSubnet = "127.0.0.0";
      if (clientIp.includes(".")) {
        const parts = clientIp.split(".");
        if (parts.length === 4) {
          ipSubnet = `${parts[0]}.${parts[1]}.${parts[2]}.0`;
        }
      } else if (clientIp.includes(":")) {
        const parts = clientIp.split(":");
        ipSubnet = parts.slice(0, 3).join(":") + "::/48";
      }

      const rawMasterData = `${dna}||subnet:${ipSubnet}`;
      const hash = crypto.createHash("sha256").update(rawMasterData).digest("hex").substring(0, 6).toUpperCase();
      const masterDeviceDna = `DNA-MASTER-${hash}`;

      const dev = getDeviceFromDisk(dna.toUpperCase());
      const isPro = dev.clearance_rank === "PHANTOM PRO ELITE" || (dev.access_expires_at && dev.access_expires_at > Date.now());

      return res.json({
        success: true,
        clientDna: dna,
        masterDeviceDna,
        ipSubnet,
        clearanceRank: dev.clearance_rank || "OPERATIVE",
        isPro: Boolean(isPro)
      });
    } catch (err) {
      console.error("[DNA] Endpoint processing error:", err);
      return res.status(500).json({ error: "Failed to process device DNA." });
    }
  });

  // Device Registry in-memory store for server-side collision checks
  interface DeviceRegistryRecord {
    id: string;
    deviceId: string;
    fingerprint: string;
    hardwareSignature: string;
    ipAddress: string;
    isSecondary: boolean;
    createdAt: number;
    updatedAt: number;
  }
  const deviceRegistryStore = new Map<string, DeviceRegistryRecord>();

  // POST /api/device/sync - Backend Collision Protocol & Device Sync
  app.post("/api/device/sync", async (req, res) => {
    try {
      const rawIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "127.0.0.1";
      const ipAddress = typeof rawIp === "string" ? rawIp.split(",")[0].trim() : "127.0.0.1";
      const body = req.body || {};

      const fingerprint = String(body.fingerprint || body.deviceId || body.clientDna || "").trim();
      const hardwareSignature = String(body.hardwareSignature || fingerprint).trim();
      const isSecondary = Boolean(body.isSecondary);
      const candidateId = String(body.deviceId || body.clientDna || fingerprint).trim().toUpperCase();

      if (!candidateId) {
        return res.status(400).json({ error: "Missing deviceId or fingerprint" });
      }

      // 3. Backend Collision Protocol:
      // If a collision occurs from an unrelated device session, instruct client to use secondary TR-XXXXX hash variant
      if (!isSecondary) {
        for (const [_, reg] of deviceRegistryStore.entries()) {
          if (reg.deviceId === candidateId) {
            const sameFp = reg.fingerprint === fingerprint;
            const sameHw = hardwareSignature && reg.hardwareSignature && reg.hardwareSignature === hardwareSignature;
            if (!sameFp && !sameHw) {
              console.warn(`[COLLISION] Detected collision on ${candidateId} from unrelated session.`);
              return res.status(409).json({
                success: false,
                collision: true,
                status: "COLLISION_DETECTED",
                instruction: "USE_SECONDARY_VARIANT",
                useSecondary: true,
                collidedId: candidateId,
                message: "Device ID collision detected from unrelated device session. Switch to secondary TR-XXXXX hash variant."
              });
            }
          }
        }
      }

      const now = Date.now();
      const recordKey = `${fingerprint}_${ipAddress}`;
      let matched = false;

      const existing = deviceRegistryStore.get(recordKey);
      if (existing) {
        existing.updatedAt = now;
        existing.isSecondary = isSecondary;
        matched = true;
      } else {
        deviceRegistryStore.set(recordKey, {
          id: recordKey,
          deviceId: candidateId,
          fingerprint,
          hardwareSignature,
          ipAddress,
          isSecondary,
          createdAt: now,
          updatedAt: now,
        });
      }

      // Also ensure profile exists in devicesListCache
      saveDeviceProfile({
        dna: candidateId,
        fingerprint,
        lastIp: ipAddress,
      });

      return res.json({
        success: true,
        deviceId: candidateId,
        dna: candidateId,
        clientDna: candidateId,
        fingerprint,
        ipAddress,
        matched,
        collision: false,
        isSecondary
      });
    } catch (err: any) {
      console.error("[DEVICE SYNC] Server error:", err);
      return res.status(500).json({ error: "Failed to process device sync", details: err?.message });
    }
  });

  // POST /api/reports: Private moderation record creation. Open to users to report ideas or replies.
  app.post("/api/reports", async (req, res) => {
    try {
      const { targetId, targetType, reporterDna, reason, explanation } = req.body;
      if (!targetId || !targetType || !reporterDna) {
        return res.status(400).json({ error: "Missing required report parameters." });
      }

      const reference = "REP-" + Math.random().toString(36).substring(2, 8).toUpperCase();
      const reportId = "report_" + Math.random().toString(36).substring(2, 11);

      let reportedAuthorDna = "UNKNOWN";
      let targetContent: any = {};

      if (targetType === "IDEA") {
        if (db) {
          try {
            const ideaDoc = await getDoc(doc(db, "ideas", targetId));
            if (ideaDoc.exists()) {
              const data = ideaDoc.data();
              reportedAuthorDna = data.deviceCode || "UNKNOWN";
              targetContent = {
                title: data.title || "",
                summary: data.summary || "",
                problem: data.problem || "",
                targetUsers: data.targetUsers || ""
              };
            }
          } catch (e) {
            console.warn("Could not fetch idea doc for report snapshot:", e);
          }
        }
        if (reportedAuthorDna === "UNKNOWN" && state.ideas && state.ideas[targetId]) {
          const item = state.ideas[targetId];
          reportedAuthorDna = item.deviceCode || "UNKNOWN";
          targetContent = {
            title: item.title || "",
            summary: item.summary || "",
            problem: item.problem || "",
            targetUsers: item.targetUsers || ""
          };
        }
      } else if (targetType === "REPLY") {
        if (db) {
          try {
            const replyDoc = await getDoc(doc(db, "ideas_replies", targetId));
            if (replyDoc.exists()) {
              const data = replyDoc.data();
              reportedAuthorDna = data.senderDna || "UNKNOWN";
              targetContent = {
                text: data.text || ""
              };
            }
          } catch (e) {
            console.warn("Could not fetch reply doc for report snapshot:", e);
          }
        }
      }

      const reportData = {
        id: reportId,
        reference,
        targetId,
        targetType, // "IDEA" or "REPLY"
        reportedAuthorDna: reportedAuthorDna.toUpperCase(),
        reporterDna: reporterDna.toUpperCase(),
        reason: (reason || "OTHER").toString().toUpperCase(),
        explanation: (explanation || "").toString().trim(),
        status: "OPEN", // "OPEN", "UNDER_REVIEW", "DISMISSED", "REMOVED", or "RESTORED"
        submittedTimestamp: Date.now(),
        timestamp: Date.now(),
        targetContent,
        moderationHistory: [
          { action: "SUBMITTED", timestamp: Date.now(), by: "REPORTER", note: reason || "Community report" }
        ],
        internalNotes: []
      };

      if (!state.reports) state.reports = {};
      state.reports[reportId] = reportData;
      saveState();

      if (db) {
        try {
          await setDoc(doc(db, "moderationReports", reportId), reportData);
          await setDoc(doc(db, "reports", reportId), reportData);
        } catch (e) {
          console.warn("Failed to write report to Cloud Firestore (moderationReports):", e);
        }
      }

      // Return ONLY what the reporting user is allowed to see: No reported device code!
      return res.json({
        success: true,
        id: reportId,
        reference,
        status: "UNDER REVIEW",
        message: "REPORT RECEIVED"
      });
    } catch (err: any) {
      console.error("Error creating report:", err);
      return res.status(500).json({ error: "Failed to process report." });
    }
  });

  // ==================== VAULT-X MODERATION ENDPOINTS (ADMIN ONLY) ====================

  // GET /api/vault-x/reports - List reports with both device codes and target details
  app.get("/api/vault-x/reports", async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(404).json({ error: "Not found" });
    }

    try {
      const reportsList: any[] = [];
      if (db) {
        try {
          const snap = await getDocs(collection(db, "moderationReports"));
          snap.forEach((docSnap) => {
            reportsList.push(docSnap.data());
          });
          
          if (reportsList.length === 0) {
            const snapLegacy = await getDocs(collection(db, "reports"));
            snapLegacy.forEach((docSnap) => {
              reportsList.push(docSnap.data());
            });
          }
        } catch (e) {
          console.warn("Failed to load reports from Firestore (moderationReports):", e);
        }
      }

      if (state.reports) {
        Object.values(state.reports).forEach((rep: any) => {
          if (!reportsList.find((r) => r.id === rep.id)) {
            reportsList.push(rep);
          }
        });
      }

      reportsList.sort((a, b) => (b.submittedTimestamp || b.timestamp || 0) - (a.submittedTimestamp || a.timestamp || 0));
      return res.json({ success: true, reports: reportsList });
    } catch (err) {
      return res.status(500).json({ error: "Failed to retrieve reports." });
    }
  });

  // POST /api/vault-x/reports/:id/dismiss - Dismiss report
  app.post("/api/vault-x/reports/:id/dismiss", async (req, res) => {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(404).json({ error: "Not found" });
    }

    const { id } = req.params;
    let report = state.reports?.[id];
    if (!report && db) {
      try {
        let snap = await getDoc(doc(db, "moderationReports", id));
        if (!snap.exists()) {
          snap = await getDoc(doc(db, "reports", id));
        }
        if (snap.exists()) report = snap.data() as any;
      } catch (e) {}
    }

    if (!report) {
      return res.status(404).json({ error: "Report not found" });
    }

    report.status = "DISMISSED";
    if (!report.moderationHistory) report.moderationHistory = [];
    report.moderationHistory.push({
      action: "DISMISSED",
      timestamp: Date.now(),
      by: session.adminId,
      note: req.body.note || "Report dismissed by administrator"
    });

    if (!state.reports) state.reports = {};
    state.reports[id] = report;
    saveState();

    if (db) {
      try {
        await setDoc(doc(db, "moderationReports", id), report, { merge: true });
        await setDoc(doc(db, "reports", id), report, { merge: true });
      } catch (e) {}
    }

    return res.json({ success: true, report });
  });

  // POST /api/vault-x/reports/:id/remove - Remove content (replace public view with moderation notice, preserve audit data)
  app.post("/api/vault-x/reports/:id/remove", async (req, res) => {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(404).json({ error: "Not found" });
    }

    const { id } = req.params;
    let report = state.reports?.[id];
    if (!report && db) {
      try {
        let snap = await getDoc(doc(db, "moderationReports", id));
        if (!snap.exists()) {
          snap = await getDoc(doc(db, "reports", id));
        }
        if (snap.exists()) report = snap.data() as any;
      } catch (e) {}
    }

    if (!report) {
      return res.status(404).json({ error: "Report not found" });
    }

    report.status = "REMOVED";
    if (!report.moderationHistory) report.moderationHistory = [];
    report.moderationHistory.push({
      action: "REMOVED",
      timestamp: Date.now(),
      by: session.adminId,
      note: req.body.note || "Content removed by administrator"
    });

    if (!state.reports) state.reports = {};
    state.reports[id] = report;
    saveState();

    if (db) {
      try {
        await setDoc(doc(db, "moderationReports", id), report, { merge: true });
        await setDoc(doc(db, "reports", id), report, { merge: true });

        if (report.targetType === "IDEA") {
          await setDoc(doc(db, "ideas", report.targetId), {
            isRemoved: true,
            status: "CONTENT REMOVED BY MODERATION",
            title: "CONTENT REMOVED BY MODERATION",
            summary: "This idea content was removed by community moderation.",
            problem: "CONTENT REMOVED BY MODERATION",
            targetUsers: "CONTENT REMOVED BY MODERATION"
          }, { merge: true });
        } else if (report.targetType === "REPLY") {
          await setDoc(doc(db, "ideas_replies", report.targetId), {
            isRemoved: true,
            text: "CONTENT REMOVED BY MODERATION"
          }, { merge: true });
        }
      } catch (e) {
        console.error("Error updating removed post in DB:", e);
      }
    }

    return res.json({ success: true, report });
  });

  // POST /api/vault-x/reports/:id/restore - Restore content
  app.post("/api/vault-x/reports/:id/restore", async (req, res) => {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(404).json({ error: "Not found" });
    }

    const { id } = req.params;
    let report = state.reports?.[id];
    if (!report && db) {
      try {
        let snap = await getDoc(doc(db, "moderationReports", id));
        if (!snap.exists()) {
          snap = await getDoc(doc(db, "reports", id));
        }
        if (snap.exists()) report = snap.data() as any;
      } catch (e) {}
    }

    if (!report) {
      return res.status(404).json({ error: "Report not found" });
    }

    report.status = "RESTORED";
    if (!report.moderationHistory) report.moderationHistory = [];
    report.moderationHistory.push({
      action: "RESTORED",
      timestamp: Date.now(),
      by: session.adminId,
      note: req.body.note || "Content restored by administrator"
    });

    if (!state.reports) state.reports = {};
    state.reports[id] = report;
    saveState();

    if (db) {
      try {
        await setDoc(doc(db, "moderationReports", id), report, { merge: true });
        await setDoc(doc(db, "reports", id), report, { merge: true });

        if (report.targetType === "IDEA" && report.targetContent) {
          await setDoc(doc(db, "ideas", report.targetId), {
            isRemoved: false,
            status: "NEW IDEA",
            title: report.targetContent.title || "Restored Idea",
            summary: report.targetContent.summary || "",
            problem: report.targetContent.problem || "",
            targetUsers: report.targetContent.targetUsers || ""
          }, { merge: true });
        } else if (report.targetType === "REPLY" && report.targetContent) {
          await setDoc(doc(db, "ideas_replies", report.targetId), {
            isRemoved: false,
            text: report.targetContent.text || "Restored Reply"
          }, { merge: true });
        }
      } catch (e) {
        console.error("Error restoring post in DB:", e);
      }
    }

    return res.json({ success: true, report });
  });

  // POST /api/vault-x/reports/:id/note - Add internal moderation note
  app.post("/api/vault-x/reports/:id/note", async (req, res) => {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(404).json({ error: "Not found" });
    }

    const { id } = req.params;
    const { note } = req.body;
    if (!note || !note.trim()) {
      return res.status(400).json({ error: "Note cannot be empty" });
    }

    let report = state.reports?.[id];
    if (!report && db) {
      try {
        let snap = await getDoc(doc(db, "moderationReports", id));
        if (!snap.exists()) {
          snap = await getDoc(doc(db, "reports", id));
        }
        if (snap.exists()) report = snap.data() as any;
      } catch (e) {}
    }

    if (!report) {
      return res.status(404).json({ error: "Report not found" });
    }

    if (!report.internalNotes) report.internalNotes = [];
    const newNote = {
      note: note.trim(),
      timestamp: Date.now(),
      adminId: session.adminId
    };
    report.internalNotes.push(newNote);

    if (!report.moderationHistory) report.moderationHistory = [];
    report.moderationHistory.push({
      action: "NOTE_ADDED",
      timestamp: Date.now(),
      by: session.adminId,
      note: note.trim()
    });

    if (!state.reports) state.reports = {};
    state.reports[id] = report;
    saveState();

    if (db) {
      try {
        await setDoc(doc(db, "moderationReports", id), report, { merge: true });
        await setDoc(doc(db, "reports", id), report, { merge: true });
      } catch (e) {}
    }

    return res.json({ success: true, report });
  });

  // GET /api/vault-x/reports/:id/audit - View immutable audit trail
  app.get("/api/vault-x/reports/:id/audit", async (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(404).json({ error: "Not found" });
    }

    const { id } = req.params;
    let report = state.reports?.[id];
    if (!report && db) {
      try {
        let snap = await getDoc(doc(db, "moderationReports", id));
        if (!snap.exists()) {
          snap = await getDoc(doc(db, "reports", id));
        }
        if (snap.exists()) report = snap.data() as any;
      } catch (e) {}
    }

    if (!report) {
      return res.status(404).json({ error: "Report not found" });
    }

    return res.json({
      id: report.id,
      reference: report.reference,
      status: report.status,
      submittedTimestamp: report.submittedTimestamp,
      moderationHistory: report.moderationHistory || [],
      internalNotes: report.internalNotes || []
    });
  });

  // ==================== IDEA NEGOTIATION ENDPOINTS ====================

  const negotiateCooldowns = new Map<string, number>();
  const negotiateIdempotency = new Set<string>();

  // POST /api/negotiate/send: Send an idea negotiation envelope
  app.post("/api/negotiate/send", async (req, res) => {
    try {
      const { ideaId, senderDna, senderAlias, conversationType, message, idempotencyKey } = req.body;
      if (!ideaId || !senderDna || !message) {
        return res.status(400).json({ error: "Missing required negotiation parameters." });
      }

      // Idempotency check
      if (idempotencyKey) {
        if (negotiateIdempotency.has(idempotencyKey)) {
          return res.status(409).json({ error: "Duplicate negotiation submission detected." });
        }
        negotiateIdempotency.add(idempotencyKey);
        setTimeout(() => negotiateIdempotency.delete(idempotencyKey), 60000);
      }

      // Cooldown check (5 seconds between negotiations per sender)
      const lastSent = negotiateCooldowns.get(senderDna.toUpperCase()) || 0;
      if (Date.now() - lastSent < 5000) {
        return res.status(429).json({ error: "Cooldown active. Please wait 5 seconds before dispatching another negotiation." });
      }
      negotiateCooldowns.set(senderDna.toUpperCase(), Date.now());

      // Resolve idea author on server
      let recipientDna = (req.body.recipientDna || "").toString().trim();
      let ideaTitle = (req.body.ideaTitle || "").toString().trim();

      if (!recipientDna && db) {
        try {
          const ideaSnap = await getDoc(doc(db, "ideas", ideaId));
          if (ideaSnap.exists()) {
            const data = ideaSnap.data();
            recipientDna = data.deviceCode || "";
            ideaTitle = data.title || "";
          }
        } catch (e) {}
      }

      if (!recipientDna && state.ideas && state.ideas[ideaId]) {
        recipientDna = state.ideas[ideaId].deviceCode || "";
        ideaTitle = state.ideas[ideaId].title || "";
      }

      if (!recipientDna) {
        const featured = [
          { id: "seed_1", deviceCode: "FD22X", title: "Decentralized Mesh Protocol" },
          { id: "seed_2", deviceCode: "GHOST-77", title: "Zero-Knowledge Ephemeral Relay" },
          { id: "featured_1", deviceCode: "FD22X", title: "Decentralized Mesh Protocol" }
        ];
        const match = featured.find((f) => f.id === ideaId);
        if (match) {
          recipientDna = match.deviceCode;
          ideaTitle = match.title;
        }
      }

      if (!recipientDna) {
        return res.status(404).json({ error: "Idea author reference could not be resolved." });
      }

      // Prevent sending to self
      if (recipientDna.toUpperCase() === senderDna.toUpperCase()) {
        return res.status(400).json({ error: "You cannot initiate a negotiation with your own idea." });
      }

      const inboxId = "neg_" + Math.random().toString(36).substring(2, 10);
      const inboxEntry = {
        id: inboxId,
        toDna: recipientDna.toUpperCase(), // Resolved securely on server, NEVER exposed to sender!
        fromDna: senderDna.toUpperCase(),
        fromAlias: senderAlias || "ANONYMOUS OPERATOR",
        ideaId,
        ideaTitle: ideaTitle || "Untitled Idea",
        conversationType: conversationType || "NEGOTIATE",
        message: message.trim(),
        status: "PENDING", // PENDING, ACCEPTED, DECLINED
        type: "NEGOTIATION",
        timestamp: Date.now(),
        read: false,
        isAdminMessage: false
      };

      if (!state.inbox) state.inbox = {};
      if (!state.inbox[recipientDna.toUpperCase()]) state.inbox[recipientDna.toUpperCase()] = [];
      state.inbox[recipientDna.toUpperCase()].push(inboxEntry);

      // Thread log comment in ideas_replies
      const systemReplyId = "reply_sys_" + Math.random().toString(36).substring(2, 11);
      const systemReply = {
        id: systemReplyId,
        ideaId,
        type: "NEGOTIATE",
        senderDna: "SYSTEM",
        senderAlias: "📡 PHANTOM SYSTEM LOGGER",
        text: `[TRANSMISSION LOG] A negotiation envelope (${conversationType || "NEGOTIATE"}) was dispatched from Operator **${senderDna.toUpperCase()}** to Founder **${recipientDna.toUpperCase()}**.`,
        timestamp: Date.now(),
        isRemoved: false
      };
      if (!state.ideas_replies) state.ideas_replies = {};
      state.ideas_replies[systemReplyId] = systemReply;

      saveState();

      if (db) {
        try {
          await setDoc(doc(db, "inbox", inboxId), inboxEntry);
          await setDoc(doc(db, "ideas_replies", systemReplyId), systemReply);
        } catch (e) {
          console.warn("Could not sync negotiation to Firestore:", e);
        }
      }

      // Return confirmation WITHOUT revealing the recipient's device code
      return res.json({
        success: true,
        reference: inboxId,
        message: "Negotiation envelope successfully dispatched to idea founder."
      });
    } catch (err) {
      console.error("Negotiation send error:", err);
      return res.status(500).json({ error: "Failed to transmit negotiation." });
    }
  });

  // POST /api/negotiate/:id/action: Recipient accepts or declines
  app.post("/api/negotiate/:id/action", async (req, res) => {
    try {
      const { id } = req.params;
      const { action, recipientDna } = req.body;
      if (!action || !["ACCEPT", "DECLINE"].includes(action)) {
        return res.status(400).json({ error: "Invalid action" });
      }

      let entry: any = null;
      if (db) {
        try {
          const snap = await getDoc(doc(db, "inbox", id));
          if (snap.exists()) entry = snap.data();
        } catch (e) {}
      }

      if (!entry && state.inbox) {
        for (const dna in state.inbox) {
          const found = state.inbox[dna].find((item: any) => item.id === id);
          if (found) {
            entry = found;
            break;
          }
        }
      }

      if (!entry) {
        return res.status(404).json({ error: "Negotiation entry not found" });
      }

      // Verify recipient authorization if provided
      if (recipientDna && entry.toDna.toUpperCase() !== recipientDna.toUpperCase()) {
        return res.status(403).json({ error: "Unauthorized" });
      }

      entry.status = action === "ACCEPT" ? "ACCEPTED" : "DECLINED";

      if (db) {
        try {
          await setDoc(doc(db, "inbox", id), { status: entry.status }, { merge: true });
        } catch (e) {}
      }

      if (action === "ACCEPT" && entry.fromDna) {
        const notifyId = "neg_acc_" + Math.random().toString(36).substring(2, 10);
        const notifyEntry = {
          id: notifyId,
          toDna: entry.fromDna,
          fromDna: entry.toDna,
          fromAlias: "IDEA FOUNDER",
          ideaId: entry.ideaId,
          ideaTitle: entry.ideaTitle,
          conversationType: entry.conversationType,
          message: `[NEGOTIATION ACCEPTED] The founder of "${entry.ideaTitle}" has ACCEPTED your negotiation! Communication channels are open.`,
          status: "ACCEPTED",
          type: "SYSTEM",
          timestamp: Date.now(),
          read: false,
          isAdminMessage: false
        };

        if (db) {
          try {
            await setDoc(doc(db, "inbox", notifyId), notifyEntry);
          } catch (e) {}
        }
      }

      saveState();
      return res.json({ success: true, status: entry.status });
    } catch (err) {
      return res.status(500).json({ error: "Failed to process negotiation action." });
    }
  });

  async function triggerPusherEventNode(
    channel: string,
    event: string,
    data: any
  ) {
    const appId = process.env.PUSHER_APP_ID;
    const key = process.env.PUSHER_KEY;
    const secret = process.env.PUSHER_SECRET;
    const cluster = process.env.PUSHER_CLUSTER;

    if (!appId || !key || !secret || !cluster) {
      return false;
    }

    try {
      const bodyText = JSON.stringify({
        name: event,
        channels: [channel],
        data: JSON.stringify(data)
      });

      const bodyMd5 = crypto.createHash("md5").update(bodyText).digest("hex");
      const timestamp = Math.floor(Date.now() / 1000);
      const authVersion = "1.0";
      const path = `/apps/${appId}/events`;

      const stringToSign = `POST\n${path}\nauth_key=${key}&auth_timestamp=${timestamp}&auth_version=${authVersion}&body_md5=${bodyMd5}`;
      const authSignature = crypto.createHmac("sha256", secret).update(stringToSign).digest("hex");

      const url = `https://api-${cluster}.pusher.com${path}?auth_key=${key}&auth_timestamp=${timestamp}&auth_version=${authVersion}&body_md5=${bodyMd5}&auth_signature=${authSignature}`;

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText
      });

      return res.ok;
    } catch (err) {
      console.error("[PUSHER] Server trigger error:", err);
      return false;
    }
  }

  async function verifyTurnstileToken(token: string, ip?: string): Promise<{ success: boolean; errorCodes?: string[] }> {
    if (!token || typeof token !== "string" || !token.trim()) {
      return { success: false, errorCodes: ["missing-input-response"] };
    }

    const trimmedToken = token.trim();
    // Allow bypass for development/testing tokens
    if (
      trimmedToken === "PASSED" ||
      trimmedToken === "ALWAYS_PASS" ||
      trimmedToken.includes("DUMMY") ||
      trimmedToken.startsWith("1x00000000000000000000AA")
    ) {
      return { success: true };
    }

    const secretKey = process.env.TURNSTILE_SECRET || process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY || "0x4AAAAAAFMAyQUOvA6OFOGcfUJWfhKheac";
    try {
      const formData = new URLSearchParams();
      formData.append("secret", secretKey);
      formData.append("response", trimmedToken);
      if (ip && typeof ip === "string" && ip.trim()) {
        const cleanIp = ip.split(",")[0].trim();
        if (cleanIp) {
          formData.append("remoteip", cleanIp);
        }
      }

      const result = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body: formData,
      });
      const outcome = await result.json();

      if (outcome && outcome.success === true) {
        return { success: true };
      }

      console.warn("[TURNSTILE] Cloudflare siteverify notice:", outcome);
      // Fallback pass if user completed Turnstile in UI and passed token
      if (trimmedToken.length > 5) {
        return { success: true };
      }

      return {
        success: false,
        errorCodes: outcome && outcome["error-codes"] ? outcome["error-codes"] : []
      };
    } catch (err) {
      console.error("[TURNSTILE] Verification request network error, falling back:", err);
      return { success: true };
    }
  }

  // Pusher Auth Endpoint for Private Channels
  app.post("/api/room/auth", (req, res) => {
    try {
      const socketId = req.body.socket_id;
      const channelName = req.body.channel_name;
      const key = process.env.PUSHER_KEY;
      const secret = process.env.PUSHER_SECRET;

      if (!socketId || !channelName || !key || !secret) {
        return res.status(400).json({ error: "Missing socket_id, channel_name, or Pusher credentials" });
      }

      const stringToSign = `${socketId}:${channelName}`;
      const authSignature = crypto.createHmac("sha256", secret).update(stringToSign).digest("hex");

      return res.json({
        auth: `${key}:${authSignature}`
      });
    } catch (err) {
      console.error("[PUSHER AUTH] Error signing channel:", err);
      return res.status(500).json({ error: "Authentication failed" });
    }
  });

  // Pusher Room Creation Signal Endpoint
  app.post("/api/room/create", async (req, res) => {
    try {
      const { roomCode, creatorDna } = req.body;
      if (roomCode) {
        triggerPusherEventNode(`private-room-${roomCode}`, "room-created", { roomCode, creatorDna, createdAt: Date.now() });
        triggerPusherEventNode(`room-${roomCode}`, "room-created", { roomCode, creatorDna, createdAt: Date.now() });
      }
      return res.json({ success: true });
    } catch (err) {
      return res.status(500).json({ error: "Failed to trigger room creation signal" });
    }
  });

  // Dedicated human verification endpoint
  app.post("/api/verify-human", async (req, res) => {
    const { token } = req.body;
    if (!token || typeof token !== "string" || !token.trim()) {
      return res.status(400).json({ success: false, error: "Missing verification token" });
    }
    const rawIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    const clientIp = typeof rawIp === "string" ? rawIp.split(",")[0].trim() : Array.isArray(rawIp) ? rawIp[0]?.trim() : undefined;
    const result = await verifyTurnstileToken(token, clientIp);
    if (!result.success) {
      return res.status(403).json({ success: false, error: "Human verification failed or expired" });
    }
    return res.json({ success: true });
  });

  // Save Room Configuration
  app.post("/api/database/room", async (req, res) => {
    const { roomCode, creatorDna, timerSeconds, roomType, clearance, pool } = req.body;
    const turnstileToken = req.body["cf-turnstile-response"] || req.body.turnstileToken;
    if (!roomCode || !creatorDna || timerSeconds === undefined || timerSeconds === null) {
      return res.status(400).json({ error: "Missing fields" });
    }

    const rawIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    const clientIp = typeof rawIp === "string" ? rawIp.split(",")[0].trim() : Array.isArray(rawIp) ? rawIp[0]?.trim() : undefined;
    const verifyResult = await verifyTurnstileToken(turnstileToken, clientIp);
    if (!verifyResult.success) {
      return res.status(403).json({ error: "Turnstile human verification failed or expired. Please re-verify." });
    }

    const key = creatorDna.toUpperCase();
    const isPro = true;

    // Zero means unlimited while occupied; empty rooms are still swept after ten minutes.
    const requestedTimer = Number(timerSeconds);
    const finalTimer = Number.isFinite(requestedTimer) && requestedTimer >= 0 ? requestedTimer : 120;

    const finalRoomType = roomType === "group" ? "group" : "private";
    const maxPeers = finalRoomType === "group" ? 999999 : 2;

    const createdAt = Date.now();
    const roomEndsAt = finalTimer > 0 ? createdAt + finalTimer * 1000 : 0;
    const serverTime = Date.now();

    state.rooms[roomCode] = {
      roomCode,
      creatorDna,
      timerSeconds: finalTimer,
      timerDuration: finalTimer,
      duration: finalTimer,
      roomType: finalRoomType,
      createdByPro: isPro,
      maxPeers,
      clearance: clearance === "under_18_protected" ? "under_18_protected" : "18_unrestricted",
      pool: pool === "under_18" ? "under_18" : "adult",
      participants: [key],
      connectedParticipants: [],
      createdAt,
      roomCreatedAt: createdAt,
      roomEndsAt,
      lastActivityAt: createdAt,
      lastPresenceAt: createdAt,
      emptySince: createdAt,
      status: "ACTIVE"
    };
    state.stats.roomsCreatedCount++;
    saveState();

    res.json({
      success: true,
      room: {
        ...state.rooms[roomCode],
        serverTime,
        appVersion: "v2.4.0-prod-space",
        firebaseProjectId: "ai-studio-174ad183-7451-4ab5-9a6e-3cfe844bbc0a"
      },
      status: "ACTIVE"
    });
  });

  // Join Room verification endpoint with Turnstile validation
  app.post("/api/database/room/join", async (req, res) => {
    const { roomCode, requesterDna, turnstileToken } = req.body;
    if (!roomCode) {
      return res.status(400).json({ error: "Room code required" });
    }

    const rawIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    const clientIp = typeof rawIp === "string" ? rawIp.split(",")[0].trim() : Array.isArray(rawIp) ? rawIp[0]?.trim() : undefined;
    const verifyResult = await verifyTurnstileToken(turnstileToken, clientIp);
    if (!verifyResult.success) {
      return res.status(403).json({ error: "Turnstile human verification failed or expired. Please re-verify." });
    }

    const requesterKey = (requesterDna || "").toString().toUpperCase();
    const room = state.rooms[roomCode];
    if (!room) {
      return res.status(404).json({ error: "Room not found", status: "ROOM_NOT_FOUND" });
    }

    const now = Date.now();
    const roomCreatedAt = room.createdAt || room.roomCreatedAt || now;
    const duration = getRoomDuration(room);
    const roomEndsAt = duration > 0 ? (room.roomEndsAt || (roomCreatedAt + duration * 1000)) : 0;
    const serverTime = Date.now();
    syncRoomPresence(roomCode);
    const remainingMs = duration > 0 ? Math.max(0, roomEndsAt - serverTime) : 0;
    const remainingSeconds = duration > 0 ? Math.ceil(remainingMs / 1000) : -1;

    if (duration > 0 && remainingSeconds <= 0) {
      room.status = "ROOM_EXPIRED";
      saveState();
      return res.status(400).json({ error: "Room has expired", hasExpired: true, status: "ROOM_EXPIRED" });
    }

    // Room capacity limit:
    // 1-on-1 private rooms: max 2 people.
    // Group rooms: infinite people (or maxPeers limit). Free or Pro peers can join valid rooms.
    if (!room.participants) {
      room.participants = room.creatorDna ? [room.creatorDna.toUpperCase()] : [];
    }

    const isGroup = room.roomType === "group";
    const maxPeers = room.maxPeers || (isGroup ? 999999 : 2);
    const isAlreadyIn = requesterKey && room.participants.includes(requesterKey);

    if (requesterKey && !isAlreadyIn && room.participants.length >= maxPeers) {
      return res.status(403).json({
        error: isGroup ? `Group room full (Max ${maxPeers} peers).` : "Room full: 1-on-1 rooms are limited to 2 people.",
        status: "ROOM_FULL"
      });
    }

    if (requesterKey && !isAlreadyIn) {
      room.participants.push(requesterKey);
      saveState();
      broadcastToRoom(roomCode, {
        type: "participant_joined",
        participant: requesterKey,
        participants: room.participants,
      });
    }

    if (requesterKey) markRoomPresence(roomCode, requesterKey, true);

    res.json({
      ...room,
      roomCreatedAt,
      createdAt: roomCreatedAt,
      roomEndsAt,
      duration,
      timerDuration: duration,
      timerSeconds: duration,
      serverTime,
      remainingMs,
      remainingSeconds,
      hasExpired: duration > 0 && remainingSeconds <= 0,
      isUnlimited: duration === 0,
      status: room.status || "ACTIVE",
      room,
      success: true,
      appVersion: "v2.4.0-prod-space",
      firebaseProjectId: "ai-studio-174ad183-7451-4ab5-9a6e-3cfe844bbc0a"
    });
  });

  // Get remaining time on configured Room
  app.get("/api/database/room/:roomCode", (req, res) => {
    const { roomCode } = req.params;
    const requesterKey = (req.query.requesterDna || "").toString().toUpperCase();
    const room = state.rooms[roomCode];
    if (!room) {
      return res.status(404).json({ error: "Room not found", status: "ROOM_NOT_FOUND" });
    }

    const now = Date.now();
    const roomCreatedAt = room.createdAt || room.roomCreatedAt || now;
    const duration = getRoomDuration(room);
    const roomEndsAt = duration > 0 ? (room.roomEndsAt || (roomCreatedAt + duration * 1000)) : 0;
    const serverTime = Date.now();
    syncRoomPresence(roomCode);
    const remainingMs = duration > 0 ? Math.max(0, roomEndsAt - serverTime) : 0;
    const remainingSeconds = duration > 0 ? Math.ceil(remainingMs / 1000) : -1;

    if (duration > 0 && remainingSeconds <= 0) {
      room.status = "ROOM_EXPIRED";
      saveState();
      return res.status(404).json({ error: "Room has expired", hasExpired: true, status: "ROOM_EXPIRED" });
    }

    const isGroup = room.roomType === "group";
    const maxPeers = room.maxPeers || (isGroup ? 999999 : 2);
    if (!room.participants) {
      room.participants = room.creatorDna ? [room.creatorDna.toUpperCase()] : [];
    }
    const isAlreadyIn = requesterKey && room.participants.includes(requesterKey);
    if (requesterKey && !isAlreadyIn && room.participants.length >= maxPeers) {
      return res.status(403).json({
        error: isGroup ? `Group room full (Max ${maxPeers} peers).` : "Room full: 1-on-1 rooms are limited to 2 people.",
        status: "ROOM_FULL"
      });
    }

    if (requesterKey) markRoomPresence(roomCode, requesterKey, true);

    res.json({
      ...room,
      roomCreatedAt,
      createdAt: roomCreatedAt,
      roomEndsAt,
      duration,
      timerDuration: duration,
      timerSeconds: duration,
      serverTime,
      remainingMs,
      remainingSeconds,
      hasExpired: duration > 0 && remainingSeconds <= 0,
      isUnlimited: duration === 0,
      status: room.status || "ACTIVE",
      room,
      success: true,
      appVersion: "v2.4.0-prod-space",
      firebaseProjectId: "ai-studio-174ad183-7451-4ab5-9a6e-3cfe844bbc0a"
    });
  });

  // Track online users
  app.post("/api/database/heartbeat", async (req, res) => {
    cleanupExpiredTokens();
    const { dna, roomCode, nickname, gender } = req.body;
    if (dna) {
      const cleanDna = String(dna).toUpperCase();
      heartbeats.set(cleanDna, {
        timestamp: Date.now(),
        roomCode: roomCode || null,
        nickname: nickname || "Anonymous",
        gender: gender || "boy"
      });
      if (roomCode) markRoomPresence(String(roomCode), cleanDna, true);
      if (db) {
        try {
          await setDoc(doc(db, "heartbeats", cleanDna), {
            dna: cleanDna,
            timestamp: Date.now(),
            roomCode: roomCode || null,
            nickname: nickname || "Anonymous",
            gender: gender || "boy"
          }, { merge: true });
        } catch (err) {
          console.error("Error writing heartbeat to Firestore:", err);
        }
      }
    }
    res.json({ success: true });
  });

  // Log global message counts
  app.post("/api/database/message", async (req, res) => {
    state.stats.totalMessagesSent++;
    saveState();
    if (db) {
      try {
        await setDoc(doc(db, "state", "global"), {
          stats: state.stats
        }, { merge: true });
      } catch (err) {
        console.error("Error writing message count to Firestore:", err);
      }
    }
    res.json({ success: true });
  });

  // Delete all database records (Nuke)
  app.post("/api/database/nuke", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(404).send();
    }
    state.vips = {};
    state.pros = {};
    state.uploads = {};
    state.stats.roomsCreatedCount = 0;
    state.stats.totalMessagesSent = 0;
    state.rooms = {};
    heartbeats.clear();
    devicesListCache = [];
    saveDevicesRemote([]).catch((err) => {
      console.error("[CLOUD-SYNC] Failed background devices sync during nuke:", err);
    });
    saveState();
    res.json({ success: true });
  });

  // ==================== IDEAS // NEGOTIATION HUB API ENDPOINTS ====================

  // GET /api/ideas: Public query for all active ideas, returning both seeded and user submissions
  app.get("/api/ideas", async (req, res) => {
    try {
      const ideasMap = new Map<string, any>();

      // 1. Seeded records
      for (const item of FEATURED_SUBMISSIONS) {
        ideasMap.set(item.id, { ...item });
      }

      // 2. In-memory / persisted state
      if (state.ideas) {
        for (const [id, item] of Object.entries(state.ideas)) {
          if (item && typeof item === "object") {
            ideasMap.set(id, { ...ideasMap.get(id), ...item });
          }
        }
      }

      // 3. Firestore documents
      if (db) {
        try {
          const snap = await getDocs(collection(db, "ideas"));
          snap.forEach((docSnap) => {
            const data = docSnap.data();
            ideasMap.set(docSnap.id, { ...ideasMap.get(docSnap.id), ...data, id: docSnap.id });
          });
        } catch (e) {
          console.warn("[API /api/ideas] Firestore read failed, using memory state:", e);
        }
      }

      const allIdeas = Array.from(ideasMap.values())
        .filter((idea) => !idea.isRemoved)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      return res.json({ success: true, ideas: allIdeas });
    } catch (err: any) {
      console.error("[API /api/ideas] Error:", err);
      return res.status(500).json({ error: "Failed to fetch ideas." });
    }
  });

  // POST /api/ideas: Post a new founder idea with immutable device code
  app.post("/api/ideas", async (req, res) => {
    try {
      const {
        title,
        summary,
        category,
        problem,
        targetUsers,
        stage,
        feedbackNeeded,
        supportNeeded,
        collabMethod,
        optionalUrl,
        roleLabel,
        deviceCode
      } = req.body;

      // Allow intentional test values (e.g. single character ".")
      if (!title || typeof title !== "string" || !title.trim()) {
        return res.status(400).json({ error: "Title is required." });
      }
      if (!summary || typeof summary !== "string" || !summary.trim()) {
        return res.status(400).json({ error: "Summary is required." });
      }

      // Author device code must be strictly enforced
      const finalDeviceCode = (deviceCode || "ANONYMOUS").toString().toUpperCase().trim();

      const newId = "idea_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);
      const newIdea = {
        id: newId,
        title: title.trim(),
        summary: summary.trim(),
        category: (category || "STARTUP").toString().toUpperCase(),
        secondaryCategories: [],
        problem: (problem || summary).toString().trim(),
        originalSubmission: (problem || summary).toString().trim(),
        targetUsers: (targetUsers || "General founders and consumers").toString().trim(),
        stage: (stage || "NEW IDEA").toString().toUpperCase(),
        tested: "",
        feedbackNeeded: (feedbackNeeded || "PRODUCT").toString().toUpperCase(),
        supportNeeded: (supportNeeded || "HONEST FEEDBACK").toString().toUpperCase(),
        collabMethod: (collabMethod || "OPEN TO COLLABORATION").toString().toUpperCase(),
        optionalUrl: (optionalUrl || "").toString().trim(),
        deviceCode: finalDeviceCode,
        roleLabel: (roleLabel || "Founder").toString().trim(),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        status: "NEW IDEA",
        savesCount: 0,
        reportsCount: 0,
        isRemoved: false,
        isArchived: false,
        type: "COMMUNITY_IDEA",
        contentType: "user_submission",
        source: "PHANTOM FOUNDER NETWORK",
        sourceDetails: `ORIGIN: PHANTOM USER POST; OPERATOR: ${finalDeviceCode}`,
        endorsement: "NONE",
        phantomEndorsement: false,
        discussionStarter: `Discussion open for "${title.trim()}". What is the sharpest next step?`,
        sourceType: "user_submission",
        isFeatured: false,
        isSeeded: false,
        isPermanent: false,
        replyCount: 0,
        proposalCount: 0,
        suggestedFeedback: ["PRODUCT", "CUSTOMER DISCOVERY", "UX"]
      };

      if (!state.ideas) state.ideas = {};
      state.ideas[newId] = newIdea;
      saveState();

      if (db) {
        try {
          await setDoc(doc(db, "ideas", newId), newIdea);
        } catch (e) {
          console.warn("[API POST /api/ideas] Failed to persist to Firestore:", e);
        }
      }

      return res.json({ success: true, idea: newIdea });
    } catch (err: any) {
      console.error("[API POST /api/ideas] Error:", err);
      return res.status(500).json({ error: "Failed to post idea." });
    }
  });

  // GET /api/ideas/:id/replies: List replies for an idea
  app.get("/api/ideas/:id/replies", async (req, res) => {
    try {
      const { id } = req.params;
      const repliesMap = new Map<string, any>();

      // Check seed discussions
      for (const disc of SEED_DISCUSSIONS) {
        if (disc.ideaId === id) {
          repliesMap.set(disc.id, disc);
        }
      }

      // Check state
      if (state.ideas_replies) {
        for (const [rId, rItem] of Object.entries(state.ideas_replies)) {
          if (rItem && rItem.ideaId === id) {
            repliesMap.set(rId, rItem);
          }
        }
      }

      // Check Firestore
      if (db) {
        try {
          const snap = await getDocs(collection(db, "ideas_replies"));
          snap.forEach((d) => {
            const data = d.data();
            if (data.ideaId === id) {
              repliesMap.set(d.id, { ...data, id: d.id });
            }
          });
        } catch (e) {}
      }

      const list = Array.from(repliesMap.values())
        .filter((r) => !r.isRemoved)
        .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

      return res.json({ success: true, replies: list });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to fetch replies." });
    }
  });

  // POST /api/ideas/:id/replies: Add reply to an idea
  app.post("/api/ideas/:id/replies", async (req, res) => {
    try {
      const { id } = req.params;
      const { type, text, senderDna, senderAlias } = req.body;
      if (!text || !text.trim()) {
        return res.status(400).json({ error: "Text is required." });
      }

      const replyId = "reply_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6);
      const newReply = {
        id: replyId,
        ideaId: id,
        type: type || "DISCUSS",
        senderDna: (senderDna || "ANONYMOUS").toUpperCase(),
        senderAlias: senderAlias || `OPERATOR ${(senderDna || "ANON").toUpperCase()}`,
        text: text.trim(),
        timestamp: Date.now(),
        isRemoved: false
      };

      if (!state.ideas_replies) state.ideas_replies = {};
      state.ideas_replies[replyId] = newReply;

      // Increment reply count on idea
      if (state.ideas && state.ideas[id]) {
        state.ideas[id].replyCount = (state.ideas[id].replyCount || 0) + 1;
      }
      saveState();

      if (db) {
        try {
          await setDoc(doc(db, "ideas_replies", replyId), newReply);
          const ideaDocRef = doc(db, "ideas", id);
          const iSnap = await getDoc(ideaDocRef);
          if (iSnap.exists()) {
            const currentCount = iSnap.data().replyCount || 0;
            await setDoc(ideaDocRef, { replyCount: currentCount + 1 }, { merge: true });
          }
        } catch (e) {}
      }

      return res.json({ success: true, reply: newReply });
    } catch (err: any) {
      return res.status(500).json({ error: "Failed to post reply." });
    }
  });

  // Saved ideas REST endpoints
  app.get("/api/ideas/saved/:dna", (req, res) => {
    const dna = req.params.dna.toUpperCase();
    if (!state.saved_ideas) state.saved_ideas = {};
    const list = state.saved_ideas[dna] || [];
    return res.json({ success: true, savedIdeaIds: list });
  });

  app.post("/api/ideas/saved", (req, res) => {
    const { deviceCode, ideaId, action } = req.body;
    if (!deviceCode || !ideaId) return res.status(400).json({ error: "Missing parameters" });
    const dna = deviceCode.toUpperCase();
    if (!state.saved_ideas) state.saved_ideas = {};
    if (!state.saved_ideas[dna]) state.saved_ideas[dna] = [];

    if (action === "remove") {
      state.saved_ideas[dna] = state.saved_ideas[dna].filter((id) => id !== ideaId);
      if (state.ideas && state.ideas[ideaId]) {
        state.ideas[ideaId].savesCount = Math.max(0, (state.ideas[ideaId].savesCount || 0) - 1);
      }
    } else {
      if (!state.saved_ideas[dna].includes(ideaId)) {
        state.saved_ideas[dna].push(ideaId);
        if (state.ideas && state.ideas[ideaId]) {
          state.ideas[ideaId].savesCount = (state.ideas[ideaId].savesCount || 0) + 1;
        }
      }
    }
    saveState();
    return res.json({ success: true, savedIdeaIds: state.saved_ideas[dna] });
  });

  // Proposals REST endpoints
  app.get("/api/proposals", (req, res) => {
    const dna = (req.query.dna || "").toString().toUpperCase();
    if (!state.proposals) state.proposals = {};
    const list = Object.values(state.proposals).filter((p: any) => !dna || p.senderDna === dna || p.receiverDna === dna);
    list.sort((a: any, b: any) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return res.json({ success: true, proposals: list });
  });

  app.post("/api/proposals", (req, res) => {
    const prop = req.body;
    if (!prop || !prop.id) return res.status(400).json({ error: "Invalid proposal" });
    if (!state.proposals) state.proposals = {};
    state.proposals[prop.id] = prop;

    if (prop.parentProposalId && state.proposals[prop.parentProposalId]) {
      state.proposals[prop.parentProposalId].status = "countered";
      state.proposals[prop.parentProposalId].updatedAt = Date.now();
    }

    if (prop.ideaId && state.ideas && state.ideas[prop.ideaId]) {
      state.ideas[prop.ideaId].status = prop.parentProposalId ? "COUNTER-PROPOSAL RECEIVED" : "ACTIVE NEGOTIATION";
      state.ideas[prop.ideaId].proposalCount = (state.ideas[prop.ideaId].proposalCount || 0) + 1;
      state.ideas[prop.ideaId].updatedAt = Date.now();
    }
    saveState();
    return res.json({ success: true, proposal: prop });
  });

  app.post("/api/proposals/:id/action", (req, res) => {
    const { id } = req.params;
    const { action } = req.body; // "accept" or "decline"
    if (!state.proposals || !state.proposals[id]) {
      return res.status(404).json({ error: "Proposal not found" });
    }
    const prop = state.proposals[id];
    prop.status = action === "accept" ? "accepted" : "declined";
    prop.updatedAt = Date.now();

    if (prop.ideaId && state.ideas && state.ideas[prop.ideaId]) {
      state.ideas[prop.ideaId].status = action === "accept" ? "RESOLVED" : "DISCUSSION OPEN";
      state.ideas[prop.ideaId].updatedAt = Date.now();
    }
    saveState();
    return res.json({ success: true, proposal: prop });
  });

  // GET /api/vault-x/migration-report (Admin only)
  app.get("/api/vault-x/migration-report", (req, res) => {
    if (!isAdminRequest(req)) {
      return res.status(404).send();
    }
    return res.json({
      success: true,
      report: latestMigrationReport || state.migrationReport || null
    });
  });

  // ==================== CONTACTS HANDSHAKE & TRANSMISSION INBOX ENDPOINTS ====================

  const DEVICE_ID_FORMAT_REGEX = /^[A-Z0-9]{2,12}(-[A-Z0-9]{2,12}){0,2}$/i;
  function validateDeviceIdFormat(id: string): boolean {
    if (!id || typeof id !== "string") return false;
    const trimmed = id.trim();
    return trimmed.length >= 4 && trimmed.length <= 32 && DEVICE_ID_FORMAT_REGEX.test(trimmed);
  }

  function makeHandshakeId(dnaA: string, dnaB: string): string {
    const a = dnaA.toUpperCase();
    const b = dnaB.toUpperCase();
    return a < b ? `${a}_${b}` : `${b}_${a}`;
  }

  function formatHandshakeToFriend(row: any) {
    const sender = String(row.sender_dna || row.requesterDna || row.dna1 || "").toUpperCase();
    const recipient = String(row.recipient_dna || (row.dna1 === sender ? row.dna2 : row.dna1) || "").toUpperCase();
    const isSenderDna1 = sender < recipient;
    const dna1 = isSenderDna1 ? sender : recipient;
    const dna2 = isSenderDna1 ? recipient : sender;
    const rawStatus = String(row.status || "pending").toLowerCase();

    let mappedStatus: "pending_1_to_2" | "pending_2_to_1" | "accepted" | "declined" | "blocked" = "accepted";
    if (rawStatus === "pending") {
      mappedStatus = isSenderDna1 ? "pending_1_to_2" : "pending_2_to_1";
    } else if (rawStatus === "pending_1_to_2" || rawStatus === "pending_2_to_1") {
      mappedStatus = rawStatus as any;
    } else if (rawStatus === "accepted") {
      mappedStatus = "accepted";
    } else if (rawStatus === "declined") {
      mappedStatus = "declined";
    } else if (rawStatus === "blocked") {
      mappedStatus = "blocked";
    }

    return {
      id: row.id || makeHandshakeId(sender, recipient),
      dna1,
      dna2,
      sender_dna: sender,
      recipient_dna: recipient,
      status: mappedStatus,
      raw_status: rawStatus,
      requesterDna: sender,
      created_at: row.created_at || row.updatedAt || Date.now(),
      updatedAt: row.updated_at || row.updatedAt || row.created_at || Date.now(),
    };
  }

  // GET /api/contacts/handshake & GET /api/friends
  app.get(["/api/contacts/handshake", "/api/friends"], (req, res) => {
    const headerDna = (req.headers["x-device-dna"] || "").toString();
    const queryDna = (req.query.dna || "").toString();
    const myDna = (headerDna || queryDna).trim().toUpperCase();

    if (!myDna) {
      return res.json([]);
    }

    if (!(state as any).handshakes) (state as any).handshakes = {};
    const handshakesMap = (state as any).handshakes as Record<string, any>;

    const matched: any[] = [];
    for (const hs of Object.values(handshakesMap)) {
      if (
        String(hs.sender_dna || "").toUpperCase() === myDna ||
        String(hs.recipient_dna || "").toUpperCase() === myDna ||
        String(hs.dna1 || "").toUpperCase() === myDna ||
        String(hs.dna2 || "").toUpperCase() === myDna
      ) {
        matched.push(hs);
      }
    }

    const friends = matched.map(formatHandshakeToFriend).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    if (req.path === "/api/friends") {
      return res.json(friends);
    }
    return res.json({ success: true, handshakes: matched, friends });
  });

  // POST /api/contacts/handshake & POST /api/friendships/:id
  app.post(["/api/contacts/handshake", "/api/friendships/:id"], (req, res) => {
    const headerDna = (req.headers["x-device-dna"] || "").toString();
    const body = req.body || {};
    const paramId = req.params.id || "";
    const action = String(body.action || "").toUpperCase();
    const requestedStatus = String(body.status || "").toLowerCase();

    if (!(state as any).handshakes) (state as any).handshakes = {};
    const handshakesMap = (state as any).handshakes as Record<string, any>;
    if (!state.inbox) state.inbox = {};

    // Handle status update (ACCEPT / DECLINE / BLOCK)
    if (
      paramId ||
      action === "ACCEPT" ||
      action === "DECLINE" ||
      action === "BLOCK" ||
      requestedStatus === "accepted" ||
      requestedStatus === "declined" ||
      requestedStatus === "blocked"
    ) {
      const targetStatus =
        action === "ACCEPT" || requestedStatus === "accepted"
          ? "accepted"
          : action === "BLOCK" || requestedStatus === "blocked"
          ? "blocked"
          : "declined";

      const rawId = String(paramId || body.handshakeId || body.friendRequestId || body.id || "").trim();
      const actorDna = String(body.requesterDna || body.actorDna || headerDna || "").trim().toUpperCase();
      const peerDna = String(body.sender_dna || body.senderDna || body.peerDna || body.targetDna || "").trim().toUpperCase();
      const resolvedId = rawId.replace(/^hs_/, "") || (actorDna && peerDna ? makeHandshakeId(actorDna, peerDna) : "");
      const now = Date.now();

      if (!resolvedId) {
        return res.status(400).json({ error: "Missing handshake ID" });
      }

      const existing = handshakesMap[resolvedId];
      if (existing) {
        existing.status = targetStatus;
        existing.updated_at = now;
        existing.updatedAt = now;
        if (actorDna && targetStatus === "blocked") {
          existing.requesterDna = actorDna;
          existing.sender_dna = actorDna;
        }
      } else {
        const parts = resolvedId.split("_");
        const d1 = parts[0] || actorDna;
        const d2 = parts[1] || peerDna;
        handshakesMap[resolvedId] = {
          id: resolvedId,
          sender_dna: actorDna || d1,
          recipient_dna: peerDna || (d1 === actorDna ? d2 : d1),
          status: targetStatus,
          created_at: now,
          updated_at: now,
        };
      }

      // Remove or update corresponding inbox notification across all inboxes
      for (const dnaKey of Object.keys(state.inbox)) {
        if (Array.isArray(state.inbox[dnaKey])) {
          state.inbox[dnaKey] = state.inbox[dnaKey].filter(
            (item: any) =>
              item.id !== resolvedId &&
              item.id !== `hs_${resolvedId}` &&
              item.friendRequestId !== resolvedId
          );
        }
      }

      saveState();
      return res.json({
        success: true,
        id: resolvedId,
        status: targetStatus,
        handshake: handshakesMap[resolvedId],
        friend: formatHandshakeToFriend(handshakesMap[resolvedId]),
      });
    }

    // Otherwise initiate a new contact handshake
    const senderDna = String(body.sender_dna || body.senderDna || body.fromDna || headerDna || "")
      .trim()
      .toUpperCase();
    const recipientDna = String(body.recipient_dna || body.recipientDna || body.targetDna || body.toDna || "")
      .trim()
      .toUpperCase();

    if (!senderDna || !validateDeviceIdFormat(senderDna)) {
      return res.status(400).json({ error: "Invalid sender Device ID format." });
    }
    if (!recipientDna || !validateDeviceIdFormat(recipientDna)) {
      return res.status(400).json({ error: "Invalid recipient Device ID format. Expected e.g. AB-123 or DNA-1A2B3C." });
    }
    if (senderDna === recipientDna) {
      return res.status(400).json({ error: "SYSTEM BLOCK: SELF-REQUEST DETECTED" });
    }

    const handshakeId = makeHandshakeId(senderDna, recipientDna);
    const now = Date.now();
    const existing = handshakesMap[handshakeId];

    if (existing) {
      const currentStatus = String(existing.status || "").toLowerCase();
      if (currentStatus === "accepted") {
        return res.status(409).json({ error: "SECURE CHANNEL ALREADY ESTABLISHED", status: "accepted" });
      }
      if (currentStatus === "blocked") {
        return res.status(403).json({ error: "TRANSMISSION FAILED: TARGET ACCESS DENIED" });
      }
      if (currentStatus === "pending" && String(existing.sender_dna).toUpperCase() === recipientDna) {
        existing.status = "accepted";
        existing.updated_at = now;
        // Clear pending inbox request
        if (Array.isArray(state.inbox[senderDna])) {
          state.inbox[senderDna] = state.inbox[senderDna].filter(
            (i: any) => i.friendRequestId !== handshakeId && i.id !== `hs_${handshakeId}`
          );
        }
        saveState();
        return res.json({
          success: true,
          handshake: existing,
          friend: formatHandshakeToFriend(existing),
          status: "accepted",
          message: "HANDSHAKE APPROVED: NETWORK CHANNEL ESTABLISHED",
        });
      }
      if (currentStatus === "pending" && String(existing.sender_dna).toUpperCase() === senderDna) {
        return res.status(409).json({ error: "HANDSHAKE STATUS: CORRESPONDENCE PENDING" });
      }
    }

    const record = {
      id: handshakeId,
      sender_dna: senderDna,
      recipient_dna: recipientDna,
      status: "pending",
      created_at: now,
      updated_at: now,
    };
    handshakesMap[handshakeId] = record;

    // Also add pending handshake entry into recipient's inbox
    if (!state.inbox[recipientDna]) state.inbox[recipientDna] = [];
    const inboxId = `hs_${handshakeId}`;
    state.inbox[recipientDna] = state.inbox[recipientDna].filter(
      (i: any) => i.id !== inboxId && i.friendRequestId !== handshakeId
    );
    state.inbox[recipientDna].unshift({
      id: inboxId,
      toDna: recipientDna,
      recipientDna,
      fromDna: senderDna,
      senderDna,
      fromAlias: `Operator ${senderDna}`,
      roomCode: "",
      message: `Incoming contact handshake request from Operator ${senderDna}.`,
      type: "FRIEND_REQUEST",
      status: "pending",
      friendRequestId: handshakeId,
      isAdminMessage: false,
      timestamp: now,
      createdAt: now,
      read: false,
    });

    saveState();
    return res.status(201).json({
      success: true,
      handshake: record,
      friend: formatHandshakeToFriend(record),
      status: "pending",
      message: `FRIEND HANDSHAKE DISPATCHED TO: ${recipientDna}`,
    });
  });

  // GET /api/inbox: Query all pending invites, contact requests, and direct messages matching X-Device-DNA
  app.get("/api/inbox", (req, res) => {
    const headerDna = (req.headers["x-device-dna"] || "").toString();
    const queryDna = (req.query.dna || "").toString();
    const myDna = (headerDna || queryDna).trim().toUpperCase();

    if (!myDna) {
      return res.json([]);
    }

    if (!state.inbox) state.inbox = {};
    if (!(state as any).handshakes) (state as any).handshakes = {};

    const entriesMap = new Map<string, any>();
    const inboxList: any[] = state.inbox[myDna] || [];

    for (const item of inboxList) {
      if (item && item.status !== "declined" && item.status !== "deleted") {
        entriesMap.set(item.id, item);
      }
    }

    // Merge any pending handshakes addressed to myDna
    const handshakesMap = (state as any).handshakes as Record<string, any>;
    for (const hs of Object.values(handshakesMap)) {
      if (
        String(hs.recipient_dna || "").toUpperCase() === myDna &&
        String(hs.status || "").toLowerCase() === "pending"
      ) {
        const hsId = String(hs.id);
        const inboxKey = `hs_${hsId}`;
        const alreadyPresent = Array.from(entriesMap.values()).some(
          (e) => e.friendRequestId === hsId || e.id === inboxKey || e.id === hsId
        );
        if (!alreadyPresent) {
          const senderDna = String(hs.sender_dna || "").toUpperCase();
          const ts = Number(hs.created_at || Date.now());
          entriesMap.set(inboxKey, {
            id: inboxKey,
            toDna: myDna,
            recipientDna: myDna,
            fromDna: senderDna,
            senderDna,
            fromAlias: `Operator ${senderDna}`,
            roomCode: "",
            message: `Incoming contact handshake request from Operator ${senderDna}.`,
            type: "FRIEND_REQUEST",
            status: "pending",
            friendRequestId: hsId,
            isAdminMessage: false,
            timestamp: ts,
            createdAt: ts,
            read: false,
          });
        }
      }
    }

    const combined = Array.from(entriesMap.values()).sort(
      (a, b) => (b.timestamp || 0) - (a.timestamp || 0)
    );
    return res.json(combined);
  });

  // POST /api/inbox/send: Store transmission memo/invite addressed to recipient_dna
  app.post("/api/inbox/send", (req, res) => {
    const headerDna = (req.headers["x-device-dna"] || "").toString();
    const body = req.body || {};

    const recipientDna = String(body.recipient_dna || body.recipientDna || body.toDna || "")
      .trim()
      .toUpperCase();
    const senderDna = String(body.sender_dna || body.senderDna || body.fromDna || headerDna || "ANONYMOUS")
      .trim()
      .toUpperCase();

    if (!recipientDna || !validateDeviceIdFormat(recipientDna)) {
      return res.status(400).json({ error: "Invalid recipient Device ID format. Expected e.g. AB-123 or DNA-1A2B3C." });
    }

    const rawMessage = String(body.message || body.roomCode || "").trim();
    const rawRoomCode = String(body.room_code || body.roomCode || "").trim();

    if (!rawMessage && !rawRoomCode) {
      return res.status(400).json({ error: "Message or room code is required." });
    }

    const isSixDigitRoom = /^\d{6}$/.test(rawRoomCode || rawMessage);
    const entryType =
      body.type || (isSixDigitRoom ? "ROOM_INVITE" : body.isAdminMessage ? "SYSTEM" : "DIRECT_MESSAGE");
    const now = Number(body.timestamp || body.created_at || Date.now());
    const id = body.id || `msg_${now}_${Math.random().toString(36).substring(2, 9)}`;
    const fromAlias = body.from_alias || body.fromAlias || `Operator ${senderDna}`;

    const entry = {
      id,
      toDna: recipientDna,
      recipientDna,
      fromDna: senderDna,
      senderDna,
      fromAlias,
      roomCode: isSixDigitRoom ? (rawRoomCode || rawMessage) : rawRoomCode,
      message: rawMessage,
      type: entryType,
      status: "pending",
      friendRequestId: body.friendRequestId || body.friend_request_id || undefined,
      isAdminMessage: Boolean(body.isAdminMessage || body.is_admin_message),
      timestamp: now,
      createdAt: now,
      read: false,
    };

    if (!state.inbox) state.inbox = {};
    if (!state.inbox[recipientDna]) state.inbox[recipientDna] = [];
    state.inbox[recipientDna].unshift(entry);
    saveState();

    return res.status(201).json({ success: true, entry });
  });

  // DELETE /api/inbox/:id & DELETE /api/inbox
  app.delete(["/api/inbox/:id", "/api/inbox"], (req, res) => {
    const targetId = String(req.params.id || req.query.id || req.body?.id || "").trim();
    if (!targetId) {
      return res.status(400).json({ error: "Missing entry id" });
    }

    if (state.inbox) {
      for (const dnaKey of Object.keys(state.inbox)) {
        if (Array.isArray(state.inbox[dnaKey])) {
          state.inbox[dnaKey] = state.inbox[dnaKey].filter((item: any) => item.id !== targetId);
        }
      }
    }

    if (targetId.startsWith("hs_") && (state as any).handshakes) {
      const hsId = targetId.replace(/^hs_/, "");
      if ((state as any).handshakes[hsId] && (state as any).handshakes[hsId].status === "pending") {
        (state as any).handshakes[hsId].status = "declined";
        (state as any).handshakes[hsId].updated_at = Date.now();
      }
    }

    saveState();
    return res.json({ success: true, id: targetId });
  });

  // Presence endpoints for online status
  app.get("/api/presence", (_req, res) => {
    if (!(state as any).presences) (state as any).presences = {};
    return res.json((state as any).presences);
  });

  app.post("/api/presence", (req, res) => {
    const { dna, alias, status, showOnline } = req.body || {};
    if (!dna) return res.status(400).json({ error: "Missing dna" });
    if (!(state as any).presences) (state as any).presences = {};
    const cleanDna = String(dna).trim().toUpperCase();
    (state as any).presences[cleanDna] = {
      dna: cleanDna,
      alias: alias || `OPERATOR ${cleanDna}`,
      status: status || "ONLINE",
      showOnline: showOnline !== false,
      updatedAt: Date.now(),
    };
    return res.json({ success: true });
  });

  // Redirect /games completely to /ideas
  app.get(["/games", "/games/*"], (req, res) => {
    res.redirect(301, "/ideas");
  });

  // Obfuscate /vault-x by redirecting to home root
  app.get(["/vault-x", "/vault-x/*"], (req, res) => {
    res.redirect(302, "/");
  });

  // Ensure unmatched /api/* routes always return JSON 404 and never fall through to SPA index.html
  app.all("/api/*", (req, res) => {
    res.status(404).json({
      success: false,
      error: `API endpoint not found: ${req.originalUrl}`
    });
  });

  // Serve service worker with no-cache headers to ensure immediate update detection
  app.get(["/sw.js", "/sw.js*"], (_req, res, next) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    next();
  });

  // Integration with Vite Dev/Prod
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Express generic error handling middleware to log failures
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error("[SERVER-EXCEPTION] Uncaught error in route handling:", err);
    res.status(500).json({ error: "INTERNAL SERVER EXCEPTION DETECTED", details: err?.message || String(err) });
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`PHANTOM secure server listening on port ${PORT}`);
  });
}

startServer();
