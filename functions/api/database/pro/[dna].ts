import {
  Env,
  verifyAdminRequest,
  normalizeAndValidateDna,
  ensureDevicesTable,
} from "../../../_middleware";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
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

  const cleanDna = normalizeAndValidateDna(params?.dna);
  if (!cleanDna) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "Invalid or missing Device DNA.",
      }),
      { status: 400, headers: CORS_HEADERS }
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

    await env.DB.prepare(
      `UPDATE devices
       SET tier = 'NORMAL',
           clearance_rank = 'PHANTOM NORMAL',
           access_expires_at = 0
       WHERE dna = ?`
    )
      .bind(cleanDna)
      .run();

    if (env.ROOM_KV && typeof env.ROOM_KV.delete === "function") {
      try {
        await Promise.all([
          env.ROOM_KV.delete(`pro_dna_${cleanDna}`),
          env.ROOM_KV.delete(`pro_${cleanDna}`),
        ]);
      } catch {}
    }

    return new Response(
      JSON.stringify({
        success: true,
        dna: cleanDna,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Failed to revoke Pro status.",
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
