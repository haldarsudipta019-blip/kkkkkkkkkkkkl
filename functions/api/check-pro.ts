interface Env {
  ROOM_KV?: KVNamespace;
  DB?: D1Database;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const rawDna = url.searchParams.get("dna") || url.searchParams.get("targetDna") || "";
  const cleanDna = String(rawDna).trim().toUpperCase();

  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json"
  };

  if (!cleanDna) {
    return new Response(JSON.stringify({ isPro: false, error: "Missing dna parameter" }), {
      status: 400,
      headers: corsHeaders
    });
  }

  try {
    let proRecord: any = null;
    const now = Date.now();

    if (env.ROOM_KV) {
      const kv = env.ROOM_KV as any;
      if (typeof kv.get === "function") {
        const rawVal = (await kv.get(`pro_dna_${cleanDna}`)) || (await kv.get(`pro_${cleanDna}`));
        if (rawVal) {
          try {
            proRecord = JSON.parse(rawVal);
          } catch {
            proRecord = { isPro: true, expiry: now + 30 * 24 * 60 * 60 * 1000 };
          }
        }
      }
    }

    if (!proRecord && env.DB) {
      try {
        const row: any = await env.DB.prepare(
          "SELECT clearance_rank, tier, access_expires_at FROM devices WHERE dna = ?"
        ).bind(cleanDna).first();

        if (row && (row.clearance_rank === "PHANTOM PRO ELITE" || row.tier === "PRO")) {
          const rowExp = Number(row.access_expires_at || 0);
          if (rowExp === 0 || rowExp > now) {
            proRecord = {
              isPro: true,
              expiry: rowExp || (now + 30 * 24 * 60 * 60 * 1000),
              clearanceRank: "PHANTOM PRO ELITE"
            };
          }
        }

        if (!proRecord) {
          const proOrder: any = await env.DB.prepare(
            "SELECT * FROM nowpaymentsOrders WHERE dna = ? AND (processed = 1 OR payment_status = 'finished')"
          ).bind(cleanDna).first().catch(() => null);
          if (proOrder) {
            proRecord = {
              isPro: true,
              expiry: now + 30 * 24 * 60 * 60 * 1000,
              clearanceRank: "PHANTOM PRO ELITE"
            };
          }
        }

        if (!proRecord) {
          const legacyRecord: any = await env.DB.prepare(
            "SELECT is_pro FROM device_dna_records WHERE device_dna = ?"
          ).bind(cleanDna).first().catch(() => null);
          if (legacyRecord && legacyRecord.is_pro) {
            proRecord = {
              isPro: true,
              expiry: now + 30 * 24 * 60 * 60 * 1000,
              clearanceRank: "PHANTOM PRO ELITE"
            };
          }
        }
      } catch (dbErr) {
        console.warn("[check-pro] D1 lookup error:", dbErr);
      }
    }

    if (proRecord) {
      const expiry = Number(proRecord.expiry || proRecord.expiresAt || 0);
      const isUnexpired = expiry === 0 || expiry > now;

      if (isUnexpired) {
        return new Response(JSON.stringify({
          isPro: true,
          dna: cleanDna,
          expiry: expiry || (now + 30 * 24 * 60 * 60 * 1000),
          clearanceRank: proRecord.clearanceRank || "PHANTOM PRO ELITE"
        }), {
          status: 200,
          headers: corsHeaders
        });
      }
    }

    return new Response(JSON.stringify({
      isPro: false,
      dna: cleanDna
    }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    return new Response(JSON.stringify({
      isPro: false,
      dna: cleanDna,
      error: err?.message || "Check failed"
    }), {
      status: 200,
      headers: corsHeaders
    });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
};
