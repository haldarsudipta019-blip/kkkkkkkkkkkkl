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

  if (env.DB) {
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
    } catch {}
  }

  return new Response(
    JSON.stringify({
      success: true,
      dna: cleanDna,
    }),
    { status: 200, headers: CORS_HEADERS }
  );
};
