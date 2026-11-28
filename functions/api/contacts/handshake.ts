interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
  DEVICE_KV?: KVNamespace;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
  "Content-Type": "application/json",
};

const DEVICE_ID_REGEX = /^[A-Z0-9]{2,12}(-[A-Z0-9]{2,12}){0,2}$/i;

function isValidDeviceId(id: string): boolean {
  if (!id || typeof id !== "string") return false;
  const trimmed = id.trim();
  if (trimmed.length < 4 || trimmed.length > 32) return false;
  return DEVICE_ID_REGEX.test(trimmed);
}

async function ensureTables(db: D1Database) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS handshakes (
        id TEXT PRIMARY KEY,
        sender_dna TEXT NOT NULL,
        recipient_dna TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`
    )
    .run();

  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS inbox_messages (
        id TEXT PRIMARY KEY,
        sender_dna TEXT NOT NULL,
        recipient_dna TEXT NOT NULL,
        from_alias TEXT,
        room_code TEXT,
        message TEXT,
        type TEXT NOT NULL DEFAULT 'DIRECT_MESSAGE',
        status TEXT NOT NULL DEFAULT 'pending',
        friend_request_id TEXT,
        is_admin_message INTEGER DEFAULT 0,
        read INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      )`
    )
    .run();
}

