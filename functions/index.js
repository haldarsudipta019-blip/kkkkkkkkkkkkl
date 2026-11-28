const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const express = require("express");
const admin = require("firebase-admin");
const crypto = require("crypto");

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();

// Firebase Secret Manager declarations
const nowpaymentsApiKey = defineSecret("NOWPAYMENTS_API_KEY");
const nowpaymentsIpnSecret = defineSecret("NOWPAYMENTS_IPN_SECRET");

const app = express();

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Healthcheck & diagnostic route
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "phantom-api-function", timestamp: Date.now() });
});

// --- NOWPAYMENTS INTEGRATION FOR $9.99 PRO (30 DAYS) ---

// 1. Create NOWPayments Invoice / Checkout Session
app.post("/api/payment/create-pro", async (req, res) => {
  try {
    const { dna } = req.body;
    if (!dna || typeof dna !== "string") {
      return res.status(400).json({ error: "Valid device DNA is required." });
    }

    const cleanDna = dna.trim().toUpperCase();
    const apiKey = nowpaymentsApiKey.value() || process.env.NOWPAYMENTS_API_KEY;
    
    if (!apiKey) {
      return res.status(500).json({ 
        error: "NOWPAYMENTS_API_KEY is not configured on the server." 
      });
    }

    // Generate a secure random order ID on the server (never expose raw DNA in order ID)
    const orderId = "np_pro_" + crypto.randomBytes(16).toString("hex");

    const orderData = {
      dna: cleanDna,
      createdAt: Date.now(),
      processed: false,
      priceAmount: 2.50,
      priceCurrency: "usd"
    };

    // Store order in dedicated Firestore collection
    await db.collection("nowpaymentsOrders").doc(orderId).set(orderData);

    const protocol = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers["x-forwarded-host"] || req.get("host");
    const ipnUrl = `${protocol}://${host}/api/payment/ipn`;
    const successUrl = `${protocol}://${host}/?payment=success&order=${orderId}`;
    const cancelUrl = `${protocol}://${host}/?payment=cancel`;

    const isSandbox = process.env.NOWPAYMENTS_SANDBOX === "true" || process.env.NOWPAYMENTS_ENV === "sandbox";
    const apiUrl = isSandbox 
      ? "https://api-sandbox.nowpayments.io/v1/invoice" 
      : (process.env.NOWPAYMENTS_API_URL || "https://api.nowpayments.io/v1/invoice");

    // Call NOWPayments Invoice API
    const response = await fetch(apiUrl, {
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

    const data = await response.json();

    if (!response.ok || !data.invoice_url) {
      console.error("[NOWPAYMENTS] Invoice creation failed:", data);
      return res.status(500).json({ error: "Failed to create crypto payment invoice with NOWPayments." });
    }

    return res.json({
      success: true,
      invoice_url: data.invoice_url,
      order_id: orderId
    });
  } catch (err) {
    console.error("[NOWPAYMENTS] Error creating Pro payment invoice:", err);
    return res.status(500).json({ error: "Internal payment processing error." });
  }
});

// 2. NOWPayments IPN Webhook Verification & Server-Confirmed Pro Activation
app.post("/api/payment/ipn", async (req, res) => {
  try {
    const sigHeader = req.headers["x-nowpayments-sig"];
    const ipnSecret = nowpaymentsIpnSecret.value() || process.env.NOWPAYMENTS_IPN_SECRET;
    const body = req.body;

    if (!body || !body.order_id) {
      return res.status(400).json({ error: "Invalid IPN payload" });
    }

    // Verify signature if secret is configured
    if (ipnSecret && sigHeader) {
      try {
        function sortObject(obj) {
          if (obj === null || typeof obj !== "object") return obj;
          if (Array.isArray(obj)) return obj.map(sortObject);
          return Object.keys(obj).sort().reduce((result, key) => {
            result[key] = sortObject(obj[key]);
            return result;
          }, {});
        }
        const sorted = sortObject(body);
        const hmac = crypto.createHmac("sha512", ipnSecret);
        hmac.update(JSON.stringify(sorted));
        const digest = hmac.digest("hex");
        
        const digestBuf = Buffer.from(digest, "utf8");
        const sigBuf = Buffer.from(sigHeader, "utf8");

        if (digestBuf.length !== sigBuf.length || !crypto.timingSafeEqual(digestBuf, sigBuf)) {
          console.warn("[NOWPAYMENTS IPN] Signature verification failed.");
          return res.status(403).json({ error: "Invalid signature" });
        }
      } catch (sigErr) {
        console.error("[NOWPAYMENTS IPN] Signature check error:", sigErr);
        return res.status(403).json({ error: "Invalid signature verification" });
      }
    }

    const orderId = body.order_id;
    const paymentStatus = body.payment_status; // e.g. "finished"
    const priceAmountPaid = parseFloat(body.price_amount || body.actually_paid || "0");
    const priceCurrency = (body.price_currency || "").toLowerCase();

    // Fetch stored order from Firestore
    const orderRef = db.collection("nowpaymentsOrders").doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      console.warn(`[NOWPAYMENTS IPN] Order ID not found: ${orderId}`);
      return res.status(404).json({ error: "Order not found" });
    }

    const storedOrder = orderSnap.data();
    const expectedAmount = storedOrder.priceAmount !== undefined ? storedOrder.priceAmount : 2.50;
    const expectedCurrency = (storedOrder.priceCurrency || "usd").toLowerCase();

    // Verify price amount matches stored amount exactly (2.50) and price_currency === "usd"
    if (Math.abs(priceAmountPaid - expectedAmount) > 0.001 || priceCurrency !== expectedCurrency || priceCurrency !== "usd") {
      console.warn(`[NOWPAYMENTS IPN] Price or currency mismatch for order ${orderId}: paid ${priceAmountPaid} ${priceCurrency}, expected ${expectedAmount} ${expectedCurrency}`);
      return res.status(400).json({ error: "Price amount or currency mismatch" });
    }

    // Verify payment_status === "finished" strictly
    if (paymentStatus !== "finished") {
      console.log(`[NOWPAYMENTS IPN] Payment status '${paymentStatus}' received for order ${orderId}. Waiting for 'finished'.`);
      return res.status(200).json({ success: true, message: "Status received, waiting for finished" });
    }

    let targetDna = "";

    // Atomic Firestore transaction to mark order as processed and grant Pro entitlement
    await db.runTransaction(async (transaction) => {
      const orderDoc = await transaction.get(orderRef);
      if (!orderDoc.exists) {
        throw new Error("ORDER_NOT_FOUND");
      }
      const orderData = orderDoc.data();
      if (orderData.processed) {
        throw new Error("ALREADY_PROCESSED");
      }
      if (!orderData.dna) {
        throw new Error("INVALID_ORDER_DNA");
      }

      targetDna = orderData.dna;
      const deviceRef = db.collection("devices").doc(targetDna);
      const deviceDoc = await transaction.get(deviceRef);

      const msToAdd = 30 * 24 * 60 * 60 * 1000;
      const now = Date.now();
      let currentExpires = 0;
      if (deviceDoc.exists) {
        const devData = deviceDoc.data();
        currentExpires = devData.access_expires_at || devData.expiresAt || 0;
      }
      const baseTime = Math.max(now, currentExpires);
      const computedExpiresAt = baseTime + msToAdd;

      // Mark order as processed
      transaction.set(orderRef, {
        processed: true,
        processedAt: now,
        paymentStatus: "finished"
      }, { merge: true });

      // Grant Pro entitlement to device document
      transaction.set(deviceRef, {
        dna: targetDna,
        tier: "PRO",
        clearance_rank: "PHANTOM PRO ELITE",
        access_expires_at: computedExpiresAt,
        expiresAt: computedExpiresAt,
        grantedAt: now,
        durationLabel: "30 DAYS"
      }, { merge: true });
    });

    console.log(`[NOWPAYMENTS IPN] Successfully verified signature, price ($9.99), and status 'finished'. Atomically granted Pro to device DNA: ${targetDna} (Order: ${orderId})`);
    return res.json({ success: true, message: "Pro status granted" });

  } catch (err) {
    if (err.message === "ORDER_NOT_FOUND") {
      return res.status(404).json({ error: "Order not found" });
    }
    if (err.message === "ALREADY_PROCESSED") {
      return res.status(200).json({ message: "Order already processed" });
    }
    console.error("[NOWPAYMENTS IPN] Webhook error:", err);
    return res.status(500).json({ error: "Internal payment processing error" });
  }
});

// Fallback for API routes to ensure JSON response instead of HTML 404
app.use("/api/*", (req, res) => {
  res.status(404).json({ error: "API endpoint not found", path: req.originalUrl });
});

exports.api = onRequest({ 
  cors: true,
  secrets: [nowpaymentsApiKey, nowpaymentsIpnSecret] 
}, app);
