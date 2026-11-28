import { Env, parseCookies } from "../../_middleware";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const cookies = parseCookies(request.headers.get("cookie"));
  const token =
    cookies["phantom_admin_session"] ||
    request.headers.get("x-admin-token") ||
    "";

  if (token && env?.ROOM_KV && typeof env.ROOM_KV.put === "function") {
    try {
      await env.ROOM_KV.put(`admin_revoked_${token}`, "1", {
        expirationTtl: 86400,
      });
    } catch {}
  }

  const headers = new Headers(CORS_HEADERS);
  headers.set(
    "Set-Cookie",
    "phantom_admin_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
  );

  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers,
  });
};
