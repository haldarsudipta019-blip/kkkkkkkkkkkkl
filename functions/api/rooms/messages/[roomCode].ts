import { sanitizeProtectedStreamMessage } from "../../../../src/workers/relay";
import { getParticipantToken, verifyParticipantToken } from "../../../_middleware";

interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
  PARTICIPANT_TOKEN_SECRET?: string;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Participant-Token, X-Device-DNA",
  "Content-Type": "application/json",
};
const corsHeaders = CORS_HEADERS;

const MAX_GLOBAL_LOBBY_MESSAGES = 50;

/**
 * Build the KV key for an individual message.
 */
function msgKvKey(roomCode: string, msgId: string): string {
  return `room_msg:${roomCode}:${msgId}`;
}

/**
 * Build the KV prefix for listing all messages in a room.
 */
function msgKvPrefix(roomCode: string): string {
  return `room_msg:${roomCode}:`;
}

/**
 * Read all messages for a room from ROOM_KV (individual keys) or D1.
 */
async function readRoomMessages(
  env: Env,
  roomCode: string
): Promise<any[]> {
  // Try ROOM_KV individual keys first
  if (env.ROOM_KV) {
    try {
      const list = await (env.ROOM_KV as any).list({ prefix: msgKvPrefix(roomCode) });
      const messages: any[] = [];
      for (const key of list.keys) {
        try {
          const val = await env.ROOM_KV.get(key.name);
          if (val) {
            messages.push(JSON.parse(val));
          }
        } catch {}
      }
      messages.sort((a: any, b: any) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
      return messages;
    } catch {}
  }

  // Fall back to D1
  if (env.DB) {
    try {
      const row: any = await env.DB
        .prepare("SELECT messages FROM room_messages WHERE room_code = ?")
        .bind(roomCode)
        .first()
        .catch(() => null);
      if (row && row.messages) {
        return JSON.parse(row.messages);
      }
    } catch {}
  }

  return [];
}

/**
 * Write a single message to ROOM_KV as an individual key (no read-modify-write race).
 * Also mirrors to D1 if available.
 */
async function writeRoomMessage(env: Env, messageObj: any): Promise<void> {
  const roomCode = messageObj.roomCode;
  const msgId = messageObj.id;

  // ROOM_KV: individual key per message — no read-modify-write race
  if (env.ROOM_KV) {
    try {
      await env.ROOM_KV.put(msgKvKey(roomCode, msgId), JSON.stringify(messageObj));
    } catch {}
  }

  // D1: mirror as a full list (D1 has strong consistency, safe for read-modify-write)
  if (env.DB) {
    try {
      const existing = await readRoomMessages(env, roomCode);
      existing.push(messageObj);
      if (roomCode === "global-lobby" && existing.length > MAX_GLOBAL_LOBBY_MESSAGES) {
        existing.splice(0, existing.length - MAX_GLOBAL_LOBBY_MESSAGES);
      }
      await env.DB
        .prepare(`
          INSERT INTO room_messages (room_code, messages, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(room_code) DO UPDATE SET messages = excluded.messages, updated_at = excluded.updated_at
        `)
        .bind(roomCode, JSON.stringify(existing), Date.now())
        .run()
        .catch(async () => {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS room_messages (
              room_code TEXT PRIMARY KEY,
              messages TEXT,
              updated_at INTEGER
            )
          `).run();
          await env.DB.prepare(`
            INSERT INTO room_messages (room_code, messages, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(room_code) DO UPDATE SET messages = excluded.messages, updated_at = excluded.updated_at
          `).bind(roomCode, JSON.stringify(existing), Date.now()).run();
        });
    } catch {}
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const rawRoomCode = String(params.roomCode || "").trim();
  const roomCode = rawRoomCode.toLowerCase() === "global-lobby" ? "global-lobby" : rawRoomCode.toUpperCase();

  try {
    if (roomCode !== "global-lobby" && !await verifyParticipantToken(env, getParticipantToken(request), roomCode)) {
      return new Response(JSON.stringify({ error: "Participant authentication required." }), { status: 401, headers: corsHeaders });
    }
    const messages = await readRoomMessages(env, roomCode);

    return new Response(JSON.stringify(messages), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Failed to fetch messages." }), {
      status: 500,
      headers: corsHeaders
    });
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const rawRoomCode = String(params.roomCode || "").trim();
  const roomCode = rawRoomCode.toLowerCase() === "global-lobby" ? "global-lobby" : rawRoomCode.toUpperCase();

  try {
    const body: any = await request.json().catch(() => ({}));
    if (roomCode !== "global-lobby" && !await verifyParticipantToken(env, getParticipantToken(request), roomCode, body.senderDna)) {
      return new Response(JSON.stringify({ error: "Participant authentication required." }), { status: 401, headers: corsHeaders });
    }
    if (!body.senderDna || !body.nickname) {
      return new Response(JSON.stringify({ error: "Missing sender information." }), {
        status: 400,
        headers: corsHeaders
      });
    }

    if (roomCode === "global-lobby" && body.type && body.type !== "text") {
      return new Response(JSON.stringify({ error: "Strictly text-only in global lobby." }), {
        status: 403,
        headers: corsHeaders
      });
    }

    const hasNullStatePacket =
      body.isEncrypted === true &&
      typeof body.ciphertext === "string" &&
      body.ciphertext.length > 0;

    let cleanText = body.text || "";
    const isMinorStream =
      body.clearance === "under_18_protected" ||
      body.queue === "protected" ||
      body.pool === "under_18" ||
      body.pool === "minor";

    if (isMinorStream) {
      const sanitized = sanitizeProtectedStreamMessage(cleanText);
      cleanText = sanitized.sanitizedText;
    }

    if (String(body.type || "text").toLowerCase() === "image" && env.ROOM_KV) {
      const senderKey = String(body.senderDna).trim().toUpperCase();
      const throttleKey = `image_rate:${roomCode}:${senderKey}`;
      const alreadySending = await env.ROOM_KV.get(throttleKey);
      if (alreadySending) {
        return new Response(JSON.stringify({
          error: "Image rate limit: send no more than one image every 5 seconds.",
          retryAfterMs: 5000,
        }), { status: 429, headers: corsHeaders });
      }
      await env.ROOM_KV.put(throttleKey, "1", { expirationTtl: 5 });
    }

    // NullState messages are opaque to the API. Preserve the packet fields
    // exactly so the recipient can decrypt locally. Do not derive the
    // response from only the legacy display fields (text/mediaUrl/fileUrl),
    // otherwise encrypted messages arrive as empty bubbles.
    const resolvedMediaUrl = hasNullStatePacket
      ? null
      : body.mediaUrl || body.fileUrl || null;
    const messageObj = {
      id: body.id || `msg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      roomCode,
      type: body.type || "text",
      senderDna: String(body.senderDna).toUpperCase(),
      nickname: body.nickname,
      gender: body.gender || "boy",
      text: hasNullStatePacket ? "" : cleanText,
      mediaUrl: resolvedMediaUrl,
      fileUrl: resolvedMediaUrl,
      timestamp: body.timestamp || Date.now(),
      reactions: body.reactions || {},
      isAiAnswer: !!body.isAiAnswer,
      replyTo: body.replyTo || undefined,
      clearance: body.clearance || undefined,
      ...(hasNullStatePacket
        ? {
            protocol: body.protocol || "NullState/1",
            isEncrypted: true,
            ciphertext: body.ciphertext,
            // The current wire format keeps the AEAD tag inside the packet;
            // retain iv when older clients still send it.
            iv: typeof body.iv === "string" ? body.iv : "",
            ...(body.packet && typeof body.packet === "object"
              ? { packet: body.packet }
              : {}),
          }
        : {}),
    };

    await writeRoomMessage(env, messageObj);

    return new Response(JSON.stringify(messageObj), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Failed to post message." }), {
      status: 500,
      headers: corsHeaders
    });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      ...corsHeadersWithoutContentType(),
    },
  });
};

function corsHeadersWithoutContentType() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Participant-Token, X-Device-DNA",
  };
}
