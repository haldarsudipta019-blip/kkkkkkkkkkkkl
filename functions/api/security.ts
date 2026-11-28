interface Env {
  ROOM_KV?: KVNamespace;
  DB?: D1Database;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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
    const webglCanvasHash = String(body.webglCanvasHash || "").trim();
    const clientDna = String(body.clientDna || "").trim();

    // Extract JA4 from Cloudflare bot management or fallback TLS headers
    const cf = (request as any).cf;
    const ja4 = cf?.bot_management?.ja4 || `ja4_${cf?.tlsVersion || "1.3"}_${cf?.tlsCipher || "aes"}`;

    const compositeInput = `${ja4}:${webglCanvasHash || "ephemeral_canvas"}`;
    const encoder = new TextEncoder();
    const hashBuf = await crypto.subtle.digest("SHA-256", encoder.encode(compositeInput));
    const arr = Array.from(new Uint8Array(hashBuf));
    const fingerprintHash = arr.map((b) => b.toString(16).padStart(2, "0")).join("");

    if (env.ROOM_KV) {
      // 1. Check composite fingerprint ban
      const isBanned = await env.ROOM_KV.get(`iso_ban:${fingerprintHash}`);
      if (isBanned) {
        return new Response(
          JSON.stringify({
            error: "429 Protocol Suspended: Ephemeral quarantine active.",
            status: "QUARANTINED",
            fingerprintHash,
            retryAfter: 900,
          }),
          {
            status: 429,
            headers: {
              ...CORS_HEADERS,
              "Retry-After": "900",
            },
          }
        );
      }

      // 2. Check clientDna ban if provided
      if (clientDna) {
        const isDnaBanned = await env.ROOM_KV.get(`iso_ban_dna:${clientDna}`);
        if (isDnaBanned) {
          return new Response(
            JSON.stringify({
              error: "429 Protocol Suspended: Device quarantined.",
              status: "QUARANTINED",
              fingerprintHash,
              retryAfter: 900,
            }),
            {
              status: 429,
              headers: {
                ...CORS_HEADERS,
                "Retry-After": "900",
              },
            }
          );
        }
      }
    }

    return new Response(
      JSON.stringify({
        status: "AUTHORIZED",
        fingerprintHash,
        ja4,
      }),
      {
        status: 200,
        headers: CORS_HEADERS,
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ status: "AUTHORIZED", warning: "Bypassed verification on error" }),
      {
        status: 200,
        headers: CORS_HEADERS,
      }
    );
  }
};