function getFriendshipId(dnaA: string, dnaB: string): string {
  const a = dnaA.toUpperCase();
  const b = dnaB.toUpperCase();
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

function mapHandshakeToFriend(row: any) {
  const sender = String(row.sender_dna || "").toUpperCase();
  const recipient = String(row.recipient_dna || "").toUpperCase();
  const isSenderDna1 = sender < recipient;
  const dna1 = isSenderDna1 ? sender : recipient;
  const dna2 = isSenderDna1 ? recipient : sender;

  let mappedStatus: "pending_1_to_2" | "pending_2_to_1" | "accepted" | "declined" | "blocked" = "accepted";
  const rawStatus = String(row.status || "pending").toLowerCase();

  if (rawStatus === "pending") {
    mappedStatus = isSenderDna1 ? "pending_1_to_2" : "pending_2_to_1";
  } else if (rawStatus === "accepted") {
    mappedStatus = "accepted";
  } else if (rawStatus === "declined") {
    mappedStatus = "declined";
  } else if (rawStatus === "blocked") {
    mappedStatus = "blocked";
  }

  return {
    id: row.id || getFriendshipId(sender, recipient),
    dna1,
    dna2,
    sender_dna: sender,
    recipient_dna: recipient,
    status: mappedStatus,
    raw_status: rawStatus,
    requesterDna: sender,
    created_at: row.created_at || Date.now(),
    updatedAt: row.updated_at || row.created_at || Date.now(),
  };
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const headerDna = request.headers.get("X-Device-DNA") || request.headers.get("x-device-dna") || "";
  const queryDna = url.searchParams.get("dna") || "";
  const myDna = (headerDna || queryDna).trim().toUpperCase();

  if (!myDna) {
    return new Response(JSON.stringify({ error: "Missing X-Device-DNA header or dna parameter", friends: [], handshakes: [] }), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }

  try {
    const handshakes: any[] = [];

    if (env.DB) {
      await ensureTables(env.DB);
      const res = await env.DB.prepare(
        `SELECT * FROM handshakes WHERE UPPER(sender_dna) = ? OR UPPER(recipient_dna) = ? ORDER BY updated_at DESC`
      )
        .bind(myDna, myDna)
        .all();

      if (res && Array.isArray(res.results)) {
        for (const row of res.results) {
          handshakes.push(row);
        }
      }
    } else if (env.ROOM_KV) {
      const raw = await env.ROOM_KV.get("global_handshakes");
      if (raw) {
        const list: any[] = JSON.parse(raw);
        for (const item of list) {
          if (
            String(item.sender_dna || "").toUpperCase() === myDna ||
            String(item.recipient_dna || "").toUpperCase() === myDna
          ) {
            handshakes.push(item);
          }
        }
      }
    }

    const friends = handshakes.map(mapHandshakeToFriend);
    return new Response(JSON.stringify({ success: true, handshakes, friends }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    console.error("[HANDSHAKE GET] Error:", err);
    return new Response(JSON.stringify({ error: "Failed to query handshakes", details: err?.message }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const headerDna = request.headers.get("X-Device-DNA") || request.headers.get("x-device-dna") || "";

  try {
    const body: any = await request.json().catch(() => ({}));
    const action = String(body.action || "").toUpperCase();
    const requestedStatus = String(body.status || "").toLowerCase();

    // Check if this POST is updating an existing handshake status (ACCEPT / DECLINE / BLOCK)
    if (
      action === "ACCEPT" ||
      action === "DECLINE" ||
      action === "BLOCK" ||
      requestedStatus === "accepted" ||
      requestedStatus === "declined" ||
      requestedStatus === "blocked"
    ) {
      const targetStatus =
        action === "ACCEPT" || requestedStatus === "accepted"
          ? "accepted"
          : action === "BLOCK" || requestedStatus === "blocked"
          ? "blocked"
          : "declined";

      const handshakeId = String(body.handshakeId || body.friendRequestId || body.id || "").trim();
      const actorDna = String(body.requesterDna || body.actorDna || headerDna || "").trim().toUpperCase();
      const peerDna = String(body.sender_dna || body.senderDna || body.peerDna || body.targetDna || "").trim().toUpperCase();
      const now = Date.now();

      const resolvedId =
        handshakeId.replace(/^hs_/, "") || (actorDna && peerDna ? getFriendshipId(actorDna, peerDna) : "");

      if (!resolvedId && (!actorDna || !peerDna)) {
        return new Response(JSON.stringify({ error: "Missing handshake identifier or peer DNA" }), {
          status: 400,
          headers: CORS_HEADERS,
        });
      }

      if (env.DB) {
        await ensureTables(env.DB);

        if (resolvedId) {
          await env.DB.prepare(`UPDATE handshakes SET status = ?, updated_at = ? WHERE id = ?`)
            .bind(targetStatus, now, resolvedId)
            .run();
        }

        if (actorDna && peerDna) {
          await env.DB.prepare(
            `UPDATE handshakes SET status = ?, updated_at = ?
             WHERE (UPPER(sender_dna) = ? AND UPPER(recipient_dna) = ?)
                OR (UPPER(sender_dna) = ? AND UPPER(recipient_dna) = ?)`
          )
            .bind(targetStatus, now, peerDna, actorDna, actorDna, peerDna)
            .run();
        }

        // Remove or update corresponding inbox notification
        if (resolvedId) {
          await env.DB.prepare(
            `DELETE FROM inbox_messages WHERE id = ? OR id = ? OR friend_request_id = ?`
          )
            .bind(resolvedId, `hs_${resolvedId}`, resolvedId)
            .run();
        }
      }

      if (env.ROOM_KV) {
        const raw = await env.ROOM_KV.get("global_handshakes");
        const list: any[] = raw ? JSON.parse(raw) : [];
        let updated = false;
        for (const item of list) {
          if (
            item.id === resolvedId ||
            (actorDna &&
              peerDna &&
              ((String(item.sender_dna).toUpperCase() === peerDna &&
                String(item.recipient_dna).toUpperCase() === actorDna) ||
                (String(item.sender_dna).toUpperCase() === actorDna &&
                  String(item.recipient_dna).toUpperCase() === peerDna)))
          ) {
            item.status = targetStatus;
            item.updated_at = now;
            updated = true;
          }
        }
        if (updated) {
          await env.ROOM_KV.put("global_handshakes", JSON.stringify(list));
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          id: resolvedId,
          status: targetStatus,
          updated_at: now,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // Otherwise, initiate a new contact handshake
    const senderDna = String(body.sender_dna || body.senderDna || body.fromDna || headerDna || "")
      .trim()
      .toUpperCase();
    const recipientDna = String(body.recipient_dna || body.recipientDna || body.targetDna || body.toDna || "")
      .trim()
      .toUpperCase();

    if (!senderDna || !isValidDeviceId(senderDna)) {
      return new Response(JSON.stringify({ error: "Invalid sender Device ID format." }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    if (!recipientDna || !isValidDeviceId(recipientDna)) {
      return new Response(
        JSON.stringify({ error: "Invalid recipient Device ID format. Expected e.g. AB-123 or DNA-1A2B3C." }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (senderDna === recipientDna) {
      return new Response(JSON.stringify({ error: "SYSTEM BLOCK: SELF-REQUEST DETECTED" }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const now = Date.now();
    const handshakeId = getFriendshipId(senderDna, recipientDna);
    let finalStatus = "pending";

    if (env.DB) {
      await ensureTables(env.DB);

      const existing: any = await env.DB.prepare(
        `SELECT * FROM handshakes WHERE id = ? OR (UPPER(sender_dna) = ? AND UPPER(recipient_dna) = ?) OR (UPPER(sender_dna) = ? AND UPPER(recipient_dna) = ?)`
      )
        .bind(handshakeId, senderDna, recipientDna, recipientDna, senderDna)
        .first();

      if (existing) {
        const currentStatus = String(existing.status || "").toLowerCase();
        if (currentStatus === "accepted") {
          return new Response(JSON.stringify({ error: "SECURE CHANNEL ALREADY ESTABLISHED", status: "accepted" }), {
            status: 409,
            headers: CORS_HEADERS,
          });
        }
        if (currentStatus === "blocked") {
          return new Response(JSON.stringify({ error: "TRANSMISSION FAILED: TARGET ACCESS DENIED" }), {
            status: 403,
            headers: CORS_HEADERS,
          });
        }
        // If the recipient had already sent a pending request to sender, auto-accept symmetrically!
        if (currentStatus === "pending" && String(existing.sender_dna).toUpperCase() === recipientDna) {
          finalStatus = "accepted";
          await env.DB.prepare(`UPDATE handshakes SET status = 'accepted', updated_at = ? WHERE id = ?`)
            .bind(now, existing.id)
            .run();
          await env.DB.prepare(`DELETE FROM inbox_messages WHERE friend_request_id = ?`)
            .bind(existing.id)
            .run();

          const updatedRecord = {
            id: existing.id,
            sender_dna: senderDna,
            recipient_dna: recipientDna,
            status: "accepted",
            created_at: existing.created_at || now,
            updated_at: now,
          };

          return new Response(
            JSON.stringify({
              success: true,
              handshake: updatedRecord,
              friend: mapHandshakeToFriend(updatedRecord),
              status: "accepted",
              message: "HANDSHAKE APPROVED: NETWORK CHANNEL ESTABLISHED",
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
        if (currentStatus === "pending" && String(existing.sender_dna).toUpperCase() === senderDna) {
          return new Response(JSON.stringify({ error: "HANDSHAKE STATUS: CORRESPONDENCE PENDING" }), {
            status: 409,
            headers: CORS_HEADERS,
          });
        }
      }

      // Insert or replace record into D1 table `handshakes`
      await env.DB.prepare(
        `INSERT INTO handshakes (id, sender_dna, recipient_dna, status, created_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           sender_dna = excluded.sender_dna,
           recipient_dna = excluded.recipient_dna,
           status = 'pending',
           updated_at = excluded.updated_at`
      )
        .bind(handshakeId, senderDna, recipientDna, now, now)
        .run();

      // Also insert into `inbox_messages` for recipient's Transmission Inbox
      const inboxId = `hs_${handshakeId}`;
      const messageText = `Incoming contact handshake request from Operator ${senderDna}.`;
      await env.DB.prepare(
        `INSERT INTO inbox_messages (id, sender_dna, recipient_dna, from_alias, room_code, message, type, status, friend_request_id, is_admin_message, read, created_at)
         VALUES (?, ?, ?, ?, '', ?, 'FRIEND_REQUEST', 'pending', ?, 0, 0, ?)
         ON CONFLICT(id) DO UPDATE SET
           sender_dna = excluded.sender_dna,
           recipient_dna = excluded.recipient_dna,
           status = 'pending',
           read = 0,
           created_at = excluded.created_at`
      )
        .bind(inboxId, senderDna, recipientDna, `Operator ${senderDna}`, messageText, handshakeId, now)
        .run();
    }

    const record = {
      id: handshakeId,
      sender_dna: senderDna,
      recipient_dna: recipientDna,
      status: finalStatus,
      created_at: now,
      updated_at: now,
    };

    if (env.ROOM_KV) {
      const raw = await env.ROOM_KV.get("global_handshakes");
      const list: any[] = raw ? JSON.parse(raw) : [];
      const filtered = list.filter((item) => item.id !== handshakeId);
      filtered.push(record);
      await env.ROOM_KV.put("global_handshakes", JSON.stringify(filtered));
    }

    return new Response(
      JSON.stringify({
        success: true,
        handshake: record,
        friend: mapHandshakeToFriend(record),
        status: finalStatus,
        message: `FRIEND HANDSHAKE DISPATCHED TO: ${recipientDna}`,
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error("[HANDSHAKE POST] Error:", err);
    return new Response(JSON.stringify({ error: "Handshake failed", details: err?.message }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
