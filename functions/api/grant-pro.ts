import {
  Env,
  verifyAdminRequest,
  normalizeAndValidateDna,
  parseProDuration,
  calculateAdditiveProExpiry,
  ensureDevicesTable,
} from "../_middleware";

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json",
  };

  const auth = await verifyAdminRequest(request, env);
  if (!auth.authenticated) {
    return new Response(
      JSON.stringify({
        success: false,
        error: auth.error || "Unauthorized: Admin authorization required.",
      }),
      {
        status: 401,
        headers: corsHeaders,
      }
    );
  }

  try {
    const body: any = await request.json().catch(() => ({}));
    const targetDna = normalizeAndValidateDna(body?.targetDna ?? body?.dna);
    if (!targetDna) {
      return new Response(
        JSON.stringify({ success: false, error: "Invalid or missing target DNA" }),
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }

    const parsedDuration = parseProDuration(body?.duration || "1m");
    if (!parsedDuration.valid) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Invalid duration. Allowed values are: 1m, 3m, 1y, forever.",
        }),
        {
          status: 400,
          headers: corsHeaders,
        }
      );
    }

    if (!env.DB) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "D1 database binding (DB) is not available.",
        }),
        {
          status: 500,
          headers: corsHeaders,
        }
      );
    }

    await ensureDevicesTable(env.DB);
    const existing = await env.DB.prepare(
      "SELECT dna, tier, clearance_rank, access_expires_at, grantedAt FROM devices WHERE dna = ?"
    )
      .bind(targetDna)
      .first<any>();

    const now = Date.now();
    const expiryTimestamp = calculateAdditiveProExpiry(
      existing?.clearance_rank,
      existing?.tier,
      existing?.access_expires_at,
      parsedDuration.msToAdd,
      parsedDuration.isPermanent,
      now
    );

    await env.DB.prepare(
      `INSERT INTO devices (dna, tier, clearance_rank, access_expires_at, grantedAt)
       VALUES (?, 'PRO', 'PHANTOM PRO ELITE', ?, ?)
       ON CONFLICT(dna) DO UPDATE SET
         tier = 'PRO',
         clearance_rank = 'PHANTOM PRO ELITE',
         access_expires_at = excluded.access_expires_at,
         grantedAt = excluded.grantedAt`
    )
      .bind(targetDna, expiryTimestamp, now)
      .run();

    if (env.ROOM_KV && typeof env.ROOM_KV.put === "function") {
      try {
        const proRecord = JSON.stringify({
          dna: targetDna,
          isPro: true,
          expiry: expiryTimestamp,
          expiresAt: expiryTimestamp,
          grantedAt: now,
          clearanceRank: "PHANTOM PRO ELITE",
        });
        await Promise.all([
          env.ROOM_KV.put(`pro_dna_${targetDna}`, proRecord),
          env.ROOM_KV.put(`pro_${targetDna}`, proRecord),
        ]);
      } catch {}
    }

    return new Response(
      JSON.stringify({
        success: true,
        isPro: true,
        dna: targetDna,
        expiry: expiryTimestamp,
        expiresAt: expiryTimestamp,
        access_expires_at: expiryTimestamp,
        message: `Pro clearance recorded on edge for ${targetDna}`,
      }),
      {
        status: 200,
        headers: corsHeaders,
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Failed to grant Pro status.",
      }),
      {
        status: 500,
        headers: corsHeaders,
      }
    );
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
};
