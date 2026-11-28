interface Env {
  DB?: D1Database;
  ROOM_KV?: KVNamespace;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const rawRoomCode = url.searchParams.get("roomCode") || url.pathname.split("/").pop() || "";
  const roomCode = rawRoomCode.toLowerCase() === "global-lobby" ? "global-lobby" : rawRoomCode.toUpperCase();

  if (!roomCode) {
    return new Response("Missing roomCode", { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let isClosed = false;

      // Send initial comment keep-alive chunk immediately when client connects
      try {
        controller.enqueue(encoder.encode(": ping\n\n"));
      } catch (e) {
        return;
      }

      // Send initial connection event
      try {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "connected", roomCode })}\n\n`));
      } catch (e) {}

      // Establish a 15-second interval heartbeat interval to transmit empty keep-alive comments so Cloudflare does not terminate the EventSource stream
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

      // Poll KV and DB for updates
      let lastCheck = Date.now();
      const pollInterval = setInterval(async () => {
        if (isClosed) {
          clearInterval(pollInterval);
          return;
        }
        try {
          let messages: any[] = [];
          if (env.ROOM_KV) {
            const messagesJson = await env.ROOM_KV.get(`room_msgs_${roomCode}`);
            if (messagesJson) messages = JSON.parse(messagesJson);
          }
          if (messages.length === 0 && env.DB) {
            const row: any = await env.DB.prepare(
              "SELECT messages FROM room_messages WHERE room_code = ?"
            ).bind(roomCode).first().catch(() => null);
            if (row && row.messages) messages = JSON.parse(row.messages);
          }

          if (messages.length > 0) {
            const recent = messages.filter((m: any) => m.timestamp && m.timestamp > lastCheck);
            if (recent.length > 0) {
              lastCheck = Date.now();
              for (const msg of recent) {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "new-message", message: msg })}\n\n`));
              }
            }
          }
        } catch (e) {
          // ignore poll error
        }
      }, 2000);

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
