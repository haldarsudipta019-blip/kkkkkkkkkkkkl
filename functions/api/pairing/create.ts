interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
}

const memoryPairingStore: Map<string, any> =
  (globalThis as any).__PAIRING_STORE__ ||
  ((globalThis as any).__PAIRING_STORE__ = new Map<string, any>());

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
    "Content-Type": "application/json",
  };

  try {
    const body: any = await request.json().catch(() => ({}));
    const cleanCode = String(body.code || "").replace(/\D/g, "");
    const hostDeviceId = String(body.hostDeviceId || "").trim();
    const createdAt = Number(body.createdAt) || Date.now();
    const expiresAt = Number(body.expiresAt) || createdAt + 5 * 60 * 1000;

    if (cleanCode.length !== 6 || !hostDeviceId) {
      return new Response(
        JSON.stringify({ error: "Invalid 6-digit browser sync payload." }),
        { status: 400, headers: corsHeaders }
      );
    }

    const payload = {
      code: cleanCode,
      hostDeviceId,
      createdAt,
      expiresAt,
    };

    memoryPairingStore.set(cleanCode, payload);

    // Store in Cloudflare KV if bound
    if (env.ROOM_KV) {
      await env.ROOM_KV.put(`pairing:${cleanCode}`, JSON.stringify(payload), {
        expirationTtl: 300,
      }).catch(() => {});
    }

    // Store in Cloudflare D1 if bound
    if (env.DB) {
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS pairing_codes (
          code TEXT PRIMARY KEY,
          room_id TEXT,
          host_device_id TEXT,
          created_at INTEGER,
          expires_at INTEGER
        )`
      )
        .run()
        .catch(() => {});

      await env.DB.prepare(
        `INSERT INTO pairing_codes (code, room_id, host_device_id, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           host_device_id = excluded.host_device_id,
           created_at = excluded.created_at,
           expires_at = excluded.expires_at`
      )
        .bind(cleanCode, "", hostDeviceId, createdAt, expiresAt)
        .run()
        .catch(() => {});
    }

    return new Response(JSON.stringify({ ok: true, code: cleanCode }), {
      status: 200,
      headers: corsHeaders,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || "Failed to store sync code" }),
      { status: 500, headers: corsHeaders }
    );
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
    },
  });
};
