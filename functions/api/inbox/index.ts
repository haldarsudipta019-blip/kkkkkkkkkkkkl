interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
  "Content-Type": "application/json",
};

async function ensureInboxTables(db: D1Database) {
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
}

function mapDbRowToInboxEntry(row: any) {
  const fromDna = String(row.sender_dna || row.fromDna || "UNKNOWN").toUpperCase();
  const toDna = String(row.recipient_dna || row.toDna || "").toUpperCase();
  const ts = Number(row.created_at || row.timestamp || Date.now());
  return {
    id: String(row.id),
    toDna,
    recipientDna: toDna,
    fromDna,
    senderDna: fromDna,
    fromAlias: row.from_alias || row.fromAlias || `Operator ${fromDna}`,
    roomCode: row.room_code || row.roomCode || "",
    message: row.message || "",
    type: row.type || "DIRECT_MESSAGE",
    status: row.status || "pending",
    friendRequestId: row.friend_request_id || row.friendRequestId || undefined,
    isAdminMessage: Boolean(row.is_admin_message || row.isAdminMessage),
    read: Boolean(row.read),
    timestamp: ts,
    createdAt: ts,
  };
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const headerDna =
    request.headers.get("X-Device-DNA") ||
    request.headers.get("x-device-dna") ||
    request.headers.get("X-Verified-Device-DNA") ||
    "";
  const queryDna = url.searchParams.get("dna") || "";
  const myDna = (headerDna || queryDna).trim().toUpperCase();

  if (!myDna || myDna === "UNKNOWN-DNA") {
    return new Response(JSON.stringify([]), { status: 200, headers: CORS_HEADERS });
  }

  try {
    const entriesMap = new Map<string, any>();

    if (env.DB) {
      await ensureInboxTables(env.DB);

      // 1. Fetch all inbox messages (invites, memos, direct messages, friend requests) addressed to X-Device-DNA
      const msgResults = await env.DB.prepare(
        `SELECT * FROM inbox_messages
         WHERE UPPER(recipient_dna) = ?
           AND LOWER(status) NOT IN ('declined', 'deleted', 'accepted')
         ORDER BY created_at DESC`
      )
        .bind(myDna)
        .all();

      if (msgResults && Array.isArray(msgResults.results)) {
        for (const row of msgResults.results) {
          const entry = mapDbRowToInboxEntry(row);
          entriesMap.set(entry.id, entry);
        }
      }

      // 2. Fetch all pending contact requests from `handshakes` table matching X-Device-DNA
      const hsResults = await env.DB.prepare(
        `SELECT * FROM handshakes
         WHERE UPPER(recipient_dna) = ? AND LOWER(status) = 'pending'
         ORDER BY created_at DESC`
      )
        .bind(myDna)
        .all();

      if (hsResults && Array.isArray(hsResults.results)) {
        for (const hs of hsResults.results as any[]) {
          const hsId = String(hs.id);
          const inboxKey = `hs_${hsId}`;
          const alreadyPresent = Array.from(entriesMap.values()).some(
            (e) => e.friendRequestId === hsId || e.id === inboxKey || e.id === hsId
          );
          if (!alreadyPresent) {
            const senderDna = String(hs.sender_dna || "").toUpperCase();
            const ts = Number(hs.created_at || Date.now());
            entriesMap.set(inboxKey, {
              id: inboxKey,
              toDna: myDna,
              recipientDna: myDna,
              fromDna: senderDna,
              senderDna,
              fromAlias: `Operator ${senderDna}`,
              roomCode: "",
              message: `Incoming contact handshake request from Operator ${senderDna}.`,
              type: "FRIEND_REQUEST",
              status: "pending",
              friendRequestId: hsId,
              isAdminMessage: false,
              read: false,
              timestamp: ts,
              createdAt: ts,
            });
          }
        }
      }
    }

    if (env.ROOM_KV) {
      const rawInbox = await env.ROOM_KV.get(`inbox_${myDna}`);
      if (rawInbox) {
        const kvList: any[] = JSON.parse(rawInbox);
        for (const item of kvList) {
          if (!entriesMap.has(item.id)) {
            entriesMap.set(item.id, mapDbRowToInboxEntry(item));
          }
        }
      }
    }

    const combined = Array.from(entriesMap.values()).sort(
      (a, b) => (b.timestamp || 0) - (a.timestamp || 0)
    );

    return new Response(JSON.stringify(combined), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    console.error("[INBOX GET] Error:", err);
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const headerDna = request.headers.get("X-Device-DNA") || request.headers.get("x-device-dna") || "";
  const entryId = url.searchParams.get("id") || "";

  try {
    let targetId = entryId;
    if (!targetId) {
      const body: any = await request.json().catch(() => ({}));
      targetId = body.id || "";
    }

    if (!targetId) {
      return new Response(JSON.stringify({ error: "Missing entry id" }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    if (env.DB) {
      await ensureInboxTables(env.DB);
      await env.DB.prepare(`DELETE FROM inbox_messages WHERE id = ?`).bind(targetId).run();
      if (targetId.startsWith("hs_")) {
        const hsId = targetId.replace(/^hs_/, "");
        await env.DB.prepare(`UPDATE handshakes SET status = 'declined', updated_at = ? WHERE id = ?`)
          .bind(Date.now(), hsId)
          .run();
      }
    }

    if (env.ROOM_KV && headerDna) {
      const cleanDna = headerDna.trim().toUpperCase();
      const rawInbox = await env.ROOM_KV.get(`inbox_${cleanDna}`);
      if (rawInbox) {
        const list: any[] = JSON.parse(rawInbox);
        const filtered = list.filter((i) => i.id !== targetId);
        await env.ROOM_KV.put(`inbox_${cleanDna}`, JSON.stringify(filtered));
      }
    }

    return new Response(JSON.stringify({ success: true, id: targetId }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: "Failed to delete inbox entry", details: err?.message }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
