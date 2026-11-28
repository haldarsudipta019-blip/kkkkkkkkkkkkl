import { sanitizeProtectedStreamMessage } from "../../../src/workers/relay";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

export const onRequestPost: PagesFunction = async (context) => {
  try {
    const body: any = await context.request.json().catch(() => ({}));
    const rawText = String(body.text || "").trim();
    const clearance = String(body.clearance || "under_18_protected");

    if (
      clearance === "under_18_protected" ||
      clearance === "protected" ||
      body.pool === "under_18" ||
      body.pool === "minor"
    ) {
      const result = sanitizeProtectedStreamMessage(rawText);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    return new Response(
      JSON.stringify({
        originalText: rawText,
        sanitizedText: rawText,
        isModified: false,
        blockedUrlsCount: 0,
        blockedContactsCount: 0,
        violationFlags: [],
      }),
      {
        status: 200,
        headers: CORS_HEADERS,
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err.message || "Sanitization pipeline error" }),
      {
        status: 500,
        headers: CORS_HEADERS,
      }
    );
  }
};
