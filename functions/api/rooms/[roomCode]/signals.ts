interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
  "Content-Type": "application/json",
};

const SIGNAL_TTL_MS = 60 * 1000; // 60 seconds
const MAX_SIGNALS_PER_ROOM = 50;
const MAX_PAYLOAD_BYTES = 65536; // 64 KB

// In-memory fallback for environments where neither D1 nor ROOM_KV is bound.
const memorySignals = new Map<string, any[]>();

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, ...extraHeaders },
  });
}

function corsPreflight(allowMethods: string) {
  return new Response(null, {
    status: 204,
    headers: {
      ...CORS_HEADERS,
      "Access-Control-Allow-Methods": allowMethods,
      "Access-Control-Max-Age": "86400",
    },
  });
}

/**
 * Normalize a raw signal record into the client-facing shape.
 */
function normalizeSignal(row: any, myDna: string): any {
  let parsedPayload: any = {};
  try {
    parsedPayload = JSON.parse(row.payload || "{}");
  } catch {}
  return {
    id: row.id,
    transferId: row.transferId,
    senderDna: row.senderDna,
    recipientDna: row.recipientDna,
    type: row.signalType,
    payload: parsedPayload,
    sdp: parsedPayload.sdp || null,
    candidate: parsedPayload.candidate || null,
    createdAt: row.createdAt,
    sequence: row.sequence,
    isForMe:
      !row.recipientDna ||
      row.recipientDna === "PEER" ||
      row.recipientDna === "ALL" ||
      row.recipientDna === myDna,
  };
}

/**
 * Fetch room config from ROOM_KV or D1 rooms table.
 */
async function getRoomConfig(
  env: Env,
  roomCode: string
): Promise<{ config: any; now: number } | null> {
  const now = Date.now();
  let roomConfig: any = null;

  if (env.ROOM_KV) {
    try {
      const kvData = await env.ROOM_KV.get(`room:${roomCode}`);
      if (kvData) roomConfig = JSON.parse(kvData);
    } catch {}
  }

  if (!roomConfig && env.DB) {
    try {
      const row: any = await env.DB
        .prepare("SELECT config FROM rooms WHERE room_code = ?")
        .bind(roomCode)
        .first()
        .catch(() => null);
      if (row && row.config) roomConfig = JSON.parse(row.config);
    } catch {}
  }

  if (!roomConfig) return null;

  const roomCreatedAt = Number(roomConfig.roomCreatedAt || roomConfig.createdAt || now);
  const duration = Number(roomConfig.timerDuration || roomConfig.duration || roomConfig.timerSeconds || 120);
  const roomEndsAt = Number(roomConfig.roomEndsAt || roomCreatedAt + duration * 1000);

  if (now >= roomEndsAt) return null;

  return { config: roomConfig, now };
}

/**
 * Validate that the room is a 1-on-1 private room and both sender and recipient are participants.
 */
function validateRoomForP2P(roomConfig: any, senderDna: string, recipientDna: string): {
  ok: boolean;
  error?: string;
  status?: number;
} {
  const isGroup =
    roomConfig.roomType === "group" ||
    String(roomConfig.roomCode || "").toLowerCase() === "global-lobby" ||
    (Number(roomConfig.maxPeers) || 0) > 2;

  if (isGroup) {
    return {
      ok: false,
      error: "P2P Direct transfers are strictly restricted to private 1-on-1 rooms only.",
      status: 403,
    };
  }

  const participants: string[] = Array.isArray(roomConfig.participants)
    ? roomConfig.participants.map((p: string) => String(p || "").toUpperCase())
    : [];
  const creator = String(roomConfig.creatorDna || "").toUpperCase();
  const allMembers = new Set([...participants, creator].filter(Boolean));

  if (allMembers.size < 2) {
    return {
      ok: false,
      error: "Waiting for peer: only one participant in this room.",
      status: 400,
    };
  }

  if (allMembers.size > 2) {
    return {
      ok: false,
      error: "P2P Direct transfers are restricted to 1-on-1 rooms with exactly two participants.",
      status: 403,
    };
  }

  if (!allMembers.has(senderDna)) {
    return {
      ok: false,
      error: "Sender is not a verified participant of this private room.",
      status: 403,
    };
  }

  if (
    recipientDna !== "PEER" &&
    recipientDna !== "ALL" &&
    !allMembers.has(recipientDna)
  ) {
    return {
      ok: false,
      error: "Recipient is not a verified participant of this private room.",
      status: 403,
    };
  }

  return { ok: true };
}

