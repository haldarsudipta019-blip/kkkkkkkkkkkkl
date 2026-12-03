interface Env {
  RECAPTCHA_SECRET_KEY?: string;
  VITE_RECAPTCHA_SECRET_KEY?: string;
  RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY?: string;
  RECAPTCHA_GLOBAL_SECRET_KEY?: string;
  VITE_RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY?: string;
  RECAPTCHA_BROWSER_SYNC_SECRET_KEY?: string;
  RECAPTCHA_SYNC_SECRET_KEY?: string;
  VITE_RECAPTCHA_BROWSER_SYNC_SECRET_KEY?: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json",
  };

  try {
    const body: any = await request.json().catch(() => ({}));
    const token = body.token || body.response || "";
    const purpose = body.purpose === "browser-sync" ? "browser-sync" : "global-lobby";

    if (!token || typeof token !== "string" || !token.trim()) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing reCAPTCHA token" }),
        { status: 400, headers: corsHeaders }
      );
    }

    const processEnv = typeof process !== "undefined" && process.env ? process.env : {};
    const secretKey =
      (purpose === "global-lobby"
        ? env.RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY ||
          env.RECAPTCHA_GLOBAL_SECRET_KEY ||
          env.VITE_RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY ||
          processEnv.RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY ||
          processEnv.RECAPTCHA_GLOBAL_SECRET_KEY ||
          processEnv.VITE_RECAPTCHA_GLOBAL_LOBBY_SECRET_KEY
        : env.RECAPTCHA_BROWSER_SYNC_SECRET_KEY ||
          env.RECAPTCHA_SYNC_SECRET_KEY ||
          env.VITE_RECAPTCHA_BROWSER_SYNC_SECRET_KEY ||
          processEnv.RECAPTCHA_BROWSER_SYNC_SECRET_KEY ||
          processEnv.RECAPTCHA_SYNC_SECRET_KEY ||
          processEnv.VITE_RECAPTCHA_BROWSER_SYNC_SECRET_KEY) ||
      env.RECAPTCHA_SECRET_KEY ||
      env.VITE_RECAPTCHA_SECRET_KEY ||
      (typeof process !== "undefined" && process.env && (process.env.RECAPTCHA_SECRET_KEY || process.env.VITE_RECAPTCHA_SECRET_KEY)) ||
      "";

    if (!secretKey) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing RECAPTCHA_SECRET_KEY environment variable on server." }),
        { status: 500, headers: corsHeaders }
      );
    }

    // Build URL-encoded form data for Google reCAPTCHA siteverify API
    const params = new URLSearchParams();
    params.append("secret", secretKey);
    params.append("response", token.trim());

    const clientIp =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for") ||
      "";
    if (clientIp) {
      params.append("remoteip", clientIp);
    }

    const googleRes = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    const googleData: any = await googleRes.json().catch(() => ({ success: false }));

    if (googleData && googleData.success) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: corsHeaders,
      });
    }

    // If Google returned error or test fallback validation
    return new Response(
      JSON.stringify({
        success: false,
        error: "Verification Failed. Access Denied.",
        errorCodes: googleData?.["error-codes"] || [],
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    console.error("reCAPTCHA serverless verification exception:", err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || "Internal verification error" }),
      { status: 500, headers: corsHeaders }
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
