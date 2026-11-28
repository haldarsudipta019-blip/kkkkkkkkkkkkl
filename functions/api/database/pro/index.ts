import {
  Env,
  verifyAdminRequest,
  normalizeAndValidateDna,
  parseProDuration,
  calculateAdditiveProExpiry,
  ensureDevicesTable,
} from "../../../_middleware";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await verifyAdminRequest(request, env);

  if (!auth.authenticated) {
    return new Response(
      JSON.stringify({
        success: false,
        error: auth.error || "Unauthorized: Admin authorization required.",
      }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "D1 database binding (DB) is not available.",
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  try {
    await ensureDevicesTable(env.DB);
    const now = Date.now();
    const lifetimeThresholdMs = 50 * 365 * 24 * 60 * 60 * 1000;

    const result = await env.DB.prepare(
      `SELECT dna, tier, clearance_rank, access_expires_at, grantedAt
       FROM devices
       WHERE (clearance_rank = 'PHANTOM PRO ELITE' OR tier = 'PRO')
         AND (access_expires_at > ? OR access_expires_at = 0)
       ORDER BY grantedAt DESC`
    )
      .bind(now)
      .all<any>();

    const rows = Array.isArray(result?.results) ? result.results : [];
    const activePros = rows.map((row: any) => {
      const exp = Number(row.access_expires_at || 0);
      const isPermanent = exp === 0 || exp - now > lifetimeThresholdMs;
      return {
        dna: String(row.dna || "").toUpperCase(),
        tier: "PRO",
        grantedAt: Number(row.grantedAt || now),
        expiresAt: exp,
        access_expires_at: exp,
        permanent: isPermanent,
        clearance_rank: "PHANTOM PRO ELITE",
        clearanceRank: "PHANTOM PRO ELITE",
        durationLabel: isPermanent ? "Permanent / Lifetime" : "PRO Access",
        remainingMs: exp > now ? exp - now : 0,
      };
    });

    return new Response(JSON.stringify(activePros), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Failed to query active Pro entitlements.",
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await verifyAdminRequest(request, env);

  if (!auth.authenticated) {
    return new Response(
      JSON.stringify({
        success: false,
        error: auth.error || "Unauthorized: Admin authorization required.",
      }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "D1 database binding (DB) is not available.",
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  try {
    const body: any = await request.json().catch(() => ({}));
    const cleanDna = normalizeAndValidateDna(body?.dna ?? body?.targetDna);
    if (!cleanDna) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Invalid or missing Device DNA.",
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const parsedDuration = parseProDuration(body?.duration);
    if (!parsedDuration.valid) {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            "Invalid duration. Allowed values are: 1m, 3m, 1y, forever.",
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await ensureDevicesTable(env.DB);

    const existing = await env.DB.prepare(
      "SELECT dna, tier, clearance_rank, access_expires_at, grantedAt FROM devices WHERE dna = ?"
    )
      .bind(cleanDna)
      .first<any>();

    const now = Date.now();
    const computedExpiresAt = calculateAdditiveProExpiry(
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
      .bind(cleanDna, computedExpiresAt, now)
      .run();

    if (env.ROOM_KV && typeof env.ROOM_KV.put === "function") {
      try {
        const kvRecord = JSON.stringify({
          dna: cleanDna,
          isPro: true,
          expiry: computedExpiresAt,
          expiresAt: computedExpiresAt,
          grantedAt: now,
          clearanceRank: "PHANTOM PRO ELITE",
        });
        await Promise.all([
          env.ROOM_KV.put(`pro_dna_${cleanDna}`, kvRecord),
          env.ROOM_KV.put(`pro_${cleanDna}`, kvRecord),
        ]);
      } catch {}
    }

    const lifetimeThresholdMs = 50 * 365 * 24 * 60 * 60 * 1000;
    const isPermanent =
      parsedDuration.isPermanent ||
      computedExpiresAt - now > lifetimeThresholdMs;

    return new Response(
      JSON.stringify({
        success: true,
        isPro: true,
        dna: cleanDna,
        expiresAt: computedExpiresAt,
        access_expires_at: computedExpiresAt,
        grantedAt: now,
        permanent: isPermanent,
        remaining: parsedDuration.label,
        durationLabel: parsedDuration.label,
        clearance_rank: "PHANTOM PRO ELITE",
        clearanceRank: "PHANTOM PRO ELITE",
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Failed to grant Pro status.",
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