/**
 * Read all signals for a room from the available backend (D1, ROOM_KV, or memory).
 */
async function readSignals(env: Env, roomCode: string): Promise<any[]> {
  // Try D1 first
  if (env.DB) {
    try {
      const rows: any = await env.DB
        .prepare(
          `SELECT id, room_code AS roomCode, transfer_id AS transferId,
                  sender_dna AS senderDna, recipient_dna AS recipientDna,
                  signal_type AS signalType, payload, created_at AS createdAt,
                  sequence, processed, expires_at AS expiresAt
           FROM p2p_signals
           WHERE room_code = ? AND expires_at > ? AND processed = 0
           ORDER BY sequence ASC`
        )
        .bind(roomCode, Date.now())
        .all();
      return (rows.results || []).map((r: any) => normalizeSignal(r, ""));
    } catch {}
  }

  // Try ROOM_KV
  if (env.ROOM_KV) {
    try {
      const kvData = await env.ROOM_KV.get(`p2p_signals_${roomCode}`);
      if (kvData) {
        const arr = JSON.parse(kvData);
        const now = Date.now();
        return arr
          .filter((r: any) => r.expiresAt > now && r.processed === 0)
          .map((r: any) => normalizeSignal(r, ""));
      }
    } catch {}
  }

  // In-memory fallback
  try {
    const arr = memorySignals.get(roomCode) || [];
    const now = Date.now();
    return arr.filter((r: any) => r.expiresAt > now && r.processed === 0);
  } catch {}

  return [];
}

/**
 * Write a single signal to the available backend.
 */
async function writeSignal(env: Env, signal: any): Promise<void> {
  // D1
  if (env.DB) {
    try {
      await env.DB
        .prepare(`
          CREATE TABLE IF NOT EXISTS p2p_signals (
            id TEXT PRIMARY KEY,
            room_code TEXT NOT NULL,
            transfer_id TEXT NOT NULL,
            sender_dna TEXT NOT NULL,
            recipient_dna TEXT NOT NULL,
            signal_type TEXT NOT NULL CHECK(signal_type IN ('offer', 'answer', 'candidate')),
            payload TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            processed INTEGER NOT NULL DEFAULT 0,
            sequence INTEGER NOT NULL
          )
        `)
        .run();

      await env.DB
        .prepare(`
          CREATE INDEX IF NOT EXISTS idx_p2p_signals_room_seq
          ON p2p_signals(room_code, sequence)
        `)
        .run();

      await env.DB
        .prepare(`
          CREATE INDEX IF NOT EXISTS idx_p2p_signals_expires
          ON p2p_signals(expires_at)
        `)
        .run();

      // Get next sequence
      const seqRow: any = await env.DB
        .prepare("SELECT MAX(sequence) AS maxSeq FROM p2p_signals WHERE room_code = ?")
        .bind(signal.roomCode)
        .first();
      const nextSeq = Number(seqRow?.maxSeq || 0) + 1;

      await env.DB
        .prepare(`
          INSERT INTO p2p_signals
            (id, room_code, transfer_id, sender_dna, recipient_dna, signal_type, payload, created_at, expires_at, processed, sequence)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `)
        .bind(
          signal.id,
          signal.roomCode,
          signal.transferId,
          signal.senderDna,
          signal.recipientDna,
          signal.signalType,
          signal.payload,
          signal.createdAt,
          signal.expiresAt,
          nextSeq
        )
        .run();

      signal.sequence = nextSeq;
      return;
    } catch {}
  }

  // ROOM_KV
  if (env.ROOM_KV) {
    try {
      const kvData = await env.ROOM_KV.get(`p2p_signals_${signal.roomCode}`);
      const arr: any[] = kvData ? JSON.parse(kvData) : [];
      const now = Date.now();
      const fresh = arr.filter((r: any) => r.expiresAt > now);
      fresh.push({ ...signal, processed: 0 });
      if (fresh.length > MAX_SIGNALS_PER_ROOM) fresh.splice(0, fresh.length - MAX_SIGNALS_PER_ROOM);
      await env.ROOM_KV.put(`p2p_signals_${signal.roomCode}`, JSON.stringify(fresh));
      return;
    } catch {}
  }

  // In-memory fallback
  try {
    const arr = memorySignals.get(signal.roomCode) || [];
    arr.push({ ...signal, processed: 0 });
    if (arr.length > MAX_SIGNALS_PER_ROOM) arr.splice(0, arr.length - MAX_SIGNALS_PER_ROOM);
    memorySignals.set(signal.roomCode, arr);
  } catch {}
}

