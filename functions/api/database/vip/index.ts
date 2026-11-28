import {
  Env,
  verifyAdminRequest,
  normalizeAndValidateDna,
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
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  try {
    await ensureDevicesTable(env.DB);
    const now = Date.now();
    const lifetimeThresholdMs = 50 * 365 * 24 * 60 * 60 * 1000;

    const result = await env.DB.prepare(
      `SELECT dna, tier, clearance_rank, access_expires_at, grantedAt
       FROM devices
       WHERE (clearance_rank = 'PHANTOM VIP' OR tier = 'VIP')
         AND (access_expires_at > ? OR access_expires_at = 0)
       ORDER BY grantedAt DESC`
    )
      .bind(now)
      .all<any>();

    const rows = Array.isArray(result?.results) ? result.results : [];
    const activeVips = rows.map((row: any) => {
      const exp = Number(row.access_expires_at || 0);
      const isPermanent = exp === 0 || exp - now > lifetimeThresholdMs;
      return {
        dna: String(row.dna || "").toUpperCase(),
        tier: "VIP",
        grantedAt: Number(row.grantedAt || now),
        expiresAt: exp,
        access_expires_at: exp,
        permanent: isPermanent,
        clearance_rank: "PHANTOM VIP",
        clearanceRank: "PHANTOM VIP",
        durationLabel: isPermanent ? "Permanent" : "VIP Access",
        remainingMs: exp > now ? exp - now : 0,
      };
    });

    return new Response(JSON.stringify(activeVips), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Failed to query VIP entitlements.",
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
    const cleanDna = normalizeAndValidateDna(body?.dna);
    if (!cleanDna) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Invalid or missing Device DNA.",
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const durRaw = String(body?.duration || "1d").trim().toLowerCase();
    const dayMs = 24 * 60 * 60 * 1000;
    let msToAdd = dayMs;
    let label = "1 Day";
    if (durRaw === "3d") {
      msToAdd = 3 * dayMs;
      label = "3 Days";
    } else if (durRaw === "7d") {
      msToAdd = 7 * dayMs;
      label = "7 Days";
    } else if (durRaw === "30d") {
      msToAdd = 30 * dayMs;
      label = "30 Days";
    } else if (durRaw === "forever" || durRaw === "permanent") {
      msToAdd = 100 * 365 * dayMs;
      label = "Permanent";
    }

    await ensureDevicesTable(env.DB);
    const now = Date.now();
    const expiresAt = now + msToAdd;

    await env.DB.prepare(
      `INSERT INTO devices (dna, tier, clearance_rank, access_expires_at, grantedAt)
       VALUES (?, 'VIP', 'PHANTOM VIP', ?, ?)
       ON CONFLICT(dna) DO UPDATE SET
         tier = 'VIP',
         clearance_rank = 'PHANTOM VIP',
         access_expires_at = excluded.access_expires_at,
         grantedAt = excluded.grantedAt`
    )
      .bind(cleanDna, expiresAt, now)
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        dna: cleanDna,
        expiresAt,
        access_expires_at: expiresAt,
        remaining: label,
        clearance_rank: "PHANTOM VIP",
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Failed to grant VIP status.",
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
