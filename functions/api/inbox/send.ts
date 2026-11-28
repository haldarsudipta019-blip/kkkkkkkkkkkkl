interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
  "Content-Type": "application/json",
};

const DEVICE_ID_REGEX = /^[A-Z0-9]{2,12}(-[A-Z0-9]{2,12}){0,2}$/i;

function isValidDeviceId(id: string): boolean {
  if (!id || typeof id !== "string") return false;
  const trimmed = id.trim();
  if (trimmed.length < 4 || trimmed.length > 32) return false;
  return DEVICE_ID_REGEX.test(trimmed);
}

async function ensureInboxTable(db: D1Database) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS inbox_messages (
        id TEXT PRIMARY KEY,
        sender_dna TEXT NOT NULL,
        recipient_dna TEXT NOT NULL,
        from_alias TEXT,
        room_code TEXT,
        message TEXT,
        type TEXT NOT NULL DEFAULT 'DIRECT_MESSAGE',
        status TEXT NOT NULL DEFAULT 'pending',
        friend_request_id TEXT,
        is_admin_message INTEGER DEFAULT 0,
        read INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      )`
    )
    .run();
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const headerDna =
    request.headers.get("X-Device-DNA") ||
    request.headers.get("x-device-dna") ||
    request.headers.get("X-Verified-Device-DNA") ||
    "";

  try {
    const body: any = await request.json().catch(() => ({}));
    const recipientDna = String(body.recipient_dna || body.recipientDna || body.toDna || "")
      .trim()
      .toUpperCase();
    const senderDna = String(body.sender_dna || body.senderDna || body.fromDna || headerDna || "ANONYMOUS")
      .trim()
      .toUpperCase();

    if (!recipientDna || !isValidDeviceId(recipientDna)) {
      return new Response(
        JSON.stringify({ error: "Invalid recipient Device ID format. Expected e.g. AB-123 or DNA-1A2B3C." }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const rawMessage = String(body.message || body.roomCode || "").trim();
    const rawRoomCode = String(body.room_code || body.roomCode || "").trim();

    if (!rawMessage && !rawRoomCode) {
      return new Response(JSON.stringify({ error: "Message or room code is required." }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const isSixDigitRoom = /^\d{6}$/.test(rawRoomCode || rawMessage);
    const entryType =
      body.type || (isSixDigitRoom ? "ROOM_INVITE" : body.isAdminMessage ? "SYSTEM" : "DIRECT_MESSAGE");
    const now = Number(body.timestamp || body.created_at || Date.now());
    const id =
      body.id || `msg_${now}_${Math.random().toString(36).substring(2, 9)}`;
    const fromAlias = body.from_alias || body.fromAlias || `Operator ${senderDna}`;
    const isAdminMessage = Boolean(body.is_admin_message || body.isAdminMessage);
    const friendRequestId = body.friend_request_id || body.friendRequestId || null;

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
      friendRequestId: friendRequestId || undefined,
      isAdminMessage,
      read: false,
      timestamp: now,
      createdAt: now,
    };

    if (env.DB) {
      await ensureInboxTable(env.DB);
      await env.DB.prepare(
        `INSERT INTO inbox_messages (id, sender_dna, recipient_dna, from_alias, room_code, message, type, status, friend_request_id, is_admin_message, read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, 0, ?)
         ON CONFLICT(id) DO UPDATE SET
           message = excluded.message,
           room_code = excluded.room_code,
           status = 'pending',
           read = 0,
           created_at = excluded.created_at`
      )
        .bind(
          id,
          senderDna,
          recipientDna,
          fromAlias,
          entry.roomCode || "",
          entry.message || "",
          entryType,
          friendRequestId,
          isAdminMessage ? 1 : 0,
          now
        )
        .run();
    }

    if (env.ROOM_KV) {
      const rawInbox = await env.ROOM_KV.get(`inbox_${recipientDna}`);
      const list: any[] = rawInbox ? JSON.parse(rawInbox) : [];
      list.unshift(entry);
      await env.ROOM_KV.put(`inbox_${recipientDna}`, JSON.stringify(list.slice(0, 100)));
    }

    return new Response(JSON.stringify({ success: true, entry }), {
      status: 201,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    console.error("[INBOX SEND] Error:", err);
    return new Response(
      JSON.stringify({ error: "Failed to store transmission memo.", details: err?.message }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
