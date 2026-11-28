interface Env {
  DB?: D1Database;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const dna = String(params.dna || "").trim().toUpperCase();
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Content-Type": "application/json"
  };

  try {
    let isVip = false;
    if (env.DB) {
      const record: any = await env.DB.prepare(
        "SELECT clearance_rank FROM device_dna_records WHERE device_dna = ?"
      ).bind(dna).first().catch(() => null);
      if (record && record.clearance_rank === "VIP") {
        isVip = true;
      }
    }

    return new Response(JSON.stringify({ success: true, isVip, dna }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Failed to check VIP status." }), {
      status: 500,
      headers: corsHeaders
    });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    }
  });
};
