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

    if (cleanCode.length !== 6) {
      return new Response(
        JSON.stringify({ error: "Sync code must be 6 digits." }),
        { status: 400, headers: corsHeaders }
      );
    }

    let record: any = memoryPairingStore.get(cleanCode) || null;
    if (record) {
      memoryPairingStore.delete(cleanCode);
    }

    if (!record && env.ROOM_KV) {
      const raw = await env.ROOM_KV.get(`pairing:${cleanCode}`).catch(
        () => null
      );
      if (raw) {
        try {
          record = JSON.parse(raw);
        } catch {}
        await env.ROOM_KV.delete(`pairing:${cleanCode}`).catch(() => {});
      }
    }

    if (!record && env.DB) {
      try {
        const row: any = await env.DB.prepare(
          `SELECT code, host_device_id, created_at, expires_at
           FROM pairing_codes WHERE code = ?`
        )
          .bind(cleanCode)
          .first();

        if (row) {
          record = {
            code: row.code,
            hostDeviceId: row.host_device_id,
            createdAt: Number(row.created_at),
            expiresAt: Number(row.expires_at),
          };
          await env.DB.prepare(`DELETE FROM pairing_codes WHERE code = ?`)
            .bind(cleanCode)
            .run()
            .catch(() => {});
        }
      } catch {}
    }

    if (!record) {
      return new Response(JSON.stringify({ error: "Code not found" }), {
        status: 404,
        headers: corsHeaders,
      });
    }

    if (record.expiresAt && Date.now() > Number(record.expiresAt)) {
      return new Response(JSON.stringify({ error: "Sync code expired" }), {
        status: 410,
        headers: corsHeaders,
      });
    }

    return new Response(
      JSON.stringify({
        hostDeviceId: record.hostDeviceId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
      }),
      {
        status: 200,
        headers: corsHeaders,
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        error: err?.message || "Failed to consume sync code",
      }),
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
