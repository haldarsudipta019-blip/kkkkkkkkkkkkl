import { getParticipantToken, verifyParticipantToken } from "../../../_middleware";

interface Env {
  PARTICIPANT_TOKEN_SECRET?: string;
}

interface Body {
  isTyping?: boolean;
  requesterDna?: string;
  dna?: string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Participant-Token, X-Device-DNA",
  "Content-Type": "application/json",
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const roomCode = String(params.roomCode || "").trim().toUpperCase();
  const body: Body = await request.json().catch(() => ({}));
  const dna = body.requesterDna || body.dna || request.headers.get("X-Device-DNA") || "";
  const verified = await verifyParticipantToken(env, getParticipantToken(request), roomCode, dna);

  if (!verified) {
    return new Response(JSON.stringify({ error: "Participant authentication required." }), {
      status: 401,
      headers: corsHeaders,
    });
  }

  return new Response(JSON.stringify({ success: true, roomCode, isTyping: body.isTyping }), {
    status: 200,
    headers: corsHeaders,
  });
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: corsHeaders,
  });
};
