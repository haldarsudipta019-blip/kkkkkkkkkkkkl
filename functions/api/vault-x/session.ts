import { Env, verifyAdminRequest } from "../../_middleware";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await verifyAdminRequest(request, env);

  if (!auth.authenticated || !auth.adminId) {
    return new Response(
      JSON.stringify({
        authenticated: false,
        error: auth.error || "Unauthorized: Admin session required.",
      }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  return new Response(
    JSON.stringify({
      authenticated: true,
      role: "admin",
      adminId: auth.adminId,
    }),
    { status: 200, headers: CORS_HEADERS }
  );
};
