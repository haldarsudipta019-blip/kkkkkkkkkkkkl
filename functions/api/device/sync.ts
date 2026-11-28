interface Env {
  DB?: D1Database;
  DEVICE_KV?: KVNamespace;
  ROOM_KV?: KVNamespace;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
  "Content-Type": "application/json",
};

const TR_ID_REGEX = /^TR-[A-Z0-9]{5}$/i;

function deriveTRIdFromSeed(seed: string): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  h1 = (h1 ^ (h1 >>> 16)) >>> 0;
  h2 = (h2 ^ (h2 >>> 13)) >>> 0;

  let combined = (BigInt(h1) << 32n) | BigInt(h2);
  const base = BigInt(alphabet.length);
  const chars: string[] = [];
  for (let i = 0; i < 5; i++) {
    const idx = Number(combined % base);
    chars.push(alphabet[idx]);
    combined = combined / base;
  }
  return `TR-${chars.join("")}`;
}

async function ensureDeviceRegistryTable(db: D1Database) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS device_registry (
        id TEXT PRIMARY KEY,
        fingerprint TEXT NOT NULL,
        ip_address TEXT NOT NULL,
        device_id TEXT NOT NULL,
        hardware_signature TEXT,
        is_secondary INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`
    )
    .run();
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  // Read cf-connecting-ip from headers
  const rawIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("x-forwarded-for") ||
    "127.0.0.1";
  const ipAddress = rawIp.split(",")[0].trim() || "127.0.0.1";

  try {
    const body: any = await request.json().catch(() => ({}));
    const fingerprint = String(
      body.fingerprint || body.deviceId || body.clientDna || ""
    ).trim();

    if (!fingerprint) {
      return new Response(JSON.stringify({ error: "Missing fingerprint in request body" }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const hardwareSignature = String(body.hardwareSignature || fingerprint).trim();
    const isSecondary = Boolean(body.isSecondary);
    const candidateId = String(body.deviceId || body.clientDna || fingerprint)
      .trim()
      .toUpperCase();

    let deviceId = TR_ID_REGEX.test(candidateId)
      ? candidateId
      : TR_ID_REGEX.test(fingerprint.toUpperCase())
      ? fingerprint.toUpperCase()
      : deriveTRIdFromSeed(`${fingerprint}||${ipAddress}`);

    let matched = false;
    const now = Date.now();

    if (env.DB) {
      await ensureDeviceRegistryTable(env.DB);

      // Backend Collision Protocol:
      // When registering or checking a Device ID against the backend database,
      // if a collision occurs from an unrelated device session (different fingerprint & different hardware_signature),
      // instruct the client to use the secondary TR-XXXXX hash variant.
      if (!isSecondary) {
        const idCollision: any = await env.DB.prepare(
          `SELECT id, fingerprint, ip_address, device_id, hardware_signature
           FROM device_registry
           WHERE device_id = ?
           LIMIT 1`
        )
          .bind(deviceId)
          .first();

        if (idCollision) {
          const sameFp = idCollision.fingerprint === fingerprint;
          const sameHw =
            hardwareSignature &&
            idCollision.hardware_signature &&
            idCollision.hardware_signature === hardwareSignature;

          if (!sameFp && !sameHw) {
            // Collision detected with unrelated device session!
            return new Response(
              JSON.stringify({
                success: false,
                collision: true,
                status: "COLLISION_DETECTED",
                instruction: "USE_SECONDARY_VARIANT",
                useSecondary: true,
                collidedId: deviceId,
                message:
                  "Device ID collision detected from unrelated device session. Switch to secondary TR-XXXXX hash variant.",
              }),
              { status: 409, headers: CORS_HEADERS }
            );
          }
        }
      }

      // Query D1 table `device_registry` via env.DB for an existing device record
      const existing: any = await env.DB.prepare(
        `SELECT id, fingerprint, ip_address, device_id, created_at
         FROM device_registry
         WHERE (fingerprint = ? AND ip_address = ?)
            OR (hardware_signature = ? AND ip_address = ? AND hardware_signature != '')
            OR fingerprint = ?
         ORDER BY
           CASE
             WHEN fingerprint = ? AND ip_address = ? THEN 1
             WHEN hardware_signature = ? AND ip_address = ? THEN 2
             ELSE 3
           END ASC,
           created_at ASC
         LIMIT 1`
      )
        .bind(
          fingerprint,
          ipAddress,
          hardwareSignature,
          ipAddress,
          fingerprint,
          fingerprint,
          ipAddress,
          hardwareSignature,
          ipAddress
        )
        .first();

      if (existing && existing.device_id) {
        // Found existing record: return existing deviceId
        deviceId = String(existing.device_id).toUpperCase();
        matched = true;

        await env.DB.prepare(
          `UPDATE device_registry
           SET updated_at = ?, ip_address = ?, is_secondary = ?
           WHERE id = ?`
        )
          .bind(now, ipAddress, isSecondary ? 1 : 0, existing.id)
          .run();
      } else {
        // Not found: insert record into `device_registry` and return deviceId
        const recordId = `${fingerprint}_${ipAddress}`.substring(0, 120);
        await env.DB.prepare(
          `INSERT INTO device_registry (id, fingerprint, ip_address, device_id, hardware_signature, is_secondary, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             device_id = excluded.device_id,
             is_secondary = excluded.is_secondary,
             updated_at = excluded.updated_at`
        )
          .bind(
            recordId,
            fingerprint,
            ipAddress,
            deviceId,
            hardwareSignature,
            isSecondary ? 1 : 0,
            now,
            now
          )
          .run();
      }
    } else if (env.DEVICE_KV || env.ROOM_KV) {
      const kv = env.DEVICE_KV || env.ROOM_KV!;
      const ownerKey = `device_id_owner:${deviceId}`;
      const pairKey = `device_registry:${fingerprint}:${ipAddress}`;
      const fpKey = `device_registry_fp:${fingerprint}`;

      // Check collision in KV
      if (!isSecondary) {
        const existingOwner = await kv.get(ownerKey);
        if (existingOwner && existingOwner !== fingerprint) {
          return new Response(
            JSON.stringify({
              success: false,
              collision: true,
              status: "COLLISION_DETECTED",
              instruction: "USE_SECONDARY_VARIANT",
              useSecondary: true,
              collidedId: deviceId,
              message:
                "Device ID collision detected from unrelated device session. Switch to secondary TR-XXXXX hash variant.",
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
      }

      const existingPair = await kv.get(pairKey);
      const existingFp = !existingPair ? await kv.get(fpKey) : null;
      const foundId = existingPair || existingFp;

      if (foundId) {
        deviceId = foundId.toUpperCase();
        matched = true;
      } else {
        await kv.put(pairKey, deviceId);
        await kv.put(fpKey, deviceId);
        await kv.put(ownerKey, fingerprint);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        deviceId,
        dna: deviceId,
        clientDna: deviceId,
        fingerprint,
        ipAddress,
        matched,
        collision: false,
        isSecondary,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error("[DEVICE SYNC] Error:", err);
    return new Response(
      JSON.stringify({
        error: "Failed to sync device registry",
        details: err?.message,
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
