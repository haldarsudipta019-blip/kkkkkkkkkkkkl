const APP_VERSION = "2.4.0";
const APP_BUILD_TIME = "2026-10-15T07:00:00Z";

export const onRequestGet = async () => {
  return new Response(
    JSON.stringify({
      name: "Phantom Chat",
      version: APP_VERSION,
      buildTime: APP_BUILD_TIME,
      status: "operational",
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    }
  );
};

export const onRequestOptions = async () => {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    },
  });
};
