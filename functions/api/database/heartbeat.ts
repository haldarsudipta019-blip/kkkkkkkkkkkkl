interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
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
    const dna = body.dna || body.deviceDna;
    const roomCode = String(body.roomCode || "").trim().toUpperCase();
    if (dna && env.DB) {
      await env.DB.prepare(`
        UPDATE device_dna_records SET last_seen = ? WHERE device_dna = ?
      `).bind(Date.now(), String(dna).toUpperCase()).run().catch(() => {});
    }

    if (roomCode) {
      let config: any = null;
      if (env.ROOM_KV) {
        const raw = await env.ROOM_KV.get(`room:${roomCode}`);
        if (raw) config = JSON.parse(raw);
      }
      if (config && Number(config.timerSeconds ?? config.timerDuration ?? config.duration ?? 120) === 0) {
        const now = Date.now();
        config.expiresAt = now + 10 * 60 * 1000;
        config.lastPresenceAt = now;
        config.lastActivityAt = now;
        config.emptySince = undefined;
        config.connectedParticipants = Array.from(new Set([...(config.connectedParticipants || []), String(dna || "").toUpperCase()].filter(Boolean)));
        if (env.ROOM_KV) {
          await env.ROOM_KV.put(`room:${roomCode}`, JSON.stringify(config), { expirationTtl: 600 });
        }
        if (env.DB) {
          await env.DB.prepare("UPDATE rooms SET config = ? WHERE room_code = ?").bind(JSON.stringify(config), roomCode).run().catch(() => {});
        }
      }
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err) {
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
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
