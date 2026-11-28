export const onRequestGet = async () => {
  return new Response(
    JSON.stringify({
      protocol: "NullState/1",
      mode: "opaque-relay",
      build: import.meta.env?.DEPLOYMENT_ID || "unknown",
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "X-NullState-Protocol": "1",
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
      "X-NullState-Protocol": "1",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    },
  });
};
