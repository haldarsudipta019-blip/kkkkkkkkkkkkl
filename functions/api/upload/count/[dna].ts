interface Env {
  DB?: D1Database;
  DEVICE_KV?: KVNamespace;
}

export const onRequestGet = async (context: any) => {
  const { request, params, env } = context;
  const dna = String(params.dna || "").toUpperCase();

  if (!dna) {
    return new Response(
      JSON.stringify({ error: "DNA parameter is required" }),
      {
        status: 400,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  }

  // Try D1 first
  if (env.DB) {
    try {
      const row: any = await env.DB
        .prepare(
          `SELECT uploads, clearance_rank FROM device_registry WHERE device_id = ? OR fingerprint = ? LIMIT 1`
        )
        .bind(dna, dna)
        .first();

      if (row) {
        const uploads = Number(row.uploads || 0);
        const rank = String(row.clearance_rank || "PHANTOM NORMAL");
        const isPro = rank === "PHANTOM PRO ELITE";
        const isVip = rank === "PHANTOM VIP";
        const tier = isPro ? "PRO" : isVip ? "VIP" : "NORMAL";

        return new Response(
          JSON.stringify({ count: uploads, tier, dna }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          }
        );
      }
    } catch {}
  }

  // Fallback to KV
  if (env.DEVICE_KV || env.DB === undefined) {
    const kv = env.DEVICE_KV;
    if (kv) {
      try {
        const uploadsKey = `device_uploads:${dna}`;
        const tierKey = `device_tier:${dna}`;
        const [uploadsStr, tierStr] = await Promise.all([
          kv.get(uploadsKey),
          kv.get(tierKey),
        ]);
        const uploads = uploadsStr ? Number(uploadsStr) : 0;
        const tier = (tierStr || "NORMAL").toUpperCase();

        return new Response(
          JSON.stringify({ count: uploads, tier, dna }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          }
        );
      } catch {}
    }
  }

  // Default fallback: no uploads, NORMAL tier
  return new Response(
    JSON.stringify({ count: 0, tier: "NORMAL", dna }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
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
