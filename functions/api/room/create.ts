import { createParticipantToken } from "../../_middleware";

interface Env {
  DB: D1Database;
  ROOM_KV: KVNamespace;
  PUSHER_APP_ID?: string;
  PUSHER_KEY?: string;
  PUSHER_SECRET?: string;
  PUSHER_CLUSTER?: string;
  PARTICIPANT_TOKEN_SECRET?: string;
}

// Universal Web-Crypto HMAC-SHA256 Pusher event trigger helper
async function triggerPusherEvent(
  env: Env,
  channel: string,
  event: string,
  data: any
) {
  const appId = env.PUSHER_APP_ID;
  const key = env.PUSHER_KEY;
  const secret = env.PUSHER_SECRET;
  const cluster = env.PUSHER_CLUSTER;

  if (!appId || !key || !secret || !cluster) {
    return false;
  }

  try {
    const bodyText = JSON.stringify({
      name: event,
      channels: [channel],
      data: JSON.stringify(data)
    });

    const encoder = new TextEncoder();
    const bodyUint8 = encoder.encode(bodyText);
    const hashBuffer = await crypto.subtle.digest("SHA-256", bodyUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const bodyMd5 = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");

    const timestamp = Math.floor(Date.now() / 1000);
    const authVersion = "1.0";
    const path = `/apps/${appId}/events`;

    const stringToSign = `POST\n${path}\nauth_key=${key}&auth_timestamp=${timestamp}&auth_version=${authVersion}&body_md5=${bodyMd5}`;

    const keyBuffer = encoder.encode(secret);
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyBuffer,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const signatureBuffer = await crypto.subtle.sign(
      "HMAC",
      cryptoKey,
      encoder.encode(stringToSign)
    );
    const signatureArray = Array.from(new Uint8Array(signatureBuffer));
    const authSignature = signatureArray.map(b => b.toString(16).padStart(2, "0")).join("");

    const url = `https://api-${cluster}.pusher.com${path}?auth_key=${key}&auth_timestamp=${timestamp}&auth_version=${authVersion}&body_md5=${bodyMd5}&auth_signature=${authSignature}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyText
    });

    return res.ok;
  } catch (err) {
    console.error("Pusher event trigger error:", err);
    return false;
  }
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
    const roomCode = body.roomCode || Math.random().toString(36).substring(2, 8).toUpperCase();
    const ttlSeconds = body.ttlSeconds ?? body.timerSeconds ?? 120;
    const isProCreator = true;
    const roomType = body.roomType || body.roomConfig?.roomType || "private";
    const maxPeers = roomType === "group" ? 999999 : 2;
    const createdAt = Number(body.createdAt || Date.now());

    const roomPayload = {
      ...body,
      roomCode,
      timerSeconds: ttlSeconds,
      timerDuration: ttlSeconds,
      duration: ttlSeconds,
      roomType,
      createdByPro: isProCreator,
      maxPeers,
      createdAt,
      roomConfig: {
        createdByPro: isProCreator,
        timerDuration: ttlSeconds,
        timerSeconds: ttlSeconds,
        maxPeers,
        createdAt,
        roomType,
        creatorDna: body.creatorDna || body.dna,
      }
    };

    if (env.ROOM_KV) {
      await env.ROOM_KV.put(`room:${roomCode}`, JSON.stringify(roomPayload), {
        expirationTtl: ttlSeconds > 0 ? ttlSeconds : 10 * 60
      });
    }

    if (env.DB) {
      await env.DB.prepare(`
        INSERT INTO rooms (room_code, config, created_at) VALUES (?, ?, ?)
        ON CONFLICT(room_code) DO UPDATE SET config = excluded.config
      `).bind(roomCode, JSON.stringify(roomPayload), createdAt).run().catch(async () => {
        await env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS rooms (
            room_code TEXT PRIMARY KEY,
            config TEXT,
            created_at INTEGER
          )
        `).run();
        await env.DB.prepare(`
          INSERT INTO rooms (room_code, config, created_at) VALUES (?, ?, ?)
          ON CONFLICT(room_code) DO UPDATE SET config = excluded.config
        `).bind(roomCode, JSON.stringify(roomPayload), createdAt).run();
      });
    }

    // Trigger Pusher WebSocket signaling event
    await triggerPusherEvent(env, `private-room-${roomCode}`, "room-created", {
      roomCode,
      creatorDna: body.creatorDna || body.dna,
      createdAt,
      roomConfig: roomPayload.roomConfig
    });
    await triggerPusherEvent(env, `room-${roomCode}`, "room-created", {
      roomCode,
      creatorDna: body.creatorDna || body.dna,
      createdAt,
      roomConfig: roomPayload.roomConfig
    });

    const participantToken = await createParticipantToken(env, roomCode, body.creatorDna || body.dna || "");
    return new Response(JSON.stringify({ 
      success: true, 
      roomCode, 
      ttlSeconds,
      participantToken,
      pusherEnabled: Boolean(env.PUSHER_KEY && env.PUSHER_SECRET)
    }), {
      status: 200,
      headers: corsHeaders
    });

  } catch (err: any) {
    console.error("Room create error:", err);
    return new Response(JSON.stringify({ error: "Failed to create room." }), {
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
