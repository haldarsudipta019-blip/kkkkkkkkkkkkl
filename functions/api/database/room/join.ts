import { createParticipantToken } from "../../../_middleware";

interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
  PARTICIPANT_TOKEN_SECRET?: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json"
  };

  try {
    const body: any = await request.json().catch(() => ({}));
    const roomCode = String(body.roomCode || body.code || "").trim().toUpperCase();
    const requesterDna = String(body.requesterDna || body.dna || "").trim().toUpperCase();

    if (!roomCode) {
      return new Response(JSON.stringify({ error: "Missing roomCode." }), {
        status: 400,
        headers: corsHeaders
      });
    }

    let roomConfig: any = null;
    if (env.ROOM_KV) {
      const kvData = await env.ROOM_KV.get(`room:${roomCode}`);
      if (kvData) roomConfig = JSON.parse(kvData);
    }
    if (!roomConfig && env.DB) {
      const dbRow: any = await env.DB.prepare(
        "SELECT config FROM rooms WHERE room_code = ?"
      ).bind(roomCode).first().catch(() => null);
      if (dbRow && dbRow.config) roomConfig = JSON.parse(dbRow.config);
    }

    if (!roomConfig) {
      return new Response(JSON.stringify({ error: "Room not found or expired." }), {
        status: 404,
        headers: corsHeaders
      });
    }

    const now = Date.now();
    const roomCreatedAt = Number(roomConfig.roomCreatedAt || roomConfig.createdAt || now);
    const duration = Number(roomConfig.timerDuration ?? roomConfig.duration ?? roomConfig.timerSeconds ?? 120);
    const roomEndsAt = duration > 0 ? Number(roomConfig.roomEndsAt || (roomCreatedAt + duration * 1000)) : 0;
    const expiresAt = duration > 0 ? roomEndsAt : Number(roomConfig.expiresAt || (roomCreatedAt + 10 * 60 * 1000));
    const remainingMs = duration > 0 ? Math.max(0, roomEndsAt - now) : 0;
    const remainingSeconds = duration > 0 ? Math.ceil(remainingMs / 1000) : -1;

    if (now >= expiresAt || (duration > 0 && remainingSeconds <= 0)) {
      return new Response(JSON.stringify({
        error: "Room has expired or closed.",
        hasExpired: true,
        status: "ROOM_EXPIRED"
      }), {
        status: 404,
        headers: corsHeaders
      });
    }

    // Participant capacity validation:
    // 1-on-1 private rooms: max 2 participants
    // Group rooms: infinite participants (or maxPeers limit)
    const isGroup = roomConfig.roomType === "group";
    const maxPeers = Number(roomConfig.maxPeers) || (isGroup ? 999999 : 2);
    const participants: string[] = Array.isArray(roomConfig.participants)
      ? roomConfig.participants
      : (roomConfig.creatorDna ? [String(roomConfig.creatorDna).toUpperCase()] : []);

    const isAlreadyIn = requesterDna && participants.includes(requesterDna);
    if (requesterDna && !isAlreadyIn && participants.length >= maxPeers) {
      return new Response(JSON.stringify({
        error: isGroup ? `Group room full (Max ${maxPeers} peers).` : "Room full: 1-on-1 rooms are limited to 2 people.",
        status: "ROOM_FULL"
      }), {
        status: 403,
        headers: corsHeaders
      });
    }

    if (requesterDna && !isAlreadyIn) {
      participants.push(requesterDna);
      roomConfig.participants = participants;
      if (env.ROOM_KV) {
        await env.ROOM_KV.put(`room:${roomCode}`, JSON.stringify(roomConfig));
      }
    }

    if (duration === 0) {
      roomConfig.expiresAt = now + 10 * 60 * 1000;
      roomConfig.lastPresenceAt = now;
      roomConfig.lastActivityAt = now;
      roomConfig.emptySince = undefined;
      roomConfig.isUnlimited = true;
      if (env.ROOM_KV) {
        await env.ROOM_KV.put(`room:${roomCode}`, JSON.stringify(roomConfig), { expirationTtl: 600 });
      }
      if (env.DB) {
        await env.DB.prepare("UPDATE rooms SET config = ? WHERE room_code = ?").bind(JSON.stringify(roomConfig), roomCode).run().catch(() => {});
      }
    }

    const participantToken = await createParticipantToken(env, roomCode, requesterDna || roomConfig.creatorDna);
    const payload = {
      ...roomConfig,
      participantToken,
      roomCode,
      roomCreatedAt,
      createdAt: roomCreatedAt,
      duration,
      timerDuration: duration,
      timerSeconds: duration,
      roomEndsAt,
      serverTime: now,
      remainingMs,
      remainingSeconds,
      hasExpired: duration > 0 && remainingSeconds <= 0,
      isUnlimited: duration === 0,
      status: roomConfig.status || "ACTIVE",
      room: roomConfig,
      success: true
    };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: "Failed to join room." }), {
      status: 500,
      headers: corsHeaders
    });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
};
