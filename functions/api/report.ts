interface Env {
  ROOM_KV?: KVNamespace;
  DB?: D1Database;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const body: any = await request.json().catch(() => ({}));
    const { sessionId, roomCode, reporterDna, targetDna, targetFingerprint, reason } = body;

    // Generate or format composite target fingerprint hash
    let fingerprintHash = String(targetFingerprint || "").trim();
    if (!fingerprintHash || fingerprintHash.length < 16) {
      const fallbackTarget = `${targetDna || "target"}:${roomCode || sessionId || Date.now()}`;
      const encoder = new TextEncoder();
      const hashBuf = await crypto.subtle.digest("SHA-256", encoder.encode(fallbackTarget));
      const arr = Array.from(new Uint8Array(hashBuf));
      fingerprintHash = arr.map((b) => b.toString(16).padStart(2, "0")).join("");
    }

    const banKey = `iso_ban:${fingerprintHash}`;
    const BAN_TTL_SECONDS = 900; // Strict 15-minute self-destruct TTL (Zero Persistent Storage)

    if (env.ROOM_KV) {
      await env.ROOM_KV.put(banKey, JSON.stringify({
        reason: reason || "REPORTED_ABUSE_QUARANTINE",
        quarantinedAt: Date.now(),
        roomCode: roomCode || "transient",
      }), {
        expirationTtl: BAN_TTL_SECONDS,
      });

      // Also quarantine by targetDna prefix if available
      if (targetDna && targetDna !== "TARGET_PEER") {
        await env.ROOM_KV.put(`iso_ban_dna:${targetDna}`, "1", {
          expirationTtl: BAN_TTL_SECONDS,
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        isolated: true,
        ttlSeconds: BAN_TTL_SECONDS,
        fingerprintHash,
        message: "Target peer isolated for 15 minutes. Volatile session terminated.",
      }),
      {
        status: 200,
        headers: CORS_HEADERS,
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err.message || "Failed to process isolation report.",
      }),
      {
        status: 500,
        headers: CORS_HEADERS,
      }
    );
  }
};
