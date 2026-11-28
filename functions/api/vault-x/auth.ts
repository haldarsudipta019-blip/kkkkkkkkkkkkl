import {
  Env,
  getAllowedAdmins,
  getAdminSecret,
  getSigningSecret,
  timingSafeEqualStrings,
  createSignedAdminToken,
} from "../../_middleware";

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

  try {
    const body: any = await request.json().catch(() => ({}));
    const adminId = String(body?.adminId || body?.dna || "").trim();
    const password = String(body?.password || body?.adminKey || "").trim();

    if (!adminId || !password) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Missing required admin credentials.",
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const expectedSecret = getAdminSecret(env);
    const signingSecret = getSigningSecret(env);

    if (!expectedSecret || !signingSecret) {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            "Server admin credential secret (ADMIN_MASTER_KEY) is not configured in Cloudflare environment.",
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const allowedAdmins = getAllowedAdmins(env);
    const isAllowedAdmin = allowedAdmins.has(adminId);
    const isPasswordValid = timingSafeEqualStrings(password, expectedSecret);

    if (!isAllowedAdmin || !isPasswordValid) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "403 Forbidden: Administrator credentials or server allowlist check failed.",
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const token = await createSignedAdminToken(adminId, signingSecret);
    const isSecure = new URL(request.url).protocol === "https:";
    const cookieParts = [
      `phantom_admin_session=${encodeURIComponent(token)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Strict",
      "Max-Age=86400",
    ];
    if (isSecure) {
      cookieParts.push("Secure");
    }

    const headers = new Headers(CORS_HEADERS);
    headers.set("Set-Cookie", cookieParts.join("; "));

    return new Response(
      JSON.stringify({
        success: true,
        authenticated: true,
        role: "admin",
        token,
        adminId,
      }),
      { status: 200, headers }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || "Authentication failed.",
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
