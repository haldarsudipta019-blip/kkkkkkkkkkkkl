let participantToken: string | null = null;

export function setParticipantToken(token: string | null | undefined) {
  participantToken = token ? String(token) : null;
}

export function initFetchInterceptor() {
  if (typeof window === "undefined" || !window.fetch) return;
  if ((window.fetch as any).__phantomInterceptorPatched) return;

  const originalFetch = window.fetch;

  const patchedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let urlString = "";
    if (typeof input === "string") {
      urlString = input;
    } else if (input instanceof URL) {
      urlString = input.toString();
    } else if (input && typeof input === "object" && "url" in input) {
      urlString = (input as Request).url;
    }

    if (urlString.includes("/api/")) {
      const headers = new Headers(init?.headers || {});

      if (!headers.has("X-Device-DNA")) {
        try {
          const deviceDna = localStorage.getItem("phantom_device_dna") || "GHOST-DNA-DEFAULT";
          headers.set("X-Device-DNA", deviceDna);
        } catch (e) {
          headers.set("X-Device-DNA", "GHOST-DNA-DEFAULT");
        }
      }

      if (participantToken && !headers.has("X-Participant-Token")) {
        headers.set("X-Participant-Token", participantToken);
      }

      init = {
        ...init,
        headers,
      };
    }

    return originalFetch(input, init);
  };

  (patchedFetch as any).__phantomInterceptorPatched = true;
  window.fetch = patchedFetch;
}

export function connectRoomStream(
  roomCode: string,
  callbacks: {
    onMessage?: (message: any) => void;
    onParticipantJoined?: (data: any) => void;
    onRoomClosed?: (data: any) => void;
    onError?: (err: any) => void;
  },
  token?: string | null
) {
  if (!roomCode) return () => {};

  let eventSource: EventSource | null = null;
  let active = true;

  const connect = () => {
    if (!active) return;
    try {
      const deviceDna = localStorage.getItem("phantom_device_dna") || "GHOST-DNA-DEFAULT";
      const activeToken = token || participantToken;
      const tokenQuery = activeToken ? `&participantToken=${encodeURIComponent(activeToken)}` : "";
      const url = `/api/rooms/stream/${encodeURIComponent(roomCode)}?dna=${encodeURIComponent(deviceDna)}${tokenQuery}`;
      eventSource = new EventSource(url);

      eventSource.onmessage = (event) => {
        try {
          if (!event.data || event.data.trim() === "") return;
          const data = JSON.parse(event.data);

          if (data.type === "new-message" && callbacks.onMessage) {
            callbacks.onMessage(data.message || data);
          } else if (data.type === "participant-joined" && callbacks.onParticipantJoined) {
            callbacks.onParticipantJoined(data);
          } else if (data.type === "room-closed" && callbacks.onRoomClosed) {
            callbacks.onRoomClosed(data);
          } else if (data.type === "history" && Array.isArray(data.data)) {
            for (const msg of data.data) {
              if (callbacks.onMessage) callbacks.onMessage(msg);
            }
          } else if (callbacks.onMessage && (data.id || data.text)) {
            callbacks.onMessage(data);
          }
        } catch (e) {
          // ignore non-JSON or ping comments
        }
      };

      eventSource.onerror = (err) => {
        console.warn("[SSE] Stream connection error:", err);
        if (callbacks.onError) callbacks.onError(err);
        if (eventSource) {
          eventSource.close();
        }
        if (active) {
          setTimeout(connect, 3000);
        }
      };
    } catch (e) {
      console.error("[SSE] Failed to establish EventSource:", e);
    }
  };

  connect();

  return () => {
    active = false;
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  };
}
