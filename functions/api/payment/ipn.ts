interface Env {
  DB: D1Database;
  NOWPAYMENTS_IPN_SECRET?: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-nowpayments-sig",
    "Content-Type": "application/json"
  };

  try {
    const rawBodyText = await request.text();
    const sigHeader = request.headers.get("x-nowpayments-sig") || request.headers.get("X-Nowpayments-Sig");
    const body: any = JSON.parse(rawBodyText);

    if (!body || !body.order_id) {
      return new Response(JSON.stringify({ error: "Invalid IPN payload" }), { status: 400, headers: corsHeaders });
    }

    if (env.NOWPAYMENTS_IPN_SECRET) {
      if (!sigHeader) {
        return new Response(JSON.stringify({ error: "Missing IPN signature" }), { status: 401, headers: corsHeaders });
      }
      const sorted = sortObject(body);
      const isValid = await verifyNowPaymentsSignature(JSON.stringify(sorted), sigHeader, env.NOWPAYMENTS_IPN_SECRET);
      if (!isValid) {
        return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 403, headers: corsHeaders });
      }
    } else {
      return new Response(JSON.stringify({ error: "IPN secret not configured" }), { status: 500, headers: corsHeaders });
    }

    const orderId = body.order_id;
    const paymentStatus = body.payment_status;
    const pricePaid = parseFloat(body.price_amount || body.actually_paid || "0");
    const priceCurrency = (body.price_currency || "").toLowerCase();

    const order = await env.DB.prepare(
      "SELECT * FROM nowpaymentsOrders WHERE order_id = ?"
    ).bind(orderId).first<any>();

    if (!order) {
      return new Response(JSON.stringify({ error: "Order not found" }), { status: 404, headers: corsHeaders });
    }

    if (order.processed === 1 || order.processed === true) {
      return new Response(JSON.stringify({ message: "Order already processed" }), { status: 200, headers: corsHeaders });
    }

    const expectedAmount = order.price_amount !== undefined ? order.price_amount : 2.50;
    const targetDna = order.dna;

    if (Math.abs(pricePaid - expectedAmount) > 0.001 || priceCurrency !== "usd" || !targetDna) {
      return new Response(JSON.stringify({ error: "Price mismatch or invalid DNA" }), { status: 400, headers: corsHeaders });
    }

    if (paymentStatus !== "finished") {
      return new Response(JSON.stringify({ success: true, message: "Waiting for finished status" }), { status: 200, headers: corsHeaders });
    }

    const now = Date.now();
    const msToAdd = 30 * 24 * 60 * 60 * 1000;
    const computedExpiresAt = now + msToAdd;

    // Ensure devices table exists before writing Pro entitlement
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS devices (
        dna TEXT PRIMARY KEY,
        tier TEXT,
        clearance_rank TEXT,
        access_expires_at INTEGER,
        grantedAt INTEGER
      )
    `).run();

    // Use atomic batch for order processing and device entitlement
    const batch = [
      env.DB.prepare(
        "UPDATE nowpaymentsOrders SET processed = 1 WHERE order_id = ?"
      ).bind(orderId),
      env.DB.prepare(`
        INSERT INTO devices (dna, tier, clearance_rank, access_expires_at, grantedAt)
        VALUES (?, 'PRO', 'PHANTOM PRO ELITE', ?, ?)
        ON CONFLICT(dna) DO UPDATE SET
          tier = 'PRO',
          clearance_rank = 'PHANTOM PRO ELITE',
          access_expires_at = excluded.access_expires_at,
          grantedAt = excluded.grantedAt
      `).bind(targetDna, computedExpiresAt, now)
    ];

    await env.DB.batch(batch);

    return new Response(JSON.stringify({ success: true, message: "Pro status granted" }), { status: 200, headers: corsHeaders });

  } catch (err: any) {
    console.error("IPN error:", err);
    return new Response(JSON.stringify({ error: "Internal IPN error" }), { status: 500, headers: corsHeaders });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-nowpayments-sig"
    }
  });
};

function sortObject(obj: any): any {
  if (obj === null || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(sortObject);
  return Object.keys(obj).sort().reduce((result: any, key) => {
    result[key] = sortObject(obj[key]);
    return result;
  }, {});
}

async function verifyNowPaymentsSignature(rawBodyText: string, sigHeader: string, secret: string): Promise<boolean> {
  try {
    const encoder = new TextEncoder();
    const keyData = encoder.encode(secret);
    const msgData = encoder.encode(rawBodyText);

    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "HMAC", hash: "SHA-512" },
      false,
      ["sign"]
    );

    const signature = await crypto.subtle.sign("HMAC", cryptoKey, msgData);
    const hashArray = Array.from(new Uint8Array(signature));
    const digest = hashArray.map(b => b.toString(16).padStart(2, "0")).join("");

    if (digest.length !== sigHeader.length) return false;
    let mismatch = 0;
    for (let i = 0; i < digest.length; i++) {
      mismatch |= digest.charCodeAt(i) ^ sigHeader.charCodeAt(i);
    }
    return mismatch === 0;
  } catch (err) {
    return false;
  }
}
