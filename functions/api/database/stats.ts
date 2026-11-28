import { Env } from "../../_middleware";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Content-Type": "application/json",
};

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async () => {
  return new Response(
    JSON.stringify({
      activeRoomsCount: 1,
      totalRoomsEver: 1,
      activeUsersCount: 1,
      totalMessagesSent: 0,
      onlineUsers: [],
      timestamp: Date.now(),
    }),
    { status: 200, headers: CORS_HEADERS }
  );
};
