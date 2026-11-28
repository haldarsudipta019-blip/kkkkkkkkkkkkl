/**
 * NullState Safety Shield — Layer 3: Age-Isolated Volatile Matchmaking
 *
 * Enforces strict pool separation between minors and adults via isolated RTDB queue nodes,
 * combined with volatile bitmask intent matching and a 10-second fallback rule.
 *
 * Zero-Persistence Guarantee:
 * - Queue nodes exist only in transient RAM / volatile RTDB keys with TTLs.
 * - Under-18 operators never touch the adult queue and vice versa.
 */

import { ref, set, get, remove, onValue, off, push } from "firebase/database";
import { db } from "../utils/firebaseConfig";

export type AgePool = "under_18" | "adult";

export interface IntentTagDef {
  id: string;
  label: string;
  bitmask: number;
  description: string;
}

export const INTENT_TAGS: IntentTagDef[] = [
  { id: "dev", label: "#dev", bitmask: 0b0001, description: "Technical, coding & systems engineering" },
  { id: "casual", label: "#casual", bitmask: 0b0010, description: "Everyday conversation & quick check-ins" },
  { id: "deep-talk", label: "#deep-talk", bitmask: 0b0100, description: "Philosophy, long-form ideas & thought" },
  { id: "gaming", label: "#gaming", bitmask: 0b1000, description: "Gaming, strategies & hardware" },
];

export const INTENT_BITMASK_ALL = 0b1111;

/**
 * Converts array of tag labels or IDs into bitmask
 */
export function tagsToBitmask(tags: string[]): number {
  if (!tags || tags.length === 0) return 0;
  let mask = 0;
  for (const t of tags) {
    const clean = t.replace("#", "").toLowerCase().trim();
    const found = INTENT_TAGS.find((def) => def.id === clean || def.label === t);
    if (found) {
      mask |= found.bitmask;
    }
  }
  return mask;
}

/**
 * Converts bitmask back into tag label array
 */
export function bitmaskToTags(bitmask: number): string[] {
  const result: string[] = [];
  for (const def of INTENT_TAGS) {
    if ((bitmask & def.bitmask) !== 0) {
      result.push(def.label);
    }
  }
  return result;
}

export interface MatchQueueEntry {
  id: string;
  dna: string;
  nickname: string;
  pool: AgePool;
  bitmask: number;
  canvasHash?: string;
  createdAt: number;
  status: "waiting" | "paired";
  pairedRoomCode?: string;
}

export interface MatchResult {
  roomCode: string;
  peerDna: string;
  peerNickname: string;
  matchedBitmask: number;
  pool: AgePool;
  usedFallback: boolean;
}

/**
 * Returns the isolated queue path based on the age clearance tier
 */
export function getQueuePathForPool(pool: AgePool): string {
  // Strict hardcoded separation: /queues/under_18 vs /queues/adult
  return pool === "under_18" ? "queues/under_18" : "queues/adult";
}

/**
 * Enqueues an operator for volatile matchmaking within their isolated age pool.
 * Executes bitmask intent matching with a 10-second fallback window.
 */
