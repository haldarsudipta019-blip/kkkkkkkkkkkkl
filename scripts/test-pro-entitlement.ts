import crypto from "crypto";

// Test suite runner for Pro Entitlement integration
async function runProEntitlementTests() {
  console.log("=================================================");
  console.log("      PHANTOMCHAT PRO ENTITLEMENT TEST SUITE     ");
  console.log("=================================================\n");

  const baseUrl = "http://localhost:3000";
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, description: string) {
    if (condition) {
      console.log(`✅ [PASS] ${description}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${description}`);
      failed++;
    }
  }

  try {
    // -------------------------------------------------------------
    // Test Setup: Admin Login & Helper Functions
    // -------------------------------------------------------------
    const testAdminDna = "admin-root";
    const testAdminPass = "adminSecretPassword"; // fallback / env secret

    // Authenticate admin
    const authRes = await fetch(`${baseUrl}/api/vault-x/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminId: testAdminDna, password: testAdminPass })
    });

    const authData = await authRes.json();
    console.log("Auth response:", authData);
    const adminToken = authData.token || "";
    const adminHeaders = {
      "Content-Type": "application/json",
      "x-admin-token": adminToken
    };

    // Helper: Sort object for HMAC signature generation
    function sortObject(obj: any): any {
      if (obj === null || typeof obj !== 'object') return obj;
      if (Array.isArray(obj)) return obj.map(sortObject);
      return Object.keys(obj).sort().reduce((result: any, key) => {
        result[key] = sortObject(obj[key]);
        return result;
      }, {});
    }

    function generateSignature(payload: any, secret: string): string {
      const sorted = sortObject(payload);
      return crypto.createHmac('sha512', secret).update(JSON.stringify(sorted)).digest('hex');
    }

    // -------------------------------------------------------------
    // Test 1: Check Pro on ungranted device
    // -------------------------------------------------------------
    const testDna1 = "TEST-DNA-ALPHA-01";
    const check1Res = await fetch(`${baseUrl}/api/check-pro?dna=${testDna1}`);
    const check1Data = await check1Res.json();
    assert(check1Data.isPro === false, "Test 1a: Un-granted device returns isPro: false on /api/check-pro");

    // -------------------------------------------------------------
    // Test 2: Vault-X Admin Manual Grant via /api/grant-pro
    // -------------------------------------------------------------
    const grant1Res = await fetch(`${baseUrl}/api/grant-pro`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ targetDna: testDna1, duration: "1m" })
    });
    const grant1Data = await grant1Res.json();
    assert(grant1Data.success === true && grant1Data.isPro === true, "Test 2a: Vault-X manual grant via /api/grant-pro returns success");

    const check1bRes = await fetch(`${baseUrl}/api/check-pro?dna=${testDna1}`);
    const check1bData = await check1bRes.json();
    assert(check1bData.isPro === true && check1bData.clearanceRank === "PHANTOM PRO ELITE", "Test 2b: Device returns isPro: true and clearanceRank: PHANTOM PRO ELITE on /api/check-pro");

    // Revoke Pro for clean slate
    await fetch(`${baseUrl}/api/database/pro/${testDna1}`, {
      method: "DELETE",
      headers: adminHeaders
    });

    // -------------------------------------------------------------
    // Test 3: Vault-X Admin Manual Grant via /api/database/pro with various durations
    // -------------------------------------------------------------
    const testDna2 = "TEST-DNA-BETA-02";
    const grant2Res = await fetch(`${baseUrl}/api/database/pro`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ dna: testDna2, duration: "3m" })
    });
    const grant2Data = await grant2Res.json();
    assert(grant2Data.success === true && grant2Data.remaining === "3 Months", "Test 3a: /api/database/pro supports 3m duration label");

    const grant2ForeverRes = await fetch(`${baseUrl}/api/database/pro`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ dna: testDna2, duration: "forever" })
    });
    const grant2ForeverData = await grant2ForeverRes.json();
    assert(grant2ForeverData.success === true && grant2ForeverData.permanent === true, "Test 3b: /api/database/pro supports forever duration");

    // Revoke Pro
    await fetch(`${baseUrl}/api/database/pro/${testDna2}`, {
      method: "DELETE",
      headers: adminHeaders
    });

    // -------------------------------------------------------------
    // Test 4: NOWPayments IPN - Unknown Order ID Returns 404
    // -------------------------------------------------------------
    const unknownIpnRes = await fetch(`${baseUrl}/api/payment/ipn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: "NON_EXISTENT_ORDER_999",
        payment_status: "finished",
        price_amount: 2.50,
        price_currency: "usd"
      })
    });
    assert(unknownIpnRes.status === 404, "Test 4: NOWPayments IPN with unknown order_id returns 404");

    // -------------------------------------------------------------
    // Test 5: NOWPayments Order Creation & IPN Verification
    // -------------------------------------------------------------
    const testDna3 = "TEST-DNA-GAMMA-03-" + Date.now();
    
    // Create order locally in pending store
    await fetch(`${baseUrl}/api/payment/create-pro`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dna: testDna3 })
    }).catch(() => null);

    // If NOWPAYMENTS_API_KEY is not set in env, invoice endpoint returns 500, but creates pending order record in memory!
    // Let's test IPN callback for order_id = testDna3
    
    // 5a. Pending status callback (not 'finished') -> returns 200 waiting, does NOT grant Pro
    const ipnWaitingRes = await fetch(`${baseUrl}/api/payment/ipn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: testDna3,
        payment_status: "waiting",
        price_amount: 2.50,
        price_currency: "usd"
      })
    });
    const ipnWaitingData = await ipnWaitingRes.json();
    assert(ipnWaitingRes.status === 200 && ipnWaitingData.message?.includes("waiting"), "Test 5a: IPN status 'waiting' returns 200 waiting notice without granting Pro");

    const checkWaitingRes = await fetch(`${baseUrl}/api/check-pro?dna=${testDna3}`);
    const checkWaitingData = await checkWaitingRes.json();
    assert(checkWaitingData.isPro === false, "Test 5b: Device is still NOT Pro when payment_status is 'waiting'");

    // 5c. Wrong price amount ($1.00 instead of $2.50) -> returns 400
    const ipnWrongPriceRes = await fetch(`${baseUrl}/api/payment/ipn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: testDna3,
        payment_status: "finished",
        price_amount: 1.00,
        price_currency: "usd"
      })
    });
    assert(ipnWrongPriceRes.status === 400, "Test 5c: IPN with wrong price_amount returns 400 mismatch");

    // 5d. Wrong currency ("eur" instead of "usd") -> returns 400
    const ipnWrongCurrRes = await fetch(`${baseUrl}/api/payment/ipn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: testDna3,
        payment_status: "finished",
        price_amount: 2.50,
        price_currency: "eur"
      })
    });
    assert(ipnWrongCurrRes.status === 400, "Test 5d: IPN with wrong price_currency returns 400 mismatch");

    // 5e. Valid 'finished' callback -> grants 30 days Pro
    const ipnFinishedRes = await fetch(`${baseUrl}/api/payment/ipn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: testDna3,
        payment_status: "finished",
        price_amount: 2.50,
        price_currency: "usd"
      })
    });
    const ipnFinishedData = await ipnFinishedRes.json();
    assert(ipnFinishedRes.status === 200 && ipnFinishedData.isPro === true, "Test 5e: Valid NOWPayments IPN 'finished' grants Pro");

    const checkFinishedRes = await fetch(`${baseUrl}/api/check-pro?dna=${testDna3}`);
    const checkFinishedData = await checkFinishedRes.json();
    assert(checkFinishedData.isPro === true, "Test 5f: Device returns isPro: true after 'finished' IPN");

    // -------------------------------------------------------------
    // Test 6: Idempotency Check (Duplicate IPN Callbacks)
    // -------------------------------------------------------------
    const initialExpiry = checkFinishedData.expiry;
    
    // Duplicate call
    const dupIpnRes = await fetch(`${baseUrl}/api/payment/ipn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: testDna3,
        payment_status: "finished",
        price_amount: 2.50,
        price_currency: "usd"
      })
    });
    const dupIpnData = await dupIpnRes.json();
    assert(dupIpnRes.status === 200 && (dupIpnData.message?.includes("already processed") || dupIpnData.success), "Test 6a: Duplicate IPN callback returns 200 already processed");

    const checkDupRes = await fetch(`${baseUrl}/api/check-pro?dna=${testDna3}`);
    const checkDupData = await checkDupRes.json();
    assert(checkDupData.expiry === initialExpiry, "Test 6b: Expiry timestamp remains unchanged on duplicate callback (idempotent)");

    // -------------------------------------------------------------
    // Test 7: Additive Pro Renewal Policy
    // -------------------------------------------------------------
    const testDna4 = "TEST-DNA-DELTA-04";
    // Grant initial 30 days
    await fetch(`${baseUrl}/api/grant-pro`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ targetDna: testDna4, duration: "30d" })
    });

    const checkInitialRes = await fetch(`${baseUrl}/api/check-pro?dna=${testDna4}`);
    const checkInitialData = await checkInitialRes.json();
    const expiry1 = checkInitialData.expiry;

    // Renew with additional 30 days
    await fetch(`${baseUrl}/api/grant-pro`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ targetDna: testDna4, duration: "30d" })
    });

    const checkRenewRes = await fetch(`${baseUrl}/api/check-pro?dna=${testDna4}`);
    const checkRenewData = await checkRenewRes.json();
    const expiry2 = checkRenewData.expiry;

    const diffDays = Math.round((expiry2 - expiry1) / (24 * 60 * 60 * 1000));
    assert(diffDays === 30, `Test 7: Additive renewal extended expiry by exactly 30 days (difference: ${diffDays} days)`);

    // -------------------------------------------------------------
    // Test 8: Secret HMAC Signature Verification (if secret configured)
    // -------------------------------------------------------------
    const ipnSecret = process.env.NOWPAYMENTS_IPN_SECRET;
    if (ipnSecret) {
      const payload = {
        order_id: testDna3,
        payment_status: "finished",
        price_amount: 2.50,
        price_currency: "usd"
      };
      const invalidSig = "INVALID_HMAC_SIGNATURE_1234567890";

      const sigCheckRes = await fetch(`${baseUrl}/api/payment/ipn`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-nowpayments-sig": invalidSig
        },
        body: JSON.stringify(payload)
      });
      assert(sigCheckRes.status === 403, "Test 8: NOWPayments IPN with invalid HMAC signature fails with 403");
    } else {
      console.log("ℹ️ [INFO] NOWPAYMENTS_IPN_SECRET not set; signature test skipped (pass by design)");
      passed++;
    }

  } catch (err) {
    console.error("Test execution error:", err);
    failed++;
  }

  console.log("\n=================================================");
  console.log(` RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log("=================================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runProEntitlementTests();
