import { getParticipantToken, verifyParticipantToken } from "../../../_middleware";

interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
  PARTICIPANT_TOKEN_SECRET?: string;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA",
};

function msgKvPrefix(roomCode: string): string {
  return `room_msg:${roomCode}:`;
}

/**
 * Read all messages for a room from ROOM_KV individual keys or D1.
 */
async function readRoomMessages(env: Env, roomCode: string): Promise<any[]> {
  if (env.ROOM_KV) {
    try {
      const list = await (env.ROOM_KV as any).list({ prefix: msgKvPrefix(roomCode) });
      const messages: any[] = [];
      for (const key of list.keys) {
        try {
          const val = await env.ROOM_KV.get(key.name);
          if (val) {
            messages.push(JSON.parse(val));
          }
        } catch {}
      }
      messages.sort((a: any, b: any) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
      return messages;
    } catch {}
  }

  if (env.DB) {
    try {
      const row: any = await env.DB
        .prepare("SELECT messages FROM room_messages WHERE room_code = ?")
        .bind(roomCode)
        .first()
        .catch(() => null);
      if (row && row.messages) {
        return JSON.parse(row.messages);
      }
    } catch {}
  }

  return [];
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const rawRoomCode = String(params.roomCode || "").trim();
  const roomCode = rawRoomCode.toLowerCase() === "global-lobby" ? "global-lobby" : rawRoomCode.toUpperCase();

  if (!roomCode) {
    return new Response("Missing roomCode", { status: 400 });
  }

  if (roomCode !== "global-lobby" && !await verifyParticipantToken(env, getParticipantToken(request), roomCode)) {
    return new Response(JSON.stringify({ error: "Participant authentication required." }), {
      status: 401,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let isClosed = false;

      try {
        controller.enqueue(encoder.encode(": ping\n\n"));
      } catch (e) {
        return;
      }

      try {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "connected", roomCode })}\n\n`));
      } catch (e) {}

      const heartbeat = setInterval(() => {
        if (isClosed) {
          clearInterval(heartbeat);
          return;
        }
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch (e) {
          isClosed = true;
          clearInterval(heartbeat);
        }
      }, 15000);

      // Poll KV and DB for updates — 500ms for low-latency delivery
      let lastCheck = Date.now();
      const pollInterval = setInterval(async () => {
        if (isClosed) {
          clearInterval(pollInterval);
          return;
        }
        try {
          const messages = await readRoomMessages(env, roomCode);

          if (messages.length > 0) {
            const recent = messages.filter((m: any) => m.timestamp && m.timestamp > lastCheck);
            if (recent.length > 0) {
              lastCheck = Math.max(...recent.map((m) => Number(m.timestamp || 0)));
              for (const msg of recent) {
                controller.enqueue(
                  encoder.encode(`data: ${JSON.stringify({ type: "new-message", message: msg })}\n\n`)
                );
              }
            }
          }
        } catch (e) {
          // ignore poll error
        }
      }, 500);

      request.signal.addEventListener("abort", () => {
        isClosed = true;
        clearInterval(heartbeat);
        clearInterval(pollInterval);
        try {
          controller.close();
        } catch (e) {}
      });
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-DNA"
    }
  });
};