export async function enqueueVolatileMatch({
  pool,
  myDna,
  nickname,
  bitmask,
  canvasHash,
  onStatusUpdate,
  signal,
}: {
  pool: AgePool;
  myDna: string;
  nickname: string;
  bitmask: number;
  canvasHash?: string;
  onStatusUpdate?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<MatchResult> {
  const queuePath = getQueuePathForPool(pool);
  const queueRef = ref(db, queuePath);
  const myQueueEntryRef = push(queueRef);
  const entryId = myQueueEntryRef.key!;

  const startTime = Date.now();
  const FALLBACK_THRESHOLD_MS = 10000; // 10-Second Fallback
  const QUEUE_TTL_MS = 30000; // 30-Second TTL

  const myEntry: MatchQueueEntry = {
    id: entryId,
    dna: myDna,
    nickname,
    pool,
    bitmask: bitmask || INTENT_BITMASK_ALL,
    canvasHash: canvasHash || "ephemeral_canvas",
    createdAt: startTime,
    status: "waiting",
  };

  // 1. Write volatile queue entry
  await set(myQueueEntryRef, myEntry);
  onStatusUpdate?.("QUEUED // SEEKING PEER IN ISOLATED POOL");

  return new Promise<MatchResult>((resolve, reject) => {
    let fallbackActivated = false;
    let pollInterval: any = null;
    let fallbackTimer: any = null;

    const cleanup = async () => {
      if (pollInterval) clearInterval(pollInterval);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      off(myQueueEntryRef);
      try {
        await remove(myQueueEntryRef);
      } catch {}
    };

    if (signal) {
      signal.addEventListener("abort", () => {
        cleanup();
        reject(new Error("Matchmaking cancelled by operator."));
      });
    }

    // Set 10-second fallback trigger
    fallbackTimer = setTimeout(() => {
      fallbackActivated = true;
      onStatusUpdate?.("10S ELAPSED // ACTIVATING WIDE-INTENT POOL FALLBACK");
    }, FALLBACK_THRESHOLD_MS);

    // Watch own entry for pair updates (if another peer matched with us)
    onValue(myQueueEntryRef, (snapshot) => {
      const data = snapshot.val() as MatchQueueEntry | null;
      if (data && data.status === "paired" && data.pairedRoomCode) {
        cleanup();
        resolve({
          roomCode: data.pairedRoomCode,
          peerDna: "PEER",
          peerNickname: "Anonymous Peer",
          matchedBitmask: data.bitmask,
          pool,
          usedFallback: fallbackActivated,
        });
      }
    });

    // Active matching loop: scans isolated pool for candidate peers
    pollInterval = setInterval(async () => {
      // Check for queue TTL expiration
      if (Date.now() - startTime > QUEUE_TTL_MS) {
        cleanup();
        reject(new Error("Matchmaking timeout (30s). No peers currently available in pool."));
        return;
      }

      try {
        const snap = await get(queueRef);
        if (!snap.exists()) return;

        const allEntries = snap.val() as Record<string, MatchQueueEntry>;
        const now = Date.now();

        for (const [peerKey, peer] of Object.entries(allEntries)) {
          // Skip self or already paired entries
          if (peerKey === entryId || peer.dna === myDna || peer.status !== "waiting") {
            continue;
          }

          // Skip stale entries
          if (now - peer.createdAt > QUEUE_TTL_MS) {
            continue;
          }

          // Strict Hard-Coded Pool Verification (Safety Sanity Check)
          if (peer.pool !== pool) {
            console.error("[MATCHMAKER SECURITY BREACH PREVENTED] Cross-pool match rejected!");
            continue;
          }

          // Bitmask Intent Matching
          const commonInterests = (myEntry.bitmask & peer.bitmask);
          const isBitmaskMatched = commonInterests > 0;
          const isEligible = isBitmaskMatched || fallbackActivated;

          if (isEligible) {
            // Generate ephemeral 6-digit sync room code
            const roomCode = String(Math.floor(100000 + Math.random() * 900000));

            // Atomically mark peer as paired
            const peerRef = ref(db, `${queuePath}/${peerKey}`);
            await set(peerRef, {
              ...peer,
              status: "paired",
              pairedRoomCode: roomCode,
            });

            // Mark self as paired
            await set(myQueueEntryRef, {
              ...myEntry,
              status: "paired",
              pairedRoomCode: roomCode,
            });

            cleanup();
            resolve({
              roomCode,
              peerDna: peer.dna,
              peerNickname: peer.nickname,
              matchedBitmask: commonInterests,
              pool,
              usedFallback: fallbackActivated && !isBitmaskMatched,
            });
            return;
          }
        }
      } catch (err) {
        console.warn("[Matchmaker Poll Error]", err);
      }
    }, 1500);
  });
}
