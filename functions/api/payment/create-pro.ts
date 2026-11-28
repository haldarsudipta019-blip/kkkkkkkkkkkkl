interface Env {
  DB: D1Database;
  NOWPAYMENTS_API_KEY: string;
  NOWPAYMENTS_SANDBOX?: string;
  NOWPAYMENTS_API_URL?: string;
  NOWPAYMENTS_IPN_URL?: string;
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
    const body: any = await request.json().catch(() => ({}));
    const dna = body.deviceDna || body.dna;

    if (!dna || typeof dna !== "string") {
      return new Response(JSON.stringify({ error: "Valid device DNA is required." }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const cleanDna = dna.trim().toUpperCase();
    const apiKey = env.NOWPAYMENTS_API_KEY;

    if (!apiKey) {
      return new Response(JSON.stringify({ error: "NOWPAYMENTS_API_KEY is not configured." }), {
        status: 500,
        headers: corsHeaders
      });
    }

    // Generate a unique order ID so re-payment (renewal/retry) never conflicts
    const orderId = `np_pro_${cleanDna}_${Date.now()}`;

    // Ensure nowpaymentsOrders table exists
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS nowpaymentsOrders (
        order_id TEXT PRIMARY KEY,
        dna TEXT,
        created_at INTEGER,
        processed INTEGER,
        price_amount REAL,
        price_currency TEXT
      )
    `).run();

    // Store order in D1 database
    await env.DB.prepare(
      "INSERT INTO nowpaymentsOrders (order_id, dna, created_at, processed, price_amount, price_currency) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(orderId, cleanDna, Date.now(), 0, 2.50, "usd").run();

    const url = new URL(request.url);
    const baseUrl = `${url.protocol}//${url.host}`;
    const ipnUrl = env.NOWPAYMENTS_IPN_URL || "https://phantomchat.space/api/payment/ipn";
    const successUrl = `${baseUrl}/?payment=success&order=${orderId}`;
    const cancelUrl = `${baseUrl}/?payment=cancel`;

    const isSandbox = env.NOWPAYMENTS_SANDBOX === "true";
    const apiUrl = isSandbox
      ? "https://api-sandbox.nowpayments.io/v1/invoice"
      : (env.NOWPAYMENTS_API_URL || "https://api.nowpayments.io/v1/invoice");

    const npRes = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        price_amount: 2.50,
        price_currency: "usd",
        order_id: orderId,
        order_description: "PhantomChat Pro - 30 Days Access",
        ipn_callback_url: ipnUrl,
        success_url: successUrl,
        cancel_url: cancelUrl
      })
    });

    const npData: any = await npRes.json().catch(() => ({}));

    const invoiceId = npData.id || npData.invoice_id;

    if (!npRes.ok || (!invoiceId && !npData.invoice_url)) {
      return new Response(JSON.stringify({ error: npData.message || "Failed to create invoice with NOWPayments." }), {
        status: 500,
        headers: corsHeaders
      });
    }

    return new Response(JSON.stringify({
      success: true,
      id: invoiceId,
      invoice_id: invoiceId,
      invoice_url: npData.invoice_url,
      checkoutUrl: npData.invoice_url,
      order_id: orderId
    }), {
      status: 200,
      headers: corsHeaders
    });

  } catch (err: any) {
    console.error("Create pro error:", err);
    return new Response(JSON.stringify({ error: "Internal payment processing error." }), {
      status: 500,
      headers: corsHeaders
    });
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
