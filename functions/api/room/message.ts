interface Env {
  DB: D1Database;
  ROOM_KV: KVNamespace;
  PUSHER_APP_ID?: string;
  PUSHER_KEY?: string;
  PUSHER_SECRET?: string;
  PUSHER_CLUSTER?: string;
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
    const message: any = await request.json().catch(() => ({}));
    const roomCode = message.roomCode;

    if (!roomCode || (!message.text && !message.mediaUrl && !message.fileUrl)) {
      return new Response(JSON.stringify({ error: "Invalid message payload." }), {
        status: 400,
        headers: corsHeaders
      });
    }

    // Trigger Pusher WebSocket signaling event
    await triggerPusherEvent(env, `private-room-${roomCode}`, "new-message", message);
    await triggerPusherEvent(env, `room-${roomCode}`, "new-message", message);

    return new Response(JSON.stringify({ success: true, message }), {
      status: 200,
      headers: corsHeaders
    });

  } catch (err: any) {
    console.error("Room message trigger error:", err);
    return new Response(JSON.stringify({ error: "Failed to broadcast message." }), {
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