/**
 * Mark a signal as processed in the available backend.
 */
async function markProcessed(env: Env, roomCode: string, signalId: string): Promise<void> {
  if (env.DB) {
    try {
      await env.DB
        .prepare("UPDATE p2p_signals SET processed = 1 WHERE id = ? AND room_code = ?")
        .bind(signalId, roomCode)
        .run();
      return;
    } catch {}
  }
  if (env.ROOM_KV) {
    try {
      const kvData = await env.ROOM_KV.get(`p2p_signals_${roomCode}`);
      if (kvData) {
        const arr: any[] = JSON.parse(kvData);
        for (const r of arr) {
          if (r.id === signalId) r.processed = 1;
        }
        await env.ROOM_KV.put(`p2p_signals_${roomCode}`, JSON.stringify(arr));
      }
    } catch {}
  }
  try {
    const arr = memorySignals.get(roomCode) || [];
    for (const r of arr) {
      if (r.id === signalId) r.processed = 1;
    }
    memorySignals.set(roomCode, arr);
  } catch {}
}

/**
 * POST /api/rooms/{roomCode}/signals
 * Store a new SDP offer, answer, or ICE candidate signal.
 */
export const onRequestPost = async (context: any) => {
  const { request, params, env } = context;
  const roomCode = String(params.roomCode || "").trim().toUpperCase();
  const startTime = Date.now();

  if (!roomCode) {
    return json({ error: "Missing room code." }, 400);
  }

  const room = await getRoomConfig(env, roomCode);
  if (!room) {
    return json({ error: "Room not found, expired, or not available for P2P." }, 404);
  }

  let body: any;
  try {
    body = await request.json().catch(() => ({}));
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const senderDna = String(body.senderDna || "").trim().toUpperCase();
  const recipientDna = String(body.recipientDna || "PEER").trim().toUpperCase();
  const signalType = body.type || body.signalType || "";
  const transferId = body.transferId || body.sessionId || `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const payload = body.payload || body.sdp || body.candidate || {};

  if (!senderDna) {
    return json({ error: "Missing senderDna." }, 400);
  }
  if (!signalType || !["offer", "answer", "candidate"].includes(signalType)) {
    return json({ error: "Invalid signal type. Allowed: offer, answer, candidate." }, 400);
  }

  const payloadStr = JSON.stringify(payload);
  if (payloadStr.length > MAX_PAYLOAD_BYTES) {
    return json({ error: "Signaling payload exceeds 64 KB limit." }, 400);
  }

  const lowerBody = JSON.stringify(body).toLowerCase();
  if (
    lowerBody.includes("filebytes") ||
    lowerBody.includes("fileurl") ||
    lowerBody.includes("mediaurl") ||
    lowerBody.includes("data:")
  ) {
    return json({ error: "File contents and media URLs are disallowed in P2P signaling channel." }, 400);
  }

  const auth = validateRoomForP2P(room.config, senderDna, recipientDna);
  if (!auth.ok) {
    return json({ error: auth.error }, auth.status || 403);
  }

  const now = Date.now();
  const signal: any = {
    id: `sig_${now}_${Math.random().toString(36).substring(2, 9)}`,
    roomCode,
    transferId,
    senderDna,
    recipientDna,
    signalType,
    payload: payloadStr,
    createdAt: now,
    expiresAt: now + SIGNAL_TTL_MS,
    processed: 0,
  };

  try {
    await writeSignal(env, signal);
    console.log(
      `[P2P Signals] POST room=${roomCode} signalId=${signal.id} type=${signalType} sender=${senderDna} HTTP 200 latency=${Date.now() - startTime}ms`
    );
    return json({ success: true, id: signal.id, sequence: signal.sequence }, 200);
  } catch (err: any) {
    console.error("[P2P Signals] POST error:", err?.message || err);
    return json({ error: "Failed to store signaling message." }, 500);
  }
};

/**
 * GET /api/rooms/{roomCode}/signals?cursor={sequence}&dna={dna}
 * Poll for new signals with cursor-based pagination.
 */
export const onRequestGet = async (context: any) => {
  const { request, params, env } = context;
  const roomCode = String(params.roomCode || "").trim().toUpperCase();
  const url = new URL(request.url);
  const cursor = Number(url.searchParams.get("cursor") || "0");
  const myDna = String(url.searchParams.get("dna") || "").trim().toUpperCase();

  if (!roomCode) {
    return json({ error: "Missing room code." }, 400);
  }
  if (!myDna) {
    return json({ error: "Missing dna parameter." }, 400);
  }

  const room = await getRoomConfig(env, roomCode);
  if (!room) {
    return json({ error: "Room not found, expired, or not available for P2P." }, 404);
  }

  const senderDna = String(room.config.creatorDna || "").toUpperCase();
  const participants: string[] = Array.isArray(room.config.participants)
    ? room.config.participants.map((p: string) => String(p || "").toUpperCase())
    : [];
  const allMembers = new Set([...participants, senderDna].filter(Boolean));

  if (!allMembers.has(myDna)) {
    return json({ error: "Requester is not a participant of this room." }, 403);
  }

  try {
    const allSignals = await readSignals(env, roomCode);
    const now = Date.now();

    // Filter: only new signals (sequence > cursor), not expired, addressed to me
    const fresh = allSignals
      .filter((s: any) => (s.sequence ?? 0) > cursor && s.expiresAt > now)
      .filter(
        (s: any) =>
          !s.recipientDna ||
          s.recipientDna === "PEER" ||
          s.recipientDna === "ALL" ||
          s.recipientDna === myDna
      )
      .sort((a: any, b: any) => (a.sequence ?? 0) - (b.sequence ?? 0))
      .slice(0, MAX_SIGNALS_PER_ROOM);

    const nextCursor =
      fresh.length > 0
        ? Math.max(...fresh.map((s: any) => s.sequence ?? 0))
        : cursor;

    console.log(
      `[P2P Signals] GET room=${roomCode} dna=${myDna} cursor=${cursor} returned=${fresh.length} nextCursor=${nextCursor} HTTP 200`
    );

    return json({ success: true, signals: fresh, cursor: nextCursor }, 200);
  } catch (err: any) {
    console.error("[P2P Signals] GET error:", err?.message || err);
    return json({ error: "Failed to retrieve signals." }, 500);
  }
};

/**
 * DELETE /api/rooms/{roomCode}/signals/{signalId}?dna={dna}
 * Mark a signal as processed after successful client handling.
 */
export const onRequestDelete = async (context: any) => {
  const { request, params, env } = context;
  const roomCode = String(params.roomCode || "").trim().toUpperCase();
  const signalId = String(params.signalId || "").trim();
  const url = new URL(request.url);
  const myDna = String(url.searchParams.get("dna") || "").trim().toUpperCase();

  if (!roomCode || !signalId) {
    return json({ error: "Missing room code or signal ID." }, 400);
  }

  try {
    // Find the signal to check recipient authorization
    const allSignals = await readSignals(env, roomCode);
    const target = allSignals.find((s: any) => s.id === signalId);

    if (!target) {
      return json({ error: "Signal not found." }, 404);
    }

    if (myDna && target.recipientDna !== "PEER" && target.recipientDna !== "ALL" && target.recipientDna !== myDna) {
      return json({ error: "Not authorized to acknowledge this signal." }, 403);
    }

    await markProcessed(env, roomCode, signalId);

    console.log(
      `[P2P Signals] DELETE room=${roomCode} signalId=${signalId} dna=${myDna} HTTP 200`
    );
    return json({ success: true }, 200);
  } catch (err: any) {
    console.error("[P2P Signals] DELETE error:", err?.message || err);
    return json({ error: "Failed to acknowledge signal." }, 500);
  }
};

/**
 * OPTIONS /api/rooms/{roomCode}/signals
 * Handle CORS preflight.
 */
export const onRequestOptions = async (context: any) => {
  const { params } = context;
  const roomCode = String(params.roomCode || "").trim();
  if (!roomCode) {
    return new Response(null, { status: 400, headers: CORS_HEADERS });
  }
  return corsPreflight("GET, POST, DELETE, OPTIONS");
};

/**
 * Fallback: any unsupported method returns 405 with an accurate Allow header.
 */
export const onRequest = async (context: any) => {
  const { request } = context;
  return json(
    { error: `Method ${request.method} not allowed for this endpoint.` },
    405,
    { Allow: "GET, POST, DELETE, OPTIONS" }
  );
};
