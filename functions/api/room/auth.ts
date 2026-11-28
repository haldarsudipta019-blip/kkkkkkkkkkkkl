interface Env {
  PUSHER_APP_ID?: string;
  PUSHER_KEY?: string;
  PUSHER_SECRET?: string;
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
    const contentType = request.headers.get("content-type") || "";
    let socketId = "";
    let channelName = "";

    if (contentType.includes("application/json")) {
      const body: any = await request.json().catch(() => ({}));
      socketId = body.socket_id;
      channelName = body.channel_name;
    } else {
      const formData = await request.formData().catch(() => new Map());
      socketId = (formData.get("socket_id") as string) || "";
      channelName = (formData.get("channel_name") as string) || "";
    }

    const key = env.PUSHER_KEY;
    const secret = env.PUSHER_SECRET;

    if (!key || !secret || !socketId || !channelName) {
      return new Response(JSON.stringify({ error: "Invalid auth request or missing Pusher secrets." }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const stringToSign = `${socketId}:${channelName}`;
    const encoder = new TextEncoder();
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
    const signature = signatureArray.map(b => b.toString(16).padStart(2, "0")).join("");

    return new Response(JSON.stringify({
      auth: `${key}:${signature}`
    }), {
      status: 200,
      headers: corsHeaders
    });

  } catch (err: any) {
    console.error("Pusher auth error:", err);
    return new Response(JSON.stringify({ error: "Auth failed." }), {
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
