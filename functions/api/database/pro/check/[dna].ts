interface Env {
  ROOM_KV?: KVNamespace;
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

  if (!dna) {
    return new Response(JSON.stringify({ success: false, isPro: false, error: "Missing DNA" }), {
      status: 400,
      headers: corsHeaders
    });
  }

  try {
    let isPro = false;
    let expiresAt = 0;
    const now = Date.now();

    // 1. Check Cloudflare KV
    if (env.ROOM_KV) {
      const kv = env.ROOM_KV as any;
      if (typeof kv.get === "function") {
        const rawVal = (await kv.get(`pro_dna_${dna}`)) || (await kv.get(`pro_${dna}`));
        if (rawVal) {
          try {
            const parsed = JSON.parse(rawVal);
            const exp = Number(parsed.expiry || parsed.expiresAt || 0);
            if (exp === 0 || exp > now) {
              isPro = true;
              expiresAt = exp || (now + 30 * 24 * 60 * 60 * 1000);
            }
          } catch {}
        }
      }
    }

    // 2. Check D1 Database
    if (env.DB) {
      // Check devices table (written by IPN & manual operator grant)
      const devRecord: any = await env.DB.prepare(
        "SELECT clearance_rank, tier, access_expires_at FROM devices WHERE dna = ?"
      ).bind(dna).first().catch(() => null);

      if (devRecord && (devRecord.clearance_rank === "PHANTOM PRO ELITE" || devRecord.tier === "PRO")) {
        const exp = Number(devRecord.access_expires_at || 0);
        if (exp === 0 || exp > now) {
          isPro = true;
          expiresAt = exp || expiresAt || (now + 30 * 24 * 60 * 60 * 1000);
        }
      }

      // Check nowpaymentsOrders table
      const proOrder: any = await env.DB.prepare(
        "SELECT * FROM nowpaymentsOrders WHERE dna = ? AND (processed = 1 OR payment_status = 'finished')"
      ).bind(dna).first().catch(() => null);
      if (proOrder) {
        isPro = true;
        if (!expiresAt) expiresAt = now + 30 * 24 * 60 * 60 * 1000;
      }

      // Check device_dna_records table
      const legacyRecord: any = await env.DB.prepare(
        "SELECT is_pro FROM device_dna_records WHERE device_dna = ?"
      ).bind(dna).first().catch(() => null);
      if (legacyRecord && legacyRecord.is_pro) {
        isPro = true;
        if (!expiresAt) expiresAt = now + 30 * 24 * 60 * 60 * 1000;
      }
    }

    const finalExpiry = isPro ? (expiresAt || now + 30 * 24 * 60 * 60 * 1000) : 0;
    return new Response(JSON.stringify({
      success: true,
      isPro,
      dna,
      expiry: finalExpiry,
      expiresAt: finalExpiry,
      access_expires_at: finalExpiry,
      clearance_rank: isPro ? "PHANTOM PRO ELITE" : "PHANTOM NORMAL",
      clearanceRank: isPro ? "PHANTOM PRO ELITE" : "NORMAL OPERATOR"
    }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, isPro: false, error: err?.message || "Check failed" }), {
      status: 200,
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
